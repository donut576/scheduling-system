import { withTransaction } from '../db.js';
import { validate, parseId } from '../utils/validate.js';
import { AppError, ERROR_CODES } from '../utils/response.js';
import { getDataScope } from './scope.js';
import { getEmployee } from './employees.js';
import { LEAVE_TYPES, normalizeLeavePeriods, periodsFromDates } from './leaves.js';

const fail = (msg, details = null) => new AppError(422, ERROR_CODES.VALIDATION_ERROR, `資料驗證失敗：${msg}`, details);

const POSITIONS = ['STAFF', 'CONTRACT_STAFF', 'LEADER', 'MANAGER', 'ADMIN_STAFF', 'SYSADMIN', 'OTHER_STAFF'];
// 組別依職位：主任可選多個組別（負責的組別，和「轄區範圍」頁的主任是同一份資料）；
// 一般員工、約聘員工只有一個組別；副理管理的是「大區」（zoneIds），不屬於任何一組；行政、system admin、其他員工不屬於任何一組。
const MULTI_REGION_POSITIONS = ['LEADER'];
const NO_REGION_POSITIONS = ['MANAGER', 'ADMIN_STAFF', 'SYSADMIN', 'OTHER_STAFF'];
// 職位決定登入角色（權限）。只有管理員可以改職位，避免低權限者幫自己或別人升權。
const ROLE_OF_POSITION = { STAFF: 'EMPLOYEE', CONTRACT_STAFF: 'EMPLOYEE', LEADER: 'LEADER', MANAGER: 'MANAGER', ADMIN_STAFF: 'ADMIN', SYSADMIN: 'SYSADMIN', OTHER_STAFF: 'OTHER_STAFF' };
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// 前端 EmployeeFormData 的欄位；多餘的欄位（area、groupName 等）會被丟掉
export const EMPLOYEE_SCHEMA = {
  name: { type: 'string', max: 50 },
  phone: { type: 'string', max: 30 },
  email: { type: 'string', max: 100 },
  employeeNo: { type: 'string', max: 30 },
  position: { type: 'enum', values: POSITIONS },
  groupId: { type: 'string', max: 40 },
  groupIds: { type: 'array', max: 20, of: { type: 'string', max: 40 } },
  zoneIds: { type: 'array', max: 20, of: { type: 'string', max: 40 } },
  shift: { type: 'string', max: 20 },
  leaveType: { type: 'enum', values: LEAVE_TYPES },
  designatedLeaves: { type: 'array', max: 400, of: { type: 'date' } },
  licenses: { type: 'array', max: 20, of: { type: 'string', max: 30 } },
};

// 管理員、副理以外只能看到與修改自己轄區的員工；一般員工只能改自己的姓名與電話
// （信箱是登入帳號，只有行政可以改）
const SELF_FIELDS = ['name', 'phone'];

const LICENSE_ITEM_SCHEMA = {
  code: { type: 'string', required: true, max: 30 },
  effectiveOn: { type: 'date' },
  expiresOn: { type: 'date' },
};

// licenseDetails：[{ code, effectiveOn?, expiresOn? }]。日期留白（空字串、null）代表沒有限制。
// 回傳整理好的清單；格式不對會丟 422 並指出第幾筆。
export const parseLicenseDetails = (raw) => {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw) || raw.length > 20) throw fail('licenseDetails 必須是最多 20 筆的清單', [{ field: 'licenseDetails', message: '必須是清單' }]);
  const out = [];
  const seen = new Set();
  raw.forEach((item, i) => {
    const field = `licenseDetails[${i}]`;
    let d;
    try { d = validate(item, LICENSE_ITEM_SCHEMA); } catch (e) { throw fail(`${field} ${e.message.replace('資料驗證失敗：', '')}`, [{ field, message: e.message }]); }
    if (d.code === 'NONE') throw fail(`${field} 不可使用「無證照」，沒有證照請送空清單`, [{ field, message: '不可使用 NONE' }]);
    if (seen.has(d.code)) throw fail(`${field} 證照 ${d.code} 重複`, [{ field, message: '證照重複' }]);
    seen.add(d.code);
    if (d.effectiveOn && d.expiresOn && d.expiresOn < d.effectiveOn) {
      throw fail(`${field} 到期日不可早於生效日`, [{ field, message: '到期日不可早於生效日' }]);
    }
    out.push({ code: d.code, effectiveOn: d.effectiveOn ?? null, expiresOn: d.expiresOn ?? null });
  });
  return out;
};

export const validateBody = (raw, { partial }) => {
  const b = validate(raw, EMPLOYEE_SCHEMA);
  const details = parseLicenseDetails(raw?.licenseDetails);
  if (details) b.licenseDetails = details;
  // 指定排休：新格式 leaves 每段各有假別；沒帶 leaves 時沿用舊的 designatedLeaves + leaveType
  const leaves = normalizeLeavePeriods(raw?.leaves);
  if (leaves) b.leaves = leaves;
  for (const k of ['name', 'phone', 'email', 'employeeNo']) if (typeof b[k] === 'string') b[k] = b[k].trim();
  if (b.email) b.email = b.email.toLowerCase();
  // 員工編號、電話非必填：有送這個欄位但是空白時存成 NULL（清掉）。
  // 用 raw 判斷有沒有送，因為空字串在 validate 之後可能已經不在 b 裡；員工編號存 NULL 才不會撞到唯一限制
  for (const k of ['employeeNo', 'phone']) if ((raw && k in raw) || k in b) b[k] = b[k] || null;
  const errors = [];
  if (!partial) {
    for (const [k, label] of [['name', '姓名'], ['email', '信箱'], ['position', '職位']]) {
      if (!b[k]) errors.push({ field: k, message: `${label}必填` });
    }
  } else {
    // 更新時，有帶這些欄位就不可以是空的（信箱是登入帳號，不能被清空；員工編號、電話可以清空）
    for (const k of ['name', 'email']) {
      if (k in (raw || {}) && !b[k]) errors.push({ field: k, message: '不可為空' });
    }
  }
  if (b.email && !EMAIL.test(b.email)) errors.push({ field: 'email', message: '信箱格式錯誤' });
  if (b.licenses?.includes('NONE') && b.licenses.length > 1) {
    errors.push({ field: 'licenses', message: '「無證照」不可與其他證照並存' });
  }
  if (errors.length) throw fail(errors.map((e) => `${e.field} ${e.message}`).join('；'), errors);
  return b;
};

const duplicate = (field, message) => new AppError(422, ERROR_CODES.VALIDATION_ERROR, `資料驗證失敗：${message}`, [{ field, message }]);

// 信箱、員工編號不可重複。先查一次給清楚的訊息；兩人同時送出時由資料庫唯一限制擋下（見 mapDbError）
const ensureUnique = async (q, b, exceptId = null) => {
  if (b.email) {
    const r = await q('SELECT 1 FROM users WHERE lower(email) = $1 AND ($2::bigint IS NULL OR id <> $2::bigint)', [b.email, exceptId]);
    if (r.rows.length) throw duplicate('email', '此信箱已被其他員工使用');
  }
  if (b.employeeNo) {
    const r = await q('SELECT 1 FROM users WHERE employee_no = $1 AND ($2::bigint IS NULL OR id <> $2::bigint)', [b.employeeNo, exceptId]);
    if (r.rows.length) throw duplicate('employeeNo', '此員工編號已存在');
  }
};

const mapDbError = (err) => {
  if (err?.code === '23505') {
    if (String(err.constraint).includes('email')) return duplicate('email', '此信箱已被其他員工使用');
    if (String(err.constraint).includes('employee_no')) return duplicate('employeeNo', '此員工編號已存在');
  }
  return err;
};

const lookupId = async (q, table, col, value, field, label) => {
  const r = await q(`SELECT id FROM ${table} WHERE ${col} = $1`, [value]);
  if (r.rows.length === 0) throw fail(`${field} 找不到${label}`, [{ field, message: `找不到${label}` }]);
  return r.rows[0].id;
};

// 群組：前端目前可能送 '台北-早班' 這類假資料格式，只有純數字 id 才處理，其他一律忽略。
// groupIds（多個）優先，沒有才看 groupId（單一）。回傳 undefined（沒帶群組，不動）或群組 id 清單（第一個是主要群組）。
// 只有主任、副理可以選多個群組；position 是這次要寫入的職位（更新時沒改職位就是原本的職位）。
const resolveRegions = async (q, scope, b, position) => {
  const isId = (x) => /^[1-9]\d{0,17}$/.test(x);
  const raw = b.groupIds !== undefined ? b.groupIds : (b.groupId !== undefined ? [b.groupId] : undefined);
  if (raw === undefined) return undefined;
  if (NO_REGION_POSITIONS.includes(position)) return undefined; // 副理、行政、其他人員不屬於任何組別，送來的組別忽略
  const ids = [...new Set(raw.filter(isId))];
  if (ids.length === 0) return undefined;
  if (ids.length > 1 && !MULTI_REGION_POSITIONS.includes(position)) {
    throw fail('只有主任可以選擇多個群組', [{ field: 'groupIds', message: '此職位只能選一個群組' }]);
  }
  const r = await q('SELECT id, name FROM regions WHERE is_active AND id = ANY($1::bigint[])', [ids]);
  if (r.rows.length !== ids.length) throw fail('groupId 找不到此群組', [{ field: 'groupIds', message: '找不到此群組' }]);
  if (!scope.all && r.rows.some((x) => !scope.regionNames.includes(x.name))) {
    throw new AppError(403, ERROR_CODES.FORBIDDEN, '此群組不在你的轄區範圍內');
  }
  return ids;
};

// 寫入員工所屬群組：users.region_id 存第一個（主要群組），user_regions 存全部
const saveRegions = async (q, userId, regionIds) => {
  await q('UPDATE users SET region_id = $1::bigint WHERE id = $2::bigint', [regionIds[0], userId]);
  await q('DELETE FROM user_regions WHERE user_id = $1::bigint', [userId]);
  await q('INSERT INTO user_regions (user_id, region_id) SELECT $1::bigint, x FROM unnest($2::bigint[]) AS x', [userId, regionIds]);
};

// ===== 職位 → 組別／大區 =====
// 主任負責的組別（region_leaders）。拿掉某組最後一位主任時擋下來：每個組別至少要有一位主任。
const setLeaderGroups = async (q, userId, regionIds) => {
  const cur = (await q('SELECT region_id FROM region_leaders WHERE user_id = $1::bigint', [userId])).rows.map((r) => String(r.region_id));
  const next = regionIds.map(String);
  const removed = cur.filter((x) => !next.includes(x));
  const added = next.filter((x) => !cur.includes(x));
  for (const rid of removed) {
    const others = await q(`SELECT count(*)::int AS n FROM region_leaders rl JOIN users u ON u.id = rl.user_id AND u.is_active
      WHERE rl.region_id = $1::bigint AND rl.user_id <> $2::bigint`, [rid, userId]);
    if (others.rows[0].n === 0) {
      const g = await q('SELECT name FROM regions WHERE id = $1::bigint', [rid]);
      throw fail(`群組「${g.rows[0]?.name ?? rid}」只剩這位主任，請先到「轄區範圍」指定其他主任`, [{ field: 'groupIds', message: '群組至少要有一位主任' }]);
    }
  }
  if (removed.length) await q('DELETE FROM region_leaders WHERE user_id = $1::bigint AND region_id = ANY($2::bigint[])', [userId, removed]);
  if (added.length) await q('INSERT INTO region_leaders (region_id, user_id) SELECT x, $1::bigint FROM unnest($2::bigint[]) AS x ON CONFLICT DO NOTHING', [userId, added]);
  // 讓「轄區範圍」頁拿著舊版本時會收到衝突提示
  if (removed.length || added.length) await q('UPDATE regions SET updated_at = now() WHERE id = ANY($1::bigint[])', [[...removed, ...added]]);
};

// 副理管理的大區（zone_managers，和「轄區範圍」頁的副理是同一份資料）
const setManagerZones = async (q, userId, zoneIds) => {
  const ids = [...new Set(zoneIds.map(String))];
  if (ids.length) {
    const ok = await q('SELECT id FROM zones WHERE is_active AND id = ANY($1::bigint[])', [ids]);
    if (ok.rows.length !== ids.length) throw fail('找不到此大區', [{ field: 'zoneIds', message: '找不到此大區' }]);
  }
  const cur = (await q('SELECT zone_id FROM zone_managers WHERE user_id = $1::bigint', [userId])).rows.map((r) => String(r.zone_id));
  const touched = [...new Set([...cur, ...ids])].filter((x) => !(cur.includes(x) && ids.includes(x)));
  await q('DELETE FROM zone_managers WHERE user_id = $1::bigint', [userId]);
  if (ids.length) await q('INSERT INTO zone_managers (zone_id, user_id) SELECT x, $1::bigint FROM unnest($2::bigint[]) AS x', [userId, ids]);
  if (touched.length) await q('UPDATE zones SET updated_at = now() WHERE id = ANY($1::bigint[])', [touched]);
};

// 依職位整理這位員工的組別（users.region_id、user_regions）、負責組別、管理大區。
// regionIds：這次要寫入的組別（undefined＝沒帶，不動）；zoneIds：副理管理的大區（undefined＝不動）。
const applyPlacement = async (q, user, userId, position, regionIds, zoneIds) => {
  if (zoneIds !== undefined && position === 'MANAGER' && user.role !== 'ADMIN') {
    throw new AppError(403, ERROR_CODES.FORBIDDEN, '只有系統管理員可以設定副理負責的大區');
  }
  if (NO_REGION_POSITIONS.includes(position)) {
    await q('UPDATE users SET region_id = NULL WHERE id = $1::bigint', [userId]);
    await q('DELETE FROM user_regions WHERE user_id = $1::bigint', [userId]);
  } else if (regionIds) {
    await saveRegions(q, userId, regionIds);
  }
  if (position === 'LEADER') {
    const groups = regionIds ?? (await q('SELECT region_id FROM user_regions WHERE user_id = $1::bigint', [userId])).rows.map((r) => String(r.region_id));
    if (groups.length === 0) throw fail('主任請至少選擇一個組別', [{ field: 'groupIds', message: '主任至少要有一個組別' }]);
    await setLeaderGroups(q, userId, groups);
  } else {
    await setLeaderGroups(q, userId, []);
  }
  if (position === 'MANAGER') {
    if (zoneIds !== undefined) await setManagerZones(q, userId, zoneIds);
  } else {
    await setManagerZones(q, userId, []);
  }
};

// 只送證照代碼（沒有日期）時：已經持有的證照保留原本的生效日、到期日，只增減證照，不會把期限清掉
const replaceLicenses = async (q, userId, codes) => {
  const before = await q(`SELECT l.code, ul.effective_on::text AS eff, ul.expires_on::text AS exp
    FROM user_licenses ul JOIN licenses l ON l.id = ul.license_id WHERE ul.user_id = $1::bigint`, [userId]);
  const kept = new Map(before.rows.map((r) => [r.code, { eff: r.eff, exp: r.exp }]));
  await q('DELETE FROM user_licenses WHERE user_id = $1::bigint', [userId]);
  const real = [...new Set(codes.filter((c) => c !== 'NONE'))];
  if (real.length === 0) return;
  const found = await q('SELECT id, code FROM licenses WHERE code = ANY($1::text[])', [real]);
  if (found.rows.length !== real.length) {
    const known = new Set(found.rows.map((r) => r.code));
    throw fail(`licenses 不認識的證照：${real.filter((c) => !known.has(c)).join('、')}`, [{ field: 'licenses', message: '不認識的證照代碼' }]);
  }
  for (const l of found.rows) {
    const old = kept.get(l.code);
    await q('INSERT INTO user_licenses (user_id, license_id, effective_on, expires_on) VALUES ($1::bigint, $2, $3::date, $4::date)',
      [userId, l.id, old?.eff ?? null, old?.exp ?? null]);
  }
};

// 有帶 licenseDetails 時以它為準（含生效日、到期日）；沒帶才看 licenses（只有代碼，沒有日期）
const replaceLicenseDetails = async (q, userId, details) => {
  await q('DELETE FROM user_licenses WHERE user_id = $1::bigint', [userId]);
  if (details.length === 0) return;
  const codes = details.map((d) => d.code);
  const found = await q('SELECT id, code FROM licenses WHERE code = ANY($1::text[])', [codes]);
  const idOf = new Map(found.rows.map((r) => [r.code, r.id]));
  const unknown = codes.filter((c) => !idOf.has(c));
  if (unknown.length) throw fail(`licenseDetails 不認識的證照：${unknown.join('、')}`, [{ field: 'licenseDetails', message: '不認識的證照代碼' }]);
  for (const d of details) {
    await q('INSERT INTO user_licenses (user_id, license_id, effective_on, expires_on) VALUES ($1::bigint, $2, $3::date, $4::date)',
      [userId, idOf.get(d.code), d.effectiveOn, d.expiresOn]);
  }
};

const saveLicenses = (q, userId, b) => {
  if (b.licenseDetails) return replaceLicenseDetails(q, userId, b.licenseDetails);
  if (b.licenses) return replaceLicenses(q, userId, b.licenses);
  return undefined;
};

// 整批覆蓋：先刪光舊的，再寫入每一段（含各自的假別）
const replaceLeaves = async (q, userId, b) => {
  const periods = b.leaves ?? (b.designatedLeaves ? periodsFromDates(b.designatedLeaves, b.leaveType) : undefined);
  if (!periods) return;
  await q('DELETE FROM user_leaves WHERE user_id = $1::bigint', [userId]);
  for (const r of periods) {
    await q('INSERT INTO user_leaves (user_id, start_date, end_date, leave_type) VALUES ($1::bigint, $2::date, $3::date, $4)', [userId, r.start, r.end, r.leaveType]);
  }
};

// 寫入成功後用「看全部」的身分重新讀取，避免員工本人沒有轄區時讀不到自己
const reload = (id) => getEmployee({ role: 'ADMIN' }, id);

export const createEmployee = async (user, raw) => {
  const b = validateBody(raw, { partial: false });
  const scope = await getDataScope(user);
  try {
    const id = await withTransaction(async (q) => {
      await ensureUnique(q, b);
      const roleId = await lookupId(q, 'roles', 'code', ROLE_OF_POSITION[b.position], 'position', '角色');
      const positionId = await lookupId(q, 'positions', 'code', b.position, 'position', '職位');
      const regionIds = await resolveRegions(q, scope, b, b.position);
      const shiftId = b.shift ? await lookupId(q, 'shifts', 'name', b.shift, 'shift', '班別') : null;
      const r = await q(`INSERT INTO users (employee_no, name, phone, email, role_id, position_id, region_id, shift_id)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
       [b.employeeNo ?? null, b.name, b.phone ?? null, b.email, roleId, positionId, regionIds?.[0] ?? null, shiftId]);
      const userId = r.rows[0].id;
      await applyPlacement(q, user, userId, b.position, regionIds, b.zoneIds);
      await saveLicenses(q, userId, b);
      await replaceLeaves(q, userId, b);
      return userId;
    });
    return reload(id);
  } catch (err) {
    throw mapDbError(err);
  }
};

export const updateEmployee = async (user, rawId, raw) => {
  const targetId = parseId(rawId);
  let b = validateBody(raw, { partial: true });
  const scope = await getDataScope(user);
  try {
    const id = await withTransaction(async (q) => {
      const found = await q(`SELECT u.id, u.employee_no, u.email, p.code AS position, rg.name AS region_name
        FROM users u JOIN positions p ON p.id = u.position_id LEFT JOIN regions rg ON rg.id = u.region_id
        WHERE u.id = $1::bigint FOR UPDATE OF u`, [targetId]);
      if (found.rows.length === 0) throw new AppError(404, ERROR_CODES.EMPLOYEE_NOT_FOUND, '找不到此員工');
      const old = found.rows[0];

      // 副理、管理員之外的角色（一般員工；dev 登入叫 STAFF、資料庫叫 EMPLOYEE）一律只能改自己
      if (!['ADMIN', 'MANAGER', 'LEADER'].includes(user.role)) {
         if (!user.uid || String(user.uid) !== String(old.id)) throw new AppError(403, ERROR_CODES.FORBIDDEN, '只能修改自己的資料');
        b = Object.fromEntries(Object.entries(b).filter(([k]) => SELF_FIELDS.includes(k)));
      } else if (!scope.all && !scope.regionNames.includes(old.region_name)) {
        throw new AppError(404, ERROR_CODES.EMPLOYEE_NOT_FOUND, '找不到此員工');
      }
      if (user.role !== 'ADMIN') {
        if (b.position && b.position !== old.position) throw new AppError(403, ERROR_CODES.FORBIDDEN, '只有系統管理員可以修改職位');
        if ('employeeNo' in b && b.employeeNo !== old.employee_no) throw new AppError(403, ERROR_CODES.FORBIDDEN, '只有系統管理員可以修改員工編號');
        if (b.email && b.email !== String(old.email ?? '').toLowerCase()) throw new AppError(403, ERROR_CODES.FORBIDDEN, '信箱是登入帳號，只有行政可以修改');
      }
      await ensureUnique(q, b, targetId);

      const sets = []; const vals = [];
      const set = (col, v) => { vals.push(v); sets.push(`${col} = $${vals.length}`); };
      for (const [key, col] of [['name', 'name'], ['phone', 'phone'], ['email', 'email'], ['employeeNo', 'employee_no']]) {
        if (b[key] !== undefined) set(col, b[key]);
      }
      if (b.position && b.position !== old.position) {
        set('position_id', await lookupId(q, 'positions', 'code', b.position, 'position', '職位'));
        set('role_id', await lookupId(q, 'roles', 'code', ROLE_OF_POSITION[b.position], 'position', '角色'));
      }
      const regionIds = await resolveRegions(q, scope, b, b.position || old.position);
      if (b.shift) set('shift_id', await lookupId(q, 'shifts', 'name', b.shift, 'shift', '班別'));
      if (sets.length) {
        vals.push(targetId);
        await q(`UPDATE users SET ${sets.join(', ')}, updated_at = now() WHERE id = $${vals.length}::bigint`, vals);
      }
      const position = b.position || old.position;
      const touchesPlacement = regionIds !== undefined || b.zoneIds !== undefined || (b.position && b.position !== old.position);
      if (touchesPlacement) await applyPlacement(q, user, targetId, position, regionIds, b.zoneIds);
      if (regionIds === undefined && b.position && b.position !== old.position && !MULTI_REGION_POSITIONS.includes(b.position) && !NO_REGION_POSITIONS.includes(b.position)) {
        // 改成只能有一個群組的職位：多出來的群組收掉，只留主要群組
        await q('DELETE FROM user_regions WHERE user_id = $1::bigint AND region_id <> (SELECT region_id FROM users WHERE id = $1::bigint)', [targetId]);
      }
      await saveLicenses(q, targetId, b);
      await replaceLeaves(q, targetId, b);
      return targetId;
    });
    return reload(id);
  } catch (err) {
    throw mapDbError(err);
  }
};
