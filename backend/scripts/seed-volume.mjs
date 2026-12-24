#!/usr/bin/env node
// 大量示範資料：模擬「接近全區上線」的資料量，用來看畫面在資料多時的樣子、拍教育訓練截圖。
//
// ⚠️ 只能跑在「示範用」的資料庫（資料庫名稱要含 demo），會清掉該資料庫裡所有客戶、任務、通知。
//    建立方式（在 backend 資料夾）：
//      createdb scheduling_demo
//      psql -d scheduling_demo -f db/schema.sql
//      psql -d scheduling_demo -f db/seed.sql
//      psql -d scheduling_demo -f db/dev-sample.sql
//      DATABASE_URL=postgres://.../scheduling_demo node scripts/seed-volume.mjs
//
// 產生內容（全部是虛構的公司、人名、地址、email 用 example.com）：
//   約 300 間分店（40 個集團）、約 80 位員工、每個群組都有主任、
//   前後各 30 天約 2,000 筆任務（循環、單次、彈性、已取消、待排）、
//   最近 7 天的發送紀錄（約每天 40 封，含少量失敗）、員工的近期任務異動、即將到期的證照提醒。
//
// 可以重複執行：每次都會先清掉客戶與任務，再用同一組亂數種子重新產生（日期以執行當天為準）。
//
// 示範登入帳號（密碼都是 Demo12345，不用改密碼）：
//   主任 LDR01（王思涵，北早）  員工 STAFF01（李承恩，北早）  副理 MGR01（陳柏宇）

import { pool, withTransaction } from '../src/db.js';
import { snapshotTask } from '../src/services/taskChanges.js';
import { toLogItems, buildMail } from '../src/services/mailDigest.js';
import { buildPayload } from '../src/services/inAppNotifications.js';
import { runLicenseExpiryCheck } from '../src/services/licenseExpiry.js';

export const DEMO_PASSWORD = 'Demo12345';

// ---------- 固定亂數（同一個種子每次產生一樣的資料）----------
let seed = 20261218;
const rand = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
const int = (a, b) => a + Math.floor(rand() * (b - a + 1));
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const chance = (p) => rand() < p;
const shuffle = (arr) => { const a = [...arr]; for (let i = a.length - 1; i > 0; i -= 1) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const weighted = (pairs) => { const total = pairs.reduce((s, [, w]) => s + w, 0); let r = rand() * total; for (const [v, w] of pairs) { r -= w; if (r <= 0) return v; } return pairs[pairs.length - 1][0]; };

// ---------- 虛構資料來源 ----------
const SURNAMES = '陳林黃張李王吳劉蔡楊許鄭謝洪郭邱曾廖賴徐周葉蘇莊呂江何蕭羅高潘簡朱鍾彭游詹胡施沈余盧梁趙顏柯翁魏孫戴范方宋鄧杜傅侯曹薛丁卓阮馬董温唐藍石蔣古紀姚連馮歐程湯黃田康姜白汪鄒尤巫鐘黎涂龔嚴韓袁金童陸夏柳凃邵錢伍倪溫于譚駱熊任甘秦顧毛章史官萬俞雷粘饒張闕凌崔尹孔辛武辜陶段龍韋葛池孟褚殷麥賀賈莫文管關向包丘梅華利裴樊房全佘左花'.split('');
const GIVEN = ['冠廷', '怡君', '家豪', '雅婷', '承翰', '詩涵', '宗翰', '佳蓉', '俊宏', '欣妤', '彥廷', '宜蓁', '柏翰', '思妤', '士傑', '品妍', '志明', '郁婷', '建宏', '雅筑', '宇翔', '心怡', '冠宇', '佩珊', '育誠', '筱涵', '哲瑋', '若瑜', '庭瑋', '瑋婷', '凱翔', '依婷', '韋成', '靜宜', '明哲', '曉薇', '品睿', '采蓁', '浩宇', '芷晴'];
const BRANDS = ['晨曦超市', '青禾餐飲', '海灣物流', '藍岸飯店', '木森烘焙', '星河百貨', '綠野生技', '米粒便當', '橙果咖啡', '雲杉物業', '暖陽托育', '銀杏醫事', '鯨落水族', '松果書店', '小滿麵館', '田園食品', '晴空電子', '遠帆航運', '紫藤旅店', '金穗米廠', '漣漪泳池', '楓林社區', '山嵐茶飲', '白鷺診所', '日光健身', '石板燒肉', '新芽幼教', '鹿角冷鏈', '藍莓甜點', '琥珀酒店', '麥田早餐', '泉水飲品', '霧峰倉儲', '雙橡學苑', '朝露花藝', '鐵道便利', '北辰塑膠', '若水生活', '甘蔗汁坊', '火金姑影城'];
const ROADS = ['中正路', '民生路', '和平路', '光復路', '文化路', '建國路', '仁愛路', '復興路', '自由路', '成功路', '中山路', '信義路', '公園路', '府前路', '大同路', '永福路'];
const CITY_CENTER = {
  台北市: [25.04, 121.56], 新北市: [25.01, 121.46], 基隆市: [25.13, 121.74], 桃園市: [24.99, 121.30],
  新竹市: [24.80, 120.97], 新竹縣: [24.84, 121.01], 苗栗縣: [24.56, 120.82], 台中市: [24.15, 120.67],
  彰化縣: [24.08, 120.54], 南投縣: [23.91, 120.68], 雲林縣: [23.71, 120.43], 嘉義市: [23.48, 120.45],
  嘉義縣: [23.46, 120.25], 台南市: [22.99, 120.21], 高雄市: [22.63, 120.30], 屏東縣: [22.67, 120.49],
  台東縣: [22.76, 121.14], 澎湖縣: [23.57, 119.58],
};
// 各群組的資料比例（北早最多，讓主任的截圖看起來是「滿的」）
const REGION_WEIGHT = { 北早: 24, 北一晚: 8, 北二晚: 8, 桃一早: 7, 桃二早: 6, 桃竹晚: 6, 中區早: 10, 中區晚: 7, 嘉義早: 5, 嘉義晚: 3, 南區早: 9, 南區晚: 7 };
// seed.sql 的示範帳號改成看起來像真人的虛構姓名（截圖不要出現「Demo」）
const RENAME = { LDR01: '王思涵', STAFF01: '李承恩', MGR01: '陳柏宇', LDRHC: '周品睿', LDRTC: '鍾雅雯', LDRTN: '翁志遠', CT001: '游子恆' };
const LOGIN_ACCOUNTS = ['LDR01', 'STAFF01', 'MGR01'];

const TOTAL_BRANCHES = 300;
const TARGET_EMPLOYEES = 80;
const DAYS_BACK = 30;
const DAYS_AHEAD = 30;
const MAIL_DAYS = 7;
const FIXED_NOW = process.env.SEED_TODAY; // 測試用：固定「今天」（YYYY-MM-DD）

// ---------- 日期 ----------
const taipeiToday = () => FIXED_NOW || new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(new Date());
const addDays = (ymd, n) => { const d = new Date(`${ymd}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const dow = (ymd) => new Date(`${ymd}T00:00:00Z`).getUTCDay();
const at = (ymd, hm) => `${ymd} ${hm}:00+08`;
const hm = (min) => `${String(Math.floor(min / 60) % 24).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
const mmdd = (d) => d.slice(5).replace('-', '/');

const log = (...a) => console.log('·', ...a);

// ---------- 主程式 ----------
const main = async () => {
  const db = (await pool.query('SELECT current_database() AS d')).rows[0].d;
  if (!/demo/i.test(db) && process.env.SEED_VOLUME_FORCE !== '1') {
    console.error(`✋ 目前連到的資料庫是「${db}」，名稱沒有 demo，為了保護正式資料不執行。\n   請先建一個示範用資料庫（例如 scheduling_demo），把 DATABASE_URL 指過去再跑。`);
    process.exit(1);
  }
  const today = taipeiToday();
  const from = addDays(today, -DAYS_BACK);
  const to = addDays(today, DAYS_AHEAD);
  log(`資料庫 ${db}，今天 ${today}，任務日期 ${from} ~ ${to}`);

  await withTransaction(async (q) => {
    // 1. 清掉客戶、任務、通知（seed.sql 的範例客戶也一起清掉，只留虛構資料）
    await q(`TRUNCATE tasks, recurrence_series, pending_customers, customers, customer_groups, customer_contacts,
      notifications, email_outbox, notification_changes, mail_task_state, approvals RESTART IDENTITY CASCADE`);
    await q(`DELETE FROM users WHERE employee_no ~ '^E2[0-9]{3}$'`);
    log('已清除舊的客戶、任務、通知');

    const id = async (sql, params) => (await q(sql, params)).rows;
    const roles = Object.fromEntries((await id('SELECT code, id FROM roles')).map((r) => [r.code, r.id]));
    const positions = Object.fromEntries((await id('SELECT code, id FROM positions')).map((r) => [r.code, r.id]));
    const shifts = Object.fromEntries((await id('SELECT name, id FROM shifts')).map((r) => [r.name, r.id]));
    const licenses = Object.fromEntries((await id('SELECT code, id FROM licenses')).map((r) => [r.code, r.id]));
    const contents = Object.fromEntries((await id('SELECT code, id FROM service_contents')).map((r) => [r.code, r.id]));
    const regions = await id(`SELECT r.id, r.name, r.shift FROM regions r WHERE r.is_active
      AND EXISTS (SELECT 1 FROM region_areas ra WHERE ra.region_id = r.id) ORDER BY r.id`);
    const areas = await id('SELECT region_id, city, district FROM region_areas ORDER BY region_id, city, district');
    for (const r of regions) {
      r.areas = areas.filter((a) => a.region_id === r.id);
      r.weight = REGION_WEIGHT[r.name] ?? 4;
      r.shiftId = shifts[r.shift] ?? null;
    }

    const have = (await id('SELECT employee_no FROM users WHERE employee_no = ANY($1)', [LOGIN_ACCOUNTS])).length;
    if (have < LOGIN_ACCOUNTS.length) throw new Error('找不到示範帳號 LDR01／STAFF01／MGR01，請先執行 db/dev-sample.sql');

    // 2. 員工：示範帳號改名、設密碼；補到約 80 位員工；每個群組至少一位主任
    for (const [no, name] of Object.entries(RENAME)) await q('UPDATE users SET name = $2 WHERE employee_no = $1', [no, name]);
    await q(`UPDATE users SET password = $2, password_format = 'PLAIN', must_change_password = false WHERE employee_no = ANY($1)`,
      [LOGIN_ACCOUNTS, DEMO_PASSWORD]);
    await q(`UPDATE users SET email = lower(employee_no) || '@example.com' WHERE email IS NULL OR email NOT LIKE '%@example.com'`);

    const usedNames = new Set((await id('SELECT name FROM users')).map((r) => r.name));
    const newName = () => { for (;;) { const n = pick(SURNAMES) + pick(GIVEN); if (!usedNames.has(n)) { usedNames.add(n); return n; } } };
    let dm = 0;
    const addUser = async (role, position, region) => {
      dm += 1;
      const no = `E${2000 + dm}`;
      const [u] = await id(`INSERT INTO users (employee_no, name, phone, email, role_id, position_id, region_id, shift_id, must_change_password)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, false) RETURNING id`,
      [no, newName(), `09${String(int(10000000, 99999999))}`, `${no.toLowerCase()}@example.com`, roles[role], positions[position], region.id, region.shiftId]);
      return u.id;
    };
    const leaderRows = await id('SELECT DISTINCT region_id FROM region_leaders');
    for (const r of regions) {
      if (!leaderRows.some((x) => x.region_id === r.id)) {
        const uid = await addUser('LEADER', 'LEADER', r);
        await q('INSERT INTO region_leaders (region_id, user_id) VALUES ($1, $2)', [r.id, uid]);
      }
    }
    const countStaff = async () => Number((await id(`SELECT count(*) AS n FROM users u JOIN roles ro ON ro.id = u.role_id
      WHERE ro.code = 'EMPLOYEE' AND u.is_active`))[0].n);
    let staffNow = await countStaff();
    while (staffNow < TARGET_EMPLOYEES) {
      const r = weighted(regions.map((x) => [x, x.weight]));
      await addUser('EMPLOYEE', chance(0.12) ? 'CONTRACT_STAFF' : 'STAFF', r);
      staffNow += 1;
    }
    const staff = await id(`SELECT u.id, u.name, u.employee_no, u.region_id FROM users u JOIN roles ro ON ro.id = u.role_id
      WHERE ro.code = 'EMPLOYEE' AND u.is_active AND u.region_id IS NOT NULL ORDER BY u.id`);
    const staffOf = (regionId) => staff.filter((s) => s.region_id === regionId);
    log(`員工 ${staff.length} 位（每個群組都有主任）`);

    // 證照：多數有施藥；部分有專技、6 小時安衛；少數 5~28 天內到期（主任會收到到期提醒）
    await q('DELETE FROM user_licenses WHERE user_id = ANY($1::bigint[])', [staff.map((s) => s.id)]);
    const licensed = new Map();
    for (const s of staff) {
      const own = [];
      if (chance(0.9)) own.push('PEST_CONTROL');
      if (chance(0.45)) own.push('PROFESSIONAL');
      if (chance(0.55)) own.push('SAFETY_6HR');
      if (chance(0.15)) own.push('FIRE_ANT');
      if (s.employee_no === 'STAFF01') own.push('PROFESSIONAL', 'SAFETY_6HR');
      const set = [...new Set(own)];
      licensed.set(s.id, set);
      for (const code of set) {
        const expires = chance(0.12) ? addDays(today, int(5, 28)) : (chance(0.5) ? null : addDays(today, int(120, 900)));
        await q('INSERT INTO user_licenses (user_id, license_id, effective_on, expires_on) VALUES ($1, $2, $3, $4)',
          [s.id, licenses[code], addDays(today, -int(200, 1500)), expires]);
      }
    }

    // 3. 客戶：40 個集團、約 300 間分店，地址落在各群組的行政區
    const branches = [];
    const perBrand = shuffle(BRANDS).map((b) => [b, 0]);
    for (let i = 0; i < TOTAL_BRANCHES; i += 1) perBrand[i < perBrand.length ? i : int(0, perBrand.length - 1)][1] += 1;
    for (const [brand, n] of perBrand) {
      const [g] = await id('INSERT INTO customer_groups (name) VALUES ($1) RETURNING id', [brand]);
      const names = new Set();
      for (let k = 0; k < n; k += 1) {
        const region = weighted(regions.map((x) => [x, x.weight]));
        const area = pick(region.areas);
        let branchName = `${area.district.replace(/[區鄉鎮市]$/, '')}店`;
        for (let m = 2; names.has(branchName); m += 1) branchName = `${area.district.replace(/[區鄉鎮市]$/, '')}${m}店`;
        names.add(branchName);
        const [lat, lng] = CITY_CENTER[area.city] ?? [23.7, 120.9];
        const restrictions = [];
        if (chance(0.18)) restrictions.push('PROFESSIONAL');
        if (chance(0.12)) restrictions.push('SAFETY_6HR');
        const [c] = await id(`INSERT INTO customers (group_id, name, city, district, address, latitude, longitude,
            geocode_status, geocode_source, geocoded_at, license_restrictions, notify_emails, remarks)
          VALUES ($1, $2, $3, $4, $5, $6, $7, 'MANUAL', 'MANUAL', now(), $8, $9, $10) RETURNING id`,
        [g.id, branchName, area.city, area.district, `${area.city}${area.district}${pick(ROADS)}${int(1, 399)}號`,
          (lat + (rand() - 0.5) * 0.06).toFixed(6), (lng + (rand() - 0.5) * 0.06).toFixed(6), restrictions,
          chance(0.3) ? [`notify${branches.length + 1}@example.com`] : [], chance(0.15) ? '請由後門進出，先找櫃台登記' : null]);
        const noEmail = chance(0.03);
        const [ct] = await id(`INSERT INTO customer_contacts (customer_id, slot, name, phone, mobile, email) VALUES ($1, 1, $2, $3, $4, $5) RETURNING id`,
          [c.id, newName(), `0${int(2, 8)}-${int(2000, 2999)}${int(1000, 9999)}`, `09${int(10000000, 99999999)}`, noEmail ? '' : `contact${c.id}@example.com`]);
        if (chance(0.4)) await q(`INSERT INTO customer_contacts (customer_id, slot, name, phone, email) VALUES ($1, 2, $2, $3, $4)`,
          [c.id, newName(), `09${int(10000000, 99999999)}`, `backup${c.id}@example.com`]);
        branches.push({ id: c.id, region, restrictions, contactId: ct.id, noEmail, group: brand, name: branchName });
      }
    }
    log(`客戶 ${perBrand.length} 個集團、${branches.length} 間分店`);

    // 4. 任務
    const busy = new Map(); // `${userId}|${date}` → [[start, end]]
    const free = (uid, date, s, e) => !(busy.get(`${uid}|${date}`) ?? []).some(([a, b]) => s < b && a < e);
    const book = (uid, date, s, e) => { const k = `${uid}|${date}`; busy.set(k, [...(busy.get(k) ?? []), [s, e]]); };
    const staff01 = staff.find((s) => s.employee_no === 'STAFF01');
    const creator = (await id(`SELECT id FROM users WHERE employee_no = 'LDR01'`))[0]?.id ?? null;
    const CONTENT_POOL = [[['P'], 30], [['P', 'R'], 20], [['R'], 10], [['P', 'S'], 8], [['TERMITE'], 6], [['FIRE_ANT'], 4], [['BED_BUG'], 3], [['P', 'R', 'S'], 8]];

    const slotFor = (region) => {
      const evening = region.shift === '晚班';
      const startMin = evening ? int(38, 46) * 30 : int(16, 32) * 30; // 晚班 19:00~23:00；早班 08:00~16:00
      return { s: startMin, e: startMin + pick([60, 90, 120]) };
    };
    const assign = (b, date, s, e, headcount) => {
      const need = (b.restrictions ?? []).filter((c) => c === 'PROFESSIONAL' || c === 'SAFETY_6HR');
      const pool2 = shuffle(staffOf(b.region.id)).sort((x, y) => {
        const ok = (u) => need.every((c) => licensed.get(u.id)?.includes(c));
        return Number(ok(y)) - Number(ok(x));
      });
      // STAFF01 的任務多一點，員工截圖才有內容
      if (staff01 && b.region.id === staff01.region_id && chance(0.35)) pool2.unshift(staff01);
      const out = [];
      for (const u of pool2) {
        if (out.length >= headcount) break;
        if (out.some((x) => x.id === u.id)) continue;
        if (free(u.id, date, s, e)) { out.push(u); book(u.id, date, s, e); }
      }
      return out;
    };

    let taskCount = 0;
    const insertTask = async (b, date, { type, seriesId = null, status, flexible = false }) => {
      const { s, e } = slotFor(b.region);
      const headcount = chance(0.25) ? 2 : 1;
      const cancelled = status === 'CANCELLED';
      const assignees = status === 'UNSCHEDULED' ? [] : assign(b, date, s, e, headcount);
      const finalStatus = status !== 'UNSCHEDULED' && !cancelled && assignees.length === 0 ? 'UNSCHEDULED' : status;
      const createdAt = at(addDays(date < today ? date : today, -int(3, 20)), hm(int(18, 34) * 30));
      const [t] = await id(`INSERT INTO tasks (customer_id, series_id, task_type, status, task_date, time_mode, start_time, end_time,
          time_remark, headcount, shift_id, region_id, route, remarks, is_makeup, created_by, created_at, updated_at)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $17) RETURNING id`,
      [b.id, seriesId, type, finalStatus, date, flexible ? 'FLEXIBLE' : 'FIXED', flexible ? null : hm(s), flexible ? null : hm(e),
        flexible ? pick(['上午內完成', '店休時段', '下午 2 點後']) : null, headcount, b.region.shiftId, b.region.id,
        chance(0.6) ? pick(['第一路', '第二路', '第三路', '第四路', '第五路', '第六路', '第七路', '第八路', '第九路', '第十路', '第十一路']) : null, chance(0.12) ? pick(['廚房地板濕滑請注意', '需穿著鞋套', '倉庫鑰匙找店長拿']) : null,
        type === 'CONTRACT' && chance(0.03), creator, createdAt]);
      for (const code of weighted(CONTENT_POOL)) await q('INSERT INTO task_contents (task_id, content_id) VALUES ($1, $2)', [t.id, contents[code]]);
      for (const u of assignees) await q('INSERT INTO task_assignees (task_id, user_id, assigned_by, assigned_at) VALUES ($1, $2, $3, $4)', [t.id, u.id, creator, createdAt]);
      taskCount += 1;
      return { id: t.id, status: finalStatus, assignees, branch: b, date };
    };
    const statusFor = (date) => {
      if (date < today) return chance(0.03) ? 'CANCELLED' : 'SCHEDULED';
      return weighted([['SCHEDULED', 95], ['CANCELLED', 5]]);
    };

    const tasks = [];
    for (const b of branches) {
      // 合約客戶：每週、隔週或每月循環
      const freq = weighted([['weekly', 40], ['biweekly', 22], ['monthly', 38]]);
      const day = int(1, 6); // 週一~週六
      const dom = int(1, 28);
      const [series] = await id(`INSERT INTO recurrence_series (frequency, interval_n, days_of_week, day_of_month, end_type, end_date, created_by)
        VALUES ($1, $2, $3, $4, 'date', $5, $6) RETURNING id`,
      [freq === 'monthly' ? 'monthly' : 'weekly', freq === 'biweekly' ? 2 : 1, freq === 'monthly' ? null : [day], freq === 'monthly' ? dom : null, addDays(today, 365), creator]);
      let n = 0;
      for (let d = from; d <= to; d = addDays(d, 1)) {
        const hit = freq === 'monthly' ? Number(d.slice(8)) === dom : dow(d) === day;
        if (!hit) continue;
        n += 1;
        if (freq === 'biweekly' && n % 2 === 0) continue;
        // eslint-disable-next-line no-await-in-loop
        tasks.push(await insertTask(b, d, { type: 'CONTRACT', seriesId: series.id, status: statusFor(d), flexible: chance(0.08) }));
      }
    }
    // 單次、ESR 任務
    for (let i = 0; i < 380; i += 1) {
      const b = pick(branches);
      const d = addDays(from, int(0, DAYS_BACK + DAYS_AHEAD));
      tasks.push(await insertTask(b, d, { type: chance(0.7) ? 'ONETIME' : 'ESR', status: statusFor(d), flexible: chance(0.15) }));
    }
    // 待排任務（未排班）
    for (let i = 0; i < 70; i += 1) {
      const b = pick(branches);
      tasks.push(await insertTask(b, addDays(today, int(1, 21)), { type: chance(0.5) ? 'ONETIME' : 'ESR', status: 'UNSCHEDULED' }));
    }
    log(`任務 ${taskCount} 筆`);

    // 5. 近期任務異動（員工站內通知）：最近 7 天建立或修改過、日期在今天前後的任務
    const snapCache = new Map();
    const snap = async (tid) => { if (!snapCache.has(tid)) snapCache.set(tid, await snapshotTask(q, tid)); return snapCache.get(tid); };
    let inApp = 0;
    const recent = tasks.filter((t) => t.assignees.length && t.date >= addDays(today, -3) && t.date <= addDays(today, 14));
    for (const t of recent) {
      for (const u of t.assignees) {
        const mine = u.employee_no === 'STAFF01';
        if (!mine && !chance(0.45)) continue;
        const state = await snap(t.id);
        const action = t.status === 'CANCELLED' ? 'CANCELED' : (chance(0.2) ? 'UPDATED' : 'CREATED');
        let event = { detail: { after: state, before: state, changedFields: [] } };
        if (action === 'UPDATED') {
          const field = state.timeMode === 'FIXED' && chance(0.6) ? 'startTime' : 'date';
          const before = field === 'startTime'
            ? { ...state, startTime: hm(Number(state.startTime.slice(0, 2)) * 60 - 60) }
            : { ...state, date: addDays(state.date, -int(1, 3)) };
          event = { detail: { after: state, before, changedFields: [field] } };
        }
        const payload = buildPayload(action, state, event);
        const label = { CREATED: '新增', UPDATED: '修改', CANCELED: '取消' }[action];
        const created = at(addDays(today, -int(0, MAIL_DAYS - 1)), hm(int(16, 35) * 30));
        const old = created < at(addDays(today, -2), '00:00');
        const read = old ? chance(0.7) : chance(0.2);
        await q(`INSERT INTO notifications (type, channel, action, recipient_user_id, task_id, subject, content, payload, history, is_read, read_at, created_at, updated_at)
          VALUES ($1, 'IN_APP', $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9, $10, $11, $11)`,
        [{ CREATED: 'TASK_CREATED', UPDATED: 'TASK_UPDATED', CANCELED: 'TASK_CANCELED' }[action], action, u.id, t.id,
          `任務${label}：${state.groupName} · ${state.branchName} ${mmdd(state.date)}`,
          `${label}：${mmdd(state.date)} ${state.groupName} · ${state.branchName}`,
          JSON.stringify(payload), JSON.stringify([{ action, at: created, changedFields: payload.changedFields, previous: payload.previous }]),
          read, read ? created : null, created]);
        inApp += 1;
      }
    }
    log(`近期任務異動 ${inApp} 筆`);

    // 6. 發送紀錄：最近 7 天每天 17:00 寄出（今天 17:00 前執行就不含今天，畫面會顯示「今天尚未寄出」）
    const leaderOf = new Map((await id('SELECT region_id, min(user_id) AS uid FROM region_leaders GROUP BY region_id')).map((r) => [r.region_id, r.uid]));
    const nowHm = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Taipei', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date());
    let mails = 0;
    for (let k = MAIL_DAYS - 1; k >= 0; k -= 1) {
      const day = addDays(today, -k);
      if (k === 0 && (FIXED_NOW ? true : nowHm < '17:05')) continue;
      const changed = shuffle(tasks.filter((t) => t.status !== 'UNSCHEDULED' && t.date > day && t.date <= addDays(day, 14) && t.assignees.length)).slice(0, 19);
      const box = new Map(); // 收件人 → { type, ..., items }
      for (const t of changed) {
        const state = await snap(t.id);
        const action = t.status === 'CANCELLED' ? 'CANCELED' : (chance(0.3) ? 'UPDATED' : 'CREATED');
        const item = action === 'UPDATED'
          ? { action, state, changedFields: ['startTime'], previous: { ...state, startTime: state.startTime && hm(Number(state.startTime.slice(0, 2)) * 60 - 60) } }
          : { action, state };
        const ck = `C${t.branch.contactId}`;
        if (!box.has(ck)) box.set(ck, { type: 'CUSTOMER', contactId: t.branch.contactId, name: `${state.groupName} - ${state.branchName}`,
          email: t.branch.noEmail ? '' : `contact${t.branch.id}@example.com`, region: t.branch.region.id, items: [] });
        box.get(ck).items.push(item);
        for (const u of t.assignees) {
          const ek = `E${u.id}`;
          if (!box.has(ek)) box.set(ek, { type: 'EMPLOYEE', userId: u.id, name: u.name, email: `${u.employee_no.toLowerCase()}@example.com`, region: t.branch.region.id, items: [] });
          box.get(ek).items.push(item);
        }
      }
      const sentAt = at(day, '17:00');
      for (const m of box.values()) {
        const failNoEmail = m.email === '';
        const failSmtp = !failNoEmail && chance(0.03);
        const mail = buildMail({ recipientType: m.type, recipientName: m.name, items: m.items, date: mmdd(day) });
        await q(`INSERT INTO email_outbox (to_email, subject, body, html, status, attempts, last_error, scheduled_at, sent_at, created_at,
            recipient_type, recipient_user_id, recipient_contact_id, recipient_name, region_id, leader_id, items)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $8, $10, $11, $12, $13, $14, $15, $16::jsonb)`,
        [m.email, mail.subject, mail.text, mail.html, failNoEmail || failSmtp ? 'FAILED' : 'SENT', failSmtp ? 3 : (failNoEmail ? 0 : 1),
          failNoEmail ? '收件人沒有 email' : (failSmtp ? 'SMTP 連線逾時（示範資料）' : null), sentAt, failNoEmail || failSmtp ? null : at(day, '17:01'),
          m.type, m.userId ?? null, m.contactId ?? null, m.name, m.region, leaderOf.get(m.region) ?? null, JSON.stringify(toLogItems(m.items))]);
        mails += 1;
      }
    }
    log(`發送紀錄 ${mails} 封`);
  });

  // 7. 證照到期提醒（用系統原本的排程工作產生，給主任看）
  await runLicenseExpiryCheck();
  const summary = (await pool.query(`SELECT
      (SELECT count(*) FROM customers) AS branches, (SELECT count(*) FROM tasks) AS tasks,
      (SELECT count(*) FROM tasks WHERE status = 'UNSCHEDULED') AS pending,
      (SELECT count(*) FROM email_outbox) AS mails, (SELECT count(*) FROM email_outbox WHERE status = 'FAILED') AS failed,
      (SELECT count(*) FROM notifications WHERE type = 'LICENSE_EXPIRY') AS license_notices`)).rows[0];
  console.log('\n✅ 完成', summary);
  console.log(`   示範登入：主任 LDR01、員工 STAFF01、副理 MGR01，密碼 ${DEMO_PASSWORD}`);
  await pool.end();
};

main().catch(async (err) => {
  console.error('❌ 失敗：', err.message);
  await pool.end();
  process.exit(1);
});
