import test from 'node:test';
import assert from 'node:assert/strict';

// 需要資料庫（schema.sql、seed.sql、dev-sample.sql，既有資料庫另需 migrate-task-region.sql）。測試資料結束後刪除。
process.env.SMTP_HOST = '';
process.env.ENABLE_DEV_LOGIN = 'true';
const { createApp } = await import('../src/app.js');
const { pool } = await import('../src/db.js');
const MARK = '__任務轄區自動測試__';
const id = {};
const region = async (name) => (await pool.query('SELECT id::text AS id FROM regions WHERE name = $1 AND is_active', [name])).rows[0]?.id;

test.before(async () => {
  const zone = (await pool.query(`SELECT zone_id FROM regions WHERE name = '北早'`)).rows[0].zone_id;
  id.noon = (await pool.query(`INSERT INTO regions (name, color, zone_id, shift) VALUES ('測試北午', '#111111', $1, '午班') RETURNING id::text AS id`, [zone])).rows[0].id;
  await pool.query(`INSERT INTO region_areas (region_id, city, district) VALUES ($1, '台北市', '信義區')`, [id.noon]);
  id.morning = await region('北早'); id.night2 = await region('北二晚'); id.taoyuan = await region('桃一早'); id.central = await region('中區早');
  const g = (await pool.query('SELECT min(id) AS id FROM customer_groups')).rows[0].id;
  const add = async (city, district) => (await pool.query(`INSERT INTO customers (group_id, name, city, district, address) VALUES ($1, $2, $3, $4, 'x') RETURNING id::text AS id`, [g, MARK + district, city, district])).rows[0].id;
  id.xinyi = await add('台北市', '信義區');
  id.taichung = await add('台中市', '西屯區');
});
test.after(async () => {
  await pool.query('DELETE FROM tasks WHERE remarks = $1', [MARK]);
  await pool.query('DELETE FROM customers WHERE name LIKE $1', [`${MARK}%`]);
  await pool.query('DELETE FROM regions WHERE id = $1', [id.noon]);
  await pool.end();
});

const start = async (t) => {
  const server = createApp().listen(0);
  t.after(() => server.close());
  const base = `http://localhost:${server.address().port}/api/v1`;
  const login = await (await fetch(`${base}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ account: 'admin', password: 'admin123' }) })).json();
  return (method, path, body) => fetch(`${base}${path}`, {
    method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${login.data.accessToken}` }, body: body ? JSON.stringify(body) : undefined,
  }).then((r) => r.json());
};
const body = (o = {}) => ({ branchId: id.xinyi, taskType: 'CONTRACT', date: '2030-03-05', startTime: '10:00', endTime: '11:00', headcount: 1, contents: ['P'], assignees: [], remarks: MARK, ...o });

test('選單資料：轄區帶班別、大區帶可互看的大區；班別依早、午、晚排序', async (t) => {
  const call = await start(t);
  const { data } = await call('GET', '/regions/areas');
  assert.equal(data.regions.find((r) => r.id === id.noon).shift, '午班');
  const north = data.zones.find((z) => z.id === data.regions.find((r) => r.id === id.morning).zoneId);
  assert.ok(north.peerZoneIds.includes(data.regions.find((r) => r.id === id.taoyuan).zoneId));
  assert.deepEqual((await call('GET', '/dict')).data.shifts.slice(0, 3).map((s) => s.value), ['早班', '午班', '晚班']);
});

test('新增：存下選的轄區，班別由轄區決定（忽略前端送的 shift）；同班別的兩個轄區分得出來', async (t) => {
  const call = await start(t);
  for (const [regionId, shift] of [[id.noon, '午班'], [id.morning, '早班'], [id.night2, '晚班'], [id.taoyuan, '早班']]) {
    const r = await call('POST', '/tasks', body({ regionId, shift: '晚班' }));
    assert.equal(r.code, 0, JSON.stringify(r));
    assert.equal(r.data.regionId, regionId);
    assert.equal(r.data.shift, shift);
  }
});

test('不能選跟分店無關、也不能互看的轄區', async (t) => {
  const call = await start(t);
  assert.equal((await call('POST', '/tasks', body({ regionId: id.central }))).code, 42201);
  assert.equal((await call('POST', '/tasks', body({ branchId: id.taichung, regionId: id.morning }))).code, 42201);
  assert.equal((await call('POST', '/tasks', body({ regionId: '99999999' }))).code, 42201);
});

test('拖曳只送時間與班別：對得上保留轄區；午班白天拖曳仍是午班；換到晚上改回自動推算', async (t) => {
  const call = await start(t);
  const noon = (await call('POST', '/tasks', body({ regionId: id.noon }))).data;
  const day = (await call('PATCH', `/tasks/${noon.id}`, { startTime: '14:00', endTime: '15:00', shift: '早班' })).data;
  assert.deepEqual([day.regionId, day.shift], [id.noon, '午班']);
  const night = (await call('PATCH', `/tasks/${noon.id}`, { startTime: '20:00', endTime: '21:00', shift: '晚班' })).data;
  assert.deepEqual([night.regionId, night.shift], [id.night2, '晚班']); // 信義區的晚班群組是北二晚
  assert.equal((await pool.query('SELECT region_id FROM tasks WHERE id = $1', [noon.id])).rows[0].region_id, null);
});

test('只改備註不動轄區；改到別區的分店會清掉不適用的轄區', async (t) => {
  const call = await start(t);
  const a = (await call('POST', '/tasks', body({ regionId: id.taoyuan }))).data;
  assert.equal((await call('PATCH', `/tasks/${a.id}`, { route: '第二路' })).data.regionId, id.taoyuan);
  const moved = (await call('PATCH', `/tasks/${a.id}`, { branchId: id.taichung })).data;
  assert.equal(moved.regionId, id.central);
  assert.equal(moved.shift, '早班');
});

test('移回待排：轄區也還原成拖曳前的', async (t) => {
  const call = await start(t);
  const a = (await call('POST', '/tasks', body({ regionId: id.noon }))).data;
  await call('PATCH', `/tasks/${a.id}`, { snapshotPending: true, startTime: '20:00', endTime: '21:00', shift: '晚班' });
  const back = (await call('PATCH', `/tasks/${a.id}`, { restorePending: true })).data;
  assert.deepEqual([back.regionId, back.shift, back.startTime], [id.noon, '午班', '10:00']);
});

test('循環任務每一筆都帶轄區；此次及之後改轄區會一起改', async (t) => {
  const call = await start(t);
  const r = await call('POST', '/tasks', body({ regionId: id.morning, recurrence: { frequency: 'weekly', interval: 1, dayOfWeek: 2, daysOfWeek: [2], endType: 'count', endCount: 3 } }));
  assert.equal(r.code, 0, JSON.stringify(r));
  const series = () => pool.query('SELECT region_id::text AS r, s.name AS shift FROM tasks t JOIN shifts s ON s.id = t.shift_id WHERE series_id = $1 ORDER BY task_date', [r.data.recurrenceId]).then((x) => x.rows.map((v) => [v.r, v.shift]));
  assert.deepEqual(await series(), Array(3).fill([id.morning, '早班']));
  await call('PATCH', `/tasks/${r.data.id}`, { regionId: id.noon, recurrenceModifyScope: 'thisAndFuture' });
  assert.deepEqual(await series(), Array(3).fill([id.noon, '午班']));
});
