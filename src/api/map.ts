// 地圖用量相關 API 呼叫層
import apiInstance from './instance';
import type { ApiResponse } from '@/types/common';

export interface MapLoadResult {
  /** false 代表本月地圖載入次數已達上限，不應再建立 Google 地圖 */
  allowed: boolean;
  used: number;
  limit: number;
}

export const mapApi = {
  /** 建立 Google 地圖前先登記一次載入；後端會擋住每月上限 */
  reserveLoad: (signal?: AbortSignal) =>
    apiInstance.post<ApiResponse<MapLoadResult>>('/map/loads', undefined, { signal }),
};
