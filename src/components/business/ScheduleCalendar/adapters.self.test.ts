// 「自己」那一列：用登入者 id 比對員工 id（員工編號可能是空的）
import { describe, it, expect } from 'vitest';
import { toEventInputs, toResourceInputs } from './adapters';
import type { ScheduleEvent } from '@/types/schedule';

describe('toResourceInputs 標記自己', () => {
  const resources = [
    { id: '7', title: '王小明 (北早)', employeeNo: null },
    { id: '9', title: '李大華 (北早)', employeeNo: 'E009' },
  ];

  it('員工維度：id 相同的那位是自己，並排在第一個；沒有員工編號也認得出來', () => {
    const list = toResourceInputs(resources, 'employee', '7');
    expect(list[0]?.extendedProps?.isSelf).toBe(true);
    expect(list[0]?.extendedProps?.mainTitle).toBe('王小明');
    expect(list[1]?.extendedProps?.isSelf).toBe(false);
  });

  it('客戶維度：id 剛好相同也不算自己', () => {
    const list = toResourceInputs(resources, 'customer', '7');
    expect(list.every((r) => r.extendedProps?.isSelf === false)).toBe(true);
  });
});

describe('toResourceInputs 主任排序', () => {
  const now = new Date('2030-04-08T12:00:00').getTime();
  const ev = (resourceId: string, start: string) =>
    ({ id: `e-${resourceId}-${start}`, taskId: '1', resourceId, start, end: start }) as never;
  // 後端給的順位：北早 0 → 北午 1 → 北一晚 2 → 北二晚 3 → 桃一早（互看）4
  const resources = [
    { id: '1', title: '甲 (北二晚)', isOwn: false, groupRank: 3 },
    { id: '2', title: '乙 (北早)', isOwn: true, groupRank: 0 },
    { id: '3', title: '丙 (北早)', isOwn: true, groupRank: 0 },
    { id: '4', title: '丁 (北一晚)', isOwn: false, groupRank: 2 },
    { id: '5', title: '戊 (北早)', isOwn: true, groupRank: 0 },
    { id: '6', title: '己 (桃一早)', isOwn: false, groupRank: 4 },
    { id: '7', title: '庚 (北午)', isOwn: false, groupRank: 1 },
  ];

  it('依群組順位排；同一群組內依最近任務離現在的時間由近到遠，沒有任務的排在該群組最後', () => {
    const events = [
      ev('2', '2030-04-10T09:00:00'), // 差 45 小時
      ev('3', '2030-04-08T10:00:00'), // 差 2 小時（過去也算）
      ev('3', '2030-04-20T10:00:00'),
      ev('1', '2030-04-08T12:30:00'), // 北二晚雖然最近，仍排在北一晚後面
      ev('4', '2030-04-09T12:00:00'),
      ev('6', '2030-04-08T12:05:00'),
    ];
    const names = toResourceInputs(resources, 'employee', undefined, events, now).map(
      (r) => r.extendedProps?.mainTitle,
    );
    expect(names).toEqual(['丙', '乙', '戊', '庚', '丁', '甲', '己']);
  });

  it('後端沒帶 groupRank（主任以外的角色）：維持原本順序', () => {
    const plain = resources.slice(0, 5).map(({ isOwn: _o, groupRank: _g, ...r }) => r);
    const names = toResourceInputs(
      plain,
      'employee',
      undefined,
      [ev('5', '2030-04-08T12:00:00')],
      now,
    ).map((r) => r.extendedProps?.mainTitle);
    expect(names).toEqual(['甲', '乙', '丙', '丁', '戊']);
  });
});

describe('toEventInputs 不能改的任務', () => {
  const base = {
    taskId: '1',
    resourceId: '1',
    title: 'A - B',
    start: '2030-04-08T09:00:00',
    end: '2030-04-08T10:00:00',
    groupName: 'A',
    branchName: 'B',
    alertStatus: 'CLEAN',
    isRecurring: false,
    isOvernight: false,
    extendedProps: { taskType: 'CONTRACT', shift: '早班', assignees: [], contents: [] },
  } as never as ScheduleEvent;

  it('editable: false 的任務不能拖曳；其他照日曆的設定', () => {
    const [locked, normal] = toEventInputs([
      { ...base, id: 'a', editable: false },
      { ...base, id: 'b', editable: true },
    ]);
    expect(locked?.editable).toBe(false);
    expect(normal?.editable).toBeUndefined();
  });
});
