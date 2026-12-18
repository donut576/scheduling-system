import { query } from '../db.js';
import { config } from '../config.js';
import { geocodeCustomer } from './geocode.js';

const HOUR_MS = 3600 * 1000;
const MAX_ATTEMPTS = 5;      // 失敗最多重試幾次，避免一直打壞掉的地址
const RETRY_AFTER_HOURS = 6; // 失敗後至少隔幾小時再試
const BATCH = 200;           // 每次排程最多處理幾位

/**
 * 每次排程做三件事：
 *  1. 清掉「已過期」的 Google 座標（條款要求 30 天內必須刪除）
 *  2. 重新查詢「快到期」的座標（到期前 geocodeRefreshAheadDays 天）
 *  3. 補查「待定位」與「失敗且可重試」的客戶
 * 用量到上限就停止，剩下的下次再做。
 */
export const runGeocodeJob = async (opts = {}) => {
  const aheadDays = opts.refreshAheadDays ?? config.geocodeRefreshAheadDays;
  const summary = { purged: 0, refreshed: 0, retried: 0, failed: 0, stoppedByQuota: false };
  // customerIds：只處理指定的客戶（給測試用，避免動到開發資料庫裡的真實客戶）；不給就處理全部
  const only = opts.customerIds ?? null;

  const purged = await query(
    `UPDATE customers SET latitude = NULL, longitude = NULL, geocode_status = 'PENDING', geocode_accuracy = NULL,
       geocode_expires_at = NULL, geocoded_at = NULL
     WHERE geocode_source = 'GOOGLE' AND geocode_expires_at IS NOT NULL AND geocode_expires_at < now()
       AND ($1::bigint[] IS NULL OR id = ANY($1::bigint[]))
     RETURNING id`, [only]);
  summary.purged = purged.rowCount;

  // 先處理最快到期的，再處理待定位／失敗重試
  const todo = await query(
    `SELECT id, 'refresh' AS reason FROM customers
       WHERE is_active AND geocode_source = 'GOOGLE' AND geocode_status IN ('OK','LOW_ACCURACY')
         AND geocode_expires_at <= now() + make_interval(days => $1::int)
         AND ($5::bigint[] IS NULL OR id = ANY($5::bigint[]))
       UNION ALL
     SELECT id, 'retry' AS reason FROM customers
       WHERE is_active AND coalesce(geocode_source, '') <> 'MANUAL' AND address IS NOT NULL AND address <> ''
         AND (geocode_status = 'PENDING'
           OR (geocode_status = 'FAILED' AND geocode_attempts < $2::int
               AND geocode_last_attempt_at < now() - make_interval(hours => $3::int)))
         AND ($5::bigint[] IS NULL OR id = ANY($5::bigint[]))
     LIMIT $4::int`,
    [aheadDays, MAX_ATTEMPTS, RETRY_AFTER_HOURS, BATCH, only]);

  for (const row of todo.rows) {
    const r = await geocodeCustomer(row.id, { source: 'refresh', ...opts.geocode });
    if (r.status === 'QUOTA') { summary.stoppedByQuota = true; break; }
    if (r.status === 'FAILED') summary.failed += 1;
    else if (r.status === 'OK' || r.status === 'LOW_ACCURACY') summary[row.reason === 'refresh' ? 'refreshed' : 'retried'] += 1;
  }
  return summary;
};

let running = false;
/** 啟動排程：啟動 1 分鐘後先跑一次，之後每 geocodeJobIntervalHours 小時一次。沒有金鑰或關閉時不啟動。 */
export const startGeocodeJob = () => {
  if (!config.geocodeJobEnabled || !config.googleGeocodingKey) {
    console.log('[geocode] 定位排程未啟動（未設定 GOOGLE_GEOCODING_API_KEY 或已關閉）');
    return null;
  }
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const s = await runGeocodeJob();
      console.log('[geocode] 排程完成', JSON.stringify(s));
    } catch (err) {
      console.error('[geocode] 排程失敗', err?.message);
    } finally {
      running = false;
    }
  };
  setTimeout(tick, 60 * 1000).unref();
  const timer = setInterval(tick, config.geocodeJobIntervalHours * HOUR_MS);
  timer.unref();
  return timer;
};
