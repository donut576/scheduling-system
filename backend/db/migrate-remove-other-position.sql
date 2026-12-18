-- 移除「其他人員」(OTHER) 職位：2026-12-09 確認資料庫沒有任何員工使用，改由「其他員工」(OTHER_STAFF) 取代其唯讀匯出需求。可重複執行。
BEGIN;
DELETE FROM positions WHERE code = 'OTHER';
COMMIT;
