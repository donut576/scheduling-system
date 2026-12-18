import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { requirePermission } from '../middleware/permission.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ok } from '../utils/response.js';
import { getRegionScope, saveGroup, deleteGroup, previewGroup, saveZone, setZoneManagers, deleteZone } from '../services/regionScope.js';

export const regionScopeRouter = Router();

// 轄區範圍管理只有管理員（system:settings）。權限一律在後端判斷。
const admin = [requireAuth, requirePermission('system:settings')];

regionScopeRouter.get('/region-scope', ...admin, asyncHandler(async (req, res) => ok(res, await getRegionScope())));

// 影響預覽：儲存前顯示受影響的客戶、員工、任務數（不寫入）。放在 :id 路由之前。
regionScopeRouter.post('/region-scope/groups/preview', ...admin,
  asyncHandler(async (req, res) => ok(res, await previewGroup(req.user, null, req.body))));
regionScopeRouter.post('/region-scope/groups/:id/preview', ...admin,
  asyncHandler(async (req, res) => ok(res, await previewGroup(req.user, req.params.id, req.body))));

regionScopeRouter.post('/region-scope/groups', ...admin,
  asyncHandler(async (req, res) => ok(res, await saveGroup(req.user, null, req.body), '群組已建立')));
regionScopeRouter.put('/region-scope/groups/:id', ...admin,
  asyncHandler(async (req, res) => ok(res, await saveGroup(req.user, req.params.id, req.body), '群組已更新')));
regionScopeRouter.delete('/region-scope/groups/:id', ...admin,
  asyncHandler(async (req, res) => ok(res, await deleteGroup(req.user, req.params.id, req.query.expectedUpdatedAt), '群組已刪除')));

regionScopeRouter.post('/region-scope/zones', ...admin,
  asyncHandler(async (req, res) => ok(res, await saveZone(req.user, null, req.body), '大區已建立')));
regionScopeRouter.put('/region-scope/zones/:id', ...admin,
  asyncHandler(async (req, res) => ok(res, await saveZone(req.user, req.params.id, req.body), '大區已更新')));
regionScopeRouter.put('/region-scope/zones/:id/managers', ...admin,
  asyncHandler(async (req, res) => ok(res, await setZoneManagers(req.user, req.params.id, req.body?.managerIds, req.body?.expectedUpdatedAt), '副理已更新')));
regionScopeRouter.delete('/region-scope/zones/:id', ...admin,
  asyncHandler(async (req, res) => ok(res, await deleteZone(req.user, req.params.id, req.query.expectedUpdatedAt), '大區已刪除')));
