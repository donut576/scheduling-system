-- 寄信佇列新增副本（Cc）收件人欄位：客戶信的通知信箱會放在這裡（可重複執行）
ALTER TABLE email_outbox ADD COLUMN IF NOT EXISTS cc_email text;
