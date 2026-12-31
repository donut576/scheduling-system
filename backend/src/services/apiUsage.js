import { query } from '../db.js';

// Google 以太平洋時間的月份計費，所以用同一個時區算「這個月」
const MONTH_SQL = `date_trunc('month', now() AT TIME ZONE 'America/Los_Angeles')::date`;

/**
 * 登記一次 API 使用；還沒到上限就加 1 並回 true，已到上限回 false（不加）。
 * 用單一 SQL 完成，多個請求同時進來也不會超過上限。
 */
export const reserveUsage = async (kind, limit) => {
  if (!(limit > 0)) return false;
  const r = await query(
    `INSERT INTO api_usage (month, kind, used) VALUES (${MONTH_SQL}, $1, 1)
     ON CONFLICT (month, kind) DO UPDATE SET used = api_usage.used + 1, updated_at = now()
       WHERE api_usage.used < $2
     RETURNING used`,
    [kind, limit],
  );
  if (r.rowCount === 0) return false;
  // 每日用量（只記有算進上限的那幾次；日期以台灣時間算）。記失敗不影響呼叫
  await query(
    `INSERT INTO api_usage_daily (day, kind, used) VALUES ((now() AT TIME ZONE 'Asia/Taipei')::date, $1, 1)
     ON CONFLICT (day, kind) DO UPDATE SET used = api_usage_daily.used + 1, updated_at = now()`,
    [kind],
  ).catch(() => {});
  return true;
};

/** 這個月某種服務已用幾次 */
export const getUsage = async (kind) => {
  const r = await query(`SELECT used FROM api_usage WHERE month = ${MONTH_SQL} AND kind = $1`, [kind]);
  return r.rows[0]?.used ?? 0;
};
