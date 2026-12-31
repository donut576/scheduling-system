import test from 'node:test';
import assert from 'node:assert/strict';
import { validateBody, restrictionsFrom, resolveArea } from '../src/services/customerWrite.js';

// 不需要資料庫：只測欄位驗證與整理
const BASE = {
  groupName: '測試集團', branchName: '分店', city: '台北市', district: '內湖區', address: '台北市內湖區舊宗路一段268號',
  contactName: '王大明', contactPhone: '02-1234-5678', contactEmail: 'wang@example.com',
};
const bad = (raw, opts = { partial: false }) => assert.throws(() => validateBody(raw, opts), (e) => e.status === 422);

test('客戶電話下方的手機號碼：選填，會保留', () => {
  assert.equal(validateBody({ ...BASE, contactMobile: '0912-345-678' }, { partial: false }).contactMobile, '0912-345-678');
  assert.equal(validateBody(BASE, { partial: false }).contactMobile, undefined);
});

test('證照限制可複選：需專技、需一般安全衛生6小時、其他；都不選＝無；不再接受需施藥', () => {
  const ok = (extra) => validateBody({ ...BASE, ...extra }, { partial: false });
  assert.deepEqual(ok({ licenseRestrictions: ['PROFESSIONAL', 'SAFETY_6HR'] }).licenseRestrictions, ['PROFESSIONAL', 'SAFETY_6HR']);
  assert.deepEqual(ok({ licenseRestrictions: [] }).licenseRestrictions, []);
  assert.deepEqual(ok({ licenseRestrictions: ['NONE'] }).licenseRestrictions, ['NONE']); // 舊格式的「無」，寫入時會整理成空清單
  assert.deepEqual(restrictionsFrom(ok({ licenseRestrictions: ['NONE'] })), []);
  assert.deepEqual(restrictionsFrom(ok({ licenseRestrictions: ['SAFETY_6HR', 'CUSTOM', 'PROFESSIONAL'], licenseRestrictionNote: '需施藥' })), ['PROFESSIONAL', 'SAFETY_6HR', 'CUSTOM']);
  bad({ ...BASE, licenseRestrictions: ['CUSTOM'] }); // 其他要填說明
  bad({ ...BASE, licenseRestrictions: ['PROFESSIONAL', 'CUSTOM'] }); // 複選時也一樣
  bad({ ...BASE, licenseRestrictions: ['PEST_CONTROL'] });
  assert.equal(restrictionsFrom({ requiredLicenses: ['SAFETY_6HR'] })[0], 'SAFETY_6HR');
});

test('備用窗口只有一位：姓名、電話／手機、信箱都要填；整位留白會略過；兩位以上會被擋', () => {
  const one = { name: '李小華', phone: '0922-111-222', email: 'lee@example.com' };
  assert.deepEqual(validateBody({ ...BASE, backups: [one] }, { partial: false }).backups, [one]);
  assert.deepEqual(validateBody({ ...BASE, backups: [{ name: '', phone: '', email: '' }] }, { partial: false }).backups, []);
  bad({ ...BASE, backups: [{ name: '李小華', phone: '', email: 'lee@example.com' }] }); // 缺電話
  bad({ ...BASE, backups: [{ name: '李小華', phone: '0922', email: 'not-an-email' }] });
  bad({ ...BASE, backups: [one, { name: '張三', phone: '02-2222-3333', email: 'zhang@example.com' }] }); // 只能一位
  bad({ ...BASE, contactName: undefined, backups: [one] }); // 要先有主要聯絡人
});

test('備用窗口：沒帶欄位＝不動；帶空陣列＝清空；舊欄位（backupName…）視為一位', () => {
  assert.equal(validateBody(BASE, { partial: false }).backups, undefined);
  assert.deepEqual(validateBody({ ...BASE, backups: [] }, { partial: false }).backups, []);
  assert.deepEqual(validateBody({ ...BASE, backupName: '', backupPhone: '', backupEmail: '' }, { partial: false }).backups, []);
  const one = validateBody({ ...BASE, backupName: '李小華', backupPhone: '0922-111-222', backupEmail: 'lee@example.com' }, { partial: false }).backups;
  assert.deepEqual(one, [{ name: '李小華', phone: '0922-111-222', email: 'lee@example.com' }]);
});

test('縣市、行政區不用填（從地址解析）；只帶其中一個才算錯', () => {
  const { city, district, ...noArea } = BASE;
  assert.doesNotThrow(() => validateBody(noArea, { partial: false }));
  bad({ ...noArea, city: '台北市' });
  bad({ ...noArea, address: undefined });
});

test('決定縣市行政區：有帶就用帶的；沒帶從地址解析；修改時地址沒變沿用原值，地址改了解析不出來要擋', async () => {
  const q = async () => ({ rows: [
    { city: '台北市', district: '內湖區', region: '北早' },
    { city: '台北市', district: '信義區', region: '北早' },
  ] });
  const old = { city: '台北市', district: '內湖區', address: '台北市內湖區瑞光路588號' };
  assert.deepEqual(await resolveArea(q, { address: '台北市信義區市府路45號' }, null), { city: '台北市', district: '信義區' });
  assert.deepEqual(await resolveArea(q, { city: '台北市', district: '內湖區', address: 'x' }, null), { city: '台北市', district: '內湖區' });
  assert.deepEqual(await resolveArea(q, { address: old.address }, old), { city: '台北市', district: '內湖區' });
  assert.deepEqual(await resolveArea(q, { address: '台北市信義區市府路45號' }, old), { city: '台北市', district: '信義區' });
  // 不在轄區規則內、但是台灣真實的縣市行政區：照樣解析出來（之後到轄區範圍新增群組）
  assert.deepEqual(await resolveArea(q, { address: '高雄市前鎮區成功路1號' }, null), { city: '高雄市', district: '前鎮區' });
  await assert.rejects(() => resolveArea(q, { address: '火星市某區成功路1號' }, null), (e) => e.status === 422);
  await assert.rejects(() => resolveArea(q, { address: '火星市某區成功路1號' }, old), (e) => e.status === 422);
});

test('通知信箱：陣列或整段文字（Excel 整欄貼上）都可以；轉小寫、去重複；沒帶＝不動；空＝清空', () => {
  const v = (extra) => validateBody({ ...BASE, ...extra }, { partial: false }).notifyEmails;
  assert.equal(v({}), undefined);
  assert.deepEqual(v({ notifyEmails: [] }), []);
  assert.deepEqual(v({ notifyEmails: '' }), []);
  assert.deepEqual(v({ notifyEmails: ['A@x.com', 'b@x.com', 'a@X.com'] }), ['a@x.com', 'b@x.com']);
  assert.deepEqual(v({ notifyEmails: 'a@x.com\r\nb@x.com;c@x.com, d@x.com  e@x.com\n\n' }), ['a@x.com', 'b@x.com', 'c@x.com', 'd@x.com', 'e@x.com']);
});

test('通知信箱：格式錯誤、超過 50 個、不是清單都回 422，並指出是哪一筆', () => {
  bad({ ...BASE, notifyEmails: ['ok@x.com', 'not-an-email'] });
  bad({ ...BASE, notifyEmails: 123 });
  const many = Array.from({ length: 51 }, (_, i) => `a${i}@x.com`);
  bad({ ...BASE, notifyEmails: many });
  assert.equal(validateBody({ ...BASE, notifyEmails: many.slice(0, 50) }, { partial: false }).notifyEmails.length, 50);
  assert.throws(() => validateBody({ ...BASE, notifyEmails: ['ok@x.com', 'bad'] }, { partial: false }),
    (e) => e.status === 422 && JSON.stringify(e).includes('notifyEmails[1]'));
});
