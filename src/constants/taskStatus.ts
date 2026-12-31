/**
 * 任務狀態、類型與下拉選單常數
 *
 * 提供任務狀態對應顯示文字/顏色，以及任務類型、任務內容、班次、路線之
 * 下拉選單選項（班次、路線為 demo 假資料，供 useDictStore 預設值使用）。
 */
import type { TaskStatus } from '@/types/task';
import type { SelectOption } from '@/types/common';

/** 任務狀態對應顯示文字與顏色 */
export const TASK_STATUS_MAP: Record<TaskStatus, { label: string; color: string }> = {
  SCHEDULED: { label: '已排班', color: '#52C41A' },
  UNSCHEDULED: { label: '未排班', color: '#8c8c8c' },
  CANCELLED: { label: '已取消', color: '#909399' },
  PENDING_APPROVAL: { label: '待核准', color: '#FAAD14' },
};

/** 任務狀態下拉選單選項（已排班、未排班、已取消） */
export const TASK_STATUS_OPTIONS: SelectOption[] = [
  { label: '已排班', value: 'SCHEDULED' },
  { label: '未排班', value: 'UNSCHEDULED' },
  { label: '已取消', value: 'CANCELLED' },
];

/** 任務類型下拉選單選項 */
export const TASK_TYPE_OPTIONS: SelectOption[] = [
  { label: '合約', value: 'CONTRACT' },
  { label: '單次', value: 'ONETIME' },
  { label: 'ESR', value: 'ESR' },
  { label: 'NCS', value: 'NCS' },
];

/** 任務內容（服務項目）下拉選單選項 */
export const TASK_CONTENT_OPTIONS: SelectOption[] = [
  { label: '空噴', value: 'P' },
  { label: '殘效', value: 'RESIDUAL' },
  { label: '點藥', value: 'SPOT' },
  { label: '鼠害巡檢', value: 'R' },
  { label: '補蠅燈巡檢', value: 'S' },
  { label: '滅菌', value: 'STERILIZE' },
  { label: 'NCS', value: 'NCS' },
  { label: '白蟻', value: 'TERMITE' },
  { label: '火蟻', value: 'FIRE_ANT' },
  { label: '臭蟲', value: 'BED_BUG' },
  { label: '車輛保養', value: 'VEHICLE_MAINTENANCE' },
  { label: '培訓', value: 'TRAINING' },
  { label: '其他', value: 'OTHER' },
];

/** 任務內容中英文標籤對照表 */
export const TASK_CONTENT_LABEL_MAP: Record<string, string> = {
  P: '空噴',
  RESIDUAL: '殘效',
  SPOT: '點藥',
  R: '鼠害巡檢',
  S: '補蠅燈巡檢',
  STERILIZE: '滅菌',
  TERMITE: '白蟻',
  FIRE_ANT: '火蟻',
  BED_BUG: '臭蟲',
  VEHICLE_MAINTENANCE: '車輛保養',
  TRAINING: '培訓',
  TRAINING_MEETING: '培訓',
  OTHER: '其他',
};

/** 格式化任務內容陣列為顯示字串（支援多語系翻譯） */
export const formatTaskContents = (
  contents?: string[] | null,
  separator: string = '、',
  t?: (key: string) => string,
): string => {
  if (!Array.isArray(contents) || contents.length === 0) return '-';
  return contents
    .map((c) => {
      if (t) {
        const translated = t(`task.contents.${c}`);
        if (translated && !translated.startsWith('task.contents.')) return translated;
      }
      return TASK_CONTENT_LABEL_MAP[c] || c;
    })
    .join(separator);
};

// 班次下拉選單假資料（demo 用途，供 useDictStore 預設值使用）
export const SHIFT_OPTIONS: SelectOption[] = [
  { label: '早班', value: '早班' },
  { label: '晚班', value: '晚班' },
];

/** 路線/路次下拉選單選項（第一路、第二路...） */
export const ROUTE_OPTIONS: SelectOption[] = [
  { label: '第一路', value: '第一路' },
  { label: '第二路', value: '第二路' },
  { label: '第三路', value: '第三路' },
  { label: '第四路', value: '第四路' },
  { label: '第五路', value: '第五路' },
  { label: '第六路', value: '第六路' },
  { label: '第七路', value: '第七路' },
  { label: '第八路', value: '第八路' },
  { label: '第九路', value: '第九路' },
  { label: '第十路', value: '第十路' },
  { label: '第十一路', value: '第十一路' },
];

/** 路次對應的簡短角標文字（地圖標記上顯示用，例如「第二路」顯示為「2」） */
export const ROUTE_BADGE_LABEL: Record<string, string> = Object.fromEntries(
  ROUTE_OPTIONS.map((opt, index) => [String(opt.value), String(index + 1)]),
);
