import { query } from '../db.js';
import { config } from '../config.js';
import { buildQueryAddress, requestGeocode } from '../utils/googleGeocode.js';
import { reserveUsage } from './apiUsage.js';

/**
 * 替一位客戶查座標並寫回資料庫。
 *  - 不丟例外：失敗只記在 geocode_status／geocode_error，不能擋住客戶資料的儲存
 *  - 呼叫 Google 前先登記用量，到上限就不呼叫（客戶維持待定位）
 *  - source：'user'（新增／修改地址、手動重試）可用到上限；'refresh'（排程）只能用到上限的一部分，留額度給即時查詢
 *  - 要在資料庫交易之外呼叫（呼叫外部服務可能很慢，不要卡住交易）
 * 回傳 { status }：OK／LOW_ACCURACY／FAILED／SKIPPED（沒有金鑰、地址空白、客戶不存在或已停用）／QUOTA（用量到上限）／MANUAL（手動座標不查）
 */
export const geocodeCustomer = async (customerId, opts = {}) => {
  const {
    source = 'user',
    apiKey = config.googleGeocodingKey,
    fetchImpl,
    usageKind = 'GEOCODE',
    monthlyLimit = config.geocodeMonthlyLimit,
    refreshShare = config.geocodeRefreshShare,
    ttlDays = config.geocodeTtlDays,
  } = opts;
  if (!apiKey) return { status: 'SKIPPED', reason: 'NO_API_KEY' };

  const found = await query(
    'SELECT id, address, city, district, geocode_source FROM customers WHERE id = $1::bigint AND is_active', [customerId]);
  const c = found.rows[0];
  if (!c) return { status: 'SKIPPED', reason: 'NOT_FOUND' };
  if (c.geocode_source === 'MANUAL') return { status: 'MANUAL' };
  const queryAddress = buildQueryAddress({ address: c.address, city: c.city, district: c.district });
  if (!queryAddress) return { status: 'SKIPPED', reason: 'NO_ADDRESS' };

  const limit = source === 'refresh' ? Math.floor(monthlyLimit * refreshShare) : monthlyLimit;
  if (!(await reserveUsage(usageKind, limit))) return { status: 'QUOTA' };

  const r = await requestGeocode(queryAddress, { apiKey, fetchImpl });
  // 查詢期間地址如果又被改了，這次結果作廢（下一次修改會再排一次查詢）
  const sameAddress = 'address IS NOT DISTINCT FROM $2::text';
  if (!r.ok) {
    await query(
      `UPDATE customers SET geocode_status = 'FAILED', geocode_error = $3, geocode_attempts = geocode_attempts + 1,
         geocode_last_attempt_at = now() WHERE id = $1::bigint AND ${sameAddress}`,
      [customerId, c.address, r.error]);
    if (r.error === 'REQUEST_DENIED') console.error('[geocode] Google 拒絕請求（REQUEST_DENIED）：請檢查後端金鑰是否啟用 Geocoding API、帳單與 IP 限制');
    return { status: 'FAILED', error: r.error };
  }
  const status = r.lowAccuracy ? 'LOW_ACCURACY' : 'OK';
  await query(
    `UPDATE customers SET latitude = $3, longitude = $4, geocode_status = $5, geocode_source = 'GOOGLE', geocode_accuracy = $6,
       geocoded_at = now(), geocode_expires_at = now() + make_interval(days => $7::int),
       geocode_attempts = 0, geocode_last_attempt_at = now(), geocode_error = NULL
     WHERE id = $1::bigint AND ${sameAddress}`,
    [customerId, c.address, r.lat, r.lng, status, r.accuracy, ttlDays]);
  return { status, accuracy: r.accuracy };
};

/** 儲存客戶後在背景查座標：不等結果、不影響回應；任何錯誤只印 log */
export const scheduleGeocode = (customerId) => {
  setImmediate(() => {
    geocodeCustomer(customerId).catch((err) => console.error('[geocode] 背景定位失敗', customerId, err?.message));
  });
};
