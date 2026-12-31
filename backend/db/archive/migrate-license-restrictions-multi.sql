-- 客戶「證照限制」改成可複選（需專技／需一般安全衛生6小時／其他，都不選＝無）。
-- 先執行 migrate-customer-employee-form.sql，再執行這個檔案；可重複執行。
BEGIN;

ALTER TABLE customers ADD COLUMN IF NOT EXISTS license_restrictions text[] NOT NULL DEFAULT '{}';

DO $$
BEGIN
  -- 舊欄位（單選）還在的話，把資料搬進新欄位再移除舊欄位
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = current_schema() AND table_name = 'customers' AND column_name = 'license_restriction') THEN
    UPDATE customers
       SET license_restrictions = CASE WHEN license_restriction = 'NONE' THEN ARRAY[]::text[] ELSE ARRAY[license_restriction] END;
    ALTER TABLE customers DROP CONSTRAINT IF EXISTS chk_license_note;
    ALTER TABLE customers DROP CONSTRAINT IF EXISTS customers_license_restriction_check;
    ALTER TABLE customers DROP COLUMN license_restriction;
  END IF;
END $$;

ALTER TABLE customers DROP CONSTRAINT IF EXISTS customers_license_restrictions_check;
ALTER TABLE customers ADD CONSTRAINT customers_license_restrictions_check
  CHECK (license_restrictions <@ ARRAY['PROFESSIONAL','SAFETY_6HR','CUSTOM']::text[]);
ALTER TABLE customers DROP CONSTRAINT IF EXISTS chk_license_note;
ALTER TABLE customers ADD CONSTRAINT chk_license_note
  CHECK (NOT ('CUSTOM' = ANY(license_restrictions)) OR length(trim(coalesce(license_restriction_note, ''))) > 0);

COMMIT;
