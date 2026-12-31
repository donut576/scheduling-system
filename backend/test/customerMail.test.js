import test from 'node:test';
import assert from 'node:assert/strict';

// 測試不能真的寄信（即使 .env 設定了 SMTP）：信件改記在 mailer 的 sentMails
process.env.SMTP_HOST = '';
const { buildCustomerRecipients, customerDisplayName } = await import('../src/services/customerMail.js');
const { sendMail, sentMails } = await import('../src/services/mailer.js');

const C = {
  groupName: '全家便利商店股份有限公司', branchName: '基隆海洋門市',
  contactEmail: 'main@x.com', backups: [{ name: '吳小姐', phone: '0926', email: 'backup@x.com' }],
  notifyEmails: ['kitchen@x.com', 'manager@x.com'],
};

test('收件人：主要聯絡人與備用窗口放收件者，通知信箱放副本，名稱是「集團 分店」', () => {
  const r = buildCustomerRecipients(C);
  const name = '全家便利商店股份有限公司 基隆海洋門市';
  assert.equal(customerDisplayName(C), name);
  assert.deepEqual(r.to, [{ name, address: 'main@x.com' }, { name, address: 'backup@x.com' }]);
  assert.deepEqual(r.cc, [{ name, address: 'kitchen@x.com' }, { name, address: 'manager@x.com' }]);
});

test('收件人：同一個信箱只出現一次（收件者優先、不分大小寫）；沒有備用窗口或通知信箱也可以', () => {
  const r = buildCustomerRecipients({ ...C, backups: [], notifyEmails: ['MAIN@x.com', 'new@x.com', 'NEW@x.com'] });
  assert.deepEqual(r.to.map((x) => x.address), ['main@x.com']);
  assert.deepEqual(r.cc.map((x) => x.address), ['new@x.com']);
  const none = buildCustomerRecipients({ groupName: 'g', branchName: '', contactEmail: 'a@x.com' });
  assert.deepEqual(none.cc, []);
  assert.equal(none.to[0].name, 'g');
});

test('寄信：副本會記錄下來（沒設定 SMTP 時只記錄，不實際寄出）', async () => {
  const before = sentMails.length;
  const r = buildCustomerRecipients(C);
  await sendMail({ to: r.to, cc: r.cc, subject: '測試', text: '內容' });
  const last = sentMails[sentMails.length - 1];
  assert.equal(sentMails.length, before + 1);
  assert.equal(last.cc.length, 2);
  assert.equal(last.to.length, 2);
});
