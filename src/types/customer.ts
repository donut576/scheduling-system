/**
 * 客戶相關型別定義
 *
 * 定義客戶（場域）、客戶群組/分店，以及待排時間客戶（尚未安排具體排班之客戶）之型別。
 */
import type { LicenseType } from './alert';
import type { RecurrenceRule, TaskType } from './task';

/** 備用窗口（一位）；phone 是「電話／手機」同一欄 */
export interface BackupContact {
  name: string;
  phone: string;
  email: string;
}

/** 客戶（服務場域）資料 */
export interface Customer {
  id: string;
  groupId: string;
  groupName: string;
  branchId: string;
  branchName: string;
  /** 縣市（與行政區一起決定所屬群組） */
  city?: string;
  /** 行政區 */
  district?: string;
  /** 依縣市＋行政區算出的所屬群組名稱（北早、北一晚…），由後端提供 */
  regions?: string[];
  address: string;
  latitude?: number;
  longitude?: number;
  contactName: string;
  contactPhone: string;
  /** 主要聯絡人手機（選填） */
  contactMobile?: string;
  contactEmail?: string;
  /** 備用窗口（只有一位，所以最多一筆） */
  backups?: BackupContact[];
  /** 通知信箱：寄通知信時當副本（Cc），只有信箱 */
  notifyEmails?: string[];
  /** 第一位備用窗口（舊欄位，相容用；新程式請用 backups） */
  backupName?: string;
  backupPhone?: string;
  backupEmail?: string;
  requiredLicenses: LicenseType[];
  /** 證照限制（可複選：PROFESSIONAL、SAFETY_6HR、CUSTOM；空陣列＝無） */
  licenseRestrictions?: string[];
  licenseRestrictionNote?: string;
  remarks?: string;
  /** 地圖定位狀態（由後端提供） */
  geocodeStatus?: GeocodeStatus;
  /** 定位精度（Google 回傳的 location_type） */
  geocodeAccuracy?: string;
  /** 定位失敗原因（Google 回傳的錯誤代碼，例如 ZERO_RESULTS） */
  geocodeError?: string;
}
/** 地圖定位狀態：PENDING 待定位／OK 已定位／LOW_ACCURACY 低精度／FAILED 失敗／MANUAL 手動座標 */
export type GeocodeStatus = 'PENDING' | 'OK' | 'LOW_ACCURACY' | 'FAILED' | 'MANUAL';
/** 客戶群組（可包含多個分店/場域） */
export interface CustomerGroup {
  id: string;
  name: string;
  branches: CustomerBranch[];
}

/** 客戶分店/場域 */
export interface CustomerBranch {
  id: string;
  groupId: string;
  name: string;
  city?: string;
  district?: string;
  regions?: string[];
  address: string;
  latitude?: number;
  longitude?: number;
  contactName: string;
  contactPhone: string;
  requiredLicenses: LicenseType[];
  /** 證照限制（可複選：PROFESSIONAL、SAFETY_6HR、CUSTOM；空陣列＝無） */
  licenseRestrictions?: string[];
  licenseRestrictionNote?: string;
}

/** 待排時間客戶：尚未確定具體排班時間之客戶需求 */
export interface PendingCustomer {
  id: string;
  groupId: string;
  groupName: string;
  branchId: string;
  branchName: string;
  taskType?: TaskType;
  status: PendingCustomerStatus;
  date?: string;
  startTime?: string;
  endTime?: string;
  isOvernight?: boolean;
  headcount: number;
  shift?: string;
  regionId?: string;
  regionName?: string;
  route?: string;
  contents?: string[];
  otherContentNote?: string;
  assignees?: { employeeId: string; employeeName: string }[];
  recurrenceRule?: RecurrenceRule;
  isRecurring?: boolean;
  remarks?: string;
  /** 副總駁回原因（回待排區後顯示，重新排班後清除） */
  rejectReason?: string;
  /** 駁回時被移除的指派人員姓名 */
  rejectedAssignees?: string;
  createdAt: string;
  updatedAt: string;
}

/** 待排時間客戶狀態：待處理／已確認／已轉換為正式任務 */
export type PendingCustomerStatus = 'PENDING' | 'CONFIRMED' | 'CONVERTED';
