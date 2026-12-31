-- 任務表單的「班別」改成選「轄區」：任務多存一個轄區，班別由轄區決定；並加回「午班」（北午這類轄區用）。
-- 可重複執行。舊任務的 region_id 留空，系統照原本的規則（客戶地址＋班別＋施作同仁）推算，不需要補資料。
BEGIN;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS region_id bigint REFERENCES regions(id);
INSERT INTO shifts (name) SELECT '午班' WHERE NOT EXISTS (SELECT 1 FROM shifts WHERE name = '午班');
-- 主要群組是午班群組的員工，班別一併改成午班（原本只能記成早班）
UPDATE users u SET shift_id = (SELECT id FROM shifts WHERE name = '午班')
  FROM regions r WHERE r.id = u.region_id AND r.shift = '午班'
    AND u.shift_id IS DISTINCT FROM (SELECT id FROM shifts WHERE name = '午班');
COMMIT;
