-- 客戶地址定位（Google Geocoding）：座標來源／精度／到期時間，以及每月 API 用量計數（可重複執行）
-- 執行：psql "$DATABASE_URL" -f db/migrate-geocoding.sql
-- 做的事：
--   1. customers 新增 geocode_* 欄位；已經有座標的舊資料先標成 PENDING（保留舊座標顯示，等排程用 Google 重新定位後覆蓋）
--   2. 新增 api_usage：每月、每種服務（GEOCODE／MAP_LOAD）已用次數，用來擋住每月上限
-- Google 條款：Geocoding 查到的經緯度最多只能暫存連續 30 天，到期必須刪除；
--   所以 geocode_expires_at ＝ 查詢時間 + 30 天，排程會在到期前 5 天重新查詢，真的過期仍未更新就清掉座標。
BEGIN;

ALTER TABLE customers
  ADD COLUMN IF NOT EXISTS geocode_status text NOT NULL DEFAULT 'PENDING'
    CHECK (geocode_status IN ('PENDING','OK','LOW_ACCURACY','FAILED','MANUAL')),
  ADD COLUMN IF NOT EXISTS geocode_source text CHECK (geocode_source IN ('GOOGLE','MANUAL')),
  ADD COLUMN IF NOT EXISTS geocode_accuracy text,            -- Google 的 location_type：ROOFTOP／RANGE_INTERPOLATED／GEOMETRIC_CENTER／APPROXIMATE
  ADD COLUMN IF NOT EXISTS geocoded_at timestamptz,
  ADD COLUMN IF NOT EXISTS geocode_expires_at timestamptz,   -- 只有 GOOGLE 來源會設；MANUAL 不過期
  ADD COLUMN IF NOT EXISTS geocode_attempts int NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS geocode_last_attempt_at timestamptz,
  ADD COLUMN IF NOT EXISTS geocode_error text;

CREATE INDEX IF NOT EXISTS idx_customers_geocode_expires ON customers(geocode_expires_at) WHERE geocode_source = 'GOOGLE';
CREATE INDEX IF NOT EXISTS idx_customers_geocode_pending ON customers(geocode_status) WHERE geocode_status IN ('PENDING','FAILED');

CREATE TABLE IF NOT EXISTS api_usage (
  month date NOT NULL,           -- 計費月份的第一天（Google 以太平洋時間的月份計費）
  kind text NOT NULL,            -- GEOCODE＝Geocoding 查詢；MAP_LOAD＝前端載入 Google 地圖
  used int NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (month, kind)
);

COMMIT;
