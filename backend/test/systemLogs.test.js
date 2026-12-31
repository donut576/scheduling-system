import test from 'node:test';
import assert from 'node:assert/strict';

// 系統紀錄資料表的規則（需要資料庫）：登入紀錄、登出回填、只能刪 1 年以前的紀錄、每日 API 用量。
process.env.ENABLE_DEV_LOGIN = 'true';
const { createApp } = await import('../src/app.js');
const { pool } = await import('../src/db.js');
const { reserveUsage } = await import('../src/services/apiUsage.js');
const MAIL = 'syslog1@example.com';
const KIND = '__TEST_KIND__';

test.after(async () => {
  await pool.query('DELETE FROM users WHERE email = $1', [MAIL]);
  await pool.query('DELETE FROM api_usage WHERE kind = $1', [KIND]);
  await pool.query('DELETE FROM api_usage_daily WHERE kind = $1', [KIND]);
  await pool.end();
});

const start = (t) => {
  const server = createApp().listen(0);
  t.after(() => server.close());
  return `http://localhost:${server.address().port}/api/v1`;
};
const call = (base, method, path, token, body) => fetch(`${base}${path}`, {
  method,
  headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  body: body ? JSON.stringify(body) : undefined,
}).then(async (r) => ({ status: r.status, ...(await r.json()) }));
const login = (base, account, password) => call(base, 'POST', '/auth/login', null, { account, password });

test('登入紀錄：成功、密碼錯誤、帳號不存在都會記；登出回填登出時間，只能回填一次', async (t) => {
  const base = start(t);
  const admin = (await login(base, 'admin', 'admin123')).data.accessToken;
  await pool.query('DELETE FROM users WHERE email = $1', [MAIL]);
  const emp = (await call(base, 'POST', '/employees', admin, {
    name: '紀錄測試', phone: '0900-111-222', email: MAIL, position: 'STAFF', shift: '早班', licenses: ['PEST_CONTROL'],
  })).data;
  const since = (await pool.query('SELECT now() AS t')).rows[0].t;
  const rows = async () => (await pool.query(
    'SELECT user_id::text AS user_id, account, result, session_id, logout_at FROM login_logs WHERE login_at >= $1 AND account IN ($2, $3) ORDER BY id',
    [since, MAIL, 'nobody-syslog@example.com'])).rows;

  assert.equal((await login(base, MAIL, 'wrong-pass')).status, 401);
  assert.equal((await login(base, 'nobody-syslog@example.com', 'x')).status, 401);
  const ok = await login(base, MAIL.toUpperCase(), 'Ecolab1234');
  assert.equal(ok.status, 200);
  let r = await rows();
  assert.deepEqual(r.map((x) => [x.user_id, x.account, x.result]), [
    [emp.id, MAIL, 'WRONG_PASSWORD'],
    [null, 'nobody-syslog@example.com', 'WRONG_PASSWORD'],
    [emp.id, MAIL, 'SUCCESS'], // 帳號存成小寫
  ]);
  assert.ok(r[2].session_id);
  assert.equal(r[2].logout_at, null);

  assert.equal((await call(base, 'POST', '/auth/logout', ok.data.accessToken)).status, 200);
  r = await rows();
  assert.ok(r[2].logout_at);
  // 再登出一次不會改掉第一次的登出時間
  const first = r[2].logout_at.getTime();
  assert.equal((await call(base, 'POST', '/auth/logout', ok.data.accessToken)).status, 200);
  assert.equal((await rows())[2].logout_at.getTime(), first);

  // 停用的帳號
  await call(base, 'DELETE', `/employees/${emp.id}`, admin);
  assert.equal((await login(base, MAIL, 'Ecolab1234')).status, 403);
  assert.equal((await rows()).at(-1).result, 'INACTIVE');
  // 開發用固定帳號登出也回成功（沒有紀錄）
  assert.equal((await call(base, 'POST', '/auth/logout', admin)).status, 200);
});

test('紀錄不能改；1 年內的不能刪，1 年以前的可以刪（給每天清除的排程用）', async () => {
  const ins = async (table, at) => (await pool.query(table === 'login_logs'
    ? `INSERT INTO login_logs (account, result, login_at) VALUES ('__old__', 'WRONG_PASSWORD', $1) RETURNING id`
    : `INSERT INTO operation_logs (action_type, module, result, started_at) VALUES ('CREATE', '__test__', 'SUCCESS', $1) RETURNING id`, [at])).rows[0].id;
  for (const table of ['login_logs', 'operation_logs']) {
    const recent = await ins(table, new Date());
    const old = await ins(table, new Date(Date.now() - 400 * 86400000));
    await assert.rejects(pool.query(`DELETE FROM ${table} WHERE id = $1`, [recent]), /1 年以前/);
    assert.equal((await pool.query(`DELETE FROM ${table} WHERE id = $1`, [old])).rowCount, 1);
  }
  await assert.rejects(pool.query(`UPDATE operation_logs SET module = 'x' WHERE module = '__test__'`), /不可修改/);
  await assert.rejects(pool.query(`UPDATE login_logs SET account = 'x' WHERE account = '__old__'`), /不可修改/);
});

test('每日 API 用量：算進上限的才記；到上限後不再加', async () => {
  assert.equal(await reserveUsage(KIND, 2), true);
  assert.equal(await reserveUsage(KIND, 2), true);
  assert.equal(await reserveUsage(KIND, 2), false); // 到上限
  const day = (await pool.query('SELECT used FROM api_usage_daily WHERE kind = $1 AND day = (now() AT TIME ZONE \'Asia/Taipei\')::date', [KIND])).rows[0];
  assert.equal(day.used, 2);
});