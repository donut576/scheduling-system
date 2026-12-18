/**
 * 權限代碼與角色預設權限對照表
 *
 * PERMISSIONS 定義系統中所有權限代碼常數（供路由與 UI 元素存取控制使用）；
 * ROLE_PERMISSIONS 定義各角色預設擁有之權限代碼清單，
 * 於登入或還原登入狀態時與 API 授予之權限合併使用（見 usePermissionStore.buildPermissions）。
 */
// Permission codes for route and UI element access control
export const PERMISSIONS = {
  // Task Management
  TASK_VIEW: 'task:view',
  TASK_CREATE: 'task:create',
  TASK_EDIT: 'task:edit',
  TASK_DELETE: 'task:delete',
  TASK_EXPORT: 'task:export',
  TASK_OVERRIDE_ALERT: 'task:override_alert',

  // Schedule
  SCHEDULE_VIEW: 'schedule:view',
  SCHEDULE_EDIT: 'schedule:edit',
  SCHEDULE_APPROVE: 'schedule:approve',

  // Customer
  CUSTOMER_VIEW: 'customer:view',
  CUSTOMER_CREATE: 'customer:create',
  CUSTOMER_EDIT: 'customer:edit',
  CUSTOMER_DELETE: 'customer:delete',

  // Employee
  EMPLOYEE_VIEW: 'employee:view',
  EMPLOYEE_CREATE: 'employee:create',
  EMPLOYEE_EDIT: 'employee:edit',
  EMPLOYEE_DELETE: 'employee:delete',
  EMPLOYEE_DESIGNATE_LEAVE: 'employee:designate_leave',

  // Notification
  NOTIFICATION_VIEW: 'notification:view',
  NOTIFICATION_SEND: 'notification:send',
  NOTIFICATION_MANAGE_TEMPLATE: 'notification:manage_template',

  // Approval
  APPROVAL_VIEW: 'approval:view',
  APPROVAL_APPROVE: 'approval:approve',

  // Pending Customer
  PENDING_CUSTOMER_VIEW: 'pending_customer:view',
  PENDING_CUSTOMER_CREATE: 'pending_customer:create',
  PENDING_CUSTOMER_CONVERT: 'pending_customer:convert',
  PENDING_CUSTOMER_DELETE: 'pending_customer:delete',

  // Map
  MAP_VIEW: 'map:view',

  // System
  SYSTEM_AUDIT: 'system:audit',
  SYSTEM_SETTINGS: 'system:settings',
} as const;

/** 角色預設權限對照表（角色代碼 -> 該角色預設擁有之權限代碼清單） */
// Role-based permission mapping
export const ROLE_PERMISSIONS: Record<string, string[]> = {
  // 1. 行政 (ADMIN)：業務與人員管理全部權限，但不含 SYSTEM_AUDIT —— 稽核紀錄只有 SYSADMIN 看得到
  ADMIN: Object.values(PERMISSIONS).filter((code) => code !== PERMISSIONS.SYSTEM_AUDIT),

  // 1b. System Admin (SYSADMIN)：系統維運專用角色，只管稽核紀錄與系統設定，不碰任務/客戶/員工業務資料
  SYSADMIN: [PERMISSIONS.SYSTEM_AUDIT, PERMISSIONS.SYSTEM_SETTINGS],

  // 1c. 其他員工 (OTHER_STAFF)：所有頁面唯讀＋匯出，不能新增/編輯/刪除/核准；map:view 比照 STAFF 的暫時限制先不給
  OTHER_STAFF: [
    PERMISSIONS.TASK_VIEW,
    PERMISSIONS.SCHEDULE_VIEW,
    PERMISSIONS.CUSTOMER_VIEW,
    PERMISSIONS.EMPLOYEE_VIEW,
    PERMISSIONS.NOTIFICATION_VIEW,
    PERMISSIONS.APPROVAL_VIEW,
    PERMISSIONS.PENDING_CUSTOMER_VIEW,
  ],

  // 2. 經理 / 審批主管 (MANAGER)：審批核准、特許審核、全區調度監控、客戶維護、通知範本管理
  MANAGER: [
    PERMISSIONS.SCHEDULE_VIEW,
    PERMISSIONS.SCHEDULE_APPROVE,
    PERMISSIONS.TASK_VIEW,
    PERMISSIONS.TASK_CREATE,
    PERMISSIONS.TASK_EDIT,
    PERMISSIONS.TASK_EXPORT,
    PERMISSIONS.TASK_OVERRIDE_ALERT,
    PERMISSIONS.CUSTOMER_VIEW,
    PERMISSIONS.CUSTOMER_CREATE,
    PERMISSIONS.CUSTOMER_EDIT,
    PERMISSIONS.CUSTOMER_DELETE,
    PERMISSIONS.PENDING_CUSTOMER_VIEW,
    PERMISSIONS.PENDING_CUSTOMER_CREATE,
    PERMISSIONS.PENDING_CUSTOMER_CONVERT,
    PERMISSIONS.PENDING_CUSTOMER_DELETE,
    PERMISSIONS.EMPLOYEE_VIEW,
    PERMISSIONS.EMPLOYEE_EDIT,
    PERMISSIONS.EMPLOYEE_DESIGNATE_LEAVE,
    PERMISSIONS.APPROVAL_VIEW,
    PERMISSIONS.APPROVAL_APPROVE,
    PERMISSIONS.NOTIFICATION_VIEW,
    PERMISSIONS.NOTIFICATION_SEND,
    PERMISSIONS.NOTIFICATION_MANAGE_TEMPLATE,
    PERMISSIONS.MAP_VIEW,
  ],

  // 3. 排班組長 / 行政 (LEADER)：任務建立、排班編輯、特許覆蓋、客戶維護、指定排休、待排客戶、通知發送、異動進度追蹤
  LEADER: [
    PERMISSIONS.TASK_VIEW,
    PERMISSIONS.TASK_CREATE,
    PERMISSIONS.TASK_EDIT,
    PERMISSIONS.TASK_EXPORT,
    PERMISSIONS.TASK_OVERRIDE_ALERT,
    PERMISSIONS.SCHEDULE_VIEW,
    PERMISSIONS.SCHEDULE_EDIT,
    PERMISSIONS.CUSTOMER_VIEW,
    PERMISSIONS.CUSTOMER_CREATE,
    PERMISSIONS.CUSTOMER_EDIT,
    PERMISSIONS.CUSTOMER_DELETE,
    PERMISSIONS.PENDING_CUSTOMER_VIEW,
    PERMISSIONS.PENDING_CUSTOMER_CREATE,
    PERMISSIONS.PENDING_CUSTOMER_CONVERT,
    PERMISSIONS.PENDING_CUSTOMER_DELETE,
    PERMISSIONS.EMPLOYEE_VIEW,
    PERMISSIONS.EMPLOYEE_DESIGNATE_LEAVE,
    PERMISSIONS.APPROVAL_VIEW,
    PERMISSIONS.NOTIFICATION_VIEW,
    PERMISSIONS.NOTIFICATION_SEND,
    PERMISSIONS.MAP_VIEW,
  ],

  // 4. 現場專員 / 一般員工 (STAFF)：檢視本人與同班別班表、接收通知、全域地圖、客戶資料檢視、個人資料維護
  STAFF: [
    PERMISSIONS.SCHEDULE_VIEW,
    PERMISSIONS.NOTIFICATION_VIEW,
    PERMISSIONS.CUSTOMER_VIEW,
    PERMISSIONS.EMPLOYEE_VIEW,
    PERMISSIONS.EMPLOYEE_EDIT,
  ],
  // map:view 暫時關閉（跟 seed.sql 的註解一樣）：待取得 PE 同意後，把 PERMISSIONS.MAP_VIEW 加回來即可恢復
};
