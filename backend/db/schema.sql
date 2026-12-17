-- Ecolab PE 排班系統 資料庫設計（提案 v0.5，PostgreSQL 16，共 30 張表）
-- 命名：snake_case、複數表名；主鍵 id（bigint identity）；時間用 timestamptz；日期用 date

-- ========== 1. 字典表（取代前端寫死的列舉）==========
CREATE TABLE zones (              -- 大區：北區、桃竹區、中區、嘉義區、南區（可由管理員新增、改名、停用）
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name text NOT NULL,
  sort_order int NOT NULL DEFAULT 0,
  leader_scope text NOT NULL DEFAULT 'ZONE' CHECK (leader_scope IN ('ZONE','GROUP')),  -- 主任可看／改的範圍：整個大區，或只有自己的群組
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX uq_zones_name_active ON zones(name) WHERE is_active;
CREATE TABLE area_zones (         -- 每個行政區屬於哪個大區（同一個行政區只能屬於一個大區）；由 region_areas 的 trigger 自動維護
  city text NOT NULL,
  district text NOT NULL,
  zone_id bigint NOT NULL REFERENCES zones(id),
  PRIMARY KEY (city, district),
  UNIQUE (city, district, zone_id)
);
CREATE TABLE regions (            -- 群組（舊稱轄區）：北早、北中、北晚、桃一早、桃竹晚、中早、嘉義…（可由管理員在轄區頁新增、停用）
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name text NOT NULL,             -- 只對啟用中的群組要求唯一（見 uq_regions_name_active）
  color text,                     -- 轄區顯示顏色（班表、地圖共用）
  zone_id bigint NOT NULL REFERENCES zones(id),
  shift text NOT NULL DEFAULT '不分班' CONSTRAINT chk_regions_shift CHECK (shift IN ('早班','午班','晚班','不分班')),
  is_active boolean NOT NULL DEFAULT true,   -- 前端「刪除群組」＝停用，資料保留（歷史任務、員工所屬仍看得到名稱）
  updated_at timestamptz NOT NULL DEFAULT now(),  -- 樂觀鎖：兩位管理員同時編輯時，後存的會被擋下
  leader_id bigint,               -- 已停用，程式不再讀寫：舊版的單一負責主任，改用 region_leaders（多位主任）；稍後補 FK
  CONSTRAINT uq_regions_id_zone UNIQUE (id, zone_id)   -- 給 region_areas 的複合外鍵參照
);
CREATE UNIQUE INDEX uq_regions_name_active ON regions(name) WHERE is_active;
-- 群組與行政區的對照：每個行政區一列（不再有「整個縣市」NULL 列）；同一個行政區可以同時屬於同大區內的多個群組，
-- 但不能跨大區（zone_id 由 trigger 帶入，並用複合外鍵確保與 area_zones 一致）。
-- 客戶的群組由客戶的 city、district 比對這張表算出，不再手動選。
CREATE TABLE region_areas (
  region_id bigint NOT NULL REFERENCES regions(id) ON DELETE CASCADE,
  city text NOT NULL,             -- 縣市，例：新北市（用「台」不用「臺」，與前端一致）
  district text NOT NULL,         -- 行政區，例：淡水區
  zone_id bigint NOT NULL,        -- 群組所屬大區；寫入時由 trigger 填入
  UNIQUE (region_id, city, district),
  CONSTRAINT fk_region_areas_region_zone FOREIGN KEY (region_id, zone_id) REFERENCES regions(id, zone_id) ON UPDATE CASCADE,
  CONSTRAINT fk_region_areas_area_zone FOREIGN KEY (city, district, zone_id) REFERENCES area_zones(city, district, zone_id)
);
CREATE INDEX idx_region_areas_area ON region_areas(city, district);
CREATE FUNCTION region_areas_before_insert() RETURNS trigger AS $fn$
BEGIN
  SELECT zone_id INTO NEW.zone_id FROM regions WHERE id = NEW.region_id;
  INSERT INTO area_zones (city, district, zone_id) VALUES (NEW.city, NEW.district, NEW.zone_id)
    ON CONFLICT (city, district) DO NOTHING;   -- 已屬於別的大區時，不會覆蓋；接著外鍵會擋下這一列
  RETURN NEW;
END $fn$ LANGUAGE plpgsql;
CREATE TRIGGER trg_region_areas_before_insert BEFORE INSERT ON region_areas
  FOR EACH ROW EXECUTE FUNCTION region_areas_before_insert();
CREATE FUNCTION region_areas_after_delete() RETURNS trigger AS $fn$
BEGIN
  DELETE FROM area_zones az WHERE az.city = OLD.city AND az.district = OLD.district
    AND NOT EXISTS (SELECT 1 FROM region_areas ra WHERE ra.city = OLD.city AND ra.district = OLD.district);
  RETURN NULL;
END $fn$ LANGUAGE plpgsql;
CREATE TRIGGER trg_region_areas_after_delete AFTER DELETE ON region_areas
  FOR EACH ROW EXECUTE FUNCTION region_areas_after_delete();
CREATE TABLE positions (          -- 職位
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code text NOT NULL UNIQUE,      -- STAFF / CONTRACT_STAFF / LEADER(主任) / MANAGER(副理) / ADMIN_STAFF / OTHER(其他人員)
  name text NOT NULL
);
CREATE TABLE shifts (             -- 班別
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name text NOT NULL UNIQUE,      -- 例：早班、晚班（不含地區，地區另由轄區表示）
  start_time time, end_time time
);
CREATE TABLE licenses (           -- 證照（專技、施藥、火蟻防治…）
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code text NOT NULL UNIQUE,      -- PROFESSIONAL / PEST_CONTROL / FIRE_ANT ...
  license_name text NOT NULL      -- 證照名稱
);
CREATE TABLE service_contents (   -- 服務項目（P、R、S、白蟻…）
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  is_internal boolean NOT NULL DEFAULT false  -- 內部任務（如 TRAINING）
);
CREATE TABLE holidays (           -- 放假日（官方備註有名稱的日期，含落在週末的）；補班日 2026 起不存在
  holiday_date date PRIMARY KEY,
  name text NOT NULL,             -- 如 開國紀念日、春節、補假
  source text NOT NULL DEFAULT 'OFFICIAL' CHECK (source IN ('OFFICIAL','COMPANY'))
);

-- ========== 2. 角色與權限（登入帳號即員工編號，帳號資料在 users）==========
CREATE TABLE roles (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code text NOT NULL UNIQUE,      -- EMPLOYEE / LEADER(主任) / MANAGER(副理) / ADMIN
  name text NOT NULL
);
CREATE TABLE permissions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code text NOT NULL UNIQUE,      -- 例：task:create
  name text NOT NULL
);
CREATE TABLE role_permissions (
  role_id bigint NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission_id bigint NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_id)
);

-- ========== 3. 使用者（員工與登入帳號合併）==========
CREATE TABLE users (              -- 每位員工即一個使用者；登入帳號 = 員工編號
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  employee_no text NOT NULL UNIQUE,                 -- 員工編號，同時是登入帳號
  name text NOT NULL,
  phone text,
  email text,
  password text NOT NULL DEFAULT 'Ecolab1234',      -- 目前存明碼；預設密碼 Ecolab1234
  password_format text NOT NULL DEFAULT 'PLAIN' CHECK (password_format IN ('PLAIN','BCRYPT')), -- 日後改存雜湊用
  role_id bigint NOT NULL REFERENCES roles(id),     -- 權限
  position_id bigint NOT NULL REFERENCES positions(id), -- 身分（一般／約聘／主任／副理／行政）
  region_id bigint REFERENCES regions(id),          -- 所屬轄區（組別）
  shift_id bigint REFERENCES shifts(id),
  is_active boolean NOT NULL DEFAULT true,
  must_change_password boolean NOT NULL DEFAULT true, -- 首次登入或使用預設密碼時為 true，登入後強制改密碼
  last_login_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX uq_users_email_lower ON users (lower(email)) WHERE email IS NOT NULL;
CREATE TABLE password_reset_tokens (  -- 忘記密碼寄信的重設連結（只存 token 的雜湊）
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,            -- 用過或被新申請作廢時填入
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_reset_tokens_user ON password_reset_tokens(user_id, created_at DESC);
ALTER TABLE regions ADD CONSTRAINT fk_region_leader FOREIGN KEY (leader_id) REFERENCES users(id);

CREATE TABLE region_leaders (     -- 群組的主任（可多位；一位主任也可以管多個群組）
  region_id bigint NOT NULL REFERENCES regions(id) ON DELETE CASCADE,
  user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (region_id, user_id)
);
CREATE TABLE zone_managers (      -- 大區的副理（可多位；一位副理也可以管多個大區，例如中區＋嘉義區）
  zone_id bigint NOT NULL REFERENCES zones(id) ON DELETE CASCADE,
  user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (zone_id, user_id)
);
CREATE TABLE zone_peers (         -- 互看並可代排班的大區（雙向，由後端成對寫入）：北區↔桃竹區
  zone_id bigint NOT NULL REFERENCES zones(id) ON DELETE CASCADE,
  peer_zone_id bigint NOT NULL REFERENCES zones(id) ON DELETE CASCADE,
  PRIMARY KEY (zone_id, peer_zone_id),
  CHECK (zone_id <> peer_zone_id)
);
CREATE TABLE region_change_log (  -- 轄區變更紀錄：同一次儲存共用 batch_id，之後要還原時以整批為單位
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  batch_id uuid NOT NULL,
  actor_id bigint REFERENCES users(id),
  action text NOT NULL,           -- AREA_ADD / AREA_REMOVE / AREA_MOVE / GROUP_CREATE / GROUP_UPDATE / GROUP_DELETE / ZONE_CREATE / ZONE_UPDATE / ZONE_DELETE / MIGRATE_RESOLVE
  region_id bigint,
  region_name text,               -- 記錄當下的名稱，群組之後改名或停用也看得懂
  zone_id bigint,
  city text,
  district text,
  from_value jsonb,
  to_value jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_region_change_log_batch ON region_change_log(batch_id);
CREATE INDEX idx_region_change_log_time ON region_change_log(created_at DESC);

CREATE TABLE user_regions (       -- 員工所屬群組（多對多）：主任、副理可同時屬於多個群組；其他職位只有一個。users.region_id 存其中的主要群組（第一個）
  user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  region_id bigint NOT NULL REFERENCES regions(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, region_id)
);

CREATE TABLE user_licenses (      -- 持有證照與期限
  user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  license_id bigint NOT NULL REFERENCES licenses(id),
  effective_on date,              -- 證書生效日；排班時須在生效日之後才算有效
  expires_on date,                -- 到期日；空白 = 長期有效
  PRIMARY KEY (user_id, license_id),
  CHECK (expires_on IS NULL OR effective_on IS NULL OR expires_on >= effective_on)
);
CREATE TABLE user_leaves (        -- 指定排休：一天或一段期間（一天則起訖同日）
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  start_date date NOT NULL,
  end_date date NOT NULL,
  leave_type text NOT NULL CHECK (leave_type IN ('REGULAR_LEAVE','ANNUAL_LEAVE','OTHER_LEAVE')),
  CHECK (end_date >= start_date)
);

-- ========== 4. 客戶 ==========
CREATE TABLE customer_groups (    -- 集團／公司
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name text NOT NULL UNIQUE
);
CREATE TABLE customers (          -- 分店／服務場域
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  group_id bigint NOT NULL REFERENCES customer_groups(id),
  name text NOT NULL,
  city text,                      -- 縣市；與 district 一起決定客戶屬於哪些群組（見 region_areas）
  district text,                  -- 行政區
  address text,
  latitude numeric(9,6), longitude numeric(9,6),
  -- 座標來源與到期（見 migrate-geocoding.sql）：GOOGLE 查到的座標最多存 30 天，到期前由排程重新查詢
  geocode_status text NOT NULL DEFAULT 'PENDING' CHECK (geocode_status IN ('PENDING','OK','LOW_ACCURACY','FAILED','MANUAL')),
  geocode_source text CHECK (geocode_source IN ('GOOGLE','MANUAL')),
  geocode_accuracy text,
  geocoded_at timestamptz,
  geocode_expires_at timestamptz,
  geocode_attempts int NOT NULL DEFAULT 0,
  geocode_last_attempt_at timestamptz,
  geocode_error text,
  -- 證照限制可複選：需專技／需一般安全衛生6小時／其他；空陣列＝無
  license_restrictions text[] NOT NULL DEFAULT '{}' CHECK (license_restrictions <@ ARRAY['PROFESSIONAL','SAFETY_6HR','CUSTOM']::text[]),
  license_restriction_note text,                    -- 選「其他」時必填
  CONSTRAINT chk_license_note CHECK (NOT ('CUSTOM' = ANY(license_restrictions)) OR length(trim(coalesce(license_restriction_note,''))) > 0),
  notify_emails text[] NOT NULL DEFAULT '{}' CHECK (cardinality(notify_emails) <= 50), -- 通知信箱：寄信時當副本（Cc），只有信箱，最多 50 個
  remarks text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- 同一集團下的分店名稱只對「啟用中」的資料要求唯一，停用後可重新建立同名分店
CREATE UNIQUE INDEX uq_customers_group_name_active ON customers(group_id, name) WHERE is_active;
CREATE INDEX idx_customers_geocode_expires ON customers(geocode_expires_at) WHERE geocode_source = 'GOOGLE';
CREATE INDEX idx_customers_geocode_pending ON customers(geocode_status) WHERE geocode_status IN ('PENDING','FAILED');
CREATE TABLE api_usage (          -- 每月 API 用量（GEOCODE／MAP_LOAD），用來擋住每月上限
  month date NOT NULL,
  kind text NOT NULL,
  used int NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (month, kind)
);
CREATE TABLE customer_contacts (  -- 聯絡人：slot 1 = 主要聯絡人（必填）；slot 2 = 備用窗口（只有一位，選填）
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  customer_id bigint NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  slot smallint NOT NULL CHECK (slot BETWEEN 1 AND 2),
  name text NOT NULL,
  phone text,                     -- 主要聯絡人：市話；備用窗口：電話／手機（同一欄）
  mobile text,                    -- 主要聯絡人的手機（備用窗口不使用）
  email text NOT NULL,
  UNIQUE (customer_id, slot)
);

-- ========== 5. 任務 ==========
CREATE TABLE recurrence_series (  -- 循環任務母規則（由後端展開成多筆 tasks）
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  frequency text NOT NULL CHECK (frequency IN ('weekly','monthly','quarterly')),
  interval_n int NOT NULL DEFAULT 1 CHECK (interval_n > 0),
  days_of_week smallint[] CHECK (days_of_week IS NULL OR cardinality(days_of_week) = 1),  -- 目前限單選；日後放寬只需移除此限制
  day_of_month smallint,
  end_type text NOT NULL CHECK (end_type IN ('never','date','count')),
  end_date date,
  end_count int,
  template_body jsonb,  -- 'never' 系列用：建立當下送出的任務內容，排程工作靠這個自動延續
  created_by bigint REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE tasks (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  customer_id bigint NOT NULL REFERENCES customers(id),
  series_id bigint REFERENCES recurrence_series(id),
  task_type text NOT NULL CHECK (task_type IN ('CONTRACT','ONETIME','ESR')),
  status text NOT NULL DEFAULT 'UNSCHEDULED'
    CHECK (status IN ('UNSCHEDULED','SCHEDULED','MODIFIED','CONFIRMED','PENDING_APPROVAL','CANCELLED')),
  alert_status text NOT NULL DEFAULT 'CLEAN' CHECK (alert_status IN ('CLEAN','VIOLATED','OVERRIDDEN','REJECTED')),
  task_date date,
  time_mode text NOT NULL DEFAULT 'FIXED' CHECK (time_mode IN ('FIXED','FLEXIBLE')),
  start_time time, end_time time,
  is_overnight boolean NOT NULL DEFAULT false,
  time_remark text,               -- 彈性任務「說明（選填）」
  headcount int NOT NULL DEFAULT 1 CHECK (headcount > 0),
  shift_id bigint REFERENCES shifts(id),    -- 有選轄區時由轄區決定
  region_id bigint REFERENCES regions(id),  -- 任務表單選的轄區；空的話由客戶地址＋班別推算（services/taskRegion.js）
  route text,
  other_content_note text,
  remarks text,
  is_makeup boolean NOT NULL DEFAULT false,
  original_date date, makeup_reason text,
  report_types text[],
  report_notes text,
  override_remark text,
  from_pending_id bigint,         -- 稍後補 FK
  reject_reason text,             -- 副總駁回原因；駁回後任務回待排區，重新排班（已排班）後清除
  rejected_assignees text,        -- 駁回時被移除的指派人員姓名（頓號分隔），顯示用
  pending_snapshot jsonb,         -- 待排任務第一次拖進日曆前的排班欄位，移回待排時還原
  created_by bigint REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  -- 固定時段必須有起訖；彈性任務不需要
  CONSTRAINT chk_fixed_needs_time CHECK (time_mode = 'FLEXIBLE' OR (start_time IS NOT NULL AND end_time IS NOT NULL))
);
CREATE INDEX idx_tasks_date ON tasks(task_date);
CREATE INDEX idx_tasks_customer ON tasks(customer_id);
CREATE INDEX idx_tasks_series ON tasks(series_id);
CREATE INDEX idx_tasks_status_date ON tasks(status, task_date);

CREATE TABLE task_contents (
  task_id bigint NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  content_id bigint NOT NULL REFERENCES service_contents(id),
  PRIMARY KEY (task_id, content_id)
);
CREATE TABLE task_assignees (
  task_id bigint NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  user_id bigint NOT NULL REFERENCES users(id),
  assigned_by bigint REFERENCES users(id),
  assigned_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (task_id, user_id)
);
CREATE INDEX idx_task_assignees_emp ON task_assignees(user_id);

CREATE TABLE pending_customers (  -- 待排任務（排定後轉成正式任務）
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  customer_id bigint NOT NULL REFERENCES customers(id),
  task_type text,
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','CONFIRMED','CONVERTED')),
  headcount int NOT NULL DEFAULT 1,
  shift_id bigint REFERENCES shifts(id),
  route text, remarks text,
  converted_task_id bigint REFERENCES tasks(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE tasks ADD CONSTRAINT fk_task_pending FOREIGN KEY (from_pending_id) REFERENCES pending_customers(id);

-- ========== 6. 警示與核准 ==========
CREATE TABLE task_alerts (        -- 任務違反的警示規則
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  task_id bigint NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  rule_id text NOT NULL CHECK (rule_id IN ('LICENSE_REQUIRED','CONSECUTIVE_DAYS','DAILY_HOURS_EXCEEDED','DUPLICATE_SLOT','DESIGNATED_LEAVE','HEADCOUNT_BELOW_MIN')),
  severity text NOT NULL CHECK (severity IN ('BLOCKING','WARNING','INFO')),
  message text,
  details jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_task_alerts_task ON task_alerts(task_id);
CREATE TABLE approvals (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  task_id bigint NOT NULL REFERENCES tasks(id),
  type text NOT NULL CHECK (type IN ('TASK_CHANGE','ALERT_OVERRIDE','SCHEDULE_CHANGE','SHIFT_CHANGE')),
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','REJECTED','WITHDRAWN')),
  requested_by bigint NOT NULL REFERENCES users(id),
  change_summary text,
  diff jsonb,                     -- [{field,label,before,after}]
  override_remark text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_approvals_task   ON approvals(task_id);
CREATE INDEX idx_approvals_status ON approvals(status, created_at DESC);
CREATE TABLE approval_steps (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  approval_id bigint NOT NULL REFERENCES approvals(id) ON DELETE CASCADE,
  step_no smallint NOT NULL,
  approver_id bigint NOT NULL REFERENCES users(id),
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','REJECTED','WITHDRAWN')),
  comment text,
  decided_at timestamptz,
  UNIQUE (approval_id, step_no)
);

-- ========== 7. 通知（站內／紀錄）與寄信（發送）拆開 ==========
CREATE TABLE notification_templates (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name text NOT NULL,
  type text NOT NULL CHECK (type IN ('SCHEDULE_REMINDER','CUSTOMER_NOTIFY','EMPLOYEE_DISPATCH','CHANGE_APPROVAL','APPROVAL_RESULT','CHANGE_DIGEST','LICENSE_EXPIRY')),
  subject text NOT NULL,
  content text NOT NULL,
  variables text[],
  -- 每日合併信的分段內容（通知管理頁可編輯）：開頭、新增／修改／取消各一段、證照到期每人一行、結尾
  header text, created_block text, updated_block text, canceled_block text, item_block text, footer text
);
CREATE TABLE notifications (      -- 「通知」：系統要告知誰什麼事（站內訊息／通知紀錄）
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  type text NOT NULL,
  template_id bigint REFERENCES notification_templates(id),
  recipient_user_id bigint REFERENCES users(id),
  recipient_contact_id bigint REFERENCES customer_contacts(id),
  task_id bigint REFERENCES tasks(id) ON DELETE CASCADE,  -- 任務刪除時，相關通知一併刪除
  subject text NOT NULL,
  content text NOT NULL,
  is_read boolean NOT NULL DEFAULT false,
  created_by bigint REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  channel text NOT NULL DEFAULT 'EMAIL' CHECK (channel IN ('IN_APP','EMAIL')),   -- IN_APP：站內通知；EMAIL：寄信紀錄
  action text CHECK (action IS NULL OR action IN ('CREATED','UPDATED','CANCELED')), -- 站內任務異動：最新動作
  payload jsonb,                  -- 前端卡片用的內容（任務異動、證照到期）
  history jsonb NOT NULL DEFAULT '[]', -- 同一任務的異動歷程（員工同一任務只留一筆，後續異動更新這一筆）
  read_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (recipient_user_id IS NOT NULL OR recipient_contact_id IS NOT NULL)
);
CREATE UNIQUE INDEX uq_inapp_user_task ON notifications (recipient_user_id, task_id)
  WHERE channel = 'IN_APP' AND task_id IS NOT NULL AND recipient_user_id IS NOT NULL;
CREATE INDEX idx_notifications_user ON notifications (recipient_user_id, channel, created_at DESC);
CREATE UNIQUE INDEX uq_license_notice ON notifications (recipient_user_id, (payload->>'key'))
  WHERE type = 'LICENSE_EXPIRY' AND channel = 'IN_APP';  -- 證照到期：同一位主任、同一張證照只有一筆
CREATE TABLE email_outbox (       -- 「寄信」：實際寄出的信件佇列，含重試與結果
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  notification_id bigint REFERENCES notifications(id),
  to_email text NOT NULL,
  cc_email text,                  -- 副本（Cc）收件人，逗號分隔；客戶信放通知信箱
  subject text NOT NULL,
  body text NOT NULL,
  status text NOT NULL DEFAULT 'QUEUED' CHECK (status IN ('QUEUED','SENDING','SENT','FAILED')),
  attempts int NOT NULL DEFAULT 0,
  last_error text,
  scheduled_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  recipient_type text,            -- CUSTOMER／EMPLOYEE
  recipient_user_id bigint REFERENCES users(id),
  recipient_contact_id bigint REFERENCES customer_contacts(id),
  recipient_name text,            -- 客戶＝集團 - 分店；員工＝姓名
  region_id bigint REFERENCES regions(id),  -- 這封信屬於哪個群組（早、晚班不合併）
  leader_id bigint REFERENCES users(id),    -- 負責寄出的主任（發送紀錄只看自己的用）
  items jsonb NOT NULL DEFAULT '[]',        -- 信裡每個任務與標籤（新增／修改／取消），發送紀錄用
  html text
);
CREATE INDEX idx_outbox_status ON email_outbox(status, scheduled_at);
CREATE INDEX idx_outbox_sent ON email_outbox (sent_at DESC) WHERE status = 'SENT';
-- 上次寄給某位收件人的版本：決定下一封信這個任務該標「新增」「修改」還是「取消」
CREATE TABLE mail_task_state (
  recipient_key text NOT NULL,                 -- 'E' + 員工 id，或 'C' + 客戶聯絡人 id
  task_id bigint NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  last_action text NOT NULL CHECK (last_action IN ('CREATED','UPDATED','CANCELED')),
  snapshot jsonb NOT NULL,                     -- 上次寄出時的任務內容
  sent_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (recipient_key, task_id)
);

-- 每日合併通知：任務有建立／修改／刪除時先記一筆待通知，每天由主任設定的時間統一合併寄出
CREATE TABLE system_settings (    -- 全域設定（key／value）
  key text PRIMARY KEY,           -- 全域備用設定，例：notify_default_time（預設 17:00）；自動通知開關與發送時間是每位主任各自的，放 notification_schedules
  value text NOT NULL,
  description text,
  updated_by bigint REFERENCES users(id),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE notification_schedules ( -- 每位主任各自的每日通知設定（發送時間＋自動通知開關）
  user_id bigint PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, -- 主任（LEADER）
  send_time time NOT NULL,        -- 每天幾點統一發送
  is_enabled boolean NOT NULL DEFAULT true, -- 這位主任的自動通知開關；關閉時其轄區的異動不寄信
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE notification_changes ( -- 待合併的異動：同收件人同一天的多筆合併成一封
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  task_id bigint NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  change_type text NOT NULL CHECK (change_type IN ('CREATED','UPDATED','DELETED')),
  recipient_type text NOT NULL CHECK (recipient_type IN ('CUSTOMER','EMPLOYEE')),
  recipient_user_id bigint REFERENCES users(id),             -- 員工收件人
  recipient_contact_id bigint REFERENCES customer_contacts(id), -- 客戶聯絡人收件人
  region_id bigint REFERENCES regions(id),                   -- 決定用哪位主任的發送時間
  change_date date NOT NULL,      -- 異動發生的日期（同收件人同日期合併）
  detail jsonb,                   -- 異動摘要（改了哪些欄位、前後值）
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','SENT','CANCELLED')),
  notification_id bigint REFERENCES notifications(id) ON DELETE SET NULL, -- 合併寄出後對應的通知
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((recipient_type = 'EMPLOYEE' AND recipient_user_id IS NOT NULL AND recipient_contact_id IS NULL)
      OR (recipient_type = 'CUSTOMER' AND recipient_contact_id IS NOT NULL AND recipient_user_id IS NULL))
);
CREATE INDEX idx_changes_pending ON notification_changes(status, change_date);

-- ========== 8. 稽核 ==========
CREATE TABLE audit_logs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  action_type text NOT NULL CHECK (action_type IN ('SCHEDULE_CHANGE','ALERT_OVERRIDE','PERMISSION_CHANGE','DELETE')),
  operator_id bigint REFERENCES users(id),
  target_type text NOT NULL,
  target_id text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_audit_target ON audit_logs(target_type, target_id);

-- operation_logs／login_logs：SYSADMIN 專用系統紀錄（見 claude/SYSADMIN-系統紀錄規劃.md）。
-- 只記寫入類操作與登入，只能新增；operation_logs 以觸發器擋掉 UPDATE/DELETE，連 ADMIN 也不能改或刪。
CREATE TABLE operation_logs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  duration_ms integer,
  operator_id bigint REFERENCES users(id),
  operator_name text,
  operator_role text,
  action_type text NOT NULL CHECK (action_type IN ('CREATE','UPDATE','DELETE','EXPORT','IMPORT','PERMISSION_CHANGE')),
  module text NOT NULL,
  target_type text,
  target_id text,
  target_label text,
  before_data jsonb,
  after_data jsonb,
  result text NOT NULL CHECK (result IN ('SUCCESS','FAILED','DENIED')),
  error_message text,
  request_method text,
  request_path text,
  status_code integer,
  request_id text
);
CREATE INDEX idx_operation_logs_started ON operation_logs(started_at DESC);
CREATE INDEX idx_operation_logs_operator ON operation_logs(operator_id, started_at DESC);
CREATE INDEX idx_operation_logs_module ON operation_logs(module, started_at DESC);
CREATE INDEX idx_operation_logs_request ON operation_logs(request_id);

CREATE TABLE login_logs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id bigint REFERENCES users(id),
  account text NOT NULL,
  login_at timestamptz NOT NULL DEFAULT now(),
  logout_at timestamptz,
  session_id text,
  result text NOT NULL CHECK (result IN ('SUCCESS','WRONG_PASSWORD','LOCKED','INACTIVE'))
);
CREATE INDEX idx_login_logs_user ON login_logs(user_id, login_at DESC);
CREATE INDEX idx_login_logs_login_at ON login_logs(login_at DESC);

CREATE OR REPLACE FUNCTION forbid_operation_log_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'operation_logs 僅能新增，不可修改或刪除';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER trg_operation_logs_no_update BEFORE UPDATE ON operation_logs
  FOR EACH ROW EXECUTE FUNCTION forbid_operation_log_mutation();
CREATE TRIGGER trg_operation_logs_no_delete BEFORE DELETE ON operation_logs
  FOR EACH ROW EXECUTE FUNCTION forbid_operation_log_mutation();

CREATE OR REPLACE FUNCTION guard_login_log_update() RETURNS trigger AS $$
BEGIN
  IF OLD.logout_at IS NOT NULL THEN
    RAISE EXCEPTION 'login_logs 的 logout_at 只能回填一次，不可再次修改';
  END IF;
  IF NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.account IS DISTINCT FROM OLD.account
     OR NEW.login_at IS DISTINCT FROM OLD.login_at OR NEW.session_id IS DISTINCT FROM OLD.session_id
     OR NEW.result IS DISTINCT FROM OLD.result OR NEW.logout_at IS NULL THEN
    RAISE EXCEPTION 'login_logs 只能回填 logout_at，其他欄位不可修改';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER trg_login_logs_guard_update BEFORE UPDATE ON login_logs
  FOR EACH ROW EXECUTE FUNCTION guard_login_log_update();
CREATE OR REPLACE FUNCTION forbid_login_log_delete() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'login_logs 不可刪除';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER trg_login_logs_no_delete BEFORE DELETE ON login_logs
  FOR EACH ROW EXECUTE FUNCTION forbid_login_log_delete();
