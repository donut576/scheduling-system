import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import SendLogCard, { filterSendLog, recipientText } from './SendLogCard';
import SystemNotificationCard from './SystemNotificationCard';
import TaskChangeCard from './TaskChangeCard';
import { useNotificationList } from '@/queries/useNotificationQueries';
import { useUserStore } from '@/stores/useUserStore';
import type { DashboardNotification } from '../dashboardTypes';

Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })),
});

vi.mock('react-router-dom', () => ({ useNavigate: () => vi.fn() }));
vi.mock('@/queries/useNotificationQueries', () => ({
  useNotificationList: vi.fn(),
  useMarkNotificationRead: () => ({ mutate: vi.fn() }),
  useMarkAllNotificationsRead: () => ({ mutate: vi.fn() }),
}));

const NOW = new Date().toISOString();
const base = {
  recipientType: 'EMPLOYEE' as const,
  status: 'NOTIFIED' as const,
  createdAt: NOW,
};

const setList = (list: DashboardNotification[]) =>
  vi.mocked(useNotificationList).mockReturnValue({
    data: { list, total: list.length, page: 1, pageSize: 50 },
  } as never);

const setUser = (role: 'STAFF' | 'LEADER' | 'MANAGER', id = 'u1') =>
  useUserStore.setState({
    user: { id, name: 'T', employeeNo: 'E1', role, permissions: [] },
  } as never);

beforeEach(() => vi.clearAllMocks());

describe('filterSendLog / recipientText', () => {
  const list: DashboardNotification[] = [
    {
      ...base,
      id: '1',
      type: 'CUSTOMER_NOTIFY',
      recipientId: 'c1',
      recipientName: '樂雅樂 - 觀音',
      subject: 's',
      content: 'c',
      sentBy: 'u1',
    },
    {
      ...base,
      id: '2',
      type: 'CUSTOMER_NOTIFY',
      recipientId: 'c2',
      recipientName: 'X - Y',
      subject: 's',
      content: 'c',
      sentBy: 'u9',
    },
    {
      ...base,
      id: '3',
      type: 'LICENSE_EXPIRY',
      recipientId: 'u1',
      recipientName: '王主任',
      subject: 's',
      content: 'c',
      recipientArea: '北早',
    },
    {
      ...base,
      id: '4',
      type: 'LICENSE_EXPIRY',
      recipientId: 'u1',
      recipientName: '站內',
      subject: 's',
      content: 'c',
      isRead: false,
    },
  ];
  it('主任只看自己寄的信；證照通知與站內通知都不算發送紀錄', () => {
    expect(filterSendLog(list, { id: 'u1', role: 'LEADER' }).map((n) => n.id)).toEqual(['1']);
  });
  it('副理看全部任務郵件，但不含證照信', () => {
    expect(
      filterSendLog(list, { id: 'm1', role: 'MANAGER' })
        .map((n) => n.id)
        .sort(),
    ).toEqual(['1', '2']);
  });
  it('收件對象＝名稱', () => {
    expect(recipientText(list[0]!)).toBe('樂雅樂 - 觀音');
  });
});

describe('SystemNotificationCard', () => {
  it('只顯示證照即將到期（審核結果不顯示）；紅圈未讀數、藍點、摘要列、剩 N 天', () => {
    setUser('LEADER');
    const lic = (id: string, isRead: boolean, daysLeft: number, expiryDate: string) =>
      ({
        ...base,
        id,
        type: 'LICENSE_EXPIRY',
        recipientId: 'u1',
        recipientName: 'x',
        subject: 's',
        content: 'c',
        isRead,
        payload: {
          kind: 'LICENSE_EXPIRY',
          employeeName: '李四',
          license: '乙級',
          expiryDate,
          daysLeft,
        },
      }) as DashboardNotification;
    setList([
      lic('b', false, 18, '2026-12-01'),
      lic('c', true, 6, '2026-11-26'),
      {
        ...base,
        id: 'a',
        type: 'APPROVAL_RESULT',
        recipientId: 'u1',
        recipientName: 'x',
        subject: '審核',
        content: 'c',
        isRead: false,
        payload: {
          kind: 'APPROVAL_RESULT',
          result: 'APPROVED',
          applyContent: '修改時間',
          target: '樂雅樂 - 觀音',
          taskText: '11/14 1430',
          reviewer: '林副理',
        },
      } as DashboardNotification,
    ]);
    render(<SystemNotificationCard />);
    expect(screen.getAllByTestId('system-notification-row')).toHaveLength(2);
    expect(screen.getByTestId('unread-count')).toHaveTextContent('1');
    expect(screen.getAllByTestId('unread-dot')).toHaveLength(1);
    expect(screen.getByTestId('system-notification-summary')).toHaveTextContent(
      '證照即將到期 2 位',
    );
    expect(screen.getByTestId('system-notification-summary')).toHaveTextContent('7 天內 1 位');
    expect(screen.getByText('剩 18 天')).toBeInTheDocument();
    expect(screen.queryByText('證照即將到期')).not.toBeInTheDocument();
    expect(screen.queryByText('審核通過')).not.toBeInTheDocument();
  });
});

describe('TaskChangeCard', () => {
  const mk = (type: string, extra: object = {}) =>
    ({
      ...base,
      id: 't',
      type,
      recipientId: 'u1',
      recipientName: 'x',
      subject: 's',
      content: 'c',
      isRead: false,
      payload: {
        kind: 'TASK_CHANGE',
        groupName: '鼎泰豐',
        branchName: '101店',
        taskType: 'CONTRACT',
        date: '2026-11-14',
        time: '1500',
        contents: ['P'],
        ...extra,
      },
    }) as DashboardNotification;

  it('列表：日期塊、集團分店、列表不顯示任務內容、時間(HHmm)在公司名前、類別、藍點；列表不寫已更動欄位', () => {
    setUser('STAFF');
    setList([mk('TASK_UPDATED', { changedFields: ['time'], previous: { time: '1000' } })]);
    render(<TaskChangeCard />);
    const row = screen.getByTestId('task-change-row');
    expect(within(row).getByTestId('date-block')).toHaveTextContent('11月14週六');
    expect(within(row).getByText('鼎泰豐 · 101店')).toBeInTheDocument();
    expect(within(row).queryByText('P')).not.toBeInTheDocument(); // 列表不顯示任務內容
    expect(within(row).getByText('修改')).toBeInTheDocument();
    expect(within(row).getByText('1500')).toBeInTheDocument();
    expect(within(row).queryByText(/已更動/)).not.toBeInTheDocument();
    expect(within(row).getByTestId('unread-dot')).toBeInTheDocument();
  });

  it('取消任務：標「取消」，不加刪除線', () => {
    setUser('STAFF');
    setList([mk('TASK_CANCELED')]);
    render(<TaskChangeCard />);
    const row = screen.getByTestId('task-change-row');
    expect(within(row).getByText('取消')).toBeInTheDocument();
    expect(within(row).getByText('鼎泰豐 · 101店').style.textDecoration).toBe('');
  });

  it('修改任務詳細：只在被改欄位標「已修改」並顯示原本內容', async () => {
    setUser('STAFF');
    setList([mk('TASK_UPDATED', { changedFields: ['time'], previous: { time: '1000' } })]);
    render(<TaskChangeCard />);
    await userEvent.click(screen.getByTestId('task-change-row'));
    expect(await screen.findAllByText('已修改')).toHaveLength(1);
    expect(screen.getByTestId('old-value')).toHaveTextContent('原：1000');
  });
});

describe('SendLogCard 一封信一列', () => {
  // 固定日期（台灣時間），避免跨日造成測試結果不穩
  const mail = (
    id: string,
    type: 'CUSTOMER_NOTIFY' | 'EMPLOYEE_DISPATCH',
    recipientName: string,
    createdAt: string,
    actions: ('CREATED' | 'UPDATED' | 'CANCELED')[],
    failReason?: string,
  ): DashboardNotification => ({
    ...base,
    id,
    type,
    recipientId: id,
    recipientName,
    subject: 's',
    content: '郵件內文',
    createdAt,
    payload: {
      kind: 'SEND_LOG',
      failReason,
      tasks: actions.map((action, i) => ({
        taskId: `${id}-${i}`,
        action,
        taskDate: '2026-12-22',
        taskTime: i === 0 ? '1400' : undefined,
        flexible: i > 0,
        shift: i === 0 ? '早班' : undefined, // 舊信沒有班別
        contents: ['P', 'TERMITE'],
        groupName: '星耀科技',
        branchName: `分店${i + 1}`,
      })),
    },
  });
  const rowOf = (name: string) =>
    screen.getAllByTestId('send-log-row').find((r) => within(r).queryByText(name))!;

  beforeEach(() => setUser('MANAGER', 'm1'));

  it('多個任務的信只有一列：顯示任務總數與各異動類型的數量；點開才列出任務', async () => {
    setList([
      mail('1', 'CUSTOMER_NOTIFY', '星耀科技 - 內湖', '2026-12-17T17:00:00+08:00', [
        'CREATED',
        'CREATED',
        'UPDATED',
      ]),
      mail('2', 'EMPLOYEE_DISPATCH', '王小明', '2026-12-17T17:00:00+08:00', ['CANCELED']),
    ]);
    render(<SendLogCard />);
    expect(screen.getAllByTestId('send-log-row')).toHaveLength(2);
    const row = rowOf('星耀科技 - 內湖');
    expect(within(row).getByText('客戶')).toBeInTheDocument();
    expect(within(row).getByLabelText('3 項任務')).toBeInTheDocument(); // 不顯示文字，只給讀屏
    expect(within(row).getByLabelText('新增 2')).toBeInTheDocument();
    expect(within(row).getByLabelText('修改 1')).toBeInTheDocument();
    expect(within(row).queryByLabelText(/取消/)).not.toBeInTheDocument();
    expect(within(row).queryByTestId('send-log-detail')).not.toBeInTheDocument();

    await userEvent.click(within(row).getByRole('button'));
    const detail = within(row).getByTestId('send-log-detail');
    expect(within(detail).getByText('12/22 週二 早班 1400')).toBeInTheDocument();
    expect(within(detail).getAllByText('12/22 週二 彈性')).toHaveLength(2);
    expect(within(detail).getAllByText('白蟻')).toHaveLength(3); // 客戶的信列任務內容，不重複分店名
    expect(within(detail).queryByText(/分店1/)).not.toBeInTheDocument();
    expect(screen.queryByText('郵件內文')).not.toBeInTheDocument();

    const emp = rowOf('王小明');
    await userEvent.click(within(emp).getByRole('button'));
    expect(within(emp).getByText('星耀科技 · 分店1')).toBeInTheDocument(); // 員工的信列公司＋分店
  });

  it('同一時間寄出：時間在日期標題；不同時間：改在明細顯示，切換分頁也一樣', async () => {
    setList([
      mail('1', 'CUSTOMER_NOTIFY', '甲', '2026-12-17T17:00:00+08:00', ['CREATED']),
      mail('2', 'EMPLOYEE_DISPATCH', '乙', '2026-12-17T18:30:00+08:00', ['CREATED']),
      mail('3', 'EMPLOYEE_DISPATCH', '丙', '2026-12-16T17:00:00+08:00', ['CREATED']),
    ]);
    render(<SendLogCard />);
    const [latest, older] = screen.getAllByTestId('send-log-group');
    expect(within(latest!).queryByText(/寄出/)).not.toBeInTheDocument();
    expect(within(older!).getByText(/17:00 寄出/)).toBeInTheDocument();
    expect(within(older!).getAllByTestId('send-log-row')).toHaveLength(1); // 日期只是分隔，不收合

    await userEvent.click(screen.getByRole('button', { name: '員工' }));
    expect(screen.getAllByTestId('send-log-row')).toHaveLength(2); // 乙、丙
    await userEvent.click(within(rowOf('乙')).getByRole('button'));
    expect(within(rowOf('乙')).getByText('18:30 寄出')).toBeInTheDocument();
  });

  it('寄送失敗：列出原因，摘要分開計算失敗封數', () => {
    setList([
      mail('1', 'CUSTOMER_NOTIFY', '甲', NOW, ['CREATED']),
      mail('2', 'CUSTOMER_NOTIFY', '乙', NOW, ['CREATED'], '收件人沒有 email'),
    ]);
    render(<SendLogCard />);
    expect(screen.getByTestId('send-log-summary')).toHaveTextContent(
      '今天已寄 1 封 · 客戶 1 · 員工 0 · 失敗 1 封',
    );
    expect(within(rowOf('乙')).getByText(/寄送失敗：收件人沒有 email/)).toBeInTheDocument();
    expect(within(rowOf('甲')).queryByText(/寄送失敗/)).not.toBeInTheDocument();
  });
});
