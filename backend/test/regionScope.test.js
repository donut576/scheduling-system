import test from 'node:test';
import assert from 'node:assert/strict';

// 轄區範圍管理。需要資料庫（已執行 schema.sql、seed.sql、dev-sample.sql）。
// 測試自己建立「測試大區」與「測試群組」，用宜蘭縣、花蓮縣的行政區（seed 沒有涵蓋），結束時清掉。
process.env.ENABLE_DEV_LOGIN = 'true';
const { pool, query } = await import('../src/db.js');
const rs = await import('../src/services/regionScope.js');
const { getScope, getDataScope } = await import('../src/services/scope.js');
test.after(async () => {
  // 只清掉這個測試建立的資料（名稱以「測試」開頭的大區與群組）及它們的變更紀錄
  await query(`DELETE FROM region_change_log WHERE region_name LIKE '測試%'
    OR zone_id IN (SELECT id FROM zones WHERE name LIKE '測試%')`);
  await query(`DELETE FROM region_areas WHERE region_id IN (SELECT id FROM regions WHERE name LIKE '測試%')`);
  await query(`DELETE FROM regions WHERE name LIKE '測試%'`);
  await query(`DELETE FROM zones WHERE name LIKE '測試%'`);
  await pool.end();
});

const admin = { role: 'ADMIN', no: 'ADMIN01' };
const code = async (p) => { try { await p; } catch (e) { return e; } assert.fail('應該失敗'); };
const leaders = (await query(`SELECT u.id FROM users u JOIN positions p ON p.id = u.position_id WHERE p.code = 'LEADER' AND u.is_active ORDER BY u.id LIMIT 2`)).rows.map((r) => String(r.id));
const manager = String((await query(`SELECT u.id FROM users u JOIN positions p ON p.id = u.position_id WHERE p.code = 'MANAGER' AND u.is_active ORDER BY u.id LIMIT 1`)).rows[0].id);

let zoneA; let zoneB; // 測試大區
const groupBody = (zoneId, over = {}) => ({ name: '測試群組', zoneId, shift: '早班', color: '#12ab34', leaderIds: [leaders[0]], areas: {}, ...over });

test('輸入整理：縣市、行政區要在全台清單內，重複的去掉並依官方順序排列', () => {
  assert.deepEqual(rs.parseAreas({ 宜蘭縣: ['羅東鎮', '宜蘭市', '宜蘭市'], 花蓮縣: [] }), { 宜蘭縣: ['宜蘭市', '羅東鎮'] });
  assert.throws(() => rs.parseAreas({ 火星市: ['A區'] }), /不認得的縣市/);
  assert.throws(() => rs.parseAreas({ 宜蘭縣: ['淡水區'] }), /沒有「淡水區」/);
  assert.throws(() => rs.parseAreas({ 宜蘭縣: 'x' }), /必須是陣列/);
});

test('輸入整理：群組名稱、班別、顏色、主任必填且格式正確；預覽模式放寬', () => {
  assert.throws(() => rs.parseGroupInput({ ...groupBody('1'), name: '  ' }), /請輸入群組名稱/);
  assert.throws(() => rs.parseGroupInput({ ...groupBody('1'), shift: '夜班' }), /班別/);
  assert.throws(() => rs.parseGroupInput({ ...groupBody('1'), color: 'red' }), /顏色/);
  assert.deepEqual(rs.parseGroupInput({ ...groupBody('1'), leaderIds: [] }).leaderIds, []); // 主任可以先不選
  const p = rs.parseGroupInput({ zoneId: '1', areas: {} }, { preview: true });
  assert.equal(p.leaderIds.length, 0);
  assert.equal(rs.parseGroupInput(groupBody('1')).color, '#12AB34');
});

test('輸入整理：diffAreaKeys 找出新增與移除', () => {
  assert.deepEqual(rs.diffAreaKeys({ 宜蘭縣: ['宜蘭市'] }, { 宜蘭縣: ['羅東鎮'] }), { added: ['宜蘭縣|羅東鎮'], removed: ['宜蘭縣|宜蘭市'] });
});

test('大區：新增、互看雙向、副理、名稱不可重複', async () => {
  zoneA = await rs.saveZone(admin, null, { name: '測試大區A', managerIds: [manager], peerZoneIds: [] });
  zoneB = await rs.saveZone(admin, null, { name: '測試大區B', peerZoneIds: [zoneA.id] });
  assert.deepEqual(zoneA.managerIds, [manager]);
  const data = await rs.getRegionScope();
  assert.deepEqual(data.zones.find((z) => z.id === zoneA.id).peerZoneIds, [zoneB.id]); // 雙向
  assert.equal((await code(rs.saveZone(admin, null, { name: '測試大區A' }))).status, 422);
  // 副理必須是副理職位
  assert.equal((await code(rs.saveZone(admin, null, { name: '測試大區X', managerIds: [leaders[0]] }))).status, 422);
});

test('版本檢查：用舊的 updatedAt 修改會被擋下（409）', async () => {
  const fresh = (await rs.getRegionScope()).zones.find((z) => z.id === zoneA.id);
  await rs.saveZone(admin, zoneA.id, { name: '測試大區A', managerIds: [manager], expectedUpdatedAt: fresh.updatedAt });
  const e = await code(rs.saveZone(admin, zoneA.id, { name: '測試大區A', expectedUpdatedAt: fresh.updatedAt }));
  assert.equal(e.status, 409);
  assert.equal(e.code, 40901);
  assert.equal((await code(rs.saveZone(admin, zoneA.id, { name: '測試大區A' }))).status, 422); // 沒帶版本
});

let g1; let g2;
test('群組：新增並寫入行政區；同大區的群組可共用行政區', async () => {
  g1 = await rs.saveGroup(admin, null, groupBody(zoneA.id, { name: '測試群組1', areas: { 宜蘭縣: ['宜蘭市', '羅東鎮'], 花蓮縣: ['花蓮市'] } }));
  assert.deepEqual(g1.areas, { 宜蘭縣: ['宜蘭市', '羅東鎮'], 花蓮縣: ['花蓮市'] });
  g2 = await rs.saveGroup(admin, null, groupBody(zoneA.id, { name: '測試群組2', areas: { 宜蘭縣: ['羅東鎮', '蘇澳鎮'] } }));
  assert.deepEqual(g2.areas, { 宜蘭縣: ['羅東鎮', '蘇澳鎮'] });
  const owners = await query(`SELECT count(*)::int AS n FROM region_areas WHERE city = '宜蘭縣' AND district = '羅東鎮'`);
  assert.equal(owners.rows[0].n, 2);
});

test('群組：名稱重複、副理當主任、找不到大區都會被擋下', async () => {
  assert.equal((await code(rs.saveGroup(admin, null, groupBody(zoneA.id, { name: '測試群組1' })))).status, 422);
  assert.equal((await code(rs.saveGroup(admin, null, groupBody(zoneA.id, { name: '測試群組9', leaderIds: [manager] })))).status, 422); // 副理不能當主任
  assert.equal((await code(rs.saveGroup(admin, null, groupBody('999999', { name: '測試群組9' })))).status, 422);
});

test('跨大區：行政區屬於其他大區時要確認；確認後從原群組移除並留下變更紀錄', async () => {
  const body = (extra) => groupBody(zoneB.id, { name: '測試群組B', areas: { 宜蘭縣: ['宜蘭市', '頭城鎮'] }, ...extra });
  const e = await code(rs.saveGroup(admin, null, body()));
  assert.equal(e.status, 409);
  assert.equal(e.code, 40902);
  assert.deepEqual(e.details.map((d) => `${d.city}${d.district}`), ['宜蘭縣宜蘭市']);
  assert.equal(e.details[0].fromGroup, '測試群組1');

  const b = await rs.saveGroup(admin, null, body({ confirmOverride: true }));
  assert.deepEqual(b.areas, { 宜蘭縣: ['宜蘭市', '頭城鎮'] });
  const g1now = (await rs.getRegionScope()).groups.find((g) => g.id === g1.id);
  assert.deepEqual(g1now.areas, { 宜蘭縣: ['羅東鎮'], 花蓮縣: ['花蓮市'] });
  g1 = g1now;
  const log = await query(`SELECT action, district FROM region_change_log WHERE region_name = '測試群組B' ORDER BY id`);
  assert.deepEqual(log.rows.map((r) => r.action), ['GROUP_CREATE', 'AREA_MOVE', 'AREA_ADD']);
  // 同一次儲存的紀錄共用 batch_id
  const batches = await query(`SELECT count(DISTINCT batch_id)::int AS n FROM region_change_log WHERE region_name = '測試群組B'`);
  assert.equal(batches.rows[0].n, 1);
});

test('資料庫層：同一個行政區不能同時屬於兩個大區', async () => {
  const gB = (await rs.getRegionScope()).groups.find((g) => g.name === '測試群組B');
  const e = await code(query(`INSERT INTO region_areas (region_id, city, district) VALUES ($1::bigint, '宜蘭縣', '羅東鎮')`, [gB.id]));
  assert.equal(e.code, '23503'); // 羅東鎮屬於大區 A
});

test('群組更新：版本檢查，改完後 updatedAt 會變', async () => {
  const cur = (await rs.getRegionScope()).groups.find((g) => g.id === g1.id);
  const saved = await rs.saveGroup(admin, g1.id, groupBody(zoneA.id, { name: '測試群組1', areas: cur.areas, color: '#ff0000', expectedUpdatedAt: cur.updatedAt }));
  assert.equal(saved.color, '#FF0000');
  assert.notEqual(saved.updatedAt, cur.updatedAt);
  const e = await code(rs.saveGroup(admin, g1.id, groupBody(zoneA.id, { name: '測試群組1', areas: cur.areas, expectedUpdatedAt: cur.updatedAt })));
  assert.equal(e.status, 409);
  g1 = saved;
});

test('換大區：和原大區其他群組共用行政區時不能換；移除共用的行政區後可以', async () => {
  const cur = (await rs.getRegionScope()).groups.find((g) => g.id === g2.id); // 群組2 有羅東鎮（和群組1共用）、蘇澳鎮
  const e = await code(rs.saveGroup(admin, g2.id, groupBody(zoneB.id, { name: '測試群組2', areas: cur.areas, expectedUpdatedAt: cur.updatedAt })));
  assert.equal(e.status, 422);
  assert.match(e.message, /原大區/);
  const moved = await rs.saveGroup(admin, g2.id, groupBody(zoneB.id, { name: '測試群組2', areas: { 宜蘭縣: ['蘇澳鎮'] }, expectedUpdatedAt: cur.updatedAt }));
  assert.equal(moved.zoneId, zoneB.id);
  g2 = moved;
});

test('影響預覽：統計新增、移除、覆蓋的行政區與客戶（不寫入）', async () => {
  const before = (await rs.getRegionScope()).groups.find((g) => g.id === g2.id);
  const p = await rs.previewGroup(admin, g2.id, groupBody(zoneB.id, { areas: { 宜蘭縣: ['礁溪鄉'], 花蓮縣: ['花蓮市'] } }));
  assert.equal(p.areasAdded, 2);
  assert.equal(p.areasRemoved, 1);
  assert.deepEqual(p.overrides, [{ city: '花蓮縣', district: '花蓮市', fromGroup: '測試群組1' }]);
  assert.deepEqual(Object.keys(p.customers), ['gained', 'lost', 'movedFromOtherZones']);
  const after = (await rs.getRegionScope()).groups.find((g) => g.id === g2.id);
  assert.deepEqual(after, before); // 沒有寫入
  // 預覽不要求主任與名稱
  await rs.previewGroup(admin, null, { zoneId: zoneB.id, areas: {} });
});

test('看與改的範圍：北區主任可看並代排班桃竹區，主檔只能改北區；副理依管理的大區', async () => {
  // 儀表板任務列「我自己」用 users.id（uid）判斷，見 middleware/auth.js
  const ldr = (await query(`SELECT id::text AS id FROM users WHERE employee_no = 'LDR01'`)).rows[0].id;
  const north = await getScope({ role: 'LEADER', uid: ldr });
  const northData = await getDataScope({ role: 'LEADER', uid: ldr });
  assert.ok(north.regionNames.includes('北早') && north.regionNames.includes('桃竹晚'));
  assert.ok(!north.regionNames.includes('中區早') && !north.regionNames.includes('嘉義'));
  assert.ok(northData.regionNames.includes('北早') && !northData.regionNames.includes('桃竹晚'));
  assert.deepEqual(await getScope(admin), { all: true });
  // 副理：dev-sample 讓副理管全部大區，所以看得到全部有效群組；測試大區的群組也在其中
   const mgr = await getScope({ role: 'MANAGER', uid: String(manager) });
  assert.ok(mgr.regionNames.includes('測試群組1'));
});

test('刪除群組＝停用：行政區變成未分配、群組從列表消失、名稱可以重新使用', async () => {
  const cur = (await rs.getRegionScope()).groups.find((g) => g.id === g2.id);
  const stale = await code(rs.deleteGroup(admin, g2.id, '2020-01-01T00:00:00.000Z'));
  assert.equal(stale.status, 409);
  await rs.deleteGroup(admin, g2.id, cur.updatedAt);
  const data = await rs.getRegionScope();
  assert.ok(!data.groups.some((g) => g.id === g2.id));
  const row = await query('SELECT is_active FROM regions WHERE id = $1::bigint', [g2.id]);
  assert.equal(row.rows[0].is_active, false); // 只是停用
  const owned = await query(`SELECT count(*)::int AS n FROM region_areas WHERE region_id = $1::bigint`, [g2.id]);
  assert.equal(owned.rows[0].n, 0);
  const again = await rs.saveGroup(admin, null, groupBody(zoneB.id, { name: '測試群組2', areas: { 宜蘭縣: ['蘇澳鎮'] } }));
  assert.equal(again.name, '測試群組2');
  const log = await query(`SELECT from_value FROM region_change_log WHERE action = 'GROUP_DELETE' AND region_id = $1::bigint`, [g2.id]);
  assert.deepEqual(log.rows[0].from_value.areas, { 宜蘭縣: ['蘇澳鎮'] }); // 保留還原所需的資料
});

test('大區：底下還有群組不能刪除；沒有群組時可刪除（停用）', async () => {
  const cur = (await rs.getRegionScope()).zones.find((z) => z.id === zoneB.id);
  const e = await code(rs.deleteZone(admin, zoneB.id, cur.updatedAt));
  assert.equal(e.status, 422);
  for (const g of (await rs.getRegionScope()).groups.filter((x) => x.zoneId === zoneB.id)) await rs.deleteGroup(admin, g.id, g.updatedAt);
  await rs.deleteZone(admin, zoneB.id, (await rs.getRegionScope()).zones.find((z) => z.id === zoneB.id).updatedAt);
  const data = await rs.getRegionScope();
  assert.ok(!data.zones.some((z) => z.id === zoneB.id));
  assert.deepEqual(data.zones.find((z) => z.id === zoneA.id).peerZoneIds, []); // 互看關係一併移除
});

test('讀取：客戶數依行政區統計', async () => {
  const data = await rs.getRegionScope();
  const total = Object.values(data.customerCounts).reduce((a, b) => a + b, 0);
  const real = (await query('SELECT count(*)::int AS n FROM customers WHERE is_active AND city IS NOT NULL AND district IS NOT NULL')).rows[0].n;
  assert.equal(total, real);
});
