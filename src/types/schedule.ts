/**
 * 排班檢視相關型別定義
 *
 * 定義排班日曆事件（ScheduleEvent）、資源（ScheduleResource，如客戶或員工列）、
 * 查詢參數/篩選條件，以及排班變更、檢視模式與檢視維度等型別。
 */
import type {
  Task,
  TaskType,
  ShiftType,
  TaskContent,
  TaskAssignee,
  AlertStatus,
  ReportType,
  TimeMode,
} from './task';

/** 排班日曆上的單一事件（對應一筆任務排班） */
export interface ScheduleEvent {
  id: string;
  taskId: string;
  resourceId: string;
  title: string;
  start: string;
  end: string;
  groupName: string;
  branchName: string;
  alertStatus: AlertStatus;
  isRecurring: boolean;
  isOvernight: boolean;
  isMakeup?: boolean;
  originalDate?: string;
  isInternalEvent?: boolean;
  /** 後端判斷登入者能不能改這筆任務（主任只能改自己負責群組的任務）；false 時不能拖曳、不顯示編輯按鈕 */
  editable?: boolean;
  backgroundColor?: string;
  borderColor?: string;
  extendedProps: {
    taskType: TaskType;
    shift: ShiftType;
    assignees: TaskAssignee[];
    contents: TaskContent[];
    requirePhotos?: boolean;
    photoCount?: number;
    reportTypes?: ReportType[];
    photos?: string[];
    reportNotes?: string;
    isFromPending?: boolean;
    isMakeup?: boolean;
    originalDate?: string;
    makeupReason?: string;
    isInternalEvent?: boolean;
    violationReason?: string;
    /** 任務所屬群組（轄區＋班別，名稱已含早／晚）與其顏色：由客戶地址＋任務班別決定，日曆與儀表板任務顏色共用 */
    /** 任務詳細用：客戶地址與聯絡窗口（跟著事件回傳，跨區支援的任務也看得到）與同仁電話（員工 id → 電話） */
    customerInfo?: {
      address?: string;
      contactName?: string;
      contactPhone?: string;
      backupName?: string;
      backupPhone?: string;
    };
    assigneePhones?: Record<string, string>;
    regionName?: string;
    regionColor?: string;
    overrideReason?: string;
    headcount?: number;
    remarks?: string;
    timeMode?: TimeMode;
    timeRemark?: string;
    route?: string;
    task?: Task;
  };
}

/** 排班日曆整體資料（事件清單與資源列） */
export interface ScheduleData {
  events: ScheduleEvent[];
  resources: ScheduleResource[];
}

/** 排班日曆資源列（依維度可為客戶或員工，支援巢狀 children） */
export interface ScheduleResource {
  id: string;
  /** 員工維度：工號（用來辨識登入者自己） */
  employeeNo?: string | null;
  title: string;
  groupColor?: string;
  /** 主任：是不是自己負責群組的客戶／員工；其他角色後端不帶 */
  isOwn?: boolean;
  /**
   * 主任：排序順位（數字越小越前面）。自己負責的群組 → 同大區其他群組 → 互看大區；
   * 同一層內早班、午班、晚班，同班別依群組順序（北一晚在北二晚前面）。其他角色後端不帶
   */
  groupRank?: number;
  children?: ScheduleResource[];
}

/** 排班查詢參數 */
export interface ScheduleParams {
  dimension: 'overview' | 'customer' | 'employee';
  startDate: string;
  endDate: string;
  groupId?: string;
  branchId?: string;
  employeeId?: string;
  areaId?: string;
  area?: string;
  shift?: string;
}

/** 排班篩選條件 */
export interface ScheduleFilters {
  groupId?: string;
  branchId?: string;
  employeeId?: string;
  areaId?: string;
  area?: string;
  shift?: string;
}

/** 單筆排班變更記錄（新增／更新／移除），供變更緩衝區與復原機制使用 */
export interface ScheduleChange {
  type: 'add' | 'update' | 'remove';
  eventId?: string;
  taskId: string;
  data?: Partial<ScheduleEvent>;
  previousData?: Partial<ScheduleEvent>;
}

/** 排班檢視模式：日／週／月 */
export type ScheduleViewMode = 'day' | 'week' | 'month';
/** 排班檢視維度：總覽、依客戶或依員工 */
export type ScheduleDimension = 'overview' | 'customer' | 'employee';

/** 複製排班請求參數 */
export interface CopyScheduleParams {
  sourceStartDate: string;
  sourceEndDate: string;
  targetStartDate: string;
  targetEndDate: string;
  employeeIds?: string[];
  area?: string;
  taskTypes?: TaskType[];
}

/** 複製排班結果回傳 */
export interface CopyScheduleResult {
  copiedCount: number;
  skippedCount: number;
  tasks: Task[];
}
