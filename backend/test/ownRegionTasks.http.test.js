import test from 'node:test';
import assert from 'node:assert/strict';

// 主任在地圖只看自己轄區的任務（ownRegionsOnly=true）。需要資料庫（schema.sql、seed.sql、dev-sample.sql）。
process.env.SMTP_HOST = '';
process.env.ENABLE_DEV_LOGIN = 'true';
const { createApp } = await import('../src/app.js');
const { pool } = await import('../src/db.js');
const MARK = '__主任自己轄區自動測試__';
const DATE = '2030-04-08';
const id = {};

test.before(async () => {
  const region = async (name) => (await pool.query('SELECT id::text AS id FROM regions WHERE name = $1 AND is_active', [name])).rows[0]?.id;
  id.morning = await region('北早');
  id.taoyuan = await region('桃一早');
  const g = (await pool.query('SELECT min(id) AS id FROM customer_groups')).rows[0].id;
  id.branch = (await pool.query(`INSERT INTO customers (group_id, name, city, district, address)
    VALUES ($1, $2, '台北市', '信義區', 'x') RETURNING id::text AS id`, [g, MARK])).rows[0].id;
});
test.after(async () => {
  await pool.query('DELETE FROM tasks WHERE remarks = $1', [MARK]);
  await pool.query('DELETE FROM customers WHERE name = $1', [MARK]);
  await pool.end();
});

const start = async (t, account, password) => {
  const server = createApp().listen(0);
  t.after(() => server.close());
  const base = `http://localhost:${server.address().port}/api/v1`;
  const login = await (await fetch(`${base}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ account, password }) })).json();
  return (method, path, body) => fetch(`${base}${path}`, {
    method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${login.data.accessToken}` }, body: body ? JSON.stringify(body) : undefined,
  }).then((r) => r.json());
};
const mine = (list) => list.filter((x) => x.branchId === id.branch);

test('主任加 ownRegionsOnly 只看到自己轄區的任務；不加時仍看得到互看轄區', async (t) => {
  const admin = await start(t, 'admin', 'admin123');
  const base = { branchId: id.branch, taskType: 'CONTRACT', date: DATE, startTime: '10:00', endTime: '11:00', headcount: 1, contents: ['P'], assignees: [], remarks: MARK };
  const own = await admin('POST', '/tasks', { ...base, regionId: id.morning });
  const peer = await admin('POST', '/tasks', { ...base, regionId: id.taoyuan, startTime: '13:00', endTime: '14:00' });
  assert.equal(own.code, 0, JSON.stringify(own));
  assert.equal(peer.code, 0, JSON.stringify(peer));

  const leader = await start(t, 'leader', 'leader123'); // LDR01：北早主任
  const all = mine((await leader('GET', `/tasks?startDate=${DATE}&endDate=${DATE}&pageSize=100`)).data.list).map((x) => x.id);
  assert.ok(all.includes(own.data.id) && all.includes(peer.data.id));
  const onlyOwn = mine((await leader('GET', `/tasks?startDate=${DATE}&endDate=${DATE}&pageSize=100&ownRegionsOnly=true`)).data.list).map((x) => x.id);
  assert.deepEqual(onlyOwn, [own.data.id]);

  // 管理員帶這個參數不受影響
  const adminList = mine((await admin('GET', `/tasks?startDate=${DATE}&endDate=${DATE}&pageSize=100&ownRegionsOnly=true`)).data.list);
  assert.equal(adminList.length, 2);
});

test('舊任務沒有轄區時，依客戶地址所在的轄區判斷', async (t) => {
  const admin = await start(t, 'admin', 'admin123');
  const r = await admin('POST', '/tasks', { branchId: id.branch, taskType: 'ONETIME', date: DATE, startTime: '15:00', endTime: '16:00', headcount: 1, contents: ['P'], assignees: [], remarks: MARK, regionId: id.morning });
  await pool.query('UPDATE tasks SET region_id = NULL WHERE id = $1', [r.data.id]);
  const leader = await start(t, 'leader', 'leader123');
  const ids = mine((await leader('GET', `/tasks?startDate=${DATE}&endDate=${DATE}&pageSize=100&ownRegionsOnly=true`)).data.list).map((x) => x.id);
  assert.ok(ids.includes(r.data.id));
});
