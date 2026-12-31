// 匯入腳本共用：讀 Excel「另存新檔 → CSV UTF-8（逗號分隔）」的檔案
import fs from 'node:fs';
// 簡單的 CSV 解析：支援雙引號包住的欄位（裡面可以有逗號、換行、""）。
// 分隔符號依第一列自動判斷：逗號（CSV），或 Tab（「Tab 分隔文字」、從 Excel 直接複製貼上的內容）
export const parseCsv = (text) => {
  const out = []; let row = []; let cell = ''; let quoted = false;
  const src = text.replace(/^\uFEFF/, ''); // Excel 的 UTF-8 檔頭
  const firstLine = src.split(/\r?\n/, 1)[0];
  const sep = (firstLine.match(/\t/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? '\t' : ',';
for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i += 1; } else if (ch === '"') quoted = false; else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) { row.push(cell); cell = ''; } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i += 1;
      row.push(cell); out.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); out.push(row); }
  return out.filter((r) => r.some((c) => c.trim()));
};

// 一格填多個值：用「、」「,」「，」「;」或換行隔開
export const splitList = (v) => String(v ?? '').split(/[、,，;；\n]/).map((s) => s.trim()).filter(Boolean);

// 讀成物件陣列。columns：{ 標題開頭的文字: 欄位名稱 }，標題前的 *、空白、斜線不影響對應；required：必須有的欄位名稱
// 每列多一個 row（Excel 的列號，第 1 列是標題）
export const readCsvRows = (path, columns, required = []) => {
  const text = fs.readFileSync(path, 'utf8');
  // 不是 UTF-8 的檔案（例如另存時選了一般的「CSV」，中文是 Big5）讀出來會有 �
  if (text.includes('\uFFFD')) {
    throw new Error('檔案不是 UTF-8 編碼，中文讀不出來。請在 Excel「另存新檔」時，格式選「CSV UTF-8（逗號分隔）」再存一次');
  }
  const [header = [], ...body] = parseCsv(text);
const keys = header.map((h) => {
    const name = h.replace(/[*＊\s/／∕]/g, '');
    return Object.entries(columns).find(([label]) => name.startsWith(label.replace(/[/／∕]/g, '')))?.[1] ?? null;
  });
  for (const need of required) {
    if (!keys.includes(need)) {
      throw new Error(`CSV 第一列找不到「${Object.keys(columns).find((k) => columns[k] === need)}」欄位。`
        + `讀到的標題是：${header.map((h) => `「${h}」`).join('、') || '（空的）'}`);
    }
  }
  return body.map((cells, i) => {
    const r = { row: i + 2 };
    keys.forEach((k, j) => { if (k) r[k] = String(cells[j] ?? '').trim(); });
    return r;
  });
};