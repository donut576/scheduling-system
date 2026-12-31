// 待處理客戶（Pending Customer）相關 API 呼叫層
// 提供待處理客戶清單查詢、新增、更新，以及轉換為正式任務等操作
import apiInstance from './instance';
import { fetchAllPages } from './fetchAllPages';
import type { PendingCustomer } from '@/types/customer';
import type { ApiResponse, PaginatedResponse } from '@/types/common';
import type { RecurrenceRule, TaskType } from '@/types/task';

// 查詢待處理客戶清單所需的參數
export interface PendingCustomerListParams {
  page?: number; // 目前頁碼
  pageSize?: number; // 每頁筆數
  status?: string; // 依狀態篩選
  groupId?: string; // 依客戶群組篩選
  branchId?: string; // 依分店篩選
  startDate?: string; // 開始日期
  endDate?: string; // 結束日期
  ownRegionsOnly?: boolean; // 主任：只列自己負責轄區的待排任務（其他角色後端忽略）
}

// 新增或編輯待處理客戶時使用的表單資料結構
export interface PendingCustomerFormData {
  groupId: string; // 客戶群組 id
  branchId: string; // 分店/據點 id
  taskType?: TaskType; // 任務類型
  date?: string; // 排班日期
  startTime?: string; // 開始時間
  endTime?: string; // 結束時間
  headcount: number; // 需求人數
  shift?: string; // 班別（有帶轄區時由後端決定）
  regionId?: string; // 轄區 id
  route?: string; // 路次
  contents?: string[]; // 工作內容
  otherContentNote?: string; // 其他內容說明
  assignees?: { employeeId: string; employeeName: string }[]; // 指派人員
  recurrenceRule?: RecurrenceRule; // 週期規則
  remarks?: string; // 備註
}

// 將待處理客戶轉換為正式任務時所需的資料結構
export interface ConvertToTaskData {
  taskType?: TaskType; // 任務類型
  date: string; // 任務日期
  startTime: string; // 開始時間
  endTime: string; // 結束時間
  shift?: string; // 班別（有帶轄區時由後端決定）
  regionId?: string; // 轄區 id
  headcount: number; // 需求人數
  route?: string; // 路次
  contents?: string[]; // 工作內容
  otherContentNote?: string; // 其他內容說明
  assignees?: { employeeId: string; employeeName: string }[]; // 指派人員
  recurrenceRule?: RecurrenceRule; // 週期規則
  remarks?: string; // 備註
}

export const pendingCustomerApi = {
  // 取得分頁待處理客戶清單
  list: (params: PendingCustomerListParams, signal?: AbortSignal) =>
    fetchAllPages(
      (p: PendingCustomerListParams) =>
        apiInstance.get<ApiResponse<PaginatedResponse<PendingCustomer>>>('/pending-customers', {
          params: p,
          signal,
        }),
      params,
    ),

  // 新增一筆待處理客戶資料
  create: (data: PendingCustomerFormData) =>
    apiInstance.post<ApiResponse<PendingCustomer>>('/pending-customers', data),

  // 更新指定 id 的待處理客戶資料（部分欄位更新）
  update: (id: string, data: Partial<PendingCustomerFormData>) =>
    apiInstance.patch<ApiResponse<PendingCustomer>>(`/pending-customers/${id}`, data),

  // 將指定 id 的待處理客戶轉換為正式任務
  convert: (id: string, data: ConvertToTaskData) =>
    apiInstance.post<ApiResponse<null>>(`/pending-customers/${id}/convert`, data),

  // 刪除指定 id 的待處理客戶
  delete: (id: string) => apiInstance.delete<ApiResponse<null>>(`/pending-customers/${id}`),
};
