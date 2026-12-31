-- 角色權限調整（2026-12-28，可重複執行）
-- 1. 其他員工（OTHER_STAFF）可以匯出任務
-- 2. 副理（MANAGER）可以編輯排班（在班表上拖曳排班、一鍵複製任務）
-- 3. 主任（LEADER）不能刪除客戶
-- 4. 拿掉沒有任何功能在用的「排班：核准」權限
-- 5. 系統維運（SYSADMIN）擁有行政（ADMIN）的全部權限，再加上稽核紀錄
-- 6. 拿掉沒有任何功能在用的「任務：刪除」權限（取消任務用的是 task:edit）
BEGIN;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.code = 'OTHER_STAFF' AND p.code = 'task:export'
ON CONFLICT DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.code = 'MANAGER' AND p.code = 'schedule:edit'
ON CONFLICT DO NOTHING;

DELETE FROM role_permissions
WHERE role_id = (SELECT id FROM roles WHERE code = 'LEADER')
  AND permission_id = (SELECT id FROM permissions WHERE code = 'customer:delete');

-- role_permissions 會跟著刪除（ON DELETE CASCADE）
DELETE FROM permissions WHERE code IN ('schedule:approve', 'task:delete');

INSERT INTO role_permissions (role_id, permission_id)
SELECT (SELECT id FROM roles WHERE code = 'SYSADMIN'), rp.permission_id
FROM role_permissions rp JOIN roles r ON r.id = rp.role_id
WHERE r.code = 'ADMIN'
ON CONFLICT DO NOTHING;
COMMIT;