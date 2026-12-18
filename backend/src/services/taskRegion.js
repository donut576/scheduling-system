import { query } from '../db.js';

// 任務的轄區（群組）：
//   1. 任務表單選了轄區（tasks.region_id）→ 就用它
//   2. 沒有選過（舊任務、拖曳換班別後）→ 由客戶地址找出涵蓋的群組，再依班別與施作同仁挑一個（pickRegion）
// 班表顏色、任務列表、寄信歸屬都用這裡的規則。

const NAME_SUFFIX = { 早: '早班', 午: '午班', 晚: '晚班' };

// 群組的班別：以群組設定為準；「不分班」或沒帶設定時看名稱結尾（北早、北午、北一晚）；都看不出來回傳 null
export const shiftOfRegion = (r) => (r.shift && r.shift !== '不分班' ? r.shift : NAME_SUFFIX[r.name?.slice(-1)] ?? null);

// 選了轄區後，任務要記的班別：跟著轄區；不分班的轄區依開始時間（06:00–17:59 早班，其餘晚班；彈性任務算早班）
export const shiftForTask = (region, startTime) => {
  const own = shiftOfRegion(region);
  if (own) return own;
  if (!startTime) return '早班';
  return startTime >= '06:00' && startTime < '18:00' ? '早班' : '晚班';
};

// 同一個行政區可能同時屬於多個群組（例：士林同時是北早、北一晚），挑選順序是：
//   1. 群組班別與「任務班別」相符——任務本身的班別優先，所以早班同仁去支援晚班任務，任務仍屬於晚班群組
//   2. 同班別還有多個群組時（例：北一晚、北二晚），有施作同仁所屬的群組優先
//   3. id 最小的
// 不同班別因此落在不同群組（不同 region_id），寄信時不會合併成同一封。
export const pickRegion = (candidates, { assigneeRegionIds = [], shift = null } = {}) => {
  if (candidates.length === 0) return null;
  const score = (c) => (shift && shiftOfRegion(c) === shift ? 0 : 2) + (assigneeRegionIds.includes(c.id) ? 0 : 1);
  return [...candidates].sort((a, b) => score(a) - score(b) || Number(a.id) - Number(b.id))[0].id;
};

// 這位客戶的任務可以選哪個轄區：分店歸屬的轄區所在大區，加上可互看的大區。
// 分店還沒有歸屬任何轄區時不限制（否則永遠選不到）。不符合或已停用回傳 null。
export const selectableRegion = async (q, regionId, customerId) => {
  const r = await q(`WITH own AS (
      SELECT DISTINCT rg.zone_id FROM customers c
      JOIN region_areas ra ON ra.city = c.city AND (ra.district IS NULL OR ra.district = c.district)
      JOIN regions rg ON rg.id = ra.region_id AND rg.is_active
      WHERE c.id = $2::bigint)
    SELECT r.id::text AS id, r.name, r.shift FROM regions r
    WHERE r.id = $1::bigint AND r.is_active AND (
      NOT EXISTS (SELECT 1 FROM own)
      OR r.zone_id IN (SELECT zone_id FROM own)
      OR r.zone_id IN (SELECT zp.peer_zone_id FROM zone_peers zp JOIN own ON own.zone_id = zp.zone_id))`, [regionId, customerId]);
  return r.rows[0] ?? null;
};

// 一批任務（BASE_SELECT 的資料列）各自的轄區。回傳 Map<任務 id 字串, { id, name, color, matchesShift }>。
// matchesShift：選定的一定是 true；推算出來但班別對不上（例：早班任務、客戶只屬於晚班群組）是 false
export const loadTaskRegions = async (rows, assigneesOf) => {
  const out = new Map();
  if (rows.length === 0) return out;
  const customerIds = [...new Set(rows.map((r) => r.customer_id))];
  const storedIds = [...new Set(rows.map((r) => r.region_id).filter(Boolean))];
  const [cands, stored] = await Promise.all([
    query(`SELECT DISTINCT c.id::text AS cid, rg.id::text AS id, rg.name, rg.color, rg.shift FROM customers c
      JOIN region_areas ra ON ra.city = c.city AND (ra.district IS NULL OR ra.district = c.district)
      JOIN regions rg ON rg.id = ra.region_id WHERE c.id = ANY($1::bigint[])`, [customerIds]),
    storedIds.length
      ? query('SELECT id::text AS id, name, color FROM regions WHERE id = ANY($1::bigint[])', [storedIds])
      : { rows: [] },
  ]);
  const byId = new Map(stored.rows.map((r) => [r.id, r]));
  const byCustomer = new Map();
  for (const row of cands.rows) byCustomer.set(row.cid, [...(byCustomer.get(row.cid) || []), row]);
  for (const t of rows) {
    const chosen = t.region_id ? byId.get(String(t.region_id)) : null;
    if (chosen) {
      out.set(String(t.id), { ...chosen, color: chosen.color || undefined, matchesShift: true });
      continue;
    }
    const list = byCustomer.get(String(t.customer_id)) || [];
    const pickedId = pickRegion(list, {
      assigneeRegionIds: (assigneesOf.get(t.id) || []).map((a) => a.groupId).filter(Boolean),
      shift: t.shift || null,
    });
    const p = list.find((c) => c.id === pickedId);
    if (p) out.set(String(t.id), { id: p.id, name: p.name, color: p.color || undefined, matchesShift: Boolean(t.shift) && shiftOfRegion(p) === t.shift });
  }
  return out;
};
