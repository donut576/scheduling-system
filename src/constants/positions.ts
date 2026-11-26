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
  OTHER: '其他人員',
};

/** 職位下拉選單選項（由 POSITION_MAP 轉換而來） */
export const POSITION_OPTIONS: SelectOption[] = Object.entries(POSITION_MAP).map(
  ([value, label]) => ({ label, value }),
);

/** 主任、副理可以同時屬於多個組別 */
export const MULTI_GROUP_POSITIONS: PositionType[] = ['LEADER', 'MANAGER'];

/** 可被指派到現場任務的職位（一般員工、約聘員工；其他人員不排現場任務） */
export const ASSIGNABLE_POSITIONS: PositionType[] = ['STAFF', 'CONTRACT_STAFF'];
