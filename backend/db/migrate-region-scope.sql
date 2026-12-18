-- 轄區範圍管理：大區（zones）、副理、多位主任、跨大區互看、行政區逐一存放、變更紀錄（可重複執行）
-- 執行：psql "$DATABASE_URL" -f db/migrate-region-scope.sql
-- 做的事：
--   1. 新增 zones（北區、桃竹區、中區、嘉義區、南區）、zone_managers（副理）、zone_peers（互看並可代排班）、region_leaders（群組的多位主任）
--   2. regions 增加 zone_id、shift、is_active（刪除群組＝停用）、updated_at；群組名稱改成只對啟用中的資料要求唯一
--   3. region_areas 的「整個縣市（district 為 NULL）」展開成每個行政區；同一個行政區只能屬於一個大區（有衝突時依規則保留一個並記錄）
--   4. 新增 region_change_log（轄區變更紀錄）
-- 既有的群組依名稱歸大區：北→北區、桃→桃竹區、中區→中區、嘉義→嘉義區、南區→南區；其他名稱歸「未分類」，請到轄區頁調整。
-- 既有的副理依所屬群組歸入大區；沒有所屬群組的副理看不到任何資料，請到轄區頁指定。
BEGIN;

-- ===== 1. 大區與人員關聯 =====
CREATE TABLE IF NOT EXISTS zones (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name text NOT NULL,
  sort_order int NOT NULL DEFAULT 0,
  leader_scope text NOT NULL DEFAULT 'ZONE' CHECK (leader_scope IN ('ZONE','GROUP')),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_zones_name_active ON zones(name) WHERE is_active;
INSERT INTO zones (name, sort_order)
  SELECT v.name, v.ord FROM (VALUES ('北區',1),('桃竹區',2),('中區',3),('嘉義區',4),('南區',5)) v(name, ord)
  WHERE NOT EXISTS (SELECT 1 FROM zones);

CREATE TABLE IF NOT EXISTS zone_managers (
  zone_id bigint NOT NULL REFERENCES zones(id) ON DELETE CASCADE,
  user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (zone_id, user_id)
);
CREATE TABLE IF NOT EXISTS zone_peers (
  zone_id bigint NOT NULL REFERENCES zones(id) ON DELETE CASCADE,
  peer_zone_id bigint NOT NULL REFERENCES zones(id) ON DELETE CASCADE,
  PRIMARY KEY (zone_id, peer_zone_id),
  CHECK (zone_id <> peer_zone_id)
);
CREATE TABLE IF NOT EXISTS region_leaders (
  region_id bigint NOT NULL REFERENCES regions(id) ON DELETE CASCADE,
  user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (region_id, user_id)
);

-- ===== 2. 變更紀錄 =====
CREATE TABLE IF NOT EXISTS region_change_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  batch_id uuid NOT NULL,                -- 同一次儲存的所有紀錄共用，還原時以整批為單位
  actor_id bigint REFERENCES users(id),  -- 操作人；系統（migration）為 NULL
  action text NOT NULL,                  -- AREA_ADD / AREA_REMOVE / AREA_MOVE / GROUP_CREATE / GROUP_UPDATE / GROUP_DELETE / ZONE_* / MIGRATE_RESOLVE
  region_id bigint,
  region_name text,                      -- 紀錄當下的名稱，群組之後改名或停用也看得懂
  zone_id bigint,
  city text,
  district text,
  from_value jsonb,
  to_value jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_region_change_log_batch ON region_change_log(batch_id);
CREATE INDEX IF NOT EXISTS idx_region_change_log_time ON region_change_log(created_at DESC);

-- ===== 3. regions 增加欄位 =====
ALTER TABLE regions ADD COLUMN IF NOT EXISTS zone_id bigint REFERENCES zones(id);
ALTER TABLE regions ADD COLUMN IF NOT EXISTS shift text;
ALTER TABLE regions ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;
ALTER TABLE regions ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

UPDATE regions SET zone_id = (
  SELECT z.id FROM zones z WHERE z.is_active AND z.name = CASE
    WHEN regions.name LIKE '北%' THEN '北區' WHEN regions.name LIKE '桃%' THEN '桃竹區'
    WHEN regions.name LIKE '中區%' THEN '中區' WHEN regions.name LIKE '嘉義%' THEN '嘉義區'
    WHEN regions.name LIKE '南區%' THEN '南區' END
  LIMIT 1) WHERE zone_id IS NULL;
INSERT INTO zones (name, sort_order)
  SELECT '未分類', 99 WHERE EXISTS (SELECT 1 FROM regions WHERE zone_id IS NULL)
  AND NOT EXISTS (SELECT 1 FROM zones WHERE name = '未分類' AND is_active);
UPDATE regions SET zone_id = (SELECT id FROM zones WHERE name = '未分類' AND is_active LIMIT 1) WHERE zone_id IS NULL;
UPDATE regions SET shift = CASE WHEN name LIKE '%早' THEN '早班' WHEN name LIKE '%晚' THEN '晚班'
  WHEN name LIKE '%中' THEN '午班' ELSE '不分班' END WHERE shift IS NULL;
ALTER TABLE regions ALTER COLUMN zone_id SET NOT NULL;
ALTER TABLE regions ALTER COLUMN shift SET NOT NULL;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_regions_shift') THEN
    ALTER TABLE regions ADD CONSTRAINT chk_regions_shift CHECK (shift IN ('早班','午班','晚班','不分班'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'uq_regions_id_zone') THEN
    ALTER TABLE regions ADD CONSTRAINT uq_regions_id_zone UNIQUE (id, zone_id);  -- 給 region_areas 的複合外鍵參照
  END IF;
END $$;
-- 群組名稱只對啟用中的資料要求唯一（停用的群組不佔名稱）
ALTER TABLE regions DROP CONSTRAINT IF EXISTS regions_name_key;
CREATE UNIQUE INDEX IF NOT EXISTS uq_regions_name_active ON regions(name) WHERE is_active;

-- ===== 4. region_areas：展開整個縣市、逐一行政區、一個行政區只屬於一個大區 =====
CREATE TEMP TABLE _cd (city text NOT NULL, district text NOT NULL) ON COMMIT DROP;
INSERT INTO _cd (city, district) VALUES
  ('台北市','中正區'),
  ('台北市','大同區'),
  ('台北市','中山區'),
  ('台北市','松山區'),
  ('台北市','大安區'),
  ('台北市','萬華區'),
  ('台北市','信義區'),
  ('台北市','士林區'),
  ('台北市','北投區'),
  ('台北市','內湖區'),
  ('台北市','南港區'),
  ('台北市','文山區'),
  ('新北市','板橋區'),
  ('新北市','三重區'),
  ('新北市','中和區'),
  ('新北市','永和區'),
  ('新北市','新莊區'),
  ('新北市','新店區'),
  ('新北市','樹林區'),
  ('新北市','鶯歌區'),
  ('新北市','三峽區'),
  ('新北市','淡水區'),
  ('新北市','汐止區'),
  ('新北市','瑞芳區'),
  ('新北市','土城區'),
  ('新北市','蘆洲區'),
  ('新北市','五股區'),
  ('新北市','泰山區'),
  ('新北市','林口區'),
  ('新北市','深坑區'),
  ('新北市','石碇區'),
  ('新北市','坪林區'),
  ('新北市','三芝區'),
  ('新北市','石門區'),
  ('新北市','八里區'),
  ('新北市','平溪區'),
  ('新北市','雙溪區'),
  ('新北市','貢寮區'),
  ('新北市','金山區'),
  ('新北市','萬里區'),
  ('新北市','烏來區'),
  ('基隆市','仁愛區'),
  ('基隆市','信義區'),
  ('基隆市','中正區'),
  ('基隆市','中山區'),
  ('基隆市','安樂區'),
  ('基隆市','暖暖區'),
  ('基隆市','七堵區'),
  ('桃園市','桃園區'),
  ('桃園市','中壢區'),
  ('桃園市','大溪區'),
  ('桃園市','楊梅區'),
  ('桃園市','蘆竹區'),
  ('桃園市','大園區'),
  ('桃園市','龜山區'),
  ('桃園市','八德區'),
  ('桃園市','龍潭區'),
  ('桃園市','平鎮區'),
  ('桃園市','新屋區'),
  ('桃園市','觀音區'),
  ('桃園市','復興區'),
  ('新竹市','東區'),
  ('新竹市','北區'),
  ('新竹市','香山區'),
  ('新竹縣','竹北市'),
  ('新竹縣','竹東鎮'),
  ('新竹縣','新埔鎮'),
  ('新竹縣','關西鎮'),
  ('新竹縣','湖口鄉'),
  ('新竹縣','新豐鄉'),
  ('新竹縣','芎林鄉'),
  ('新竹縣','橫山鄉'),
  ('新竹縣','北埔鄉'),
  ('新竹縣','寶山鄉'),
  ('新竹縣','峨眉鄉'),
  ('新竹縣','尖石鄉'),
  ('新竹縣','五峰鄉'),
  ('苗栗縣','苗栗市'),
  ('苗栗縣','頭份市'),
  ('苗栗縣','竹南鎮'),
  ('苗栗縣','後龍鎮'),
  ('苗栗縣','通霄鎮'),
  ('苗栗縣','苑裡鎮'),
  ('苗栗縣','卓蘭鎮'),
  ('苗栗縣','造橋鄉'),
  ('苗栗縣','西湖鄉'),
  ('苗栗縣','頭屋鄉'),
  ('苗栗縣','公館鄉'),
  ('苗栗縣','銅鑼鄉'),
  ('苗栗縣','三義鄉'),
  ('苗栗縣','大湖鄉'),
  ('苗栗縣','獅潭鄉'),
  ('苗栗縣','三灣鄉'),
  ('苗栗縣','南庄鄉'),
  ('苗栗縣','泰安鄉'),
  ('台中市','中區'),
  ('台中市','東區'),
  ('台中市','南區'),
  ('台中市','西區'),
  ('台中市','北區'),
  ('台中市','北屯區'),
  ('台中市','西屯區'),
  ('台中市','南屯區'),
  ('台中市','太平區'),
  ('台中市','大里區'),
  ('台中市','霧峰區'),
  ('台中市','烏日區'),
  ('台中市','豐原區'),
  ('台中市','后里區'),
  ('台中市','石岡區'),
  ('台中市','東勢區'),
  ('台中市','和平區'),
  ('台中市','新社區'),
  ('台中市','潭子區'),
  ('台中市','大雅區'),
  ('台中市','神岡區'),
  ('台中市','大肚區'),
  ('台中市','沙鹿區'),
  ('台中市','龍井區'),
  ('台中市','梧棲區'),
  ('台中市','清水區'),
  ('台中市','大甲區'),
  ('台中市','外埔區'),
  ('台中市','大安區'),
  ('彰化縣','彰化市'),
  ('彰化縣','員林市'),
  ('彰化縣','和美鎮'),
  ('彰化縣','鹿港鎮'),
  ('彰化縣','溪湖鎮'),
  ('彰化縣','二林鎮'),
  ('彰化縣','田中鎮'),
  ('彰化縣','北斗鎮'),
  ('彰化縣','花壇鄉'),
  ('彰化縣','芬園鄉'),
  ('彰化縣','大村鄉'),
  ('彰化縣','永靖鄉'),
  ('彰化縣','伸港鄉'),
  ('彰化縣','線西鄉'),
  ('彰化縣','福興鄉'),
  ('彰化縣','秀水鄉'),
  ('彰化縣','埔心鄉'),
  ('彰化縣','埔鹽鄉'),
  ('彰化縣','大城鄉'),
  ('彰化縣','芳苑鄉'),
  ('彰化縣','竹塘鄉'),
  ('彰化縣','社頭鄉'),
  ('彰化縣','二水鄉'),
  ('彰化縣','田尾鄉'),
  ('彰化縣','埤頭鄉'),
  ('彰化縣','溪州鄉'),
  ('南投縣','南投市'),
  ('南投縣','埔里鎮'),
  ('南投縣','草屯鎮'),
  ('南投縣','竹山鎮'),
  ('南投縣','集集鎮'),
  ('南投縣','名間鄉'),
  ('南投縣','鹿谷鄉'),
  ('南投縣','中寮鄉'),
  ('南投縣','魚池鄉'),
  ('南投縣','國姓鄉'),
  ('南投縣','水里鄉'),
  ('南投縣','信義鄉'),
  ('南投縣','仁愛鄉'),
  ('雲林縣','斗六市'),
  ('雲林縣','斗南鎮'),
  ('雲林縣','虎尾鎮'),
  ('雲林縣','西螺鎮'),
  ('雲林縣','土庫鎮'),
  ('雲林縣','北港鎮'),
  ('雲林縣','古坑鄉'),
  ('雲林縣','大埤鄉'),
  ('雲林縣','莿桐鄉'),
  ('雲林縣','林內鄉'),
  ('雲林縣','二崙鄉'),
  ('雲林縣','崙背鄉'),
  ('雲林縣','麥寮鄉'),
  ('雲林縣','東勢鄉'),
  ('雲林縣','褒忠鄉'),
  ('雲林縣','台西鄉'),
  ('雲林縣','元長鄉'),
  ('雲林縣','四湖鄉'),
  ('雲林縣','口湖鄉'),
  ('雲林縣','水林鄉'),
  ('嘉義市','東區'),
  ('嘉義市','西區'),
  ('嘉義縣','太保市'),
  ('嘉義縣','朴子市'),
  ('嘉義縣','布袋鎮'),
  ('嘉義縣','大林鎮'),
  ('嘉義縣','民雄鄉'),
  ('嘉義縣','溪口鄉'),
  ('嘉義縣','新港鄉'),
  ('嘉義縣','六腳鄉'),
  ('嘉義縣','東石鄉'),
  ('嘉義縣','義竹鄉'),
  ('嘉義縣','鹿草鄉'),
  ('嘉義縣','水上鄉'),
  ('嘉義縣','中埔鄉'),
  ('嘉義縣','竹崎鄉'),
  ('嘉義縣','梅山鄉'),
  ('嘉義縣','番路鄉'),
  ('嘉義縣','大埔鄉'),
  ('嘉義縣','阿里山鄉'),
  ('台南市','新營區'),
  ('台南市','鹽水區'),
  ('台南市','白河區'),
  ('台南市','柳營區'),
  ('台南市','後壁區'),
  ('台南市','東山區'),
  ('台南市','麻豆區'),
  ('台南市','下營區'),
  ('台南市','六甲區'),
  ('台南市','官田區'),
  ('台南市','大內區'),
  ('台南市','佳里區'),
  ('台南市','學甲區'),
  ('台南市','西港區'),
  ('台南市','七股區'),
  ('台南市','將軍區'),
  ('台南市','北門區'),
  ('台南市','新化區'),
  ('台南市','善化區'),
  ('台南市','新市區'),
  ('台南市','安定區'),
  ('台南市','山上區'),
  ('台南市','玉井區'),
  ('台南市','楠西區'),
  ('台南市','南化區'),
  ('台南市','左鎮區'),
  ('台南市','仁德區'),
  ('台南市','歸仁區'),
  ('台南市','關廟區'),
  ('台南市','龍崎區'),
  ('台南市','永康區'),
  ('台南市','東區'),
  ('台南市','南區'),
  ('台南市','北區'),
  ('台南市','安南區'),
  ('台南市','安平區'),
  ('台南市','中西區'),
  ('高雄市','楠梓區'),
  ('高雄市','左營區'),
  ('高雄市','鼓山區'),
  ('高雄市','三民區'),
  ('高雄市','鹽埕區'),
  ('高雄市','前金區'),
  ('高雄市','新興區'),
  ('高雄市','苓雅區'),
  ('高雄市','前鎮區'),
  ('高雄市','旗津區'),
  ('高雄市','小港區'),
  ('高雄市','鳳山區'),
  ('高雄市','林園區'),
  ('高雄市','大寮區'),
  ('高雄市','大樹區'),
  ('高雄市','大社區'),
  ('高雄市','仁武區'),
  ('高雄市','鳥松區'),
  ('高雄市','岡山區'),
  ('高雄市','橋頭區'),
  ('高雄市','燕巢區'),
  ('高雄市','田寮區'),
  ('高雄市','阿蓮區'),
  ('高雄市','路竹區'),
  ('高雄市','湖內區'),
  ('高雄市','茄萣區'),
  ('高雄市','永安區'),
  ('高雄市','彌陀區'),
  ('高雄市','梓官區'),
  ('高雄市','旗山區'),
  ('高雄市','美濃區'),
  ('高雄市','六龜區'),
  ('高雄市','甲仙區'),
  ('高雄市','杉林區'),
  ('高雄市','內門區'),
  ('高雄市','茂林區'),
  ('高雄市','桃源區'),
  ('高雄市','那瑪夏區'),
  ('屏東縣','屏東市'),
  ('屏東縣','潮州鎮'),
  ('屏東縣','東港鎮'),
  ('屏東縣','恆春鎮'),
  ('屏東縣','萬丹鄉'),
  ('屏東縣','長治鄉'),
  ('屏東縣','麟洛鄉'),
  ('屏東縣','九如鄉'),
  ('屏東縣','里港鄉'),
  ('屏東縣','鹽埔鄉'),
  ('屏東縣','高樹鄉'),
  ('屏東縣','萬巒鄉'),
  ('屏東縣','內埔鄉'),
  ('屏東縣','竹田鄉'),
  ('屏東縣','新埤鄉'),
  ('屏東縣','枋寮鄉'),
  ('屏東縣','新園鄉'),
  ('屏東縣','崁頂鄉'),
  ('屏東縣','林邊鄉'),
  ('屏東縣','南州鄉'),
  ('屏東縣','佳冬鄉'),
  ('屏東縣','琉球鄉'),
  ('屏東縣','車城鄉'),
  ('屏東縣','滿州鄉'),
  ('屏東縣','枋山鄉'),
  ('屏東縣','三地門鄉'),
  ('屏東縣','霧台鄉'),
  ('屏東縣','瑪家鄉'),
  ('屏東縣','泰武鄉'),
  ('屏東縣','來義鄉'),
  ('屏東縣','春日鄉'),
  ('屏東縣','獅子鄉'),
  ('屏東縣','牡丹鄉'),
  ('宜蘭縣','宜蘭市'),
  ('宜蘭縣','羅東鎮'),
  ('宜蘭縣','蘇澳鎮'),
  ('宜蘭縣','頭城鎮'),
  ('宜蘭縣','礁溪鄉'),
  ('宜蘭縣','壯圍鄉'),
  ('宜蘭縣','員山鄉'),
  ('宜蘭縣','冬山鄉'),
  ('宜蘭縣','五結鄉'),
  ('宜蘭縣','三星鄉'),
  ('宜蘭縣','大同鄉'),
  ('宜蘭縣','南澳鄉'),
  ('花蓮縣','花蓮市'),
  ('花蓮縣','鳳林鎮'),
  ('花蓮縣','玉里鎮'),
  ('花蓮縣','新城鄉'),
  ('花蓮縣','吉安鄉'),
  ('花蓮縣','壽豐鄉'),
  ('花蓮縣','光復鄉'),
  ('花蓮縣','豐濱鄉'),
  ('花蓮縣','瑞穗鄉'),
  ('花蓮縣','富里鄉'),
  ('花蓮縣','秀林鄉'),
  ('花蓮縣','萬榮鄉'),
  ('花蓮縣','卓溪鄉'),
  ('台東縣','台東市'),
  ('台東縣','成功鎮'),
  ('台東縣','關山鎮'),
  ('台東縣','卑南鄉'),
  ('台東縣','大武鄉'),
  ('台東縣','太麻里鄉'),
  ('台東縣','東河鄉'),
  ('台東縣','長濱鄉'),
  ('台東縣','鹿野鄉'),
  ('台東縣','池上鄉'),
  ('台東縣','綠島鄉'),
  ('台東縣','延平鄉'),
  ('台東縣','海端鄉'),
  ('台東縣','達仁鄉'),
  ('台東縣','金峰鄉'),
  ('台東縣','蘭嶼鄉'),
  ('澎湖縣','馬公市'),
  ('澎湖縣','湖西鄉'),
  ('澎湖縣','白沙鄉'),
  ('澎湖縣','西嶼鄉'),
  ('澎湖縣','望安鄉'),
  ('澎湖縣','七美鄉'),
  ('金門縣','金城鎮'),
  ('金門縣','金湖鎮'),
  ('金門縣','金沙鎮'),
  ('金門縣','金寧鄉'),
  ('金門縣','烈嶼鄉'),
  ('金門縣','烏坵鄉'),
  ('連江縣','南竿鄉'),
  ('連江縣','北竿鄉'),
  ('連江縣','莒光鄉'),
  ('連江縣','東引鄉');

-- 既有資料若有「整個縣市」以外、不在 22 縣市清單內的縣市，無法展開，先停下來讓人確認
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM region_areas ra WHERE ra.district IS NULL AND NOT EXISTS (SELECT 1 FROM _cd WHERE _cd.city = ra.city)) THEN
    RAISE EXCEPTION 'region_areas 有無法辨識的縣市（district 為 NULL），請先確認縣市名稱（用「台」不用「臺」）';
  END IF;
END $$;
INSERT INTO region_areas (region_id, city, district)
  SELECT ra.region_id, ra.city, cd.district FROM region_areas ra JOIN _cd cd ON cd.city = ra.city
  WHERE ra.district IS NULL ON CONFLICT DO NOTHING;
DELETE FROM region_areas WHERE district IS NULL;
ALTER TABLE region_areas ALTER COLUMN district SET NOT NULL;
DO $$ DECLARE n int; BEGIN
  SELECT count(*) INTO n FROM region_areas ra WHERE NOT EXISTS (SELECT 1 FROM _cd WHERE _cd.city = ra.city AND _cd.district = ra.district);
  IF n > 0 THEN RAISE NOTICE 'region_areas 有 % 筆行政區不在全台清單內（縣市或行政區名稱可能有誤），請到轄區頁確認', n; END IF;
END $$;

ALTER TABLE region_areas ADD COLUMN IF NOT EXISTS zone_id bigint;
UPDATE region_areas ra SET zone_id = r.zone_id FROM regions r WHERE r.id = ra.region_id AND ra.zone_id IS NULL;

-- 同一個行政區若分屬多個大區：林口區歸桃竹區，其他保留大區排序最前面的；被移除的列記在變更紀錄
CREATE TEMP TABLE _winner ON COMMIT DROP AS
  SELECT m.city, m.district,
    (SELECT x.zone_id FROM region_areas x JOIN zones z ON z.id = x.zone_id
      WHERE x.city = m.city AND x.district = m.district
      ORDER BY (z.name = '桃竹區' AND m.city = '新北市' AND m.district = '林口區') DESC, z.sort_order, z.id LIMIT 1) AS zone_id
  FROM (SELECT city, district FROM region_areas GROUP BY city, district HAVING count(DISTINCT zone_id) > 1) m;
CREATE TEMP TABLE _loser ON COMMIT DROP AS
  SELECT ra.region_id, ra.city, ra.district, ra.zone_id, r.name AS region_name
  FROM region_areas ra JOIN _winner w ON w.city = ra.city AND w.district = ra.district AND w.zone_id <> ra.zone_id
  JOIN regions r ON r.id = ra.region_id;
INSERT INTO region_change_log (batch_id, actor_id, action, region_id, region_name, zone_id, city, district, from_value, to_value)
  SELECT gen_random_uuid(), NULL, 'MIGRATE_RESOLVE', region_id, region_name, zone_id, city, district,
         jsonb_build_object('zone_id', zone_id), NULL FROM _loser;
DELETE FROM region_areas ra USING _loser l WHERE ra.region_id = l.region_id AND ra.city = l.city AND ra.district = l.district;

CREATE TABLE IF NOT EXISTS area_zones (   -- 每個行政區屬於哪個大區（同一行政區只能有一個）；由 region_areas 的 trigger 自動維護
  city text NOT NULL,
  district text NOT NULL,
  zone_id bigint NOT NULL REFERENCES zones(id),
  PRIMARY KEY (city, district),
  UNIQUE (city, district, zone_id)
);
INSERT INTO area_zones (city, district, zone_id) SELECT DISTINCT city, district, zone_id FROM region_areas ON CONFLICT DO NOTHING;
ALTER TABLE region_areas ALTER COLUMN zone_id SET NOT NULL;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_region_areas_region_zone') THEN
    ALTER TABLE region_areas ADD CONSTRAINT fk_region_areas_region_zone
      FOREIGN KEY (region_id, zone_id) REFERENCES regions(id, zone_id) ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_region_areas_area_zone') THEN
    ALTER TABLE region_areas ADD CONSTRAINT fk_region_areas_area_zone
      FOREIGN KEY (city, district, zone_id) REFERENCES area_zones(city, district, zone_id);
  END IF;
END $$;

CREATE OR REPLACE FUNCTION region_areas_before_insert() RETURNS trigger AS $fn$
BEGIN
  SELECT zone_id INTO NEW.zone_id FROM regions WHERE id = NEW.region_id;
  INSERT INTO area_zones (city, district, zone_id) VALUES (NEW.city, NEW.district, NEW.zone_id)
    ON CONFLICT (city, district) DO NOTHING;   -- 已屬於別的大區時，不會覆蓋；接著外鍵會擋下這一列
  RETURN NEW;
END $fn$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS trg_region_areas_before_insert ON region_areas;
CREATE TRIGGER trg_region_areas_before_insert BEFORE INSERT ON region_areas
  FOR EACH ROW EXECUTE FUNCTION region_areas_before_insert();

CREATE OR REPLACE FUNCTION region_areas_after_delete() RETURNS trigger AS $fn$
BEGIN
  DELETE FROM area_zones az WHERE az.city = OLD.city AND az.district = OLD.district
    AND NOT EXISTS (SELECT 1 FROM region_areas ra WHERE ra.city = OLD.city AND ra.district = OLD.district);
  RETURN NULL;
END $fn$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS trg_region_areas_after_delete ON region_areas;
CREATE TRIGGER trg_region_areas_after_delete AFTER DELETE ON region_areas
  FOR EACH ROW EXECUTE FUNCTION region_areas_after_delete();

-- ===== 5. 既有資料帶入新的人員關聯 =====
-- 群組的主任：原本的 leader_id，加上所屬群組的主任職位員工
INSERT INTO region_leaders (region_id, user_id) SELECT id, leader_id FROM regions WHERE leader_id IS NOT NULL ON CONFLICT DO NOTHING;
INSERT INTO region_leaders (region_id, user_id)
  SELECT ur.region_id, ur.user_id FROM user_regions ur JOIN users u ON u.id = ur.user_id JOIN positions p ON p.id = u.position_id
  WHERE p.code = 'LEADER' ON CONFLICT DO NOTHING;
-- 副理：依所屬群組的大區
INSERT INTO zone_managers (zone_id, user_id)
  SELECT DISTINCT r.zone_id, ur.user_id FROM user_regions ur JOIN users u ON u.id = ur.user_id JOIN positions p ON p.id = u.position_id
  JOIN regions r ON r.id = ur.region_id WHERE p.code = 'MANAGER' ON CONFLICT DO NOTHING;
DO $$ DECLARE n int; BEGIN
  SELECT count(*) INTO n FROM users u JOIN positions p ON p.id = u.position_id
    WHERE p.code = 'MANAGER' AND u.is_active AND NOT EXISTS (SELECT 1 FROM zone_managers zm WHERE zm.user_id = u.id);
  IF n > 0 THEN RAISE NOTICE '有 % 位副理沒有對應的大區（沒有所屬群組），在轄區頁指定大區之前他們看不到任何資料', n; END IF;
END $$;
-- 互看並可代排班：北區、桃竹區（雙向）。只有第一次執行且沒有任何設定時才寫入
INSERT INTO zone_peers (zone_id, peer_zone_id)
  SELECT a.id, b.id FROM zones a, zones b
  WHERE a.is_active AND b.is_active AND a.name IN ('北區','桃竹區') AND b.name IN ('北區','桃竹區') AND a.id <> b.id
  AND NOT EXISTS (SELECT 1 FROM zone_peers);

COMMIT;
