/**
 * 轄區範圍模組路由設定
 *
 * 定義 /region-scope 路由，需具備 system:settings 權限（僅管理員）才能進入。
 */
import { lazy } from 'react';
import type { RouteObject } from 'react-router-dom';
import { RouteGuard } from '@/routes/guards';

const RegionScopePage = lazy(() => import('@/pages/region-scope/index'));

export const regionScopeRoutes: RouteObject[] = [
  {
    path: '/region-scope',
    element: (
      <RouteGuard requiredPermissions={['system:settings']}>
        <RegionScopePage />
      </RouteGuard>
    ),
  },
];
