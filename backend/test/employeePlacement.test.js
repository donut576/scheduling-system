import test from 'node:test';
import assert from 'node:assert/strict';

// 員工「組別」規則：主任選多個組別、副理選大區、一般員工一個組別、行政與其他人員不屬於任何組別。
// 需要資料庫（已執行 schema.sql、seed.sql、dev-sample.sql）。員工編號以 __EMPG 開頭，測試結束會刪掉；
// 測試用的大區、群組名稱以「測試」開頭，也會一併清掉。
process.env.ENABLE_DEV_LOGIN = 'true';
const { pool, query } = await import('../src/db.js');
const { createEmployee, updateEmployee } = await import('../src/services/employeeWrite.js');
const { getEmployee } = await import('../src/services/employees.js');
const rs = await import('../src/services/regionScope.js');

const NO = '__EMPG';
const admin = { role: 'ADMIN', no: 'ADMIN01' };
test.after(async () => {
  await query('DELETE FROM users WHERE employee_no LIKE $1', [`${NO}%`]);
  await query(`DELETE FROM region_change_log WHERE region_name LIKE '測試%' OR zone_id IN (SELECT id FROM zones WHERE name LIKE '測試%')`);
  await query(`DELETE FROM region_areas WHERE region_id IN (SELECT id FROM regions WHERE name LIKE '測試%')`);
  await query(`DELETE FROM regions WHERE name LIKE '測試%'`);
  await query(`DELETE FROM zones WHERE name LIKE '測試%'`);
  await pool.end();
});

const fails = async (p, re) => { try { await p; } catch (e) { assert.match(e.message, re); return e; } assert.fail('應該失敗'); };
let n = 0;
const body = (extra = {}) => { n += 1; return { name: `測試員工${n}`, phone: '0900-111-222', email: `empg${n}@example.com`, employeeNo: `${NO}${n}`, position: 'STAFF', ...extra }; };

// 兩個測試群組（同一個測試大區），各有一位原本的主任（用現有的主任員工，結束時不改動他們）
const [leaderA] = (await query(`SELECT u.id FROM users u JOIN positions p ON p.id = u.position_id WHERE p.code = 'LEADER' AND u.is_active ORDER BY u.id LIMIT 1`)).rows.map((r) => String(r.id));
let zone; let g1; let g2;
test('準備：測試大區與兩個測試群組', async () => {
  zone = await rs.saveZone(admin, null, { name: '測試大區EG', managerIds: [], peerZoneIds: [] });
  g1 = await rs.saveGroup(admin, null, { name: '測試組一', zoneId: zone.id, shift: '早班', color: '#112233', leaderIds: [leaderA], areas: {} });
  g2 = await rs.saveGroup(admin, null, { name: '測試組二', zoneId: zone.id, shift: '晚班', color: '#112244', leaderIds: [leaderA], areas: {} });
});

test('一般員工：只能選一個組別', async () => {
  await fails(createEmployee(admin, body({ groupIds: [g1.id, g2.id] })), /只有主任可以選擇多個群組/);
  const e = await createEmployee(admin, body({ groupId: g1.id }));
  assert.deepEqual(e.groupIds, [g1.id]);
  assert.deepEqual(e.zoneIds, []);
});

test('主任：可選多個組別，寫進主任名單，和轄區範圍頁是同一份資料', async () => {
  const e = await createEmployee(admin, body({ position: 'LEADER', groupIds: [g1.id, g2.id] }));
  assert.deepEqual([...e.groupIds].sort(), [g1.id, g2.id].sort());
  const r = await query('SELECT region_id FROM region_leaders WHERE user_id = $1::bigint ORDER BY region_id', [e.id]);
  assert.deepEqual(r.rows.map((x) => String(x.region_id)), [g1.id, g2.id].sort());
  const data = await rs.getRegionScope();
  assert.ok(data.groups.find((g) => g.id === g1.id).leaderIds.includes(e.id));
});

test('主任：沒選組別不能建立；拿掉某組時，那組至少要留一位主任', async () => {
  await fails(createEmployee(admin, body({ position: 'LEADER' })), /至少選擇一個組別/);
  const e = await createEmployee(admin, body({ position: 'LEADER', groupIds: [g1.id, g2.id] }));
  // g1、g2 都還有 leaderA，所以這位可以只留 g1
  const u = await updateEmployee(admin, e.id, { groupIds: [g1.id] });
  assert.deepEqual(u.groupIds, [g1.id]);
  // 先讓這位成為 g2 唯一的主任，再拿掉就要擋下來
  await rs.saveGroup(admin, g2.id, { ...g2, leaderIds: [e.id], expectedUpdatedAt: (await rs.getRegionScope()).groups.find((g) => g.id === g2.id).updatedAt });
  const back = await updateEmployee(admin, e.id, { groupIds: [g2.id] });
  assert.deepEqual(back.groupIds, [g2.id]);
  await fails(updateEmployee(admin, e.id, { groupIds: [g1.id] }), /只剩這位主任/);
  await fails(updateEmployee(admin, e.id, { position: 'OTHER_STAFF' }), /只剩這位主任/);
});

test('轄區範圍頁改主任，員工資料的組別跟著同步', async () => {
  const e = await createEmployee(admin, body({ position: 'LEADER', groupIds: [g1.id] }));
  const cur = (await rs.getRegionScope()).groups.find((g) => g.id === g2.id);
  await rs.saveGroup(admin, g2.id, { ...cur, leaderIds: [leaderA, e.id], expectedUpdatedAt: cur.updatedAt });
  assert.deepEqual([...(await getEmployee(admin, e.id)).groupIds].sort(), [g1.id, g2.id].sort());
  const cur2 = (await rs.getRegionScope()).groups.find((g) => g.id === g2.id);
  await rs.saveGroup(admin, g2.id, { ...cur2, leaderIds: [leaderA], expectedUpdatedAt: cur2.updatedAt });
  assert.deepEqual((await getEmployee(admin, e.id)).groupIds, [g1.id]);
});

test('副理：不屬於任何組別，改選負責的大區（只有管理員能設定）', async () => {
  const e = await createEmployee(admin, body({ position: 'MANAGER', groupIds: [g1.id], zoneIds: [zone.id] }));
  assert.deepEqual(e.groupIds, []);
  assert.equal(e.groupId, '');
  assert.deepEqual(e.zoneIds, [zone.id]);
  assert.deepEqual((await rs.getRegionScope()).zones.find((z) => z.id === zone.id).managerIds, [e.id]);
   const leader = { role: 'LEADER', uid: (await query(`SELECT id::text AS id FROM users WHERE employee_no = 'LDR01'`)).rows[0].id };
  const err = await fails(updateEmployee(leader, e.id, { zoneIds: [] }), /./);
  assert.ok([403, 404].includes(err.status ?? err.statusCode));
  const cleared = await updateEmployee(admin, e.id, { zoneIds: [] });
  assert.deepEqual(cleared.zoneIds, []);
  await fails(updateEmployee(admin, e.id, { zoneIds: ['999999'] }), /找不到此大區/);
});

test('行政、其他人員：不屬於任何組別；改職位時組別與大區一併清掉', async () => {
  for (const position of ['ADMIN_STAFF', 'OTHER_STAFF']) {
    const e = await createEmployee(admin, body({ position, groupId: g1.id, zoneIds: [zone.id] }));
    assert.deepEqual(e.groupIds, []);
    assert.deepEqual(e.zoneIds, []);
  }
  const m = await createEmployee(admin, body({ position: 'MANAGER', zoneIds: [zone.id] }));
  const o = await updateEmployee(admin, m.id, { position: 'OTHER_STAFF' });
  assert.deepEqual(o.zoneIds, []);
  assert.deepEqual((await rs.getRegionScope()).zones.find((z) => z.id === zone.id).managerIds, []);
  const s = await createEmployee(admin, body({ groupId: g1.id }));
  const toMgr = await updateEmployee(admin, s.id, { position: 'MANAGER', zoneIds: [zone.id] });
  assert.deepEqual(toMgr.groupIds, []);
});
