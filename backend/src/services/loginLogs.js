import { pool } from '../db.js';

// 登入紀錄（login_logs，SYSADMIN 看的系統紀錄）。寫入失敗不影響登入、登出本身。
// 只記正式帳號（Email 登入）；開發用固定帳號不記。

// result：SUCCESS（登入成功）、WRONG_PASSWORD（帳號不存在或密碼錯誤）、INACTIVE（帳號已停用）
export const recordLogin = ({ userId = null, account, result, sessionId = null }) => pool.query(
  'INSERT INTO login_logs (user_id, account, result, session_id) VALUES ($1::bigint, $2, $3, $4)',
  [userId, String(account ?? '').trim().toLowerCase().slice(0, 200), result, sessionId],
).catch(() => {});

// 登出：回填這次登入的登出時間（每次登入只能回填一次）。沒有按登出、token 過期的就一直是空的
export const recordLogout = (sessionId) => (sessionId
  ? pool.query('UPDATE login_logs SET logout_at = now() WHERE session_id = $1 AND logout_at IS NULL', [sessionId]).catch(() => {})
  : Promise.resolve());