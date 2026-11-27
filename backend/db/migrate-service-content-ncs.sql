-- 任務內容新增「NCS」（可重複執行）
INSERT INTO service_contents (code, name, is_internal) VALUES ('NCS', 'NCS', false)
ON CONFLICT (code) DO NOTHING;
