-- backend/db/migrate-sysadmin-and-other-staff-roles.sql
-- 新增 SYSADMIN（System Admin）與 OTHER_STAFF（其他員工）角色/職位，
-- 並移除 ADMIN 的 system:audit 權限（之後只有 SYSADMIN 看得到稽核紀錄）。可重複執行。
BEGIN;

-- 1) 角色
INSERT INTO roles (code, name) VALUES
  ('SYSADMIN','System Admin'),
  ('OTHER_STAFF','其他員工')
ON CONFLICT (code) DO NOTHING;

-- 2) 職位
INSERT INTO positions (code, name) VALUES
  ('SYSADMIN','System Admin'),
  ('OTHER_STAFF','其他員工')
ON CONFLICT (code) DO NOTHING;

-- 3) 確保用到的權限代碼存在（system:audit、system:settings 理論上已存在，保險起見補一次）
INSERT INTO permissions (code, name) VALUES
  ('system:audit','系統：稽核紀錄'),
  ('system:settings','系統：設定')
ON CONFLICT (code) DO NOTHING;

-- 4) 移除 ADMIN 的 system:audit
DELETE FROM role_permissions
WHERE role_id = (SELECT id FROM roles WHERE code = 'ADMIN')
  AND permission_id = (SELECT id FROM permissions WHERE code = 'system:audit');

-- 5) SYSADMIN：只管稽核紀錄與系統設定
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.code = 'SYSADMIN' AND p.code IN ('system:audit','system:settings')
  AND NOT EXISTS (
    SELECT 1 FROM role_permissions rp WHERE rp.role_id = r.id AND rp.permission_id = p.id
  );

-- 6) OTHER_STAFF：所有頁面唯讀＋匯出，不能新增/編輯/刪除/核准；map:view 比照 EMPLOYEE 的暫時限制先不給
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.code = 'OTHER_STAFF' AND p.code IN ('task:view','schedule:view','customer:view','employee:view','notification:view','approval:view','pending_customer:view')
  AND NOT EXISTS (
    SELECT 1 FROM role_permissions rp WHERE rp.role_id = r.id AND rp.permission_id = p.id
  );

COMMIT;
