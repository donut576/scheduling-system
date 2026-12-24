-- NCS 從「任務內容」移到「任務類型」（可重複執行）
-- 1. 任務類型允許 NCS
-- 2. 內容有勾 NCS 的任務：類型改成 NCS，內容拿掉 NCS（其他內容保留）
-- 3. 循環任務的範本（自動延續用）也一起改
-- 4. 刪除任務內容選項 NCS
BEGIN;

ALTER TABLE tasks DROP CONSTRAINT IF EXISTS tasks_task_type_check;
ALTER TABLE tasks ADD CONSTRAINT tasks_task_type_check
  CHECK (task_type IN ('CONTRACT','ONETIME','ESR','NCS'));

UPDATE tasks SET task_type = 'NCS'
WHERE id IN (
  SELECT tc.task_id FROM task_contents tc
  JOIN service_contents sc ON sc.id = tc.content_id
  WHERE sc.code = 'NCS'
);

DELETE FROM task_contents
WHERE content_id IN (SELECT id FROM service_contents WHERE code = 'NCS');

UPDATE recurrence_series
SET template_body = template_body
  || jsonb_build_object(
       'taskType', 'NCS',
       'contents', COALESCE(
         (SELECT jsonb_agg(c) FROM jsonb_array_elements(template_body->'contents') c WHERE c <> '"NCS"'),
         '[]'::jsonb))
WHERE template_body->'contents' ? 'NCS';

DELETE FROM service_contents WHERE code = 'NCS';

COMMIT;