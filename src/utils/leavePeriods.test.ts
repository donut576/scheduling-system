import { describe, it, expect } from 'vitest';
import {
  addPeriod,
  expandPeriods,
  formatPeriod,
  getLeavePeriods,
  normalizePeriods,
  periodsFromDates,
  type LeavePeriod,
} from './leavePeriods';

const P = (start: string, end: string, leaveType: LeavePeriod['leaveType']): LeavePeriod => ({
  start,
  end,
  leaveType,
});

describe('leavePeriods', () => {
  it('不同假別各存一段並依日期排序', () => {
    const a = addPeriod(
      [P('2026-12-24', '2026-12-25', 'ANNUAL_LEAVE')],
      P('2026-10-11', '2026-10-15', 'REGULAR_LEAVE'),
    );
    expect(a).toEqual({
      ok: true,
      periods: [
        P('2026-10-11', '2026-10-15', 'REGULAR_LEAVE'),
        P('2026-12-24', '2026-12-25', 'ANNUAL_LEAVE'),
      ],
    });
  });

  it('相鄰且同假別會合併', () => {
    const r = addPeriod(
      [P('2026-10-11', '2026-10-13', 'REGULAR_LEAVE')],
      P('2026-10-14', '2026-10-15', 'REGULAR_LEAVE'),
    );
    expect(r).toEqual({ ok: true, periods: [P('2026-10-11', '2026-10-15', 'REGULAR_LEAVE')] });
  });

  it('相鄰但不同假別不合併', () => {
    const r = addPeriod(
      [P('2026-10-11', '2026-10-13', 'REGULAR_LEAVE')],
      P('2026-10-14', '2026-10-15', 'ANNUAL_LEAVE'),
    );
    expect(r.ok && r.periods).toHaveLength(2);
  });

  it('和既有日期重疊就不新增（即使假別相同）', () => {
    const cur = [P('2026-10-11', '2026-10-15', 'REGULAR_LEAVE')];
    expect(addPeriod(cur, P('2026-10-15', '2026-10-16', 'ANNUAL_LEAVE'))).toEqual({
      ok: false,
      reason: 'overlap',
    });
    expect(addPeriod(cur, P('2026-10-12', '2026-10-13', 'REGULAR_LEAVE'))).toEqual({
      ok: false,
      reason: 'overlap',
    });
    expect(addPeriod(cur, P('2026-10-01', '2026-10-31', 'OTHER_LEAVE'))).toEqual({
      ok: false,
      reason: 'overlap',
    });
  });

  it('起訖顛倒會自動對調', () => {
    const r = addPeriod([], P('2026-10-15', '2026-10-11', 'REGULAR_LEAVE'));
    expect(r).toEqual({ ok: true, periods: [P('2026-10-11', '2026-10-15', 'REGULAR_LEAVE')] });
  });

  it('展開成每一天', () => {
    expect(expandPeriods([P('2026-12-30', '2027-01-02', 'ANNUAL_LEAVE')])).toEqual([
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
    ]);
  });

  it('舊資料轉成區間，沒有假別時用例假', () => {
    expect(periodsFromDates(['2026-07-02', '2026-07-01', '2026-07-05'], 'ANNUAL_LEAVE')).toEqual([
      P('2026-07-01', '2026-07-02', 'ANNUAL_LEAVE'),
      P('2026-07-05', '2026-07-05', 'ANNUAL_LEAVE'),
    ]);
    expect(getLeavePeriods({ designatedLeaves: ['2025-01-01'] })).toEqual([
      P('2025-01-01', '2025-01-01', 'REGULAR_LEAVE'),
    ]);
  });

  it('有 leaves 就優先使用', () => {
    const leaves = [P('2026-10-11', '2026-10-15', 'REGULAR_LEAVE')];
    expect(getLeavePeriods({ leaves, designatedLeaves: ['2000-01-01'] })).toBe(leaves);
  });

  it('normalizePeriods 與顯示文字', () => {
    expect(
      normalizePeriods([
        P('2026-10-14', '2026-10-15', 'REGULAR_LEAVE'),
        P('2026-10-11', '2026-10-13', 'REGULAR_LEAVE'),
      ]),
    ).toHaveLength(1);
    expect(formatPeriod(P('2026-10-11', '2026-10-11', 'REGULAR_LEAVE'))).toBe('2026-10-11');
    expect(formatPeriod(P('2026-10-11', '2026-10-15', 'REGULAR_LEAVE'))).toBe(
      '2026-10-11 ~ 2026-10-15',
    );
  });
});
