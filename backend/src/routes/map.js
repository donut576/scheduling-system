import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ok, AppError, ERROR_CODES } from '../utils/response.js';
import { config } from '../config.js';
import { reserveUsage, getUsage } from '../services/apiUsage.js';

export const mapRouter = Router();

// 前端每次要建立 Google 地圖前先呼叫一次：還沒到每月上限就登記一次並回 allowed:true；到上限回 allowed:false，
// 前端就不載入 Google 地圖（改顯示說明），避免超過免費額度。
mapRouter.post('/map/loads', requireAuth, asyncHandler(async (req, res) => {
  const limit = config.mapLoadMonthlyLimit;
  const allowed = await reserveUsage('MAP_LOAD', limit);
  return ok(res, { allowed, used: await getUsage('MAP_LOAD'), limit });
}));

// 本月用量（只有管理員看得到）
mapRouter.get('/map/usage', requireAuth, asyncHandler(async (req, res) => {
  if (req.user.role !== 'ADMIN') throw new AppError(403, ERROR_CODES.FORBIDDEN, '只有管理員可以查看用量');
  return ok(res, {
    geocode: { used: await getUsage('GEOCODE'), limit: config.geocodeMonthlyLimit },
    mapLoad: { used: await getUsage('MAP_LOAD'), limit: config.mapLoadMonthlyLimit },
  });
}));
