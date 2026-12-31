/**
 * 員工職位相關常數
 *
 * 提供職位代碼對應顯示文字之對照表，以及供下拉選單使用之選項清單。
 */
import type { PositionType } from '@/types/employee';
import type { SelectOption } from '@/types/common';

/** 職位代碼對應顯示文字 */
export const POSITION_MAP: Record<PositionType, string> = {
  STAFF: '一般員工',
  CONTRACT_STAFF: '約聘員工',
  LEADER: '主任',
  MANAGER: '副理',
  ADMIN_STAFF: '行政',
  SYSADMIN: 'System Admin',
  OTHER_STAFF: '其他員工',
};

/** 職位下拉選單選項（由 POSITION_MAP 轉換而來） */
export const POSITION_OPTIONS: SelectOption[] = Object.entries(POSITION_MAP).map(
  ([value, label]) => ({ label, value }),
);

/** 只有主任可以同時負責多個組別（和「轄區範圍」頁的主任是同一份資料） */
export const MULTI_GROUP_POSITIONS: PositionType[] = ['LEADER'];

/** 不屬於任何組別的職位：副理改填「負責大區」，行政、其他人員什麼都不填 */
export const NO_GROUP_POSITIONS: PositionType[] = [
  'MANAGER',
  'ADMIN_STAFF',
  'SYSADMIN',
  'OTHER_STAFF',
];

/** 可被指派到現場任務的職位（一般員工、約聘員工；其他人員不排現場任務） */
export const ASSIGNABLE_POSITIONS: PositionType[] = ['STAFF', 'CONTRACT_STAFF'];
