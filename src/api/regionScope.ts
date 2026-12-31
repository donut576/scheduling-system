// 轄區範圍管理（/region-scope）API 呼叫層，只有管理員可用
import apiInstance from './instance';
import type { ApiResponse } from '@/types/common';
import type { RegionScopeData, RegionScopeGroup, Zone } from '@/types/regionScope';

/** 儲存群組送出的內容；新增時不帶 id／expectedUpdatedAt */
export type SaveGroupBody = Omit<RegionScopeGroup, 'id' | 'updatedAt'> & {
  expectedUpdatedAt?: string;
  /** 行政區要從其他大區的群組移入時，必須帶 true 後端才會執行（畫面上已先提示過） */
  confirmOverride?: boolean;
};

export type SaveZoneBody = Omit<Zone, 'id' | 'sortOrder' | 'updatedAt'> & {
  expectedUpdatedAt?: string;
};

export const regionScopeApi = {
  get: (signal?: AbortSignal) =>
    apiInstance.get<ApiResponse<RegionScopeData>>('/region-scope', { signal }),

  createGroup: (body: SaveGroupBody) =>
    apiInstance.post<ApiResponse<RegionScopeGroup>>('/region-scope/groups', body),
  updateGroup: (id: string, body: SaveGroupBody) =>
    apiInstance.put<ApiResponse<RegionScopeGroup>>(`/region-scope/groups/${id}`, body),
  deleteGroup: (id: string, expectedUpdatedAt: string) =>
    apiInstance.delete<ApiResponse<null>>(`/region-scope/groups/${id}`, {
      params: { expectedUpdatedAt },
    }),

  createZone: (body: SaveZoneBody) =>
    apiInstance.post<ApiResponse<Zone>>('/region-scope/zones', body),
  updateZone: (id: string, body: SaveZoneBody) =>
    apiInstance.put<ApiResponse<Zone>>(`/region-scope/zones/${id}`, body),
  setZoneManagers: (id: string, managerIds: string[], expectedUpdatedAt: string) =>
    apiInstance.put<ApiResponse<Zone>>(`/region-scope/zones/${id}/managers`, {
      managerIds,
      expectedUpdatedAt,
    }),
  deleteZone: (id: string, expectedUpdatedAt: string) =>
    apiInstance.delete<ApiResponse<null>>(`/region-scope/zones/${id}`, {
      params: { expectedUpdatedAt },
    }),
};
