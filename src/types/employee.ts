/**
 * 員工相關型別定義
 *
 * 定義員工基本資料（含職位、群組、持有證照、指定排休日）與職位類型。
 */
import type { LicenseType } from './alert';

/** 休假類型 */
export type LeaveType = 'REGULAR_LEAVE' | 'ANNUAL_LEAVE' | 'OTHER_LEAVE';

/** 一段指定排休（含頭尾），每一段各自有假別 */
export interface LeavePeriod {
  start: string; // 起日 YYYY-MM-DD
  end: string; // 迄日 YYYY-MM-DD，單日時與起日相同
  leaveType: LeaveType;
}

/** 休假類型對應顯示文字 */
export const LEAVE_TYPE_MAP: Record<LeaveType, string> = {
  REGULAR_LEAVE: '例假',
  ANNUAL_LEAVE: '年假',
  OTHER_LEAVE: '其他',
};

/** 員工資料 */
export interface Employee {
  id: string;
  name: string;
  phone: string;
  email?: string;
  employeeNo: string | null;
  position: PositionType;
  groupId: string; // 主要組別（第一個）
  groupName: string;
  /** 全部所屬組別：主任、副理可多個，其他職位只有一個 */
  groupIds?: string[];
  groupNames?: string[];
  /** 副理負責的大區（只有副理有值） */
  zoneIds?: string[];
  zoneNames?: string[];
  area: string;
  shift: string;
  groupColor: string;
  leaveType?: LeaveType;
  /** 每一段排休與各自的假別；舊資料沒有時由 designatedLeaves 與 leaveType 轉換 */
  leaves?: LeavePeriod[];
  designatedLeaves: string[];
  licenses: LicenseType[];
  licenseDetails?: LicenseDetail[]; // 全部證照含期限；licenses 則是「今天有效」的代碼
  isActive: boolean;
}

/** 員工職位類型 */
export type PositionType =
  'STAFF' | 'CONTRACT_STAFF' | 'LEADER' | 'MANAGER' | 'ADMIN_STAFF' | 'SYSADMIN' | 'OTHER_STAFF';

/** 員工持有的一張證照與有效期間（日期為 YYYY-MM-DD，null 代表沒有限制） */
export interface LicenseDetail {
  code: string;
  effectiveOn: string | null;
  expiresOn: string | null;
}
