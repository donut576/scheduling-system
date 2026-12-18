-- 備用窗口改成只有一位，新增「通知信箱」（只放信箱，寄信時當副本 Cc，最多 50 個）。
-- 舊資料：第一位備用窗口保留；第二位起的信箱搬到通知信箱（姓名、電話會不見）。
-- 先執行 migrate-customer-employee-form.sql 與 migrate-license-restrictions-multi.sql，再執行這個檔案；可重複執行。
BEGIN;

ALTER TABLE customers ADD COLUMN IF NOT EXISTS notify_emails text[] NOT NULL DEFAULT '{}';

-- 第 2 位以後的備用窗口（slot >= 3）：信箱併入通知信箱（轉小寫、去重複、最多 50 個），然後刪掉這些聯絡人
UPDATE customers c
   SET notify_emails = (
     SELECT COALESCE((array_agg(t.e ORDER BY t.o))[1:50], '{}')
       FROM (
         SELECT lower(trim(u.x)) AS e, min(u.o) AS o
           FROM unnest(c.notify_emails || ARRAY(
                  SELECT x.email FROM customer_contacts x WHERE x.customer_id = c.id AND x.slot >= 3 ORDER BY x.slot
                )) WITH ORDINALITY AS u(x, o)
          WHERE trim(u.x) <> ''
          GROUP BY lower(trim(u.x))
       ) t
   )
 WHERE EXISTS (SELECT 1 FROM customer_contacts x WHERE x.customer_id = c.id AND x.slot >= 3);

DELETE FROM customer_contacts WHERE slot >= 3;

ALTER TABLE customer_contacts DROP CONSTRAINT IF EXISTS customer_contacts_slot_check;
ALTER TABLE customer_contacts ADD CONSTRAINT customer_contacts_slot_check CHECK (slot BETWEEN 1 AND 2);

ALTER TABLE customers DROP CONSTRAINT IF EXISTS customers_notify_emails_check;
ALTER TABLE customers ADD CONSTRAINT customers_notify_emails_check CHECK (cardinality(notify_emails) <= 50);

COMMIT;
