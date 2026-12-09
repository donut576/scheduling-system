-- ============================================================================
-- 簡報配圖用的額外示範資料（本機限定！請勿提交到 git、請勿對正式伺服器執行）
--
-- 目的：集中資料在代表帳號身上，讓截圖看起來豐富、具代表性：
--   STAFF01（Demo 員工）：補足日／週／月都看得到任務
--   LDR01（Demo 台北主任，帶 北早）：補足「今日」轄區同仁施作任務（含跑去支援其他轄區的情境）
--   MGR01／ADMIN01（看全部轄區）：補足「今日」跨轄區都有任務可看
--   STAFF01 的「指定排休」：補一筆 user_leaves，同時可用來手動觸發第 6 頁的違規警示截圖
--
-- 使用前提：已經跑過 schema.sql + seed.sql + dev-sample.sql 的本機開發資料庫。
-- 用法：psql 連進你的本機資料庫後執行本檔案。
-- 清除方式：簡報做完後，直接執行本檔案最後「清除區」的 SQL 即可全部清乾淨。
-- ============================================================================
BEGIN;

-- ---------------------------------------------------------------------------
-- 1) STAFF01：日／週／月都有任務（原本只有 1 筆、還是 2 天前的，今天看會是空的）
--    涵蓋：昨天、今天、本週內、下週、下下週（落在月檢視裡）
-- ---------------------------------------------------------------------------
WITH t AS (
  INSERT INTO tasks (customer_id, task_type, status, task_date, time_mode, start_time, end_time, headcount, shift_id, route, remarks, created_by) VALUES
    ((SELECT c.id FROM customers c JOIN customer_groups g ON g.id=c.group_id WHERE g.name='鼎泰豐餐飲股份有限公司' AND c.name='信義旗艦店'),'CONTRACT','SCHEDULED',current_date - 1,'FIXED','09:00','11:00',1,(SELECT id FROM shifts WHERE name='早班'),'第一路','簡報S01',(SELECT id FROM users WHERE employee_no='ADMIN01')),
    ((SELECT c.id FROM customers c JOIN customer_groups g ON g.id=c.group_id WHERE g.name='誠品生活股份有限公司' AND c.name='松菸店'),'ONETIME','SCHEDULED',current_date,'FIXED','09:00','11:00',1,(SELECT id FROM shifts WHERE name='早班'),'第二路','簡報S02',(SELECT id FROM users WHERE employee_no='ADMIN01')),
    ((SELECT c.id FROM customers c JOIN customer_groups g ON g.id=c.group_id WHERE g.name='台灣麥當勞餐廳股份有限公司' AND c.name='台北民生店'),'CONTRACT','SCHEDULED',current_date + 2,'FIXED','13:00','15:00',1,(SELECT id FROM shifts WHERE name='早班'),'第三路','簡報S03',(SELECT id FROM users WHERE employee_no='ADMIN01')),
    ((SELECT c.id FROM customers c JOIN customer_groups g ON g.id=c.group_id WHERE g.name='遠東百貨股份有限公司' AND c.name='信義A13'),'ONETIME','SCHEDULED',current_date + 5,'FIXED','09:00','11:00',1,(SELECT id FROM shifts WHERE name='早班'),'第四路','簡報S04',(SELECT id FROM users WHERE employee_no='ADMIN01')),
    ((SELECT c.id FROM customers c JOIN customer_groups g ON g.id=c.group_id WHERE g.name='台北金融大樓股份有限公司' AND c.name='台北101購物中心'),'CONTRACT','SCHEDULED',current_date + 15,'FIXED','13:00','15:00',1,(SELECT id FROM shifts WHERE name='早班'),'第五路','簡報S05',(SELECT id FROM users WHERE employee_no='ADMIN01'))
  RETURNING id, remarks
)
INSERT INTO task_contents (task_id, content_id)
  SELECT t.id, s.id FROM t CROSS JOIN service_contents s WHERE s.code = 'P';

INSERT INTO task_assignees (task_id, user_id, assigned_by)
  SELECT t.id, (SELECT id FROM users WHERE employee_no='STAFF01'), (SELECT id FROM users WHERE employee_no='ADMIN01')
  FROM tasks t WHERE t.remarks IN ('簡報S01','簡報S02','簡報S03','簡報S04','簡報S05');

-- ---------------------------------------------------------------------------
-- 2) 今日（current_date）補足各轄區都有任務：
--    北早/北一晚（北區，LDR01 所帶轄區同仁）＋ 中區／南區／桃竹區（MGR01/ADMIN01 全轄區視角）
--    其中「簡報T02」刻意指派給北早的 TPM02，但客戶在中區，示範「跑去支援其他轄區」
-- ---------------------------------------------------------------------------
WITH t AS (
  INSERT INTO tasks (customer_id, task_type, status, task_date, time_mode, start_time, end_time, headcount, shift_id, route, remarks, created_by) VALUES
    ((SELECT c.id FROM customers c JOIN customer_groups g ON g.id=c.group_id WHERE g.name='晶華國際酒店集團' AND c.name='台北晶華酒店'),'CONTRACT','SCHEDULED',current_date,'FIXED','08:00','10:00',1,(SELECT id FROM shifts WHERE name='早班'),'第一路','簡報T01',(SELECT id FROM users WHERE employee_no='ADMIN01')),
    ((SELECT c.id FROM customers c JOIN customer_groups g ON g.id=c.group_id WHERE g.name='陽光連鎖餐飲集團' AND c.name='台中西屯門市'),'ONETIME','SCHEDULED',current_date,'FIXED','10:00','12:00',1,(SELECT id FROM shifts WHERE name='早班'),'第二路','簡報T02',(SELECT id FROM users WHERE employee_no='ADMIN01')),
    ((SELECT c.id FROM customers c JOIN customer_groups g ON g.id=c.group_id WHERE g.name='台灣積體電路製造' AND c.name='中科十五廠'),'CONTRACT','SCHEDULED',current_date,'FIXED','08:00','12:00',1,(SELECT id FROM shifts WHERE name='早班'),'第三路','簡報T03',(SELECT id FROM users WHERE employee_no='ADMIN01')),
    ((SELECT c.id FROM customers c JOIN customer_groups g ON g.id=c.group_id WHERE g.name='台灣積體電路製造' AND c.name='南科十八廠'),'ONETIME','SCHEDULED',current_date,'FIXED','08:00','12:00',1,(SELECT id FROM shifts WHERE name='早班'),'第四路','簡報T04',(SELECT id FROM users WHERE employee_no='ADMIN01')),
    ((SELECT c.id FROM customers c JOIN customer_groups g ON g.id=c.group_id WHERE g.name='陽光連鎖餐飲集團' AND c.name='台南永康門市'),'CONTRACT','SCHEDULED',current_date,'FIXED','08:00','12:00',1,(SELECT id FROM shifts WHERE name='早班'),'第五路','簡報T05',(SELECT id FROM users WHERE employee_no='ADMIN01')),
    ((SELECT c.id FROM customers c JOIN customer_groups g ON g.id=c.group_id WHERE g.name='星耀科技股份有限公司' AND c.name='新竹科學園區廠'),'CONTRACT','SCHEDULED',current_date,'FIXED','13:00','17:00',1,(SELECT id FROM shifts WHERE name='早班'),'第六路','簡報T06',(SELECT id FROM users WHERE employee_no='ADMIN01'))
  RETURNING id, remarks
)
INSERT INTO task_contents (task_id, content_id)
  SELECT t.id, s.id FROM t CROSS JOIN service_contents s WHERE s.code = 'P';

INSERT INTO task_assignees (task_id, user_id, assigned_by)
  SELECT t.id, u.id, (SELECT id FROM users WHERE employee_no='ADMIN01')
  FROM (VALUES
    ('簡報T01','TPM02'),  -- 北早同仁，在自己轄區內
    ('簡報T02','TPN02'),  -- 北一晚同仁，去中區客戶支援（示範跨轄區）
    ('簡報T03','TCA01'),  -- 中區早
    ('簡報T04','E0009'),  -- 中區晚
    ('簡報T05','E0010'),  -- 南區早
    ('簡報T06','E0007')   -- 桃二早
  ) AS v(tag, no) JOIN tasks t ON t.remarks = v.tag JOIN users u ON u.employee_no = v.no;

-- ---------------------------------------------------------------------------
-- 3) STAFF01 指定排休（第 8 頁員工資料截圖用；也可手動在排班頁把 STAFF01
--    排進 current_date+7 ~ +8 的任務，觸發「指定排休」違規警示給第 6 頁截圖）
-- ---------------------------------------------------------------------------
INSERT INTO user_leaves (user_id, start_date, end_date, leave_type)
VALUES ((SELECT id FROM users WHERE employee_no='STAFF01'), current_date + 7, current_date + 8, 'ANNUAL_LEAVE');

COMMIT;

-- ============================================================================
-- 清除區：簡報做完後，把下面這段複製出來單獨執行，即可清乾淨（tasks 刪除會
-- 連帶刪掉 task_contents／task_assignees／相關 notifications，因為是 ON DELETE CASCADE）
-- ============================================================================
-- BEGIN;
-- DELETE FROM tasks WHERE remarks LIKE '簡報%';
-- DELETE FROM user_leaves
--   WHERE user_id = (SELECT id FROM users WHERE employee_no='STAFF01')
--     AND start_date = current_date_PLACEHOLDER_SEE_NOTE;  -- 見下方備註
-- COMMIT;
--
-- 備註：user_leaves 的日期是用「執行當下的 current_date + 7」算出來的絕對日期，
-- 清除時 current_date 可能已經不是同一天了，所以不能再用 current_date + 7 去比對。
-- 清除前請先查一次：
--   SELECT * FROM user_leaves WHERE user_id = (SELECT id FROM users WHERE employee_no='STAFF01');
-- 確認日期後，把上面 DELETE 的 start_date 條件換成查到的實際日期，或直接用
--   DELETE FROM user_leaves WHERE user_id = (SELECT id FROM users WHERE employee_no='STAFF01') AND leave_type='ANNUAL_LEAVE';
-- （前提是 STAFF01 原本沒有其他特休紀錄，執行前可以先用上面的 SELECT 確認一下）
