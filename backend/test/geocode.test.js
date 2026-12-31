import test from 'node:test';
import assert from 'node:assert/strict';

// 需要資料庫（已執行 schema.sql 或 migrate-geocoding.sql）。不會呼叫真的 Google：全部用假的 fetch。
// 會新增名稱以 __定位自動測試__ 開頭的客戶，以及用量種類 TEST_GEOCODE 的計數，測試結束都會刪掉。
const { pool } = await import('../src/db.js');
const { buildQueryAddress, parseGoogleResponse, requestGeocode } = await import('../src/utils/googleGeocode.js');
const { reserveUsage, getUsage } = await import('../src/services/apiUsage.js');
const { geocodeCustomer } = await import('../src/services/geocode.js');
const { runGeocodeJob } = await import('../src/services/geocodeJob.js');

const MARK = '__定位自動測試__';
const KIND = 'TEST_GEOCODE';
test.after(async () => {
  await pool.query('DELETE FROM customers WHERE name LIKE $1', [`${MARK}%`]);
  await pool.query('DELETE FROM api_usage WHERE kind = $1', [KIND]);
  await pool.end();
});

const okJson = (lat, lng, type = 'ROOFTOP', extra = {}) => ({
  status: 'OK', results: [{ geometry: { location: { lat, lng }, location_type: type }, ...extra }],
});
const fakeFetch = (json, calls = []) => async (url) => {
  calls.push(String(url));
  return { ok: true, json: async () => json };
};

let groupId;
const newCustomer = async (name, address = '台北市信義區市府路45號', fields = {}) => {
  groupId ??= (await pool.query('SELECT id FROM customer_groups ORDER BY id LIMIT 1')).rows[0].id;
  const r = await pool.query(
    `INSERT INTO customers (group_id, name, city, district, address, geocode_status, geocode_source, latitude, longitude, geocode_expires_at, geocode_attempts, geocode_last_attempt_at)
     VALUES ($1, $2, '台北市', '信義區', $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
    [groupId, `${MARK}${name}`, address, fields.status ?? 'PENDING', fields.source ?? null, fields.lat ?? null, fields.lng ?? null,
      fields.expires ?? null, fields.attempts ?? 0, fields.lastAttempt ?? null]);
  return r.rows[0].id;
};
const row = async (id) => (await pool.query('SELECT * FROM customers WHERE id = $1', [id])).rows[0];
const opts = (fetchImpl, extra = {}) => ({ apiKey: 'test-key', fetchImpl, usageKind: KIND, monthlyLimit: 100, ...extra });

test('buildQueryAddress：去掉樓層室號、補縣市', () => {
  const b = (address, city = '', district = '') => buildQueryAddress({ address, city, district });
  assert.equal(b('台北市士林區中山北路六段77號7F'), '台北市士林區中山北路六段77號');
  assert.equal(b('宜蘭縣宜蘭市南門里民權路二段38巷6號4樓'), '宜蘭縣宜蘭市南門里民權路二段38巷6號');
  assert.equal(b('台北市南港區經貿二路186-1號C棟3樓'), '台北市南港區經貿二路186-1號');
  assert.equal(b('花蓮縣新城鄉順安村草林10之6號'), '花蓮縣新城鄉順安村草林10之6號');
  assert.equal(b('高雄市路竹區路科五路82號B1'), '高雄市路竹區路科五路82號');
  assert.equal(b('中山北路二段39巷3號', '台北市', '中山區'), '台北市中山區中山北路二段39巷3號');
  assert.equal(b('台北市中山區中山路１２３號'), '台北市中山區中山路123號'); // 全形數字
  assert.equal(b(''), '');
});

test('parseGoogleResponse：精度與錯誤', () => {
  const a = parseGoogleResponse(okJson(25.0330001, 121.5654001));
  assert.deepEqual([a.ok, a.lat, a.lng, a.accuracy, a.lowAccuracy], [true, 25.033, 121.5654, 'ROOFTOP', false]);
  assert.equal(parseGoogleResponse(okJson(1, 2, 'RANGE_INTERPOLATED')).lowAccuracy, false);
  assert.equal(parseGoogleResponse(okJson(1, 2, 'APPROXIMATE')).lowAccuracy, true);
  assert.equal(parseGoogleResponse(okJson(1, 2, 'ROOFTOP', { partial_match: true })).lowAccuracy, true);
  assert.deepEqual(parseGoogleResponse({ status: 'ZERO_RESULTS', results: [] }), { ok: false, error: 'ZERO_RESULTS' });
});

test('requestGeocode：網路錯誤與非 200 不丟例外，網址帶 region 與 components', async () => {
  const calls = [];
  await requestGeocode('台北市信義區市府路45號', { apiKey: 'k', fetchImpl: fakeFetch(okJson(1, 2), calls) });
  assert.match(calls[0], /region=tw/);
  assert.match(calls[0], /components=country%3ATW/);
  const boom = async () => { throw new Error('down'); };
  assert.deepEqual(await requestGeocode('x', { apiKey: 'k', fetchImpl: boom }), { ok: false, error: 'NETWORK_ERROR' });
  const http500 = async () => ({ ok: false, status: 500 });
  assert.deepEqual(await requestGeocode('x', { apiKey: 'k', fetchImpl: http500 }), { ok: false, error: 'HTTP_500' });
});

test('reserveUsage：到上限就不再加，同時進來也不會超過', async () => {
  assert.equal(await reserveUsage(KIND, 0), false);
  const results = await Promise.all(Array.from({ length: 10 }, () => reserveUsage(KIND, 3)));
  assert.equal(results.filter(Boolean).length, 3);
  assert.equal(await getUsage(KIND), 3);
  assert.equal(await reserveUsage(KIND, 3), false);
});

test('geocodeCustomer：成功寫回座標、來源、到期日', async () => {
  await pool.query('DELETE FROM api_usage WHERE kind = $1', [KIND]);
  const id = await newCustomer('成功');
  const calls = [];
  const r = await geocodeCustomer(id, opts(fakeFetch(okJson(25.0408, 121.5638), calls)));
  assert.equal(r.status, 'OK');
  const c = await row(id);
  assert.equal(Number(c.latitude), 25.0408);
  assert.equal(c.geocode_source, 'GOOGLE');
  assert.equal(c.geocode_accuracy, 'ROOFTOP');
  const days = (new Date(c.geocode_expires_at) - Date.now()) / 86400000;
  assert.ok(days > 29.9 && days <= 30, `到期日應約 30 天後，實際 ${days}`);
  assert.equal(calls.length, 1);
  assert.equal(await getUsage(KIND), 1);
});

test('geocodeCustomer：低精度、查不到、沒有金鑰、手動座標', async () => {
  const low = await newCustomer('低精度');
  assert.equal((await geocodeCustomer(low, opts(fakeFetch(okJson(23, 121, 'APPROXIMATE'))))).status, 'LOW_ACCURACY');
  assert.equal((await row(low)).geocode_status, 'LOW_ACCURACY');

  const none = await newCustomer('查不到');
  const r = await geocodeCustomer(none, opts(fakeFetch({ status: 'ZERO_RESULTS', results: [] })));
  assert.equal(r.status, 'FAILED');
  const n = await row(none);
  assert.equal(n.geocode_status, 'FAILED');
  assert.equal(n.geocode_attempts, 1);
  assert.equal(n.geocode_error, 'ZERO_RESULTS');

  const noKey = await newCustomer('沒金鑰');
  assert.equal((await geocodeCustomer(noKey, { ...opts(fakeFetch(okJson(1, 2))), apiKey: '' })).reason, 'NO_API_KEY');

  const manual = await newCustomer('手動', undefined, { status: 'MANUAL', source: 'MANUAL', lat: 24.1, lng: 120.6 });
  const calls = [];
  assert.equal((await geocodeCustomer(manual, opts(fakeFetch(okJson(1, 2), calls)))).status, 'MANUAL');
  assert.equal(calls.length, 0);
  assert.equal(Number((await row(manual)).latitude), 24.1);
});

test('geocodeCustomer：已有有效座標時重查失敗，沿用原本座標與狀態；座標已過期才變成失敗', async () => {
  const fail = async () => { throw new Error('boom'); }; // 模擬網路錯誤
  const future = new Date(Date.now() + 10 * 86400 * 1000);
  const valid = await newCustomer('有效座標重查失敗', undefined, { status: 'OK', source: 'GOOGLE', lat: 25.0335, lng: 121.5301, expires: future });
  const r = await geocodeCustomer(valid, opts(fail));
  assert.equal(r.status, 'FAILED');
  const v = await row(valid);
  assert.equal(v.geocode_status, 'OK');
  assert.equal(Number(v.latitude), 25.0335);
  assert.equal(v.geocode_error, 'NETWORK_ERROR');
  assert.equal(v.geocode_attempts, 1);

  const past = new Date(Date.now() - 86400 * 1000);
  const expired = await newCustomer('過期座標重查失敗', undefined, { status: 'OK', source: 'GOOGLE', lat: 25.0335, lng: 121.5301, expires: past });
  await geocodeCustomer(expired, opts(fail));
  assert.equal((await row(expired)).geocode_status, 'FAILED');
});

test('geocodeCustomer：用量到上限就不呼叫 Google，客戶維持待定位', async () => {
  await pool.query('DELETE FROM api_usage WHERE kind = $1', [KIND]);
  const id = await newCustomer('超量');
  const calls = [];
  const r = await geocodeCustomer(id, opts(fakeFetch(okJson(1, 2), calls), { monthlyLimit: 0 }));
  assert.equal(r.status, 'QUOTA');
  assert.equal(calls.length, 0);
  assert.equal((await row(id)).geocode_status, 'PENDING');
});

test('geocodeCustomer：排程（refresh）只能用到上限的一部分，即時查詢可以用滿', async () => {
  await pool.query('DELETE FROM api_usage WHERE kind = $1', [KIND]);
  const a = await newCustomer('比例A');
  const b = await newCustomer('比例B');
  const o = (src) => opts(fakeFetch(okJson(25, 121)), { monthlyLimit: 10, refreshShare: 0.1, source: src });
  assert.equal((await geocodeCustomer(a, o('refresh'))).status, 'OK');     // 上限 10 × 0.1 = 1 次
  assert.equal((await geocodeCustomer(b, o('refresh'))).status, 'QUOTA');  // refresh 已用完自己的份額
  assert.equal((await geocodeCustomer(b, o('user'))).status, 'OK');        // 即時查詢仍可用
});

test('geocodeCustomer：查詢期間地址被改了，這次結果作廢', async () => {
  await pool.query('DELETE FROM api_usage WHERE kind = $1', [KIND]);
  const id = await newCustomer('改地址');
  const changeDuring = async () => {
    await pool.query('UPDATE customers SET address = $2 WHERE id = $1', [id, '台北市信義區松高路1號']);
    return { ok: true, json: async () => okJson(25.0, 121.0) };
  };
  await geocodeCustomer(id, opts(changeDuring));
  const c = await row(id);
  assert.equal(c.latitude, null);
  assert.equal(c.geocode_status, 'PENDING');
});

test('runGeocodeJob：清掉過期座標、重查快到期、補查待定位，失敗過多次不再重試', async () => {
  await pool.query('DELETE FROM api_usage WHERE kind = $1', [KIND]);
  const expired = await newCustomer('已過期', undefined, { status: 'OK', source: 'GOOGLE', lat: 25.1, lng: 121.1, expires: new Date(Date.now() - 3600 * 1000) });
  const soon = await newCustomer('快到期', undefined, { status: 'OK', source: 'GOOGLE', lat: 25.2, lng: 121.2, expires: new Date(Date.now() + 2 * 86400 * 1000) });
  const fresh = await newCustomer('還很新', undefined, { status: 'OK', source: 'GOOGLE', lat: 25.3, lng: 121.3, expires: new Date(Date.now() + 20 * 86400 * 1000) });
  const manual = await newCustomer('手動座標', undefined, { status: 'MANUAL', source: 'MANUAL', lat: 25.4, lng: 121.4 });
  const tooMany = await newCustomer('失敗太多次', undefined, { status: 'FAILED', attempts: 5, lastAttempt: new Date(Date.now() - 86400 * 1000) });

  const calls = [];
  const summary = await runGeocodeJob({ customerIds: [expired, soon, fresh, manual, tooMany], geocode: opts(fakeFetch(okJson(24.9, 121.9), calls), { monthlyLimit: 1000, refreshShare: 1 }) });
  assert.equal(summary.purged, 1);
  // 已過期的先被清掉變成待定位，之後和快到期的一起被查詢；其他兩位不會被查
  assert.equal((await row(expired)).geocode_status, 'OK');
  assert.equal(Number((await row(soon)).latitude), 24.9);
  assert.equal(Number((await row(fresh)).latitude), 25.3);
  assert.equal(Number((await row(manual)).latitude), 25.4);
  assert.equal((await row(tooMany)).geocode_status, 'FAILED');
});
