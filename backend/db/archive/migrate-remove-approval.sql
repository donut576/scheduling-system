-- 拿掉「特許核准」（可重複執行）
-- 排班警示改成只提醒、不擋：有違規照樣存檔，任務的 alert_status 記為 VIOLATED
-- 執行前請先備份 approvals、approval_steps（見說明），並確認沒有還在等待核准的案件
BEGIN;

-- 1. 待核准的任務改回已排班／未排班（條件跟新增任務時一樣：有日期、時間、指派人數足夠 → 已排班）
UPDATE tasks t SET
  status = CASE
    WHEN t.task_date IS NOT NULL
     AND (t.time_mode = 'FLEXIBLE' OR (t.start_time IS NOT NULL AND t.end_time IS NOT NULL))
     AND (SELECT count(*) FROM task_assignees ta WHERE ta.task_id = t.id) >= GREATEST(t.headcount, 1)
    THEN 'SCHEDULED' ELSE 'UNSCHEDULED' END,
  updated_at = now()
WHERE t.status = 'PENDING_APPROVAL';

-- 2. 任務狀態拿掉「待核准」
ALTER TABLE tasks DROP CONSTRAINT IF EXISTS tasks_status_check;
ALTER TABLE tasks ADD CONSTRAINT tasks_status_check
  CHECK (status IN ('UNSCHEDULED','SCHEDULED','CANCELLED'));

-- 3. 舊的「已特許」任務改成一般的「有警示」
UPDATE tasks SET alert_status = 'VIOLATED' WHERE alert_status = 'OVERRIDDEN';

-- 4. 刪除核准資料表
DROP TABLE IF EXISTS approval_steps;
DROP TABLE IF EXISTS approvals;

-- 5. 刪除核准、特許相關權限（role_permissions 會跟著刪除）
DELETE FROM permissions WHERE code IN ('task:override_alert', 'approval:view', 'approval:approve');

-- 6. 通知範本拿掉「異動核准」「核准結果」兩種類型
DELETE FROM notification_templates WHERE type IN ('CHANGE_APPROVAL', 'APPROVAL_RESULT');
ALTER TABLE notification_templates DROP CONSTRAINT IF EXISTS notification_templates_type_check;
ALTER TABLE notification_templates ADD CONSTRAINT notification_templates_type_check
  CHECK (type IN ('SCHEDULE_REMINDER','CUSTOMER_NOTIFY','EMPLOYEE_DISPATCH','CHANGE_DIGEST','LICENSE_EXPIRY'));

COMMIT;