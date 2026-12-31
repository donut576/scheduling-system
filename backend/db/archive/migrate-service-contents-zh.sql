-- 任務內容改成中文，並新增殘效、點藥、滅菌（可重複執行）
-- P 空噴、RESIDUAL 殘效、SPOT 點藥、R 鼠害巡檢、S 補蠅燈巡檢、STERILIZE 滅菌
-- 代碼不變，既有勾了 P 的任務就是「空噴」，不用轉換
BEGIN;

UPDATE service_contents SET name = '空噴'       WHERE code = 'P';
UPDATE service_contents SET name = '鼠害巡檢'   WHERE code = 'R';
UPDATE service_contents SET name = '補蠅燈巡檢' WHERE code = 'S';

INSERT INTO service_contents (code, name, is_internal) VALUES
  ('RESIDUAL', '殘效', false),
  ('SPOT', '點藥', false),
  ('STERILIZE', '滅菌', false)
ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name;

COMMIT;