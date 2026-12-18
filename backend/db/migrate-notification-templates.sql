-- 通知範本：補上五段式內容欄位，並讓 type 支援 LICENSE_EXPIRY
-- 用途：讓「通知管理」設定頁的範本編輯器真正存到資料庫，並供寄信時套用

BEGIN;

ALTER TABLE notification_templates
  ADD COLUMN IF NOT EXISTS header text,
  ADD COLUMN IF NOT EXISTS created_block text,
  ADD COLUMN IF NOT EXISTS updated_block text,
  ADD COLUMN IF NOT EXISTS canceled_block text,
  ADD COLUMN IF NOT EXISTS item_block text,
  ADD COLUMN IF NOT EXISTS footer text;

ALTER TABLE notification_templates DROP CONSTRAINT IF EXISTS notification_templates_type_check;
ALTER TABLE notification_templates ADD CONSTRAINT notification_templates_type_check
  CHECK (type IN (
    'SCHEDULE_REMINDER',
    'CUSTOMER_NOTIFY',
    'EMPLOYEE_DISPATCH',
    'CHANGE_APPROVAL',
    'APPROVAL_RESULT',
    'CHANGE_DIGEST',
    'LICENSE_EXPIRY'
  ));

-- 種子資料：三種範本預設內容，文字與前端 src/pages/notification/index.tsx 的 DEFAULT_DRAFTS 一致
-- 用 INSERT...SELECT...WHERE NOT EXISTS 確保重複執行不會造成重複資料

INSERT INTO notification_templates
  (name, type, subject, content, variables, header, created_block, updated_block, canceled_block, item_block, footer)
SELECT
  '客戶服務異動通知', 'CUSTOMER_NOTIFY',
  'Ecolab 服務異動通知（{{日期}}）',
  '', ARRAY['日期','客戶名稱','服務時間','服務地址','原時間','新時間'],
  '{{客戶名稱}} 您好，以下是 {{日期}} 的服務異動：',
  '新增：{{服務時間}}　{{服務地址}}',
  '修改：{{服務地址}}　{{原時間}} → {{新時間}}',
  '取消：{{服務時間}}　{{服務地址}}',
  '',
  '若有任何時間調整需求，請隨時與我們聯絡。'
WHERE NOT EXISTS (
  SELECT 1 FROM notification_templates WHERE type = 'CUSTOMER_NOTIFY'
);

INSERT INTO notification_templates
  (name, type, subject, content, variables, header, created_block, updated_block, canceled_block, item_block, footer)
SELECT
  '員工排班異動通知', 'EMPLOYEE_DISPATCH',
  'Ecolab 您的排班異動（{{日期}}）',
  '', ARRAY['日期','員工姓名','客戶名稱','服務時間','服務地址','原時間','新時間'],
  '{{員工姓名}} 您好，以下是 {{日期}} 的排班異動：',
  '新增：{{客戶名稱}}　{{服務時間}}　{{服務地址}}',
  '修改：{{客戶名稱}}　{{原時間}} → {{新時間}}',
  '取消：{{客戶名稱}}　{{服務時間}}',
  '',
  '請準時前往處理並於完成後更新狀態。'
WHERE NOT EXISTS (
  SELECT 1 FROM notification_templates WHERE type = 'EMPLOYEE_DISPATCH'
);

INSERT INTO notification_templates
  (name, type, subject, content, variables, header, created_block, updated_block, canceled_block, item_block, footer)
SELECT
  '證照到期提醒', 'LICENSE_EXPIRY',
  'Ecolab 證照到期提醒（{{日期}}）',
  '', ARRAY['日期','主任姓名','員工姓名','證照名稱','到期日','剩餘天數'],
  '{{主任姓名}} 您好，您轄區有下列員工的證照即將到期：',
  '',
  '',
  '',
  '{{員工姓名}}　{{證照名稱}}　到期日 {{到期日}}（剩 {{剩餘天數}} 天）',
  '請提醒員工儘早辦理續證。'
WHERE NOT EXISTS (
  SELECT 1 FROM notification_templates WHERE type = 'LICENSE_EXPIRY'
);

COMMIT;