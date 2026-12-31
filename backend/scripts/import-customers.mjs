// 客戶批次匯入：node scripts/import-customers.mjs 客戶.csv [--commit]
// 預設只試跑（不寫入）；加 --commit 才真的新增。走系統原本的新增客戶流程，驗證、區域判斷都一樣。
// 匯入時不馬上查座標：客戶先存成「待定位」，由後端的定位排程補查（後端啟動 1 分鐘後跑一次，之後每 6 小時；會用到 Google 額度）
//
// 檔案格式（擇一）：
//   .csv：Excel「另存新檔 → CSV UTF-8（逗號分隔）」。第一列是標題，依標題名稱對應，順序不拘，標題前的 * 可有可無：
//         集團／公司名稱（必填）、分店名稱（沒填就用集團名稱）、地址（必填，縣市與行政區從地址判斷）
//         下列欄位可有可無：聯絡人、聯絡人電話、聯絡人手機、聯絡人信箱、證照限制（需專技、需一般安全衛生6小時）、備註
//   .json：[{ row, groupName, branchName, address, contactName, contactPhone, contactMobile, contactEmail,
//            backups: [{ name, phone, email }], licenseText, licenseNote, remarks }]
import fs from 'node:fs';
import { pool, query } from '../src/db.js';
import { validateBody, resolveArea, createCustomer } from '../src/services/customerWrite.js';
import { regionsOfArea } from '../src/services/regions.js';
import { readCsvRows } from './csv.mjs';

const [file, flag] = process.argv.slice(2);
const commit = flag === '--commit';
const COLUMNS = {
  '集團/公司名稱': 'groupName', 集團: 'groupName', 公司: 'groupName', 分店: 'branchName', 地址: 'address',
  聯絡人電話: 'contactPhone', 聯絡人手機: 'contactMobile', 聯絡人信箱: 'contactEmail', 聯絡人: 'contactName',
  證照限制: 'licenseText', 備註: 'remarks',
};
const rows = file.toLowerCase().endsWith('.csv')
  ? readCsvRows(file, COLUMNS, ['groupName', 'address'])
  : JSON.parse(fs.readFileSync(file, 'utf8'));
// 分店名稱沒填（單一據點的公司）：分店名稱跟集團名稱一樣
for (const r of rows) if (!r.branchName) r.branchName = r.groupName;
const admin = { role: 'ADMIN', no: 'ADMIN01' };
const LIC = { 專技: 'PROFESSIONAL', 一般安全衛生6小時: 'SAFETY_6HR', 其他: 'CUSTOM' };

const toBody = (r) => {
  // 系統只有一位完整備用窗口（姓名、電話、信箱都要有）；其餘只有信箱的備用窗口放進通知信箱（寄信時當副本）
  const backups = r.backups || [];
  const full = backups.find((b) => b.name && b.phone && b.email);
  const notify = backups.filter((b) => b !== full && b.email).map((b) => b.email);
  const lic = [...new Set(String(r.licenseText || '').split(/[、,，\s]+/).map((x) => LIC[x.replace(/^需/, '')]).filter(Boolean))];
  return {
    groupName: r.groupName, branchName: r.branchName, address: r.address,
    contactName: r.contactName, contactPhone: r.contactPhone, contactMobile: r.contactMobile, contactEmail: r.contactEmail,
    backups: full ? [full] : [], notifyEmails: notify,
    licenseRestrictions: lic, licenseRestrictionNote: r.licenseNote, remarks: r.remarks,
  };
};

const problems = []; const seen = new Set(); let ok = 0;
for (const r of rows) {
  const tag = `第 ${r.row} 列 ${r.groupName}／${r.branchName}`;
  try {
    const key = `${r.groupName}|${r.branchName}`;
    if (seen.has(key)) throw new Error('檔案內集團＋分店名稱重複');
    seen.add(key);
    const body = toBody(r);
    const b = validateBody(body, { partial: false });
    // 聯絡人可以之後在客戶頁補；沒有聯絡人信箱的客戶收不到任務通知信，只提醒、不擋
    const note = b.contactName && b.contactEmail ? '' : '（沒有聯絡人，收不到通知信）';
    const dup = await query(`SELECT 1 FROM customers c JOIN customer_groups g ON g.id = c.group_id WHERE g.name = $1 AND c.name = $2 AND c.is_active`, [r.groupName, r.branchName]);
    if (dup.rows.length) throw new Error('資料庫已有同集團同名分店');
    const area = await resolveArea(query, b, null);
    const regions = await regionsOfArea(query, area.city, area.district);
    if (!regions.length) throw new Error(`${area.city}${area.district} 尚未分配到任何群組（請先到轄區範圍設定）`);
    if (commit) await createCustomer(admin, body, { geocode: false });
    ok += 1;
    console.log(`OK  ${tag} → ${area.city}${area.district} [${regions.join('、')}]${note}`);
  } catch (e) {
    problems.push(`${tag}：${e.message}`);
  }
}
console.log(`\n${commit ? '已新增' : '可新增'} ${ok} 筆；有問題 ${problems.length} 筆`);
problems.forEach((p) => console.log('✗ ' + p));
if (!commit) console.log('\n（試跑，未寫入。確認後加 --commit 正式匯入）');
else if (ok) console.log('\n座標會由後端的定位排程補查（後端啟動 1 分鐘後跑一次，之後每 6 小時）');
await pool.end();
