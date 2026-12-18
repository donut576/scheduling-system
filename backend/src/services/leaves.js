// 指定排休：每一段各自有假別。純函式，不碰資料庫，方便測試。
import { AppError, ERROR_CODES } from '../utils/response.js';

export const LEAVE_TYPES = ['REGULAR_LEAVE', 'ANNUAL_LEAVE', 'OTHER_LEAVE'];
export const MAX_LEAVE_PERIODS = 200;
export const LEAVE_OVERLAP_MESSAGE = '這段日期和已有的排休重疊';

const DAY_MS = 24 * 60 * 60 * 1000;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const toMs = (d) => Date.parse(`${d}T00:00:00Z`);
const isDate = (s) => typeof s === 'string' && DATE.test(s) && Number.isFinite(toMs(s)) && new Date(toMs(s)).toISOString().slice(0, 10) === s;

const fail = (msg, details) => new AppError(422, ERROR_CODES.VALIDATION_ERROR, `資料驗證失敗：${msg}`, details);

// 把已排序、不重疊的區間中「日期相連且假別相同」的合併；不同假別不合併
export const mergeAdjacent = (sorted) => {
  const out = [];
  for (const p of sorted) {
    const last = out[out.length - 1];
    if (last && last.leaveType === p.leaveType && toMs(p.start) - toMs(last.end) === DAY_MS) last.end = p.end;
    else out.push({ ...p });
  }
  return out;
};

// leaves：[{ start, end, leaveType }]。整理成排序好、不重疊、相鄰同假別已合併的清單。
// 格式不對、起訖顛倒、假別不認識、日期重疊都會丟 422。
export const normalizeLeavePeriods = (raw) => {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw) || raw.length > MAX_LEAVE_PERIODS) {
    throw fail(`leaves 必須是最多 ${MAX_LEAVE_PERIODS} 筆的清單`, [{ field: 'leaves', message: '必須是清單' }]);
  }
  const items = raw.map((p, i) => {
    const field = `leaves[${i}]`;
    if (!p || typeof p !== 'object') throw fail(`${field} 格式錯誤`, [{ field, message: '格式錯誤' }]);
    if (!isDate(p.start) || !isDate(p.end)) throw fail(`${field} 日期格式必須是 YYYY-MM-DD`, [{ field, message: '日期格式錯誤' }]);
    if (p.end < p.start) throw fail(`${field} 迄日不可早於起日`, [{ field, message: '迄日不可早於起日' }]);
    const leaveType = p.leaveType ?? 'REGULAR_LEAVE';
    if (!LEAVE_TYPES.includes(leaveType)) throw fail(`${field} 假別不正確`, [{ field, message: '假別不正確' }]);
    return { start: p.start, end: p.end, leaveType };
  }).sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
  for (let i = 1; i < items.length; i += 1) {
    if (items[i].start <= items[i - 1].end) {
      throw fail(LEAVE_OVERLAP_MESSAGE, [{ field: `leaves[${i}]`, message: LEAVE_OVERLAP_MESSAGE }]);
    }
  }
  return mergeAdjacent(items);
};

// 舊格式：一串日期 + 一個假別 → 連續的日期合成一段，全部用同一個假別
export const periodsFromDates = (dates, leaveType) => {
  const days = [...new Set(dates)].sort();
  const runs = [];
  for (const d of days) {
    const last = runs[runs.length - 1];
    if (last && toMs(d) - toMs(last.end) === DAY_MS) last.end = d;
    else runs.push({ start: d, end: d, leaveType: leaveType || 'REGULAR_LEAVE' });
  }
  return runs;
};
