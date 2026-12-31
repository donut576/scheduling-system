import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { config } from '../config.js';
import { DEV_USERS } from '../data/devUsers.js';
import { signToken } from '../utils/token.js';
import { requireAuthAllowMustChange } from '../middleware/auth.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ok, AppError, ERROR_CODES } from '../utils/response.js';
import { pool } from '../db.js';
import { loginWithDb, getDbProfile, changePassword } from '../services/auth.js';
import { recordLogout } from '../services/loginLogs.js';
import { ensurePermissions, permissionsOf } from '../services/permissions.js';
import { requestPasswordReset, getResetTokenInfo, resetPasswordWithToken } from '../services/passwordReset.js';

export const authRouter = Router();

// 對齊前端 UserProfile：{ id, name, employeeNo, role, permissions, mustChangePassword }
// 固定帳號的 id 是寫死的（例：staff = '4'），和資料庫 users.id 不一定一樣；前端用 id 去比對「指派給我的任務」，
// 所以回傳給前端的 id 以資料庫（依員工編號）為準，資料庫沒有這個員工才用寫死的 id。token 裡的 sub 不變。
const toDevProfile = async (u) => ({
    id: (await pool.query('SELECT id::text AS id FROM users WHERE employee_no = $1', [u.employeeNo])).rows[0]?.id ?? `dev-${u.id}`,
  name: u.name,
  employeeNo: u.employeeNo,
  role: u.role,
  permissions: permissionsOf(u.role),
  mustChangePassword: false,
});

// 登入：Email + 密碼，查資料庫。
// ENABLE_DEV_LOGIN=true 時，開發用固定帳號（admin/manager/…）仍可登入，測試與 demo 不受影響；正式環境請關閉。
authRouter.post('/auth/login', asyncHandler(async (req, res) => {
  const { account, password } = req.body || {};
  if (typeof account !== 'string' || typeof password !== 'string' || !account.trim() || !password) {
    throw new AppError(422, ERROR_CODES.VALIDATION_ERROR, '請輸入 Email 與密碼');
  }
  await ensurePermissions(); // 登入回傳的權限清單來自資料庫
  if (config.enableDevLogin) {
    const dev = DEV_USERS.find((u) => u.account === account && u.password === password);
    if (dev) {
      const accessToken = signToken({ sub: dev.id, role: dev.role, no: dev.employeeNo }, config.jwtSecret, config.tokenTtlSec);
      return ok(res, { accessToken, expiresIn: config.tokenTtlSec, user: await toDevProfile(dev) });
    }
  }
  // sid：這次登入的編號，登入紀錄（login_logs.session_id）與登出時回填登出時間用
  const sid = randomUUID();
  const user = await loginWithDb(account, password, sid);
  const accessToken = signToken({ sub: user.id, role: user.role, no: user.employeeNo, src: 'db', sid }, config.jwtSecret, config.tokenTtlSec);
  ok(res, { accessToken, expiresIn: config.tokenTtlSec, user });
}));

// 登出：在登入紀錄回填登出時間（token 本身仍到期才失效；前端會清掉 token）。開發用固定帳號沒有紀錄，直接回成功
authRouter.post('/auth/logout', requireAuthAllowMustChange, asyncHandler(async (req, res) => {
  if (req.user.src === 'db') await recordLogout(req.user.sid);
  ok(res, null, '已登出');
}));

authRouter.get('/auth/profile', requireAuthAllowMustChange, asyncHandler(async (req, res) => {
  if (req.user.src === 'db') return ok(res, await getDbProfile(req.user.sub));
  const dev = DEV_USERS.find((u) => u.id === req.user.sub);
  if (!dev) throw new AppError(401, ERROR_CODES.TOKEN_EXPIRED, '登入已過期，請重新登入');
  ok(res, await toDevProfile(dev));
}));

// 使用者自己改密碼（含首次登入被要求改密碼）。固定帳號（dev）沒有資料庫密碼，不能改。
authRouter.post('/auth/change-password', requireAuthAllowMustChange, asyncHandler(async (req, res) => {
  if (req.user.src !== 'db') {
    throw new AppError(422, ERROR_CODES.VALIDATION_ERROR, '固定登入帳號不能變更密碼');
  }
  const { currentPassword, newPassword } = req.body || {};
  await changePassword(req.user.sub, currentPassword, newPassword);
  ok(res, null, '密碼已更新');
}));

// 忘記密碼（寄信重設）。三支都不需要登入。
// 不論Email存不存在都回同一句話，避免被拿來探測帳號。
authRouter.post('/auth/forgot-password', asyncHandler(async (req, res) => {
  await requestPasswordReset((req.body || {}).account);
  ok(res, null, '若此 Email 存在，重設信已寄出，請到信箱收信');
}));

// 開啟連結時先確認連結還有效，並取得 Email 顯示在畫面上
authRouter.get('/auth/reset-password/check', asyncHandler(async (req, res) => {
  ok(res, await getResetTokenInfo(req.query.token));
}));

authRouter.post('/auth/reset-password', asyncHandler(async (req, res) => {
  const { token, newPassword } = req.body || {};
  await resetPasswordWithToken(token, newPassword);
  ok(res, null, '密碼已更新，請用新密碼登入');
}));
