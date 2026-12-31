// 員工批次匯入：node scripts/import-employees.mjs 員工.csv [--commit]
// 預設只試跑（不寫入）；加 --commit 才真的新增。走系統原本的新增員工流程（含主任、副理的轄區寫入）。
//
// 檔案格式（擇一）：
//   .csv：Excel「另存新檔 → CSV UTF-8（逗號分隔）」。第一列是標題，欄位依標題名稱對應，順序不拘，標題前的 * 可有可無：
//         姓名（必填）、信箱（必填，登入帳號）、職位（必填）、優先組別（一般員工、約聘、主任必填）、電話、員工編號、證照
//         優先組別、證照可填多個，用「、」「,」「，」或換行隔開（主任、副理常填多個組別）
//   .json：[{ row, name, phone, email, employeeNo, position, regions: [...], licenses: [{ name, effectiveOn, expiresOn }] }]
import fs from 'node:fs';
import { pool, query } from '../src/db.js';
import { validateBody, createEmployee } from '../src/services/employeeWrite.js';

const [file, flag] = process.argv.slice(2);
const commit = flag === '--commit';

// 簡單的 CSV 解析：支援雙引號包住的欄位（裡面可以有逗號、換行、""）
const parseCsv = (text) => {
  const out = []; let row = []; let cell = ''; let quoted = false;
  const src = text.replace(/^\uFEFF/, ''); // Excel 的 UTF-8 檔頭
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i += 1; } else if (ch === '"') quoted = false; else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i += 1;
      row.push(cell); out.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); out.push(row); }
  return out.filter((r) => r.some((c) => c.trim()));
};
const splitList = (v) => String(v ?? '').split(/[、,，;；\n]/).map((s) => s.trim()).filter(Boolean);
const COLUMNS = { 姓名: 'name', 電話: 'phone', 信箱: 'email', 員工編號: 'employeeNo', 職位: 'position', 優先組別: 'regions', 證照: 'licenses' };
const readCsv = (path) => {
  const [header, ...body] = parseCsv(fs.readFileSync(path, 'utf8'));
  // 標題可能是「*姓名」或「*優先組別（下拉選單，主任、副理可填多個）」：去掉 *，依開頭的欄位名稱對應
  const keys = header.map((h) => {
    const name = h.replace(/[*＊\s]/g, '');
    return Object.entries(COLUMNS).find(([label]) => name.startsWith(label))?.[1] ?? null;
  });
  for (const need of ['name', 'email', 'position']) {
    if (!keys.includes(need)) throw new Error(`CSV 第一列找不到「${Object.keys(COLUMNS).find((k) => COLUMNS[k] === need)}」欄位`);
  }
  return body.map((cells, i) => {
    const r = { row: i + 2, regions: [], licenses: [] }; // 第 1 列是標題
    keys.forEach((k, j) => {
      if (!k) return;
      const v = String(cells[j] ?? '').trim();
      if (k === 'regions') r.regions = splitList(v);
      else if (k === 'licenses') r.licenses = splitList(v).map((name) => ({ name }));
      else r[k] = v;
    });
    return r;
  });
};
const rows = file.toLowerCase().endsWith('.csv') ? readCsv(file) : JSON.parse(fs.readFileSync(file, 'utf8'));
const admin = { role: 'ADMIN', no: 'ADMIN01' };

const positions = Object.fromEntries((await query('SELECT code, name FROM positions')).rows.map((r) => [r.name, r.code]));
const regions = Object.fromEntries((await query('SELECT id, name, zone_id FROM regions WHERE is_active')).rows.map((r) => [r.name, r]));
const licenses = Object.fromEntries((await query('SELECT code, license_name FROM licenses')).rows.map((r) => [r.license_name, r.code]));

const problems = []; const seenNo = new Set(); const seenMail = new Set(); let ok = 0;
const leaderOf = new Map(); // 組別 → 主任人數（匯入後每個組別至少要有一位）
for (const r of rows) {
  const tag = `第 ${r.row} 列 ${r.name}（${r.employeeNo || r.email}）`;
  try {
    const position = positions[r.position];
    if (!position) throw new Error(`職位「${r.position}」不在系統內`);
    const rs = (r.regions || []).map((n) => { if (!regions[n]) throw new Error(`優先組別「${n}」不在系統內`); return regions[n]; });
    const body = {
      name: r.name, phone: r.phone, email: r.email, employeeNo: r.employeeNo, position,
      licenseDetails: (r.licenses || []).map((l) => {
        if (!licenses[l.name]) throw new Error(`證照「${l.name}」不在系統內`);
        return { code: licenses[l.name], effectiveOn: l.effectiveOn || null, expiresOn: l.expiresOn || null };
      }),
    };
    if (position === 'LEADER' || position === 'STAFF' || position === 'CONTRACT_STAFF') {
      if (!rs.length) throw new Error('此職位必須填優先組別');
      body.groupIds = rs.map((x) => String(x.id));
    }
    if (position === 'MANAGER') body.zoneIds = [...new Set(rs.map((x) => String(x.zone_id)))]; // 副理管大區：由所填組別推出
    validateBody(body, { partial: false });
    // 信箱是登入帳號，必填且不可重複；員工編號非必填，有填才檢查重複
    const mail = String(r.email ?? '').trim().toLowerCase();
    const no = String(r.employeeNo ?? '').trim() || null;
    if (no && seenNo.has(no)) throw new Error('檔案內員工編號重複');
    if (seenMail.has(mail)) throw new Error('檔案內信箱重複');
    if (no) seenNo.add(no);
    seenMail.add(mail);
    const dup = await query('SELECT 1 FROM users WHERE ($1::text IS NOT NULL AND employee_no = $1) OR lower(email) = $2', [no, mail]);
    if (dup.rows.length) throw new Error('資料庫已有相同員工編號或信箱');
    if (commit) await createEmployee(admin, body);
    if (position === 'LEADER') rs.forEach((x) => leaderOf.set(x.name, (leaderOf.get(x.name) ?? 0) + 1));
    ok += 1;
    const role = { ADMIN_STAFF: '（行政：系統角色為管理員）', MANAGER: '（副理）', LEADER: '（主任）' }[position] ?? '';
    console.log(`OK  ${tag} ${r.position} ${r.regions.join('、')} 證照${body.licenseDetails.length}張 ${role}`);
  } catch (e) {
    problems.push(`${tag}：${e.message}`);
  }
}
console.log(`\n${commit ? '已新增' : '可新增'} ${ok} 筆；有問題 ${problems.length} 筆`);
problems.forEach((p) => console.log('✗ ' + p));
const noLeader = Object.keys(regions).filter((n) => !leaderOf.has(n));
console.log(`\n本批有主任的組別：${[...leaderOf.keys()].join('、') || '無'}`);
console.log(`本批沒有主任的組別（${noLeader.length} 個，之後需要補）：${noLeader.join('、')}`);
if (!commit) console.log('\n（試跑，未寫入。確認後加 --commit 正式匯入）');
await pool.end();
