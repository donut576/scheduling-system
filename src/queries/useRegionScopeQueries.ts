/**
 * 轄區範圍頁的 React Query hooks（串接後端 /region-scope）。
 *
 * - 每次寫入成功後重新抓整份資料：儲存群組時，被搬走行政區的其他群組、以及版本時間（updatedAt）都會跟著變。
 * - 版本衝突（409，有別人同時修改）：顯示後端訊息並重新抓資料，使用者看到最新內容後再改。
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import { message } from 'antd';
import { regionScopeApi } from '@/api/regionScope';
import { regionKeys } from './useRegionQueries';
import { customerKeys } from './useCustomerQueries';
import { taskKeys } from './useTaskQueries';
import { scheduleKeys } from './useScheduleQueries';
import type { RegionScopeData, RegionScopeGroup, Zone } from '@/types/regionScope';

export const regionScopeKeys = {
  all: ['region-scope'] as const,
};

/** 取得大區、群組與可指派人員 */
export function useRegionScope() {
  return useQuery<RegionScopeData>({
    queryKey: regionScopeKeys.all,
    queryFn: async ({ signal }) => (await regionScopeApi.get(signal)).data.data,
  });
}

// 版本衝突（40901）、需確認（40902）後端回 409，共用攔截器沒有處理，這裡顯示訊息。
// 400／422 等其他錯誤已由共用攔截器顯示，不重複提示。
function notifyConflict(error: unknown) {
  if (axios.isAxiosError(error) && error.response?.status === 409) {
    message.error(error.response.data?.message || '資料已被其他人更新，請重新整理後再修改');
  }
}

function useWrite<TInput>(run: (input: TInput) => Promise<unknown>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: run,
    onSuccess: () => {
      // 其他頁面的轄區下拉選單（useRegionAreas）快取 10 分鐘，這裡改了就要一起重抓
      void qc.invalidateQueries({ queryKey: regionKeys.all });
      // 客戶的責任轄區、任務與班表的轄區名稱和顏色都依轄區範圍算出來，也要重抓
      void qc.invalidateQueries({ queryKey: customerKeys.all });
      void qc.invalidateQueries({ queryKey: taskKeys.all });
      void qc.invalidateQueries({ queryKey: scheduleKeys.all });
      return qc.invalidateQueries({ queryKey: regionScopeKeys.all });
    },
    onError: (error) => {
      notifyConflict(error);
      // 衝突或資料已變動時，重新抓一次讓畫面回到最新狀態
      void qc.invalidateQueries({ queryKey: regionScopeKeys.all });
    },
  });
}

/** 新增或更新群組（沒有 updatedAt 代表新增）。畫面已提示過跨大區移入，所以固定帶 confirmOverride */
export const useSaveGroup = () =>
  useWrite<RegionScopeGroup>(async (group) => {
    const { id, updatedAt, ...rest } = group;
    const body = { ...rest, confirmOverride: true };
    return updatedAt
      ? regionScopeApi.updateGroup(id, { ...body, expectedUpdatedAt: updatedAt })
      : regionScopeApi.createGroup(body);
  });

/** 刪除群組（資料庫端為停用，不是真的刪除） */
export const useDeleteGroup = () =>
  useWrite<RegionScopeGroup>((group) =>
    regionScopeApi.deleteGroup(group.id, group.updatedAt ?? ''),
  );

/** 新增或更新大區；互看的大區後端會同步到對方 */
export const useSaveZone = () =>
  useWrite<Zone>(async (zone) => {
    const body = {
      name: zone.name,
      leaderScope: zone.leaderScope,
      managerIds: zone.managerIds,
      peerZoneIds: zone.peerZoneIds,
    };
    return zone.updatedAt
      ? regionScopeApi.updateZone(zone.id, { ...body, expectedUpdatedAt: zone.updatedAt })
      : regionScopeApi.createZone(body);
  });

/** 刪除大區（底下沒有群組時才可刪除） */
export const useDeleteZone = () =>
  useWrite<Zone>((zone) => regionScopeApi.deleteZone(zone.id, zone.updatedAt ?? ''));

/** 直接在大區表格內修改副理 */
export const useSetZoneManagers = () =>
  useWrite<{ zone: Zone; managerIds: string[] }>(({ zone, managerIds }) =>
    regionScopeApi.setZoneManagers(zone.id, managerIds, zone.updatedAt ?? ''),
  );
