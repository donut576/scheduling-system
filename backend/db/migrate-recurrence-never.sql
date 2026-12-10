-- 循環任務「永不結束」：讓 recurrence_series 記住建立當下送出的任務內容（template_body，JSON），
-- 之後由排程工作（recurrenceRenewal）依這份內容自動補產生後續任務，不用使用者手動延長。
-- end_type 本來就允許 'never'（schema 已有該值），這裡只補新欄位。
BEGIN;
ALTER TABLE recurrence_series ADD COLUMN IF NOT EXISTS template_body jsonb;
COMMIT;