import test from 'node:test';
import assert from 'node:assert/strict';

// 需要資料庫（已執行 schema.sql 並套用 migrate-notification-templates.sql）。
process.env.ENABLE_DEV_LOGIN = 'true';
const { createApp } = await import('../src/app.js');
const { pool } = await import('../src/db.js');
test.after(async () => {
  // 測試結束還原客戶範本的結尾文字，不留痕跡
  await pool.query(`UPDATE notification_templates SET footer = '若有任何時間調整需求，請隨時與我們聯絡。' WHERE type = 'CUSTOMER_NOTIFY'`);
  await pool.end();
});

const login = async (base, account, password) => {
  const res = await fetch(`${base}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ account, password }) });
  return (await res.json()).data.accessToken;
};
const call = (base, method, path, token, body) => fetch(`${base}${path}`, {
  method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined,
}).then((r) => r.json());

test('通知範本：三種類型都查得到、欄位齊全（主旨＋五段式）', async (t) => {
  const server = createApp().listen(0);
  t.after(() => server.close());
  const base = `http://localhost:${server.address().port}/api/v1`;
  const token = await login(base, 'manager', 'manager123');
  const res = await call(base, 'GET', '/notifications/templates', token);
  assert.equal(res.code, 0, JSON.stringify(res));
  const types = res.data.map((t2) => t2.type).sort();
  assert.deepEqual(types, ['CUSTOMER_NOTIFY', 'EMPLOYEE_DISPATCH', 'LICENSE_EXPIRY']);
  const customer = res.data.find((t2) => t2.type === 'CUSTOMER_NOTIFY');
  assert.ok(customer.subject && customer.header && customer.createdBlock && customer.updatedBlock && customer.canceledBlock && customer.footer);
});

test('通知範本：副理可編輯，主任唯讀（後端擋 403，不能只靠前端隱藏）', async (t) => {
  const server = createApp().listen(0);
  t.after(() => server.close());
  const base = `http://localhost:${server.address().port}/api/v1`;
  const mgr = await login(base, 'manager', 'manager123');
  const list = await call(base, 'GET', '/notifications/templates', mgr);
  const customer = list.data.find((t2) => t2.type === 'CUSTOMER_NOTIFY');

  const updated = await call(base, 'PATCH', `/notifications/templates/${customer.id}`, mgr, { footer: '測試用結尾文字' });
  assert.equal(updated.code, 0, JSON.stringify(updated));
  assert.equal(updated.data.footer, '測試用結尾文字');

  const leader = await login(base, 'leader', 'leader123');
  const denied = await call(base, 'PATCH', `/notifications/templates/${customer.id}`, leader, { footer: '主任不該改得動' });
  assert.equal(denied.code, 40302, JSON.stringify(denied));
});