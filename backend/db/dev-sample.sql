-- 開發用範例資料（虛構，僅限本機開發）。上線前、打包 Docker 之前整份移除，不要放進正式資料庫。
-- 使用方式：先執行 schema.sql、seed.sql，再執行本檔。可重複執行前請先清空資料庫（DROP SCHEMA public CASCADE）。
-- 群組（轄區）與行政區對照在 seed.sql；員工所屬群組與客戶的縣市、行政區在本檔。
BEGIN;

-- 員工（登入帳號 = 員工編號）。必須含固定登入對應的 ADMIN01、MGR01、LDR01、STAFF01、TPA02
INSERT INTO users (employee_no, name, phone, email, role_id, position_id, region_id, shift_id, must_change_password) VALUES
  ('ADMIN01','系統管理員','0900-000-000','admin01@example.com',(SELECT id FROM roles WHERE code='ADMIN'),(SELECT id FROM positions WHERE code='ADMIN_STAFF'),NULL,NULL,false),
  ('LDR01','Demo 台北主任','0912-345-678','ldr01@example.com',(SELECT id FROM roles WHERE code='LEADER'),(SELECT id FROM positions WHERE code='LEADER'),(SELECT id FROM regions WHERE name='北早'),(SELECT id FROM shifts WHERE name='早班'),false),
  ('STAFF01','Demo 員工','0988776655','staff01@example.com',(SELECT id FROM roles WHERE code='EMPLOYEE'),(SELECT id FROM positions WHERE code='STAFF'),(SELECT id FROM regions WHERE name='北早'),(SELECT id FROM shifts WHERE name='早班'),false),
  ('MGR01','Demo 副理','0900-000-001','mgr01@example.com',(SELECT id FROM roles WHERE code='MANAGER'),(SELECT id FROM positions WHERE code='MANAGER'),NULL,NULL,false),
  ('E0003','黃俊傑','0933445566','e0003@example.com',(SELECT id FROM roles WHERE code='MANAGER'),(SELECT id FROM positions WHERE code='MANAGER'),(SELECT id FROM regions WHERE name='北早'),(SELECT id FROM shifts WHERE name='早班'),false),
  ('TPM01','陳建志','0911223344','tpm01@example.com',(SELECT id FROM roles WHERE code='EMPLOYEE'),(SELECT id FROM positions WHERE code='STAFF'),(SELECT id FROM regions WHERE name='北早'),(SELECT id FROM shifts WHERE name='早班'),false),
  ('TPM02','楊雅雯','0912334455','tpm02@example.com',(SELECT id FROM roles WHERE code='EMPLOYEE'),(SELECT id FROM positions WHERE code='STAFF'),(SELECT id FROM regions WHERE name='北早'),(SELECT id FROM shifts WHERE name='早班'),false),
  ('TPM03','張育誠','0913445566','tpm03@example.com',(SELECT id FROM roles WHERE code='EMPLOYEE'),(SELECT id FROM positions WHERE code='STAFF'),(SELECT id FROM regions WHERE name='北早'),(SELECT id FROM shifts WHERE name='早班'),false),
  ('TPM04','劉冠廷','0914556677','tpm04@example.com',(SELECT id FROM roles WHERE code='EMPLOYEE'),(SELECT id FROM positions WHERE code='STAFF'),(SELECT id FROM regions WHERE name='北早'),(SELECT id FROM shifts WHERE name='早班'),false),
  ('TPM05','謝佳穎','0915667788','tpm05@example.com',(SELECT id FROM roles WHERE code='EMPLOYEE'),(SELECT id FROM positions WHERE code='STAFF'),(SELECT id FROM regions WHERE name='北早'),(SELECT id FROM shifts WHERE name='早班'),false),
  ('TPM06','吳佩璇','0916778899','tpm06@example.com',(SELECT id FROM roles WHERE code='EMPLOYEE'),(SELECT id FROM positions WHERE code='STAFF'),(SELECT id FROM regions WHERE name='北早'),(SELECT id FROM shifts WHERE name='早班'),false),
  ('CT001','約聘測試員','0900123456','ct001@example.com',(SELECT id FROM roles WHERE code='EMPLOYEE'),(SELECT id FROM positions WHERE code='CONTRACT_STAFF'),(SELECT id FROM regions WHERE name='北早'),(SELECT id FROM shifts WHERE name='早班'),false),
  ('E0004','吳建宏','0944556677','e0004@example.com',(SELECT id FROM roles WHERE code='EMPLOYEE'),(SELECT id FROM positions WHERE code='ADMIN_STAFF'),(SELECT id FROM regions WHERE name='北早'),(SELECT id FROM shifts WHERE name='早班'),false),
  ('TPA01','柯志強','0921223344','tpa01@example.com',(SELECT id FROM roles WHERE code='LEADER'),(SELECT id FROM positions WHERE code='LEADER'),(SELECT id FROM regions WHERE name='北早'),(SELECT id FROM shifts WHERE name='早班'),false),
  ('TPA02','蔡孟潔','0922334466','tpa02@example.com',(SELECT id FROM roles WHERE code='EMPLOYEE'),(SELECT id FROM positions WHERE code='STAFF'),(SELECT id FROM regions WHERE name='北早'),(SELECT id FROM shifts WHERE name='早班'),false),
  ('TPA03','鄭宇軒','0923445577','tpa03@example.com',(SELECT id FROM roles WHERE code='EMPLOYEE'),(SELECT id FROM positions WHERE code='STAFF'),(SELECT id FROM regions WHERE name='北早'),(SELECT id FROM shifts WHERE name='早班'),false),
  ('TPA04','許博翔','0924556688','tpa04@example.com',(SELECT id FROM roles WHERE code='EMPLOYEE'),(SELECT id FROM positions WHERE code='STAFF'),(SELECT id FROM regions WHERE name='北早'),(SELECT id FROM shifts WHERE name='早班'),false),
  ('TPA05','賴怡君','0925667799','tpa05@example.com',(SELECT id FROM roles WHERE code='EMPLOYEE'),(SELECT id FROM positions WHERE code='STAFF'),(SELECT id FROM regions WHERE name='北早'),(SELECT id FROM shifts WHERE name='早班'),false),
  ('TPA06','曾品睿','0926778800','tpa06@example.com',(SELECT id FROM roles WHERE code='EMPLOYEE'),(SELECT id FROM positions WHERE code='STAFF'),(SELECT id FROM regions WHERE name='北早'),(SELECT id FROM shifts WHERE name='早班'),false),
  ('E0002','林志豪','0922334455','e0002@example.com',(SELECT id FROM roles WHERE code='LEADER'),(SELECT id FROM positions WHERE code='LEADER'),(SELECT id FROM regions WHERE name='北一晚'),(SELECT id FROM shifts WHERE name='晚班'),false),
  ('TPN01','洪大為','0931223344','tpn01@example.com',(SELECT id FROM roles WHERE code='LEADER'),(SELECT id FROM positions WHERE code='LEADER'),(SELECT id FROM regions WHERE name='北一晚'),(SELECT id FROM shifts WHERE name='晚班'),false),
  ('TPN02','郭俊廷','0932334466','tpn02@example.com',(SELECT id FROM roles WHERE code='EMPLOYEE'),(SELECT id FROM positions WHERE code='STAFF'),(SELECT id FROM regions WHERE name='北一晚'),(SELECT id FROM shifts WHERE name='晚班'),false),
  ('TPN03','蕭凱文','0933445577','tpn03@example.com',(SELECT id FROM roles WHERE code='EMPLOYEE'),(SELECT id FROM positions WHERE code='STAFF'),(SELECT id FROM regions WHERE name='北一晚'),(SELECT id FROM shifts WHERE name='晚班'),false),
  ('TPN04','廖士豪','0934556688','tpn04@example.com',(SELECT id FROM roles WHERE code='EMPLOYEE'),(SELECT id FROM positions WHERE code='STAFF'),(SELECT id FROM regions WHERE name='北二晚'),(SELECT id FROM shifts WHERE name='晚班'),false),
  ('TPN05','曾冠宇','0935667799','tpn05@example.com',(SELECT id FROM roles WHERE code='EMPLOYEE'),(SELECT id FROM positions WHERE code='STAFF'),(SELECT id FROM regions WHERE name='北二晚'),(SELECT id FROM shifts WHERE name='晚班'),false),
  ('TPN06','蘇柏翰','0936778800','tpn06@example.com',(SELECT id FROM roles WHERE code='EMPLOYEE'),(SELECT id FROM positions WHERE code='STAFF'),(SELECT id FROM regions WHERE name='北二晚'),(SELECT id FROM shifts WHERE name='晚班'),false),
  ('E0005','陳雅婷','0955667788','e0005@example.com',(SELECT id FROM roles WHERE code='EMPLOYEE'),(SELECT id FROM positions WHERE code='STAFF'),(SELECT id FROM regions WHERE name='桃二早'),(SELECT id FROM shifts WHERE name='早班'),false),
  ('E0006','張家豪','0955667799','e0006@example.com',(SELECT id FROM roles WHERE code='EMPLOYEE'),(SELECT id FROM positions WHERE code='STAFF'),(SELECT id FROM regions WHERE name='桃一早'),(SELECT id FROM shifts WHERE name='早班'),false),
  ('E0007','李佩珊','0955667700','e0007@example.com',(SELECT id FROM roles WHERE code='EMPLOYEE'),(SELECT id FROM positions WHERE code='STAFF'),(SELECT id FROM regions WHERE name='桃二早'),(SELECT id FROM shifts WHERE name='早班'),false),
  ('E0008','王文欽','0966778811','e0008@example.com',(SELECT id FROM roles WHERE code='EMPLOYEE'),(SELECT id FROM positions WHERE code='STAFF'),(SELECT id FROM regions WHERE name='中區早'),(SELECT id FROM shifts WHERE name='早班'),false),
  ('E0009','周冠宇','0966778822','e0009@example.com',(SELECT id FROM roles WHERE code='EMPLOYEE'),(SELECT id FROM positions WHERE code='STAFF'),(SELECT id FROM regions WHERE name='中區晚'),(SELECT id FROM shifts WHERE name='晚班'),false),
  ('E0010','劉美玲','0977889933','e0010@example.com',(SELECT id FROM roles WHERE code='EMPLOYEE'),(SELECT id FROM positions WHERE code='STAFF'),(SELECT id FROM regions WHERE name='南區早'),(SELECT id FROM shifts WHERE name='早班'),false),
  ('E0011','許維倫','0977889944','e0011@example.com',(SELECT id FROM roles WHERE code='EMPLOYEE'),(SELECT id FROM positions WHERE code='STAFF'),(SELECT id FROM regions WHERE name='南區早'),(SELECT id FROM shifts WHERE name='早班'),false),
  ('HCN01','許志豪','0900-000-001','hcn01@example.com',(SELECT id FROM roles WHERE code='EMPLOYEE'),(SELECT id FROM positions WHERE code='STAFF'),(SELECT id FROM regions WHERE name='桃竹晚'),(SELECT id FROM shifts WHERE name='晚班'),false),
  ('TCA01','蔡淑芬','0900-000-002','tca01@example.com',(SELECT id FROM roles WHERE code='EMPLOYEE'),(SELECT id FROM positions WHERE code='STAFF'),(SELECT id FROM regions WHERE name='中區早'),(SELECT id FROM shifts WHERE name='早班'),false),
  ('TNN01','吳俊宏','0900-000-003','tnn01@example.com',(SELECT id FROM roles WHERE code='EMPLOYEE'),(SELECT id FROM positions WHERE code='STAFF'),(SELECT id FROM regions WHERE name='南區晚'),(SELECT id FROM shifts WHERE name='晚班'),false),
  ('LDRHC','Demo 新竹主任','0900-111-004','ldrhc@example.com',(SELECT id FROM roles WHERE code='LEADER'),(SELECT id FROM positions WHERE code='LEADER'),(SELECT id FROM regions WHERE name='桃一早'),(SELECT id FROM shifts WHERE name='早班'),false),
  ('LDRTC','Demo 台中主任','0900-111-005','ldrtc@example.com',(SELECT id FROM roles WHERE code='LEADER'),(SELECT id FROM positions WHERE code='LEADER'),(SELECT id FROM regions WHERE name='中區早'),(SELECT id FROM shifts WHERE name='早班'),false),
  ('LDRTN','Demo 台南主任','0900-111-006','ldrtn@example.com',(SELECT id FROM roles WHERE code='LEADER'),(SELECT id FROM positions WHERE code='LEADER'),(SELECT id FROM regions WHERE name='南區早'),(SELECT id FROM shifts WHERE name='早班'),false);
UPDATE regions SET leader_id=(SELECT id FROM users WHERE employee_no='LDR01') WHERE name='北早';
UPDATE regions SET leader_id=(SELECT id FROM users WHERE employee_no='E0002') WHERE name='北一晚';
UPDATE regions SET leader_id=(SELECT id FROM users WHERE employee_no='TPN01') WHERE name='北二晚';
UPDATE regions SET leader_id=(SELECT id FROM users WHERE employee_no='LDRHC') WHERE name='桃一早';
UPDATE regions SET leader_id=(SELECT id FROM users WHERE employee_no='LDRTC') WHERE name='中區早';
UPDATE regions SET leader_id=(SELECT id FROM users WHERE employee_no='LDRTN') WHERE name='南區早';

-- 每區指定一位主任

-- 員工證照
INSERT INTO user_licenses (user_id, license_id) SELECT u.id, l.id FROM (VALUES
  ('LDR01','PROFESSIONAL'),
  ('LDR01','SAFETY_6HR'),
  ('STAFF01','PROFESSIONAL'),
  ('STAFF01','SAFETY_6HR'),
  ('E0003','FIRE_ANT'),
  ('E0003','PEST_CONTROL'),
  ('TPM01','PROFESSIONAL'),
  ('TPM01','SAFETY_6HR'),
  ('TPM02','PEST_CONTROL'),
  ('TPM02','SAFETY_6HR'),
  ('TPM03','FIRE_ANT'),
  ('TPM03','PROFESSIONAL'),
  ('TPM04','PEST_CONTROL'),
  ('TPM04','SAFETY_6HR'),
  ('TPM05','PROFESSIONAL'),
  ('TPM05','SAFETY_MANAGER_C'),
  ('TPM06','PEST_CONTROL'),
  ('TPM06','SAFETY_6HR'),
  ('CT001','PROFESSIONAL'),
  ('CT001','SAFETY_6HR'),
  ('E0004','SAFETY_MANAGER_B'),
  ('TPA01','PROFESSIONAL'),
  ('TPA01','SAFETY_6HR'),
  ('TPA02','PEST_CONTROL'),
  ('TPA02','SAFETY_6HR'),
  ('TPA03','PROFESSIONAL'),
  ('TPA03','SAFETY_6HR'),
  ('TPA04','PEST_CONTROL'),
  ('TPA04','PROFESSIONAL'),
  ('TPA05','PEST_CONTROL'),
  ('TPA05','SAFETY_6HR'),
  ('TPA06','FIRE_ANT'),
  ('TPA06','PROFESSIONAL'),
  ('E0002','PROFESSIONAL'),
  ('E0002','SAFETY_6HR'),
  ('TPN01','PROFESSIONAL'),
  ('TPN01','SAFETY_MANAGER_B'),
  ('TPN02','PEST_CONTROL'),
  ('TPN02','PROFESSIONAL'),
  ('TPN03','PROFESSIONAL'),
  ('TPN03','SAFETY_6HR'),
  ('TPN04','FIRE_ANT'),
  ('TPN04','SAFETY_6HR'),
  ('TPN05','PROFESSIONAL'),
  ('TPN05','SAFETY_MANAGER_C'),
  ('TPN06','PROFESSIONAL'),
  ('TPN06','SAFETY_6HR'),
  ('E0005','PROFESSIONAL'),
  ('E0005','SAFETY_MANAGER_C'),
  ('E0006','PROFESSIONAL'),
  ('E0007','SAFETY_6HR'),
  ('E0008','PROFESSIONAL'),
  ('E0008','SAFETY_6HR'),
  ('E0009','FIRE_ANT'),
  ('E0010','PROFESSIONAL'),
  ('E0010','SAFETY_6HR'),
  ('E0011','PEST_CONTROL'),
  ('HCN01','PEST_CONTROL'),
  ('HCN01','SAFETY_6HR'),
  ('TCA01','PEST_CONTROL'),
  ('TCA01','SAFETY_6HR'),
  ('TNN01','PEST_CONTROL'),
  ('TNN01','SAFETY_6HR'),
  ('LDRHC','PROFESSIONAL'),
  ('LDRTC','PROFESSIONAL'),
  ('LDRTN','PROFESSIONAL')) AS v(no, code) JOIN users u ON u.employee_no=v.no JOIN licenses l ON l.code=v.code ON CONFLICT DO NOTHING;

-- 集團與分店
INSERT INTO customer_groups (name) VALUES
  ('星耀科技股份有限公司'),
  ('陽光連鎖餐飲集團'),
  ('綠地物業管理顧問'),
  ('鼎泰豐餐飲股份有限公司'),
  ('台北金融大樓股份有限公司'),
  ('台灣積體電路製造'),
  ('遠東百貨股份有限公司'),
  ('晶華國際酒店集團'),
  ('誠品生活股份有限公司'),
  ('台灣麥當勞餐廳股份有限公司'),
  ('全家便利商店股份有限公司');
INSERT INTO customers (group_id, name, city, district, address, latitude, longitude, license_restrictions) VALUES
  ((SELECT id FROM customer_groups WHERE name='星耀科技股份有限公司'),'內湖三期辦公室','台北市','內湖區','台北市內湖區瑞光路588號',25.0796,121.5766,'{}'),
  ((SELECT id FROM customer_groups WHERE name='星耀科技股份有限公司'),'新竹科學園區廠','新竹市','東區','新竹市東區科學園路2號',24.7867,120.9847,'{PROFESSIONAL}'),
  ((SELECT id FROM customer_groups WHERE name='陽光連鎖餐飲集團'),'台中西屯門市','台中市','西屯區','台中市西屯區台灣大道三段99號',24.1626,120.6407,'{SAFETY_6HR}'),
  ((SELECT id FROM customer_groups WHERE name='陽光連鎖餐飲集團'),'台南永康門市','台南市','永康區','台南市永康區中華路12號',23.0185,120.2312,'{SAFETY_6HR}'),
  ((SELECT id FROM customer_groups WHERE name='綠地物業管理顧問'),'板橋大樓管理處','新北市','板橋區','新北市板橋區文化路二段182號',25.0143,121.4626,'{}'),
  ((SELECT id FROM customer_groups WHERE name='綠地物業管理顧問'),'桃園青埔社區','桃園市','中壢區','桃園市中壢區青埔一街66號',24.9836,121.2168,'{}'),
  ((SELECT id FROM customer_groups WHERE name='鼎泰豐餐飲股份有限公司'),'信義旗艦店','台北市','大安區','台北市大安區信義路二段194號',25.0337,121.5301,'{SAFETY_6HR}'),
  ((SELECT id FROM customer_groups WHERE name='鼎泰豐餐飲股份有限公司'),'101店','台北市','信義區','台北市信義區市府路45號B1',25.0336,121.5645,'{SAFETY_6HR}'),
  ((SELECT id FROM customer_groups WHERE name='台北金融大樓股份有限公司'),'台北101購物中心','台北市','信義區','台北市信義區信義路五段7號',25.0339,121.5644,'{PROFESSIONAL}'),
  ((SELECT id FROM customer_groups WHERE name='台北金融大樓股份有限公司'),'台北101辦公大樓','台北市','信義區','台北市信義區信義路五段7號35F',25.0339,121.5644,'{PROFESSIONAL}'),
  ((SELECT id FROM customer_groups WHERE name='台灣積體電路製造'),'竹科八廠','新竹市','東區','新竹市東區力行二路3號',24.7758,121.0142,'{PROFESSIONAL}'),
  ((SELECT id FROM customer_groups WHERE name='台灣積體電路製造'),'中科十五廠','台中市','大雅區','台中市大雅區科雅六路1號',24.2125,120.6189,'{PROFESSIONAL}'),
  ((SELECT id FROM customer_groups WHERE name='台灣積體電路製造'),'南科十八廠','台南市','善化區','台南市善化區善工一路1號',23.1167,120.2798,'{SAFETY_6HR}'),
  ((SELECT id FROM customer_groups WHERE name='遠東百貨股份有限公司'),'信義A13','台北市','信義區','台北市信義區松仁路58號',25.0366,121.5678,'{SAFETY_6HR}'),
  ((SELECT id FROM customer_groups WHERE name='遠東百貨股份有限公司'),'板橋大遠百','新北市','板橋區','新北市板橋區新站路28號',25.0135,121.4651,'{SAFETY_6HR}'),
  ((SELECT id FROM customer_groups WHERE name='晶華國際酒店集團'),'台北晶華酒店','台北市','中山區','台北市中山區中山北路二段39巷3號',25.0538,121.5242,'{SAFETY_6HR}'),
  ((SELECT id FROM customer_groups WHERE name='晶華國際酒店集團'),'台南晶英酒店','台南市','中西區','台南市中西區和意路1號',22.9881,120.1989,'{SAFETY_6HR}'),
  ((SELECT id FROM customer_groups WHERE name='誠品生活股份有限公司'),'松菸店','台北市','信義區','台北市信義區菸廠路88號',25.0441,121.5606,'{PROFESSIONAL}'),
  ((SELECT id FROM customer_groups WHERE name='誠品生活股份有限公司'),'新店裕隆城店','新北市','新店區','新北市新店區中興路三段70號',24.9785,121.5456,'{SAFETY_6HR}'),
  ((SELECT id FROM customer_groups WHERE name='台灣麥當勞餐廳股份有限公司'),'台北民生店','台北市','松山區','台北市松山區民生東路三段135號',25.0583,121.5478,'{SAFETY_6HR}'),
  ((SELECT id FROM customer_groups WHERE name='台灣麥當勞餐廳股份有限公司'),'台北桂林店','台北市','萬華區','台北市萬華區桂林路1號',25.0381,121.5065,'{SAFETY_6HR}'),
  ((SELECT id FROM customer_groups WHERE name='全家便利商店股份有限公司'),'桃園龜山門市','桃園市','龜山區','桃園市龜山區文化一路100號',25.0197,121.3647,'{SAFETY_6HR}'),
  ((SELECT id FROM customer_groups WHERE name='全家便利商店股份有限公司'),'基隆海洋門市','基隆市','仁愛區','基隆市仁愛區忠一路1號',25.1312,121.7415,'{SAFETY_6HR}'),
  ((SELECT id FROM customer_groups WHERE name='全家便利商店股份有限公司'),'嘉義東區門市','嘉義市','東區','嘉義市東區中山路550號',23.4801,120.4491,'{SAFETY_6HR}'),
  ((SELECT id FROM customer_groups WHERE name='誠品生活股份有限公司'),'嘉義市立美術館限定店','嘉義市','西區','嘉義市西區廣寧街101號',23.47688713234141,120.44087130787683,'{}');
INSERT INTO customer_contacts (customer_id, slot, name, phone, email) SELECT c.id, 1, v.contact, v.phone, v.email FROM (VALUES
  ('星耀科技股份有限公司','內湖三期辦公室','林志豪','02-87911234','contact01@example.com'),
  ('星耀科技股份有限公司','新竹科學園區廠','陳雅婷','03-5781234','contact02@example.com'),
  ('陽光連鎖餐飲集團','台中西屯門市','黃俊傑','04-24621234','contact03@example.com'),
  ('陽光連鎖餐飲集團','台南永康門市','李佳穎','06-2531234','contact04@example.com'),
  ('綠地物業管理顧問','板橋大樓管理處','吳建宏','02-29681234','contact05@example.com'),
  ('綠地物業管理顧問','桃園青埔社區','許雅雯','03-4831234','contact06@example.com'),
  ('鼎泰豐餐飲股份有限公司','信義旗艦店','林經理','02-23218928','contact07@example.com'),
  ('鼎泰豐餐飲股份有限公司','101店','張店長','02-81017799','contact08@example.com'),
  ('台北金融大樓股份有限公司','台北101購物中心','高主任','02-81018800','contact09@example.com'),
  ('台北金融大樓股份有限公司','台北101辦公大樓','周專員','02-81018888','contact10@example.com'),
  ('台灣積體電路製造','竹科八廠','劉工程師','03-5678888','contact11@example.com'),
  ('台灣積體電路製造','中科十五廠','郭經理','04-25678888','contact12@example.com'),
  ('台灣積體電路製造','南科十八廠','謝副理','06-5058888','contact13@example.com'),
  ('遠東百貨股份有限公司','信義A13','陳副理','02-77458888','contact14@example.com'),
  ('遠東百貨股份有限公司','板橋大遠百','楊課長','02-77053988','contact15@example.com'),
  ('晶華國際酒店集團','台北晶華酒店','房務部李副理','02-25238000','contact16@example.com'),
  ('晶華國際酒店集團','台南晶英酒店','總務組王副理','06-2136290','contact17@example.com'),
  ('誠品生活股份有限公司','松菸店','賴專員','02-66365888','contact18@example.com'),
  ('誠品生活股份有限公司','新店裕隆城店','徐副理','02-29189888','contact19@example.com'),
  ('台灣麥當勞餐廳股份有限公司','台北民生店','王經理','02-27138899','contact20@example.com'),
  ('台灣麥當勞餐廳股份有限公司','台北桂林店','李副理','02-23886677','contact21@example.com'),
  ('全家便利商店股份有限公司','桃園龜山門市','林店長','03-3281234','contact22@example.com'),
  ('全家便利商店股份有限公司','基隆海洋門市','張店長','02-24221234','contact23@example.com'),
  ('全家便利商店股份有限公司','嘉義東區門市','陳店長','05-2231234','contact24@example.com')) AS v(grp, branch, contact, phone, email) JOIN customer_groups g ON g.name=v.grp JOIN customers c ON c.group_id=g.id AND c.name=v.branch;

-- 範例任務（日期以今天為基準，開啟後仍落在近期）
WITH t AS (INSERT INTO tasks (customer_id, task_type, status, task_date, time_mode, start_time, end_time, headcount, shift_id, route, remarks, created_by) VALUES
  ((SELECT c.id FROM customers c JOIN customer_groups g ON g.id=c.group_id WHERE g.name='星耀科技股份有限公司' AND c.name='內湖三期辦公室'),'CONTRACT','SCHEDULED',current_date + -2,'FIXED','08:00','12:00',1,(SELECT id FROM shifts WHERE name='早班'),'第一路','範例01',(SELECT id FROM users WHERE employee_no='ADMIN01')),
  ((SELECT c.id FROM customers c JOIN customer_groups g ON g.id=c.group_id WHERE g.name='星耀科技股份有限公司' AND c.name='新竹科學園區廠'),'ONETIME','SCHEDULED',current_date + -1,'FIXED','13:00','17:00',1,(SELECT id FROM shifts WHERE name='早班'),'第二路','範例02',(SELECT id FROM users WHERE employee_no='ADMIN01')),
  ((SELECT c.id FROM customers c JOIN customer_groups g ON g.id=c.group_id WHERE g.name='陽光連鎖餐飲集團' AND c.name='台中西屯門市'),'ESR','SCHEDULED',current_date + 0,'FIXED','22:00','02:00',1,(SELECT id FROM shifts WHERE name='晚班'),'第三路','範例03',(SELECT id FROM users WHERE employee_no='ADMIN01')),
  ((SELECT c.id FROM customers c JOIN customer_groups g ON g.id=c.group_id WHERE g.name='陽光連鎖餐飲集團' AND c.name='台南永康門市'),'CONTRACT','SCHEDULED',current_date + 1,'FIXED','08:00','12:00',1,(SELECT id FROM shifts WHERE name='早班'),'第四路','範例04',(SELECT id FROM users WHERE employee_no='ADMIN01')),
  ((SELECT c.id FROM customers c JOIN customer_groups g ON g.id=c.group_id WHERE g.name='綠地物業管理顧問' AND c.name='板橋大樓管理處'),'ONETIME','SCHEDULED',current_date + 2,'FIXED','13:00','17:00',1,(SELECT id FROM shifts WHERE name='早班'),'第五路','範例05',(SELECT id FROM users WHERE employee_no='ADMIN01')),
  ((SELECT c.id FROM customers c JOIN customer_groups g ON g.id=c.group_id WHERE g.name='綠地物業管理顧問' AND c.name='桃園青埔社區'),'ESR','SCHEDULED',current_date + 3,'FLEXIBLE',NULL,NULL,1,(SELECT id FROM shifts WHERE name='晚班'),'第六路','範例06',(SELECT id FROM users WHERE employee_no='ADMIN01')),
  ((SELECT c.id FROM customers c JOIN customer_groups g ON g.id=c.group_id WHERE g.name='鼎泰豐餐飲股份有限公司' AND c.name='信義旗艦店'),'CONTRACT','SCHEDULED',current_date + 4,'FIXED','08:00','12:00',1,(SELECT id FROM shifts WHERE name='早班'),'第一路','範例07',(SELECT id FROM users WHERE employee_no='ADMIN01')),
  ((SELECT c.id FROM customers c JOIN customer_groups g ON g.id=c.group_id WHERE g.name='鼎泰豐餐飲股份有限公司' AND c.name='101店'),'ONETIME','SCHEDULED',current_date + -2,'FIXED','13:00','17:00',1,(SELECT id FROM shifts WHERE name='早班'),'第二路','範例08',(SELECT id FROM users WHERE employee_no='ADMIN01')),
  ((SELECT c.id FROM customers c JOIN customer_groups g ON g.id=c.group_id WHERE g.name='台北金融大樓股份有限公司' AND c.name='台北101購物中心'),'ESR','UNSCHEDULED',NULL,'FIXED','22:00','02:00',1,(SELECT id FROM shifts WHERE name='晚班'),'第三路','範例09',(SELECT id FROM users WHERE employee_no='ADMIN01')),
  ((SELECT c.id FROM customers c JOIN customer_groups g ON g.id=c.group_id WHERE g.name='台北金融大樓股份有限公司' AND c.name='台北101辦公大樓'),'CONTRACT','SCHEDULED',current_date + 0,'FIXED','08:00','12:00',1,(SELECT id FROM shifts WHERE name='早班'),'第四路','範例10',(SELECT id FROM users WHERE employee_no='ADMIN01')),
  ((SELECT c.id FROM customers c JOIN customer_groups g ON g.id=c.group_id WHERE g.name='台灣積體電路製造' AND c.name='竹科八廠'),'ONETIME','SCHEDULED',current_date + 1,'FIXED','13:00','17:00',1,(SELECT id FROM shifts WHERE name='早班'),'第五路','範例11',(SELECT id FROM users WHERE employee_no='ADMIN01')),
  ((SELECT c.id FROM customers c JOIN customer_groups g ON g.id=c.group_id WHERE g.name='台灣積體電路製造' AND c.name='中科十五廠'),'ESR','SCHEDULED',current_date + 2,'FLEXIBLE',NULL,NULL,1,(SELECT id FROM shifts WHERE name='晚班'),'第六路','範例12',(SELECT id FROM users WHERE employee_no='ADMIN01')),
  ((SELECT c.id FROM customers c JOIN customer_groups g ON g.id=c.group_id WHERE g.name='台灣積體電路製造' AND c.name='南科十八廠'),'CONTRACT','SCHEDULED',current_date + 3,'FIXED','08:00','12:00',1,(SELECT id FROM shifts WHERE name='早班'),'第一路','範例13',(SELECT id FROM users WHERE employee_no='ADMIN01')),
  ((SELECT c.id FROM customers c JOIN customer_groups g ON g.id=c.group_id WHERE g.name='遠東百貨股份有限公司' AND c.name='信義A13'),'ONETIME','SCHEDULED',current_date + 4,'FIXED','13:00','17:00',1,(SELECT id FROM shifts WHERE name='早班'),'第二路','範例14',(SELECT id FROM users WHERE employee_no='ADMIN01')),
  ((SELECT c.id FROM customers c JOIN customer_groups g ON g.id=c.group_id WHERE g.name='遠東百貨股份有限公司' AND c.name='板橋大遠百'),'ESR','SCHEDULED',current_date + -2,'FIXED','22:00','02:00',1,(SELECT id FROM shifts WHERE name='晚班'),'第三路','範例15',(SELECT id FROM users WHERE employee_no='ADMIN01')),
  ((SELECT c.id FROM customers c JOIN customer_groups g ON g.id=c.group_id WHERE g.name='晶華國際酒店集團' AND c.name='台北晶華酒店'),'CONTRACT','SCHEDULED',current_date + -1,'FIXED','08:00','12:00',1,(SELECT id FROM shifts WHERE name='早班'),'第四路','範例16',(SELECT id FROM users WHERE employee_no='ADMIN01')),
  ((SELECT c.id FROM customers c JOIN customer_groups g ON g.id=c.group_id WHERE g.name='晶華國際酒店集團' AND c.name='台南晶英酒店'),'ONETIME','SCHEDULED',current_date + 0,'FIXED','13:00','17:00',1,(SELECT id FROM shifts WHERE name='早班'),'第五路','範例17',(SELECT id FROM users WHERE employee_no='ADMIN01')),
  ((SELECT c.id FROM customers c JOIN customer_groups g ON g.id=c.group_id WHERE g.name='誠品生活股份有限公司' AND c.name='松菸店'),'ESR','UNSCHEDULED',NULL,'FLEXIBLE',NULL,NULL,1,(SELECT id FROM shifts WHERE name='晚班'),'第六路','範例18',(SELECT id FROM users WHERE employee_no='ADMIN01'))
RETURNING id, remarks)
INSERT INTO task_contents (task_id, content_id) SELECT t.id, s.id FROM t CROSS JOIN service_contents s WHERE s.code IN ('P','R') AND (t.id % 2 = 0 OR s.code = 'P');
INSERT INTO task_assignees (task_id, user_id, assigned_by) SELECT t.id, u.id, (SELECT id FROM users WHERE employee_no='ADMIN01') FROM (VALUES
  ('範例01','STAFF01'),
  ('範例02','E0007'),
  ('範例03','E0009'),
  ('範例04','E0010'),
  ('範例05','TPA06'),
  ('範例06','HCN01'),
  ('範例07','TPM06'),
  ('範例08','TPA04'),
  ('範例10','TPM01'),
  ('範例11','E0005'),
  ('範例12','E0009'),
  ('範例13','E0010'),
  ('範例14','TPA05'),
  ('範例15','TPN06'),
  ('範例16','CT001'),
  ('範例17','E0011')) AS v(tag, no) JOIN tasks t ON t.remarks=v.tag JOIN users u ON u.employee_no=v.no;

-- 範例「未排班」任務（待排任務頁顯示的就是這些）：沒日期、有日期沒人員、人數不足
INSERT INTO tasks (customer_id, task_type, status, task_date, time_mode, start_time, end_time, headcount, shift_id, route, remarks, created_by)
SELECT c.id, v.task_type, 'UNSCHEDULED', v.d, 'FIXED', v.st::time, v.et::time, v.hc, s.id, v.route, v.tag, (SELECT id FROM users WHERE employee_no='ADMIN01')
FROM (VALUES
  ('範例19','內湖三期辦公室','ONETIME',NULL::date,'09:00','11:00',1,'早班','第一路'),
  ('範例20','台北晶華酒店','CONTRACT',current_date + 10,'09:00','11:00',2,'早班','第二路'),
  ('範例21','竹科八廠','ESR',NULL::date,'13:00','17:00',1,'早班',NULL),
  ('範例22','中科十五廠','ONETIME',current_date + 14,'22:00','06:00',1,'晚班','第一路'),
  ('範例23','南科十八廠','CONTRACT',NULL::date,'08:00','12:00',2,'早班','第一路')
) AS v(tag, cname, task_type, d, st, et, hc, shift, route)
JOIN customers c ON c.name = v.cname JOIN shifts s ON s.name = v.shift;
INSERT INTO task_contents (task_id, content_id) SELECT t.id, s.id FROM tasks t JOIN service_contents s ON s.code = 'P' WHERE t.remarks IN ('範例19','範例20','範例21','範例22','範例23');
INSERT INTO task_assignees (task_id, user_id, assigned_by) SELECT t.id, u.id, (SELECT id FROM users WHERE employee_no='ADMIN01') FROM (VALUES
  ('範例20','TPM01')) AS v(tag, no) JOIN tasks t ON t.remarks = v.tag JOIN users u ON u.employee_no = v.no;

-- 範例資料直接用 SQL 寫入，沒有經過 API，所以跨夜任務（結束早於開始）要補上 is_overnight
UPDATE tasks SET is_overnight = TRUE WHERE time_mode = 'FIXED' AND end_time < start_time;

COMMIT;
-- 補齊 user_regions（開發範例資料用 region_id 直接寫入 users）
INSERT INTO user_regions (user_id, region_id) SELECT id, region_id FROM users WHERE region_id IS NOT NULL ON CONFLICT DO NOTHING;
UPDATE customers SET notify_emails = ARRAY['kitchen.keelung@example.com','manager.keelung@example.com'] WHERE name = '基隆海洋門市';
-- 轄區範圍：主任（可多位）與副理（管哪些大區）。開發用：每位副理管全部大區（和改版前「副理看全部」一致）
INSERT INTO region_leaders (region_id, user_id) SELECT id, leader_id FROM regions WHERE leader_id IS NOT NULL ON CONFLICT DO NOTHING;
INSERT INTO region_leaders (region_id, user_id)
  SELECT ur.region_id, ur.user_id FROM user_regions ur JOIN users u ON u.id = ur.user_id JOIN positions p ON p.id = u.position_id
  WHERE p.code = 'LEADER' ON CONFLICT DO NOTHING;
INSERT INTO zone_managers (zone_id, user_id)
  SELECT z.id, u.id FROM zones z, users u JOIN positions p ON p.id = u.position_id WHERE p.code = 'MANAGER' ON CONFLICT DO NOTHING;
