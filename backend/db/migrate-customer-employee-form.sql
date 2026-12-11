-- 客戶、員工表單調整（已上線的資料庫執行一次；可重複執行）
-- 1) 客戶證照限制：無／需專技／需一般安全衛生6小時／其他（移除「需施藥」）
-- 2) 客戶聯絡人：主要聯絡人多一個手機欄位；備用窗口可多位
-- 3) 職位新增「其他人員」
-- 4) 員工所屬群組改成多對多（主任、副理可多個群組）
BEGIN;

-- 1) 證照限制（舊的單選欄位；已經改成可複選的資料庫沒有這個欄位，會自動略過）
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = current_schema() AND table_name = 'customers' AND column_name = 'license_restriction') THEN
    ALTER TABLE customers DROP CONSTRAINT IF EXISTS chk_license_note;
    ALTER TABLE customers DROP CONSTRAINT IF EXISTS customers_license_restriction_check;
    -- 原本選「需施藥」的客戶改成「其他」並在說明寫「需施藥」，資訊不會遺失
    UPDATE customers
       SET license_restriction_note = COALESCE(NULLIF(trim(license_restriction_note), ''), '需施藥'),
           license_restriction = 'CUSTOM'
     WHERE license_restriction = 'PEST_CONTROL';
    ALTER TABLE customers ADD CONSTRAINT customers_license_restriction_check
      CHECK (license_restriction IN ('NONE','PROFESSIONAL','SAFETY_6HR','CUSTOM'));
    ALTER TABLE customers ADD CONSTRAINT chk_license_note
      CHECK (license_restriction <> 'CUSTOM' OR length(trim(coalesce(license_restriction_note,''))) > 0);
  END IF;
END $$;

-- 2) 聯絡人
ALTER TABLE customer_contacts ADD COLUMN IF NOT EXISTS mobile text;
ALTER TABLE customer_contacts DROP CONSTRAINT IF EXISTS customer_contacts_slot_check;
ALTER TABLE customer_contacts ADD CONSTRAINT customer_contacts_slot_check CHECK (slot >= 1);

-- 3) 職位
INSERT INTO positions (code, name) VALUES ('OTHER', '其他人員') ON CONFLICT (code) DO NOTHING;

-- 4) 員工多群組：把現有的 region_id 搬進新表
CREATE TABLE IF NOT EXISTS user_regions (
  user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  region_id bigint NOT NULL REFERENCES regions(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, region_id)
);
INSERT INTO user_regions (user_id, region_id)
SELECT id, region_id FROM users WHERE region_id IS NOT NULL
ON CONFLICT DO NOTHING;

COMMIT;
