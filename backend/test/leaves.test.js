import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeLeavePeriods, periodsFromDates, LEAVE_OVERLAP_MESSAGE } from '../src/services/leaves.js';

const P = (start, end, leaveType) => ({ start, end, leaveType });

test('不同假別各存一段', () => {
  const out = normalizeLeavePeriods([
    P('2026-12-24', '2026-12-25', 'ANNUAL_LEAVE'),
    P('2026-10-11', '2026-10-15', 'REGULAR_LEAVE'),
  ]);
  assert.deepEqual(out, [P('2026-10-11', '2026-10-15', 'REGULAR_LEAVE'), P('2026-12-24', '2026-12-25', 'ANNUAL_LEAVE')]);
});

test('相鄰且同假別合併', () => {
  const out = normalizeLeavePeriods([P('2026-10-11', '2026-10-13', 'REGULAR_LEAVE'), P('2026-10-14', '2026-10-15', 'REGULAR_LEAVE')]);
  assert.deepEqual(out, [P('2026-10-11', '2026-10-15', 'REGULAR_LEAVE')]);
});

test('相鄰但不同假別不合併', () => {
  const out = normalizeLeavePeriods([P('2026-10-11', '2026-10-13', 'REGULAR_LEAVE'), P('2026-10-14', '2026-10-15', 'ANNUAL_LEAVE')]);
  assert.equal(out.length, 2);
});

test('日期重疊會被擋下並提示', () => {
  assert.throws(
    () => normalizeLeavePeriods([P('2026-10-11', '2026-10-15', 'REGULAR_LEAVE'), P('2026-10-15', '2026-10-16', 'ANNUAL_LEAVE')]),
    (e) => e.status === 422 && e.message.includes(LEAVE_OVERLAP_MESSAGE),
  );
});

test('同一天重複也算重疊（即使假別相同）', () => {
  assert.throws(() => normalizeLeavePeriods([P('2026-10-11', '2026-10-11', 'REGULAR_LEAVE'), P('2026-10-11', '2026-10-11', 'REGULAR_LEAVE')]));
});

test('格式錯誤：迄日早於起日、日期不存在、假別不認識', () => {
  assert.throws(() => normalizeLeavePeriods([P('2026-10-15', '2026-10-11', 'REGULAR_LEAVE')]));
  assert.throws(() => normalizeLeavePeriods([P('2026-02-30', '2026-03-01', 'REGULAR_LEAVE')]));
  assert.throws(() => normalizeLeavePeriods([P('2026-10-11', '2026-10-12', 'SICK')]));
  assert.throws(() => normalizeLeavePeriods('x'));
});

test('沒帶假別預設例假；沒帶 leaves 回傳 undefined；空清單代表清空', () => {
  assert.equal(normalizeLeavePeriods([{ start: '2026-10-11', end: '2026-10-11' }])[0].leaveType, 'REGULAR_LEAVE');
  assert.equal(normalizeLeavePeriods(undefined), undefined);
  assert.deepEqual(normalizeLeavePeriods([]), []);
});

test('舊格式：連續日期合成一段，全部同一個假別', () => {
  assert.deepEqual(periodsFromDates(['2026-07-02', '2026-07-01', '2026-07-05'], 'ANNUAL_LEAVE'), [
    P('2026-07-01', '2026-07-02', 'ANNUAL_LEAVE'), P('2026-07-05', '2026-07-05', 'ANNUAL_LEAVE'),
  ]);
});
