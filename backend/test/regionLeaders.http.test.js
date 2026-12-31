import test from 'node:test';
import assert from 'node:assert/strict';

// 主任一律看 region_leaders，不看已停用的 regions.leader_id：
// 匯入真實資料、或在「轄區範圍」指派主任後，leader_id 都是空的，通知仍要正常。測試資料結束後刪除。
process.env.SMTP_HOST = '';
process.env.ENABLE_DEV_LOGIN = 'true';
const { createApp } = await import('../src/app.js');
const { pool } = await import('../src/db.js');
const { runDailyMail } = await import('../src/services/mailDigest.js');
const { runLicenseExpiryCheck } = await import('../src/services/licenseExpiry.js');
const MARK = '__主任名單自動測試__';
const id = {}; let outboxStart; let savedSchedule;
const one = async (sql, v = []) => (await pool.query(sql, v)).rows[0];

test.before(async () => {
  await runDailyMail({ force: true }); // 先處理掉既有的待寄異動
  outboxStart = (await one('SELECT coalesce(max(id), 0) AS m FROM email_outbox')).m;
  id.ldr = (await one(`SELECT id::text AS id FROM users WHERE employee_no = 'LDR01'`)).id;
  savedSchedule = await one('SELECT send_time, is_enabled FROM notification_schedules WHERE user_id = $1', [id.ldr]);
  const zone = (await one(`SELECT zone_id FROM regions WHERE name = '北早'`)).zone_id;
  id.region = (await one(`INSERT INTO regions (name, color, zone_id, shift) VALUES ('測試主任早', '#111111', $1, '早班') RETURNING id::text AS id`, [zone])).id;
  await pool.query(`INSERT INTO region_areas (region_id, city, district) VALUES ($1, '台北市', '信義區')`, [id.region]);
  const user = async (no, pos, role) => (await one(`INSERT INTO users (employee_no, name, phone, email, role_id, position_id, region_id, shift_id)
    SELECT $1::text, $1::text, '0900', $1 || '@example.com', (SELECT id FROM roles WHERE code = $3), (SELECT id FROM positions WHERE code = $2), $4,
      (SELECT id FROM shifts WHERE name = '早班') RETURNING id::text AS id`, [no, pos, role, id.region])).id;
  id.leader2 = await user('TESTLDR2', 'LEADER', 'LEADER');
  id.staff = await user('TESTSTF1', 'STAFF', 'EMPLOYEE');
  await pool.query('INSERT INTO region_leaders (region_id, user_id) VALUES ($1, $2), ($1, $3)', [id.region, id.ldr, id.leader2]);
  const g = (await one('SELECT min(id) AS id FROM customer_groups')).id;
  id.branch = (await one(`INSERT INTO customers (group_id, name, city, district, address) VALUES ($1, $2, '台北市', '信義區', 'x') RETURNING id::text AS id`, [g, MARK])).id;
});
test.after(async () => {
  await pool.query('DELETE FROM notification_schedules WHERE user_id = ANY($1::bigint[])', [[id.ldr, id.leader2]]);
  if (savedSchedule) await pool.query('INSERT INTO notification_schedules (user_id, send_time, is_enabled) VALUES ($1, $2, $3)', [id.ldr, savedSchedule.send_time, savedSchedule.is_enabled]);
  await pool.query('DELETE FROM tasks WHERE remarks = $1', [MARK]);
  await pool.query('DELETE FROM email_outbox WHERE id > $1', [outboxStart]);
  await pool.query('DELETE FROM user_licenses WHERE user_id = $1', [id.staff]);
  await pool.query('DELETE FROM notifications WHERE recipient_user_id = ANY($1::bigint[])', [[id.leader2, id.staff]]);
  await runLicenseExpiryCheck();
  await pool.query('DELETE FROM customers WHERE id = $1', [id.branch]);
  await pool.query('DELETE FROM region_leaders WHERE region_id = $1', [id.region]);
  await pool.query('DELETE FROM users WHERE id = ANY($1::bigint[])', [[id.leader2, id.staff]]);
  await pool.query('DELETE FROM regions WHERE id = $1', [id.region]);
  await pool.end();
});

const start = (t) => {
  const server = createApp().listen(0);
  t.after(() => server.close());
  const base = `http://localhost:${server.address().port}/api/v1`;
  return async (account, password) => {
    const r = await (await fetch(`${base}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ account, password }) })).json();
    return (method, path, body) => fetch(`${base}${path}`, {
      method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${r.data.accessToken}` }, body: body ? JSON.stringify(body) : undefined,
    }).then((x) => x.json());
  };
};

test('證照到期：leader_id 是空的，群組的每位主任仍各收到一筆；移除主任後他的那筆會清掉', async () => {
  assert.equal((await one('SELECT leader_id FROM regions WHERE id = $1', [id.region])).leader_id, null);
  await pool.query(`INSERT INTO user_licenses (user_id, license_id, expires_on) VALUES ($1, (SELECT min(id) FROM licenses), (now() AT TIME ZONE 'Asia/Taipei')::date + 10)`, [id.staff]);
  const got = async () => (await pool.query(`SELECT recipient_user_id::text AS id FROM notifications WHERE type = 'LICENSE_EXPIRY' AND payload->>'employeeName' = 'TESTSTF1' ORDER BY recipient_user_id`)).rows.map((r) => r.id);
  await runLicenseExpiryCheck();
  assert.deepEqual(await got(), [id.ldr, id.leader2]);
  await pool.query('DELETE FROM region_leaders WHERE region_id = $1 AND user_id = $2', [id.region, id.leader2]);
  await runLicenseExpiryCheck();
  assert.deepEqual(await got(), [id.ldr]);
  await pool.query('INSERT INTO region_leaders (region_id, user_id) VALUES ($1, $2)', [id.region, id.leader2]);
});

test('寄信：用有設定過時間的主任；同群組的主任都看得到發送紀錄，別群組的看不到', async (t) => {
  const login = start(t);
  const admin = await login('admin', 'admin123');
  await pool.query('DELETE FROM notification_schedules WHERE user_id = $1', [id.ldr]);
  await pool.query(`INSERT INTO notification_schedules (user_id, send_time, is_enabled) VALUES ($1, '23:59', true)`, [id.leader2]);
  const r = await admin('POST', '/tasks', { branchId: id.branch, regionId: id.region, taskType: 'CONTRACT', date: '2030-04-02', startTime: '10:00', endTime: '11:00', headcount: 1, contents: ['P'], assignees: [id.staff], remarks: MARK, overrideRemark: 'x' });
  assert.equal(r.code, 0, JSON.stringify(r));
  assert.equal(r.data.status, 'SCHEDULED');
  await runDailyMail({ force: true });
  const mail = await one(`SELECT id::text AS id, leader_id::text AS leader, region_id::text AS region FROM email_outbox WHERE id > $1 AND recipient_user_id = $2`, [outboxStart, id.staff]);
  assert.deepEqual([mail.leader, mail.region], [id.leader2, id.region]);

  const leader = await login('leader', 'leader123'); // LDR01：不是這封信的寄件主任，但負責同一個群組
  const ids = async () => (await leader('GET', '/notifications?page=1&pageSize=100')).data.list.map((n) => n.id);
  assert.ok((await ids()).includes(mail.id));
  await pool.query('DELETE FROM region_leaders WHERE region_id = $1 AND user_id = $2', [id.region, id.ldr]);
  assert.ok(!(await ids()).includes(mail.id));
});
