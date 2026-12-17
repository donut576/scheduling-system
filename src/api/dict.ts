// 下拉選單字典 API 呼叫層：選項由後端從資料庫讀出
import apiInstance from './instance';
import type { ApiResponse, SelectOption } from '@/types/common';

/** GET /dict 的回應 */
export interface DictData {
  taskTypes: SelectOption[];
  shifts: SelectOption[];
  routes: SelectOption[];
  contents: SelectOption[];
  licenses: SelectOption[];
  positions: SelectOption[];
}

export const dictApi = {
  get: () => apiInstance.get<ApiResponse<DictData>>('/dict'),
};
