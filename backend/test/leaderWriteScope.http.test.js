import test from 'node:test';
import assert from 'node:assert/strict';

// 主任只能新增、修改自己負責群組的任務；同大區其他群組、互看大區只能看（2026-12-31 PE 確認）。
// 固定登入帳號 leader 對應 dev-sample.sql 的 LDR01（負責北早）。需要資料庫；測試資料結束後刪除。
process.env.SMTP_HOST = '';
process.env.ENABLE_DEV_LOGIN = 'true';
const { createApp } = await import('../src/app.js');
const { pool } = await import('../src/db.js');
const MARK = '__主任寫入範圍自動測試__';
const id = {};
// 主任 LDR01 負責的群組（region_leaders、另外加的群組、本人所屬群組）
const OWN_SQL = `SELECT rg.id::text AS id, rg.zone_id FROM users u JOIN regions rg ON rg.is_active AND rg.id IN (
    SELECT rl.region_id FROM region_leaders rl WHERE rl.user_id = u.id
    UNION SELECT ur.region_id FROM user_regions ur WHERE ur.user_id = u.id
    UNION SELECT u.region_id WHERE u.region_id IS NOT NULL)
  WHERE u.employee_no = 'LDR01' ORDER BY rg.id`;
const region = async (name) => (await pool.query('SELECT id::text AS id FROM regions WHERE name = $1 AND is_active', [name])).rows[0]?.id;

test.before(async () => {
  id.morning = await region('北早'); id.night2 = await region('北二晚'); id.taoyuan = await region('桃一早');
  // 北早與北二晚都涵蓋的行政區：光看客戶地址分不出群組，要看任務本身的群組
  const shared = (await pool.query(`SELECT a.city, a.district FROM region_areas a JOIN region_areas b
    ON b.city = a.city AND b.district = a.district WHERE a.region_id = $1::bigint AND b.region_id = $2::bigint LIMIT 1`, [id.morning, id.night2])).rows[0];
  const peer = (await pool.query('SELECT city, district FROM region_areas WHERE region_id = $1::bigint AND district IS NOT NULL LIMIT 1', [id.taoyuan])).rows[0];
  const g = (await pool.query('SELECT min(id) AS id FROM customer_groups')).rows[0].id;
  const add = async (a, n) => (await pool.query(`INSERT INTO customers (group_id, name, city, district, address) VALUES ($1, $2, $3, $4, 'x') RETURNING id::text AS id`,
    [g, MARK + n, a.city, a.district])).rows[0].id;
  id.north = await add(shared, '北');
  id.peer = await add(peer, '桃');
});
test.after(async () => {
  await pool.query('DELETE FROM tasks WHERE remarks = $1', [MARK]);
  await pool.query('DELETE FROM customers WHERE name LIKE $1', [`${MARK}%`]);
  await pool.end();
});

const start = async (t) => {
  const server = createApp().listen(0);
  t.after(() => server.close());
  const base = `http://localhost:${server.address().port}/api/v1`;
  const as = async (account, password) => {
    const login = await (await fetch(`${base}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ account, password }) })).json();
    return (method, path, body) => fetch(`${base}${path}`, {
      method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${login.data.accessToken}` }, body: body ? JSON.stringify(body) : undefined,
    }).then(async (r) => ({ status: r.status, ...(await r.json()) }));
  };
  return { admin: await as('admin', 'admin123'), leader: await as('leader', 'leader123'), manager: await as('manager', 'manager123') };
};
const body = (o = {}) => ({ branchId: id.north, taskType: 'CONTRACT', date: '2030-04-07', startTime: '10:00', endTime: '11:00', headcount: 1, contents: ['P'], assignees: [], remarks: MARK, ...o });

test('主任：自己負責的群組可以新增、修改、取消', async (t) => {
  const { leader } = await start(t);
  const made = await leader('POST', '/tasks', body({ regionId: id.morning }));
  assert.equal(made.status, 200, JSON.stringify(made));
  assert.equal((await leader('PATCH', `/tasks/${made.data.id}`, { route: '第二路' })).status, 200);
  assert.equal((await leader('PATCH', `/tasks/${made.data.id}`, { status: 'CANCELLED' })).status, 200);
});

test('主任：同大區其他群組的任務看得到，但不能新增、修改、取消、改成別的群組', async (t) => {
  const { admin, leader } = await start(t);
  assert.equal((await leader('POST', '/tasks', body({ regionId: id.night2 }))).status, 403);
  const other = (await admin('POST', '/tasks', body({ regionId: id.night2 }))).data;
  assert.equal((await leader('GET', `/tasks/${other.id}`)).status, 200); // 看得到
  const edit = await leader('PATCH', `/tasks/${other.id}`, { route: '第二路' });
  assert.equal(edit.status, 403);
  assert.match(edit.message, /只能查看/);
  assert.equal((await leader('PATCH', `/tasks/${other.id}`, { status: 'CANCELLED' })).status, 403);
  // 自己的任務也不能改成別的群組
  const mine = (await leader('POST', '/tasks', body({ regionId: id.morning }))).data;
  assert.equal((await leader('PATCH', `/tasks/${mine.id}`, { regionId: id.night2 })).status, 403);
  assert.equal((await admin('GET', `/tasks/${mine.id}`)).data.regionId, id.morning); // 整筆沒有寫入
});

test('主任：互看大區的客戶只能看，不能排班；副理仍可代排班互看大區', async (t) => {
  const { leader, manager } = await start(t);
  const r = await leader('POST', '/tasks', body({ branchId: id.peer, regionId: id.taoyuan }));
  assert.equal(r.status, 403);
  const m = await manager('POST', '/tasks', body({ branchId: id.peer, regionId: id.taoyuan }));
  assert.equal(m.status, 200, JSON.stringify(m)); // dev-sample 的 MGR01 管北區、桃竹區
});


test('班表：主任自己群組的任務 editable，別群組的 editable 為 false；客戶、員工標出 isOwn；副理一律 editable', async (t) => {
  const { admin, leader, manager } = await start(t);
  // 班表只列已排班的任務，所以要指派一位同仁（任何在職的一般員工都可以，不影響任務所屬群組：已選轄區）
  const staff = (await pool.query(`SELECT u.id::text AS id FROM users u JOIN positions p ON p.id = u.position_id
    WHERE u.is_active AND p.code = 'STAFF' ORDER BY (u.region_id = $1::bigint) DESC NULLS LAST, u.id LIMIT 1`, [id.morning])).rows[0].id;
  const sched = (regionId, startTime) => body({ regionId, date: '2030-04-08', startTime, endTime: `${Number(startTime.slice(0, 2)) + 1}:00`, assignees: [staff] });
  const mine = (await admin('POST', '/tasks', sched(id.morning, '13:00'))).data;
  const other = (await admin('POST', '/tasks', sched(id.night2, '15:00'))).data;
  assert.equal(mine.status, 'SCHEDULED');
  const qs = '/schedule?startDate=2030-04-08&endDate=2030-04-08&dimension=customer';
  const r = (await leader('GET', qs)).data;
  const ev = (taskId) => r.events.find((e) => e.taskId === taskId);
  assert.equal(ev(mine.id)?.editable, true);
  assert.equal(ev(other.id)?.editable, false);
  const branch = r.resources.flatMap((g) => g.children).find((b) => b.id === id.north);
  assert.equal(branch.isOwn, true);
  const emp = (await leader('GET', '/schedule?startDate=2030-04-08&endDate=2030-04-08&dimension=employee')).data.resources;
  const ownStaff = (await pool.query('SELECT id::text AS id FROM users WHERE region_id = $1::bigint AND is_active', [id.morning])).rows.map((x) => x.id);
  for (const e of emp) assert.equal(e.isOwn, ownStaff.includes(e.id), e.title); // 自己群組的員工標成 isOwn
  // 自己群組的員工順位一定在別群組前面
  const ownRanks = emp.filter((e) => e.isOwn).map((e) => e.groupRank);
  const otherRanks = emp.filter((e) => !e.isOwn).map((e) => e.groupRank);
  if (ownRanks.length && otherRanks.length) assert.ok(Math.max(...ownRanks) < Math.min(...otherRanks));
  const m = (await manager('GET', qs)).data;
  assert.ok(m.events.filter((e) => [mine.id, other.id].includes(e.taskId)).every((e) => e.editable === true));
    assert.ok(m.resources.flatMap((g) => g.children).every((b) => b.isOwn === undefined && b.groupRank === undefined));
});


test('班表排序順位：自己的群組 → 同大區其他群組 → 互看大區；同一層內早、午、晚班，同班別依群組 id', async () => {
  const { leaderGroupRanks } = await import('../src/services/schedule.js');
  const { shiftOfRegion } = await import('../src/services/taskRegion.js');
  const ranks = await leaderGroupRanks({ groupIds: [id.morning] });
  const regions = (await pool.query('SELECT id::text AS id, name, shift, zone_id::text AS zone_id FROM regions WHERE is_active')).rows;
  const ownZone = regions.find((r) => r.id === id.morning).zone_id;
  const peerZones = (await pool.query('SELECT peer_zone_id::text AS z FROM zone_peers WHERE zone_id = $1::bigint', [ownZone])).rows.map((r) => r.z);
  const tier = (r) => (r.id === id.morning ? 0 : r.zone_id === ownZone ? 1 : peerZones.includes(r.zone_id) ? 2 : 3);
  const shift = (r) => ({ 早班: 0, 午班: 1, 晚班: 2 }[shiftOfRegion(r)] ?? 3);
  const ordered = [...regions].sort((a, b) => ranks.get(a.id).rank - ranks.get(b.id).rank);
  for (let i = 1; i < ordered.length; i += 1) {
    const [p, c] = [ordered[i - 1], ordered[i]];
    const before = [tier(p), shift(p), Number(p.id)];
    const now = [tier(c), shift(c), Number(c.id)];
    assert.ok(before[0] < now[0] || (before[0] === now[0] && (before[1] < now[1] || (before[1] === now[1] && before[2] < now[2]))),
      `${p.name} 應該排在 ${c.name} 前面`);
  }
  assert.equal(ordered[0].id, id.morning);
  assert.equal(ranks.get(id.morning).isOwn, true);
  assert.equal(await leaderGroupRanks({ all: true }), null); // 不是主任：不排
});

test('員工、客戶頁：主任帶 ownRegionsOnly 只列自己負責群組；不帶時（指派人員選單）仍看得到同大區', async (t) => {
  const { leader, manager } = await start(t);
  const own = (await pool.query(OWN_SQL)).rows.map((r) => r.id);
  const mine = (await leader('GET', '/employees?ownRegionsOnly=true&pageSize=100')).data;
  const all = (await leader('GET', '/employees?pageSize=100')).data;
  assert.ok(mine.list.every((e) => e.groupIds.some((g) => own.includes(g))), JSON.stringify(mine.list.map((e) => [e.name, e.groupIds])));
  assert.ok(all.list.some((e) => !e.groupIds.some((g) => own.includes(g)))); // 不帶時看得到同大區、互看大區的員工
  assert.ok(all.total > mine.total);
  const cMine = (await leader('GET', '/customers?ownRegionsOnly=true&pageSize=100')).data;
  const cAll = (await leader('GET', '/customers?pageSize=100')).data;
  assert.ok(cMine.list.some((c) => c.id === id.north));
  assert.ok(cAll.total >= cMine.total);
  if (id.peer) {
    assert.ok(!cMine.list.some((c) => c.id === id.peer)); // 互看大區的客戶不在客戶頁
    assert.ok(cAll.list.some((c) => c.id === id.peer) || cAll.total > 100); // 但看得到
  }
  // 其他角色帶了也不影響
  const m1 = (await manager('GET', '/customers?ownRegionsOnly=true&pageSize=1')).data.total;
  const m2 = (await manager('GET', '/customers?pageSize=1')).data.total;
  assert.equal(m1, m2);
});


test('任務表單的集團／分店：主任帶 ownRegionsOnly 只列自己負責群組的客戶', async (t) => {
  const { leader, manager } = await start(t);
  const branches = (r) => r.data.flatMap((g) => g.branches.map((b) => b.id));
  const mine = branches(await leader('GET', '/customers/groups?ownRegionsOnly=true'));
  const all = branches(await leader('GET', '/customers/groups'));
  assert.ok(mine.includes(id.north));
  assert.ok(all.length >= mine.length);
  if (id.peer) {
    assert.ok(!mine.includes(id.peer));
    assert.ok(all.includes(id.peer));
  }
  // 其他角色帶了也不影響
  assert.equal(branches(await manager('GET', '/customers/groups?ownRegionsOnly=true')).length,
    branches(await manager('GET', '/customers/groups')).length);
});


test('待排任務：主任帶 ownRegionsOnly 只列自己負責轄區的', async (t) => {
  const { admin, leader } = await start(t);
  // 沒有指派人員的任務就是未排班（待排）
  const r = await admin('POST', '/tasks', body({ regionId: id.morning }));
  assert.equal(r.status, 200, JSON.stringify(r));
  const mine = r.data;
  const other = (await admin('POST', '/tasks', body({ regionId: id.night2 }))).data;
  assert.equal(mine.status, 'UNSCHEDULED');
  const ids = async (qs) => (await leader('GET', `/pending-customers?pageSize=100${qs}`)).data.list.map((p) => p.id);
  const own = await ids('&ownRegionsOnly=true');
  const all = await ids('');
  assert.ok(own.includes(mine.id) && !own.includes(other.id));
  assert.ok(all.includes(mine.id) && all.includes(other.id)); // 不帶時同大區的也看得到
});