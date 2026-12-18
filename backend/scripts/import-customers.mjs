// 客戶批次匯入：node scripts/import-customers.mjs customers.json [--commit]
// 預設只試跑（不寫入）；加 --commit 才真的新增。走系統原本的新增客戶流程，驗證、區域判斷、自動定位都一樣。
import fs from 'node:fs';
import { pool, query } from '../src/db.js';
import { validateBody, resolveArea, createCustomer } from '../src/services/customerWrite.js';
import { regionsOfArea } from '../src/services/regions.js';

const [file, flag] = process.argv.slice(2);
const commit = flag === '--commit';
const rows = JSON.parse(fs.readFileSync(file, 'utf8'));
const admin = { role: 'ADMIN', no: 'ADMIN01' };
const LIC = { 專技: 'PROFESSIONAL', 一般安全衛生6小時: 'SAFETY_6HR', 其他: 'CUSTOM' };

const toBody = (r) => {
  // 系統只有一位完整備用窗口（姓名、電話、信箱都要有）；其餘只有信箱的備用窗口放進通知信箱（寄信時當副本）
  const full = r.backups.find((b) => b.name && b.phone && b.email);
  const notify = r.backups.filter((b) => b !== full && b.email).map((b) => b.email);
  const lic = [...new Set(r.licenseText.split(/[、,，\s]+/).map((x) => LIC[x.replace(/^需/, '')]).filter(Boolean))];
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
    if (!b.contactName || !b.contactEmail) throw new Error('缺主要聯絡人姓名或信箱（系統必填，否則聯絡人不會寫入）');
    const dup = await query(`SELECT 1 FROM customers c JOIN customer_groups g ON g.id = c.group_id WHERE g.name = $1 AND c.name = $2 AND c.is_active`, [r.groupName, r.branchName]);
    if (dup.rows.length) throw new Error('資料庫已有同集團同名分店');
    const area = await resolveArea(query, b, null);
    const regions = await regionsOfArea(query, area.city, area.district);
    if (!regions.length) throw new Error(`${area.city}${area.district} 尚未分配到任何群組（請先到轄區範圍設定）`);
    if (commit) await createCustomer(admin, body);
    ok += 1;
    console.log(`OK  ${tag} → ${area.city}${area.district} [${regions.join('、')}]${r.contactPhone ? '' : '（無市話）'}`);
  } catch (e) {
    problems.push(`${tag}：${e.message}`);
  }
}
console.log(`\n${commit ? '已新增' : '可新增'} ${ok} 筆；有問題 ${problems.length} 筆`);
problems.forEach((p) => console.log('✗ ' + p));
if (!commit) console.log('\n（試跑，未寫入。確認後加 --commit 正式匯入）');
await pool.end();
