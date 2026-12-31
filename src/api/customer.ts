// 客戶（Customer）相關 API 呼叫層
// 提供客戶清單查詢、群組查詢、新增、更新與刪除等操作
import apiInstance from './instance';
import { fetchAllPages } from './fetchAllPages';
import type { BackupContact, Customer, CustomerGroup } from '@/types/customer';
import type { ApiResponse, PaginatedResponse } from '@/types/common';

// 查詢客戶清單所需的參數
export interface CustomerListParams {
  page?: number; // 目前頁碼
  pageSize?: number; // 每頁筆數
  keyword?: string; // 關鍵字搜尋
  ownRegionsOnly?: boolean; // 主任：只列自己負責群組的客戶（客戶頁用；其他角色後端忽略）
}

// 新增或編輯客戶時使用的表單資料結構
export interface CustomerFormData {
  groupName: string; // 客戶群組名稱
  branchName: string; // 分店/據點名稱
  city?: string; // 縣市（與行政區一起決定所屬群組）
  district?: string; // 行政區
  address: string; // 地址
  latitude?: number; // 緯度（用於地圖顯示）
  longitude?: number; // 經度（用於地圖顯示）
  contactName: string; // 聯絡人姓名
  contactPhone: string; // 聯絡人電話
  contactMobile?: string; // 聯絡人手機（選填）
  contactEmail?: string; // 聯絡人信箱（必填）
  backups?: BackupContact[]; // 備用窗口，只有一位（選填；姓名、電話／手機、信箱要一起填，整位留白會略過）
  notifyEmails?: string[]; // 通知信箱：寄通知信時當副本（Cc），最多 50 個
  requiredLicenses: string[]; // 所需證照清單
  licenseRestrictions?: string[]; // 證照限制（可複選：PROFESSIONAL, SAFETY_6HR, CUSTOM；空陣列＝無）
  licenseRestrictionNote?: string; // 證照限制選取「備註」時填寫的特定證照說明
  remarks?: string; // 客戶通用備註
}

export const customerApi = {
  // 取得分頁客戶清單
  list: (params: CustomerListParams, signal?: AbortSignal) =>
    fetchAllPages(
      (p: CustomerListParams) =>
        apiInstance.get<ApiResponse<PaginatedResponse<Customer>>>('/customers', {
          params: p,
          signal,
        }),
      params,
    ),

  // 取得所有客戶群組清單（主任的任務表單帶 ownRegionsOnly：只列自己負責群組的客戶）
  groups: (signal?: AbortSignal, params?: { ownRegionsOnly?: boolean }) =>
    apiInstance.get<ApiResponse<CustomerGroup[]>>('/customers/groups', { signal, params }),
  // 新增一筆客戶資料
  create: (data: CustomerFormData) => apiInstance.post<ApiResponse<Customer>>('/customers', data),

  // 更新指定 id 的客戶資料（部分欄位更新）
  update: (id: string, data: Partial<CustomerFormData>) =>
    apiInstance.patch<ApiResponse<Customer>>(`/customers/${id}`, data),

  // 重新定位：依目前地址重新查詢座標（手動座標的客戶不會重查）
  retryGeocode: (id: string) => apiInstance.post<ApiResponse<Customer>>(`/customers/${id}/geocode`),

  // 刪除指定 id 的客戶資料
  delete: (id: string) => apiInstance.delete<ApiResponse<null>>(`/customers/${id}`),
};
