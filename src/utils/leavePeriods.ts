/**
 * 指定排休：每一段各自有假別。
 * 資料以 [{ start, end, leaveType }] 傳輸；排班警示等仍使用展開成每一天的 designatedLeaves。
 */
import type { LeavePeriod, LeaveType } from '@/types/employee';

export type { LeavePeriod };

const DAY_MS = 24 * 60 * 60 * 1000;
const toMs = (d: string) => Date.parse(`${d}T00:00:00Z`);
const toStr = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** 兩段日期（含頭尾）是否有任何一天重疊 */
export const periodsOverlap = (
  a: { start: string; end: string },
  b: { start: string; end: string },
) => a.start <= b.end && b.start <= a.end;

/** 排序，並把「日期相連且假別相同」的合併；不同假別不合併 */
export const normalizePeriods = (periods: LeavePeriod[]): LeavePeriod[] => {
  const sorted = [...periods].sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
  const out: LeavePeriod[] = [];
  for (const p of sorted) {
    const last = out[out.length - 1];
    if (last && last.leaveType === p.leaveType && toMs(p.start) - toMs(last.end) === DAY_MS) {
      last.end = p.end;
    } else {
      out.push({ ...p });
    }
  }
  return out;
};

export type AddPeriodResult =
  { ok: true; periods: LeavePeriod[] } | { ok: false; reason: 'overlap' };

/** 新增一段：起訖顛倒會自動對調；和既有任何一天重疊就不新增 */
export const addPeriod = (current: LeavePeriod[], added: LeavePeriod): AddPeriodResult => {
  const [start, end] =
    added.start <= added.end ? [added.start, added.end] : [added.end, added.start];
  const next = { ...added, start, end };
  if (current.some((p) => periodsOverlap(p, next))) return { ok: false, reason: 'overlap' };
  return { ok: true, periods: normalizePeriods([...current, next]) };
};

/** 展開成每一天（排班警示、選員工沿用） */
export const expandPeriods = (periods: LeavePeriod[]): string[] => {
  const days = new Set<string>();
  for (const p of periods)
    for (let t = toMs(p.start); t <= toMs(p.end); t += DAY_MS) days.add(toStr(t));
  return [...days].sort();
};

/** 舊資料（只有每天一筆的日期＋單一假別）轉成區間 */
export const periodsFromDates = (
  dates: string[] = [],
  leaveType: LeaveType = 'REGULAR_LEAVE',
): LeavePeriod[] => {
  const sorted = [...new Set(dates)].sort();
  const out: LeavePeriod[] = [];
  for (const d of sorted) {
    const last = out[out.length - 1];
    if (last && toMs(d) - toMs(last.end) === DAY_MS) last.end = d;
    else out.push({ start: d, end: d, leaveType });
  }
  return out;
};

/** 取得員工的排休區間：優先用 leaves，沒有就由 designatedLeaves 與 leaveType 轉換 */
export const getLeavePeriods = (r: {
  leaves?: LeavePeriod[];
  designatedLeaves?: string[];
  leaveType?: LeaveType;
}): LeavePeriod[] => r.leaves ?? periodsFromDates(r.designatedLeaves, r.leaveType);

export const formatPeriod = (p: { start: string; end: string }): string =>
  p.start === p.end ? p.start : `${p.start} ~ ${p.end}`;
