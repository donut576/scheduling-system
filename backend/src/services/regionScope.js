// 轄區範圍管理（僅管理員）：大區、群組、副理、主任、互看大區、行政區。
// 所有寫入都在一個交易內，並先拿 advisory lock（同時間只允許一位管理員改轄區，避免兩人同時搬行政區互相覆蓋）。
// 版本檢查：更新時要帶 expectedUpdatedAt（上次讀到的 updatedAt），資料已被別人改過就回 409。
import { randomUUID } from 'node:crypto';
import { query, withTransaction } from '../db.js';
import { AppError, ERROR_CODES } from '../utils/response.js';
import { parseId } from '../utils/validate.js';
import { TAIWAN_CITIES, TAIWAN_DISTRICTS, isValidArea } from '../data/taiwanDistricts.js';

export const SHIFTS = ['早班', '午班', '晚班', '不分班'];
const COLOR = /^#[0-9A-Fa-f]{6}$/;
const NAME_MAX = 20;
const LOCK_KEY = 7310001; // 轄區範圍寫入用的全域鎖

const fail = (msg, details = null) => new AppError(422, ERROR_CODES.VALIDATION_ERROR, `資料驗證失敗：${msg}`, details);
const notFound = (what) => new AppError(404, 40400, `找不到此${what}`);
const areaKey = (city, district) => `${city}|${district}`;
const iso = (d) => (d instanceof Date ? d.toISOString() : d ? new Date(d).toISOString() : null);

// ===== 輸入整理（純函式，方便測試）=====

const idList = (raw, field) => {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw fail(`${field} 必須是陣列`, [{ field, message: '必須是陣列' }]);
  return [...new Set(raw.map((x) => parseId(x)))];
};

// 涵蓋範圍：{ 縣市: [行政區…] }。縣市與行政區都必須在全台清單內；重複的去掉；空陣列的縣市忽略。
export const parseAreas = (raw) => {
  if (raw === undefined || raw === null) return {};
  if (typeof raw !== 'object' || Array.isArray(raw)) throw fail('areas 格式錯誤', [{ field: 'areas', message: '格式錯誤' }]);
  const out = {};
  for (const [city, districts] of Object.entries(raw)) {
    if (!Array.isArray(districts)) throw fail(`areas.${city} 必須是陣列`, [{ field: 'areas', message: `${city} 格式錯誤` }]);
    if (districts.length === 0) continue;
    if (!TAIWAN_CITIES.includes(city)) throw fail(`不認得的縣市：${city}`, [{ field: 'areas', message: `不認得的縣市：${city}` }]);
    const unique = [...new Set(districts)];
    const bad = unique.find((d) => !isValidArea(city, d));
    if (bad !== undefined) throw fail(`${city}沒有「${bad}」`, [{ field: 'areas', message: `${city}沒有「${bad}」` }]);
    out[city] = TAIWAN_DISTRICTS[city].filter((d) => unique.includes(d)); // 依官方順序
  }
  return out;
};

export const parseGroupInput = (raw, { preview = false } = {}) => {
  const b = raw ?? {};
  const name = (typeof b.name === 'string' ? b.name.trim() : '') || (preview ? '（預覽）' : '');
  if (!name) throw fail('請輸入群組名稱', [{ field: 'name', message: '必填' }]);
  if (name.length > NAME_MAX) throw fail(`群組名稱最多 ${NAME_MAX} 字`, [{ field: 'name', message: `最多 ${NAME_MAX} 字` }]);
  const shift = preview && b.shift === undefined ? '不分班' : b.shift;
  if (!SHIFTS.includes(shift)) throw fail('班別必須是早班、午班、晚班或不分班', [{ field: 'shift', message: '班別錯誤' }]);
  const color = preview && b.color === undefined ? '#005EB8' : b.color;
  if (typeof color !== 'string' || !COLOR.test(color)) throw fail('顏色必須是 #RRGGBB', [{ field: 'color', message: '顏色格式錯誤' }]);
  const leaderIds = idList(b.leaderIds, 'leaderIds');
  // 主任可以先不指定（管理員之後再補），所以不檢查 leaderIds 是否為空
  return {
    name, shift, color: color.toUpperCase(), zoneId: parseId(b.zoneId), leaderIds,
    areas: parseAreas(b.areas),
    expectedUpdatedAt: b.expectedUpdatedAt ?? null,
    confirmOverride: b.confirmOverride === true,
  };
};

export const parseZoneInput = (raw) => {
  const b = raw ?? {};
  const name = typeof b.name === 'string' ? b.name.trim() : '';
  if (!name) throw fail('請輸入大區名稱', [{ field: 'name', message: '必填' }]);
  if (name.length > NAME_MAX) throw fail(`大區名稱最多 ${NAME_MAX} 字`, [{ field: 'name', message: `最多 ${NAME_MAX} 字` }]);
  const leaderScope = b.leaderScope ?? 'ZONE';
  if (!['ZONE', 'GROUP'].includes(leaderScope)) throw fail('主任可編輯範圍必須是 ZONE 或 GROUP', [{ field: 'leaderScope', message: '錯誤' }]);
  return {
    name, leaderScope,
    managerIds: idList(b.managerIds, 'managerIds'),
    peerZoneIds: idList(b.peerZoneIds, 'peerZoneIds'),
    expectedUpdatedAt: b.expectedUpdatedAt ?? null,
  };
};

// 兩份涵蓋範圍的差異（key 為「縣市|行政區」）
export const diffAreaKeys = (before, after) => {
  const toSet = (a) => new Set(Object.entries(a).flatMap(([c, ds]) => ds.map((d) => areaKey(c, d))));
  const b = toSet(before);
  const a = toSet(after);
  return { added: [...a].filter((k) => !b.has(k)), removed: [...b].filter((k) => !a.has(k)) };
};

const splitKey = (k) => {
  const i = k.indexOf('|');
  return [k.slice(0, i), k.slice(i + 1)];
};

// ===== 讀取 =====

export const getRegionScope = async (q = query) => {
  const [zones, managers, peers, groups, areas, leaders, people, counts, unassigned] = await Promise.all([
    q('SELECT id, name, sort_order, leader_scope, updated_at FROM zones WHERE is_active ORDER BY sort_order, id'),
    q('SELECT zone_id, user_id FROM zone_managers ORDER BY user_id'),
    q('SELECT zone_id, peer_zone_id FROM zone_peers ORDER BY peer_zone_id'),
    q('SELECT id, name, color, zone_id, shift, updated_at FROM regions WHERE is_active ORDER BY id'),
    q('SELECT ra.region_id, ra.city, ra.district FROM region_areas ra JOIN regions r ON r.id = ra.region_id AND r.is_active ORDER BY ra.region_id, ra.city, ra.district'),
    q('SELECT region_id, user_id FROM region_leaders ORDER BY user_id'),
    q(`SELECT u.id, u.name, p.code AS position FROM users u JOIN positions p ON p.id = u.position_id
       WHERE u.is_active AND p.code IN ('LEADER','MANAGER') ORDER BY u.name, u.id`),
    q('SELECT city, district, count(*)::int AS n FROM customers WHERE is_active AND city IS NOT NULL AND district IS NOT NULL GROUP BY city, district'),
    // 有客戶、但行政區沒被任何啟用中群組涵蓋：列出客戶（集團 - 分店），讓管理員知道要補哪裡
    q(`SELECT cu.id, cg.name AS group_name, cu.name AS branch_name, cu.city, cu.district
       FROM customers cu JOIN customer_groups cg ON cg.id = cu.group_id
       WHERE cu.is_active AND cu.city IS NOT NULL AND cu.district IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM region_areas ra JOIN regions r ON r.id = ra.region_id AND r.is_active
                         WHERE ra.city = cu.city AND ra.district = cu.district)
       ORDER BY cu.city, cu.district, cg.name, cu.name`),
  ]);
  const by = (rows, key, val) => {
    const m = new Map();
    for (const r of rows) m.set(String(r[key]), [...(m.get(String(r[key])) ?? []), String(r[val])]);
    return m;
  };
  const mgr = by(managers.rows, 'zone_id', 'user_id');
  const peer = by(peers.rows, 'zone_id', 'peer_zone_id');
  const ldr = by(leaders.rows, 'region_id', 'user_id');
  const areaMap = new Map();
  for (const a of areas.rows) {
    const g = areaMap.get(String(a.region_id)) ?? {};
    g[a.city] = [...(g[a.city] ?? []), a.district];
    areaMap.set(String(a.region_id), g);
  }
  return {
    zones: zones.rows.map((z) => ({
      id: String(z.id), name: z.name, sortOrder: z.sort_order, leaderScope: z.leader_scope,
      managerIds: mgr.get(String(z.id)) ?? [], peerZoneIds: peer.get(String(z.id)) ?? [], updatedAt: iso(z.updated_at),
    })),
    groups: groups.rows.map((g) => ({
      id: String(g.id), name: g.name, zoneId: String(g.zone_id), shift: g.shift, color: g.color,
      leaderIds: ldr.get(String(g.id)) ?? [], areas: areaMap.get(String(g.id)) ?? {}, updatedAt: iso(g.updated_at),
    })),
    people: people.rows.map((p) => ({ id: String(p.id), name: p.name, role: p.position })),
    customerCounts: Object.fromEntries(counts.rows.map((c) => [areaKey(c.city, c.district), c.n])),
    unassignedCustomers: unassigned.rows.map((c) => ({
      id: String(c.id), groupName: c.group_name, branchName: c.branch_name, city: c.city, district: c.district,
    })),
  };
};

// ===== 寫入共用 =====

const lockWrites = (q) => q('SELECT pg_advisory_xact_lock($1)', [LOCK_KEY]);

const actorId = async (q, user) => {
  if (!user?.no) return null;
  const r = await q('SELECT id FROM users WHERE employee_no = $1', [user.no]);
  return r.rows[0]?.id ?? null;
};

const logChange = (q, batch, by, e) =>
  q(`INSERT INTO region_change_log (batch_id, actor_id, action, region_id, region_name, zone_id, city, district, from_value, to_value)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10::jsonb)`,
  [batch, by, e.action, e.regionId ?? null, e.regionName ?? null, e.zoneId ?? null, e.city ?? null, e.district ?? null,
    e.from === undefined ? null : JSON.stringify(e.from), e.to === undefined ? null : JSON.stringify(e.to)]);

// 版本檢查：expected 沒給＝呼叫端放棄檢查（只有新增或內部使用）；給了就要和資料庫的 updated_at 一致
const checkVersion = (expected, actual, what) => {
  if (expected === null || expected === undefined) {
    throw fail('缺少 expectedUpdatedAt（請帶上次讀到的 updatedAt）', [{ field: 'expectedUpdatedAt', message: '必填' }]);
  }
  const e = new Date(expected).getTime();
  if (!Number.isFinite(e)) throw fail('expectedUpdatedAt 格式錯誤', [{ field: 'expectedUpdatedAt', message: '格式錯誤' }]);
  if (e !== new Date(actual).getTime()) {
    throw new AppError(409, ERROR_CODES.CONFLICT, `${what}已被其他人更新，請重新整理後再修改`);
  }
};

const requireLeaders = async (q, leaderIds) => {
  const r = await q(`SELECT u.id FROM users u JOIN positions p ON p.id = u.position_id
    WHERE u.is_active AND p.code = 'LEADER' AND u.id = ANY($1::bigint[])`, [leaderIds]);
  if (r.rows.length !== leaderIds.length) throw fail('主任必須是啟用中的主任職位員工', [{ field: 'leaderIds', message: '找不到此主任' }]);
};
const requireManagers = async (q, managerIds) => {
  if (managerIds.length === 0) return;
  const r = await q(`SELECT u.id FROM users u JOIN positions p ON p.id = u.position_id
    WHERE u.is_active AND p.code = 'MANAGER' AND u.id = ANY($1::bigint[])`, [managerIds]);
  if (r.rows.length !== managerIds.length) throw fail('副理必須是啟用中的副理職位員工', [{ field: 'managerIds', message: '找不到此副理' }]);
};

const areasOfGroup = async (q, regionId) => {
  const r = await q('SELECT city, district FROM region_areas WHERE region_id = $1::bigint ORDER BY city, district', [regionId]);
  const out = {};
  for (const x of r.rows) out[x.city] = [...(out[x.city] ?? []), x.district];
  return out;
};

// 新的涵蓋範圍裡，有哪些行政區現在屬於「別的大區」的群組（要覆蓋才能放進來）
const foreignOwners = async (q, selfId, zoneId, areas) => {
  const keys = Object.entries(areas).flatMap(([c, ds]) => ds.map((d) => [c, d]));
  if (keys.length === 0) return [];
  const r = await q(`SELECT ra.region_id, g.name AS region_name, ra.city, ra.district, ra.zone_id
    FROM region_areas ra JOIN regions g ON g.id = ra.region_id
    JOIN unnest($1::text[], $2::text[]) AS want(city, district) ON want.city = ra.city AND want.district = ra.district
    WHERE g.is_active AND ra.zone_id <> $3::bigint AND ra.region_id <> COALESCE($4::bigint, 0)`,
  [keys.map((k) => k[0]), keys.map((k) => k[1]), zoneId, selfId]);
  return r.rows;
};

// 換大區時：新的涵蓋範圍不能和「原大區的其他群組」共用行政區（同一個行政區只能屬於一個大區）
const clashWithOldZone = async (q, selfId, oldZoneId, areas) => {
  const keys = Object.entries(areas).flatMap(([c, ds]) => ds.map((d) => [c, d]));
  if (keys.length === 0) return 0;
  const r = await q(`SELECT count(*)::int AS n FROM region_areas ra
    JOIN unnest($1::text[], $2::text[]) AS want(city, district) ON want.city = ra.city AND want.district = ra.district
    JOIN regions g ON g.id = ra.region_id AND g.is_active
    WHERE ra.zone_id = $3::bigint AND ra.region_id <> $4::bigint`,
  [keys.map((k) => k[0]), keys.map((k) => k[1]), oldZoneId, selfId]);
  return r.rows[0].n;
};

// ===== 群組 =====

// 新增或更新群組。groupId 為 null 代表新增。
export const saveGroup = async (user, groupId, raw) => {
  const input = parseGroupInput(raw);
  const id = groupId === null ? null : parseId(groupId);
  const savedId = await withTransaction(async (q) => {
    await lockWrites(q);
    const by = await actorId(q, user);
    const batch = randomUUID();

    const zone = await q('SELECT id, name FROM zones WHERE id = $1::bigint AND is_active', [input.zoneId]);
    if (zone.rows.length === 0) throw fail('找不到此大區', [{ field: 'zoneId', message: '找不到此大區' }]);
    const dup = await q('SELECT 1 FROM regions WHERE is_active AND name = $1 AND id <> COALESCE($2::bigint, 0)', [input.name, id]);
    if (dup.rows.length > 0) throw fail('已有相同名稱的群組', [{ field: 'name', message: '名稱重複' }]);
    await requireLeaders(q, input.leaderIds);

    let before = null;
    if (id !== null) {
      const found = await q('SELECT id, name, color, zone_id, shift, updated_at FROM regions WHERE id = $1::bigint AND is_active FOR UPDATE', [id]);
      if (found.rows.length === 0) throw notFound('群組');
      before = found.rows[0];
      checkVersion(input.expectedUpdatedAt, before.updated_at, '這個群組');
      if (String(before.zone_id) !== input.zoneId && (await clashWithOldZone(q, id, before.zone_id, input.areas)) > 0) {
        throw fail('部分行政區仍被原大區的其他群組使用，請先移除這些行政區再換大區');
      }
    }

    // 行政區若屬於其他大區的群組：要使用者確認覆蓋，才會從原群組移除
    const foreign = await foreignOwners(q, id, input.zoneId, input.areas);
    if (foreign.length > 0 && !input.confirmOverride) {
      throw new AppError(409, ERROR_CODES.CONFIRM_REQUIRED, `有 ${foreign.length} 個行政區目前屬於其他大區的群組，確認後才會移入`,
        foreign.map((f) => ({ field: 'areas', city: f.city, district: f.district, fromGroup: f.region_name })));
    }

    const oldAreas = id === null ? {} : await areasOfGroup(q, id);
    const oldLeaders = id === null ? [] : (await q('SELECT user_id FROM region_leaders WHERE region_id = $1::bigint ORDER BY user_id', [id])).rows.map((r) => String(r.user_id));

    let regionId = id;
    if (id === null) {
      const ins = await q('INSERT INTO regions (name, color, zone_id, shift) VALUES ($1, $2, $3::bigint, $4) RETURNING id', [input.name, input.color, input.zoneId, input.shift]);
      regionId = ins.rows[0].id;
    } else {
      // 先清掉自己的行政區（trigger 會同步 area_zones），再更新大區，最後重新寫入
      await q('DELETE FROM region_areas WHERE region_id = $1::bigint', [id]);
      await q('UPDATE regions SET name = $2, color = $3, zone_id = $4::bigint, shift = $5, updated_at = now() WHERE id = $1::bigint', [id, input.name, input.color, input.zoneId, input.shift]);
    }

    // 覆蓋：從其他大區的群組移除，記錄搬移來源
    const stolen = new Map();
    for (const f of foreign) {
      await q('DELETE FROM region_areas WHERE region_id = $1::bigint AND city = $2 AND district = $3', [f.region_id, f.city, f.district]);
      await q('UPDATE regions SET updated_at = now() WHERE id = $1::bigint', [f.region_id]);
      stolen.set(areaKey(f.city, f.district), f);
    }

    const rows = Object.entries(input.areas).flatMap(([c, ds]) => ds.map((d) => [c, d]));
    if (rows.length > 0) {
      await q(`INSERT INTO region_areas (region_id, city, district)
        SELECT $1::bigint, c, d FROM unnest($2::text[], $3::text[]) AS t(c, d)`, [regionId, rows.map((r) => r[0]), rows.map((r) => r[1])]);
    }
    await q('DELETE FROM region_leaders WHERE region_id = $1::bigint', [regionId]);
    await q('INSERT INTO region_leaders (region_id, user_id) SELECT $1::bigint, unnest($2::bigint[])', [regionId, input.leaderIds]);
    // 員工資料的「組別」跟著同步：新增的主任加入此組，拿掉的主任離開此組
    const addedLeaders = input.leaderIds.filter((x) => !oldLeaders.includes(x));
    const goneLeaders = oldLeaders.filter((x) => !input.leaderIds.includes(x));
    if (addedLeaders.length) {
      await q('INSERT INTO user_regions (user_id, region_id) SELECT x, $1::bigint FROM unnest($2::bigint[]) AS x ON CONFLICT DO NOTHING', [regionId, addedLeaders]);
      await q('UPDATE users SET region_id = $1::bigint WHERE id = ANY($2::bigint[]) AND region_id IS NULL', [regionId, addedLeaders]);
    }
    if (goneLeaders.length) {
      await q('DELETE FROM user_regions WHERE region_id = $1::bigint AND user_id = ANY($2::bigint[])', [regionId, goneLeaders]);
      await q(`UPDATE users u SET region_id = (SELECT min(ur.region_id) FROM user_regions ur WHERE ur.user_id = u.id)
        WHERE u.id = ANY($2::bigint[]) AND u.region_id = $1::bigint`, [regionId, goneLeaders]);
    }

    // 變更紀錄
    const meta = { regionId, regionName: input.name, zoneId: input.zoneId };
    await logChange(q, batch, by, {
      ...meta, action: id === null ? 'GROUP_CREATE' : 'GROUP_UPDATE',
      from: before && { name: before.name, color: before.color, zoneId: String(before.zone_id), shift: before.shift, leaderIds: oldLeaders },
      to: { name: input.name, color: input.color, zoneId: input.zoneId, shift: input.shift, leaderIds: input.leaderIds },
    });
    const diff = diffAreaKeys(oldAreas, input.areas);
    for (const k of diff.added) {
      const [city, district] = splitKey(k);
      const f = stolen.get(k);
      await logChange(q, batch, by, f
        ? { ...meta, action: 'AREA_MOVE', city, district, from: { regionId: String(f.region_id), regionName: f.region_name, zoneId: String(f.zone_id) }, to: { regionId: String(regionId), regionName: input.name, zoneId: input.zoneId } }
        : { ...meta, action: 'AREA_ADD', city, district });
    }
    for (const k of diff.removed) {
      const [city, district] = splitKey(k);
      await logChange(q, batch, by, { ...meta, action: 'AREA_REMOVE', city, district });
    }
    return regionId;
  });
  const data = await getRegionScope();
  return data.groups.find((g) => g.id === String(savedId));
};

// 刪除群組＝停用：群組與員工、歷史任務的關聯都保留；涵蓋的行政區改成「尚未分配」；主任關聯移除。
export const deleteGroup = async (user, groupId, expectedUpdatedAt) => {
  const id = parseId(groupId);
  await withTransaction(async (q) => {
    await lockWrites(q);
    const by = await actorId(q, user);
    const found = await q('SELECT id, name, color, zone_id, shift, updated_at FROM regions WHERE id = $1::bigint AND is_active FOR UPDATE', [id]);
    if (found.rows.length === 0) throw notFound('群組');
    const g = found.rows[0];
    checkVersion(expectedUpdatedAt, g.updated_at, '這個群組');
    const areas = await areasOfGroup(q, id);
    const leaders = (await q('SELECT user_id FROM region_leaders WHERE region_id = $1::bigint ORDER BY user_id', [id])).rows.map((r) => String(r.user_id));
    await q('DELETE FROM region_areas WHERE region_id = $1::bigint', [id]);
    await q('DELETE FROM region_leaders WHERE region_id = $1::bigint', [id]);
    await q('UPDATE regions SET is_active = FALSE, updated_at = now() WHERE id = $1::bigint', [id]);
    // from_value 保留完整內容，之後要還原時可以照著重建
    await logChange(q, randomUUID(), by, {
      action: 'GROUP_DELETE', regionId: id, regionName: g.name, zoneId: g.zone_id,
      from: { name: g.name, color: g.color, zoneId: String(g.zone_id), shift: g.shift, leaderIds: leaders, areas },
    });
  });
  return null;
};

// ===== 影響預覽（儲存前顯示「這樣改會影響多少客戶、員工、任務」）=====

export const previewGroup = async (user, groupId, raw) => {
  const input = parseGroupInput(raw, { preview: true });
  const id = groupId === null ? null : parseId(groupId);
  return withTransaction(async (q) => {
    const oldAreas = id === null ? {} : await areasOfGroup(q, id);
    const diff = diffAreaKeys(oldAreas, input.areas);
    const foreign = await foreignOwners(q, id, input.zoneId, input.areas);
    const pair = (keys) => {
      const parts = keys.map(splitKey);
      return [parts.map((p) => p[0]), parts.map((p) => p[1])];
    };
    const countCustomers = async (keys) => {
      if (keys.length === 0) return 0;
      const [c, d] = pair(keys);
      const r = await q(`SELECT count(*)::int AS n FROM customers cu WHERE cu.is_active AND (cu.city, cu.district) IN (SELECT * FROM unnest($1::text[], $2::text[]))`, [c, d]);
      return r.rows[0].n;
    };
    const losing = [...new Set([...diff.removed, ...foreign.map((f) => areaKey(f.city, f.district))])];
    let openTasks = 0;
    if (losing.length > 0) {
      const [c, d] = pair(losing);
      const r = await q(`SELECT count(*)::int AS n FROM tasks t JOIN customers cu ON cu.id = t.customer_id
        WHERE cu.is_active AND (cu.city, cu.district) IN (SELECT * FROM unnest($1::text[], $2::text[]))
        AND t.status <> 'CANCELLED' AND (t.task_date IS NULL OR t.task_date >= current_date)`, [c, d]);
      openTasks = r.rows[0].n;
    }
    let employees = 0;
    if (id !== null) {
      const cur = await q('SELECT zone_id FROM regions WHERE id = $1::bigint AND is_active', [id]);
      if (cur.rows[0] && String(cur.rows[0].zone_id) !== input.zoneId) {
        employees = (await q('SELECT count(*)::int AS n FROM user_regions WHERE region_id = $1::bigint', [id])).rows[0].n;
      }
    }
    return {
      areasAdded: diff.added.length,
      areasRemoved: diff.removed.length,
      overrides: foreign.map((f) => ({ city: f.city, district: f.district, fromGroup: f.region_name })),
      customers: {
        gained: await countCustomers(diff.added),
        lost: await countCustomers(diff.removed),
        movedFromOtherZones: await countCustomers(foreign.map((f) => areaKey(f.city, f.district))),
      },
      employeesChangingZone: employees,
      openTasksOfLostCustomers: openTasks,
    };
  });
};

// ===== 大區 =====

const replacePeers = async (q, zoneId, peerIds) => {
  await q('DELETE FROM zone_peers WHERE zone_id = $1::bigint OR peer_zone_id = $1::bigint', [zoneId]);
  if (peerIds.length > 0) {
    await q(`INSERT INTO zone_peers (zone_id, peer_zone_id)
      SELECT $1::bigint, unnest($2::bigint[]) UNION ALL SELECT unnest($2::bigint[]), $1::bigint`, [zoneId, peerIds]);
  }
};

export const saveZone = async (user, zoneId, raw) => {
  const input = parseZoneInput(raw);
  const id = zoneId === null ? null : parseId(zoneId);
  const savedId = await withTransaction(async (q) => {
    await lockWrites(q);
    const by = await actorId(q, user);
    const dup = await q('SELECT 1 FROM zones WHERE is_active AND name = $1 AND id <> COALESCE($2::bigint, 0)', [input.name, id]);
    if (dup.rows.length > 0) throw fail('已有相同名稱的大區', [{ field: 'name', message: '名稱重複' }]);
    await requireManagers(q, input.managerIds);
    if (input.peerZoneIds.includes(String(id))) throw fail('不能和自己互看', [{ field: 'peerZoneIds', message: '不能選自己' }]);
    if (input.peerZoneIds.length > 0) {
      const ok = await q('SELECT id FROM zones WHERE is_active AND id = ANY($1::bigint[])', [input.peerZoneIds]);
      if (ok.rows.length !== input.peerZoneIds.length) throw fail('找不到互看的大區', [{ field: 'peerZoneIds', message: '找不到此大區' }]);
    }
    let zid = id;
    let before = null;
    if (id === null) {
      const next = await q('SELECT COALESCE(max(sort_order), 0) + 1 AS n FROM zones');
      zid = (await q('INSERT INTO zones (name, sort_order, leader_scope) VALUES ($1, $2, $3) RETURNING id', [input.name, next.rows[0].n, input.leaderScope])).rows[0].id;
    } else {
      const found = await q('SELECT id, name, leader_scope, updated_at FROM zones WHERE id = $1::bigint AND is_active FOR UPDATE', [id]);
      if (found.rows.length === 0) throw notFound('大區');
      before = found.rows[0];
      checkVersion(input.expectedUpdatedAt, before.updated_at, '這個大區');
      await q('UPDATE zones SET name = $2, leader_scope = $3, updated_at = now() WHERE id = $1::bigint', [id, input.name, input.leaderScope]);
    }
    await q('DELETE FROM zone_managers WHERE zone_id = $1::bigint', [zid]);
    if (input.managerIds.length > 0) await q('INSERT INTO zone_managers (zone_id, user_id) SELECT $1::bigint, unnest($2::bigint[])', [zid, input.managerIds]);
    await replacePeers(q, zid, input.peerZoneIds);
    await logChange(q, randomUUID(), by, {
      action: id === null ? 'ZONE_CREATE' : 'ZONE_UPDATE', zoneId: zid,
      from: before && { name: before.name, leaderScope: before.leader_scope },
      to: { name: input.name, leaderScope: input.leaderScope, managerIds: input.managerIds, peerZoneIds: input.peerZoneIds },
    });
    return zid;
  });
  const data = await getRegionScope();
  return data.zones.find((z) => z.id === String(savedId));
};

// 直接在表格內改副理（不用開編輯視窗）
export const setZoneManagers = async (user, zoneId, rawManagerIds, expectedUpdatedAt) => {
  const id = parseId(zoneId);
  const managerIds = idList(rawManagerIds, 'managerIds');
  await withTransaction(async (q) => {
    await lockWrites(q);
    const by = await actorId(q, user);
    await requireManagers(q, managerIds);
    const found = await q('SELECT id, name, updated_at FROM zones WHERE id = $1::bigint AND is_active FOR UPDATE', [id]);
    if (found.rows.length === 0) throw notFound('大區');
    checkVersion(expectedUpdatedAt, found.rows[0].updated_at, '這個大區');
    const old = (await q('SELECT user_id FROM zone_managers WHERE zone_id = $1::bigint ORDER BY user_id', [id])).rows.map((r) => String(r.user_id));
    await q('DELETE FROM zone_managers WHERE zone_id = $1::bigint', [id]);
    if (managerIds.length > 0) await q('INSERT INTO zone_managers (zone_id, user_id) SELECT $1::bigint, unnest($2::bigint[])', [id, managerIds]);
    await q('UPDATE zones SET updated_at = now() WHERE id = $1::bigint', [id]);
    await logChange(q, randomUUID(), by, { action: 'ZONE_UPDATE', zoneId: id, from: { managerIds: old }, to: { managerIds } });
  });
  const data = await getRegionScope();
  return data.zones.find((z) => z.id === id);
};

export const deleteZone = async (user, zoneId, expectedUpdatedAt) => {
  const id = parseId(zoneId);
  await withTransaction(async (q) => {
    await lockWrites(q);
    const by = await actorId(q, user);
    const found = await q('SELECT id, name, updated_at FROM zones WHERE id = $1::bigint AND is_active FOR UPDATE', [id]);
    if (found.rows.length === 0) throw notFound('大區');
    checkVersion(expectedUpdatedAt, found.rows[0].updated_at, '這個大區');
    const n = await q('SELECT count(*)::int AS n FROM regions WHERE zone_id = $1::bigint AND is_active', [id]);
    if (n.rows[0].n > 0) throw fail('大區底下還有群組，請先移走或刪除群組');
    await q('DELETE FROM zone_managers WHERE zone_id = $1::bigint', [id]);
    await q('DELETE FROM zone_peers WHERE zone_id = $1::bigint OR peer_zone_id = $1::bigint', [id]);
    await q('UPDATE zones SET is_active = FALSE, updated_at = now() WHERE id = $1::bigint', [id]);
    await logChange(q, randomUUID(), by, { action: 'ZONE_DELETE', zoneId: id, from: { name: found.rows[0].name } });
  });
  return null;
};
