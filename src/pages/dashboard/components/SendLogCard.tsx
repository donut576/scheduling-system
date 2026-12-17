/**
 * 「近期通知發送紀錄」卡片（主任／副理／管理員）：只追蹤信件，一封信一列。
 * 依「寄出日」分組（最新一天展開，其餘收合）；點一列直接展開信裡的每個任務。
 * 列內：收件人類別圖示 + 收件人 + 各異動類型的任務數（圖示＋數字）；右上是任務總數；寄送失敗用紅字寫原因。
 * 當天的信都在同一時間寄出時，時間放在日期標題列；有不同時間（例如副理、管理員看到多位主任的信）則放在展開的明細。
 * 站內通知、證照到期通知不算「發送紀錄」，這裡不顯示。主任看自己負責群組的信；副理／管理員看全部。
 */
import React, { useMemo, useState } from 'react';
import { Card, Empty, Space } from 'antd';
import {
  DownOutlined,
  ExclamationCircleOutlined,
  RightOutlined,
  SendOutlined,
  ShopOutlined,
  UpOutlined,
  UserOutlined,
} from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { useNotificationList } from '@/queries/useNotificationQueries';
import { useUserStore } from '@/stores/useUserStore';
import type { DashboardNotification, SendLogPayload, SendLogTask } from '../dashboardTypes';
import { CatPill, ContentTag, TimeText } from '../shared';
import { ACTION_META, timeText, type TaskAction } from '../sharedUtils';
import { isRealApi } from '@/utils/dataSource';
import '../dashboardCards.css';

/** 寄出時間 → Asia/Taipei 的 YYYY-MM-DD／HH:mm */
const sentDay = (iso: string) =>
  new Date(iso).toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' });
const sentHm = (iso: string) =>
  new Date(iso).toLocaleTimeString('en-GB', {
    timeZone: 'Asia/Taipei',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
const WD = ['日', '一', '二', '三', '四', '五', '六'];
const dayLabel = (day: string) => {
  const [y = 0, m = 1, d = 1] = day.split('-').map(Number);
  const wd = WD[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${m}/${d} 週${wd}`;
};

type Filter = 'ALL' | 'CUSTOMER' | 'EMPLOYEE';
const FILTERS: { value: Filter; label: string }[] = [
  { value: 'ALL', label: '全部' },
  { value: 'CUSTOMER', label: '客戶' },
  { value: 'EMPLOYEE', label: '員工' },
];

type LogKind = 'CUSTOMER' | 'EMPLOYEE';

const KIND_META: Record<LogKind, { label: string; icon: React.ReactNode }> = {
  CUSTOMER: { label: '客戶', icon: <ShopOutlined /> },
  EMPLOYEE: { label: '員工', icon: <UserOutlined /> },
};

const kindOf = (n: DashboardNotification): LogKind | null => {
  if (n.type === 'CUSTOMER_NOTIFY') return 'CUSTOMER';
  if (n.type === 'EMPLOYEE_DISPATCH') return 'EMPLOYEE';
  return null;
};

/** 收件對象文字：客戶＝集團/公司 - 分店；員工＝姓名 */
export const recipientText = (n: DashboardNotification): string => n.recipientName;

/** 依角色篩出看得到的紀錄（只含郵件紀錄；站內通知有 isRead 欄位，不算） */
export const filterSendLog = (
  list: DashboardNotification[],
  user?: { id: string; role: string } | null,
): DashboardNotification[] =>
  list
    .filter((n) => n.isRead === undefined && kindOf(n) !== null)
    .filter((n) => {
      // 真後端已經依主任負責的群組篩好（同群組的主任都看得到），前端不再篩
      if (isRealApi || user?.role !== 'LEADER') return true;
      return n.sentBy === user.id;
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

const ACTIONS: TaskAction[] = ['CREATED', 'UPDATED', 'CANCELED'];

const payloadOf = (n: DashboardNotification): SendLogPayload | null =>
  n.payload?.kind === 'SEND_LOG' ? n.payload : null;
const tasksOf = (n: DashboardNotification): SendLogTask[] => payloadOf(n)?.tasks ?? [];
const failReasonOf = (n: DashboardNotification) => payloadOf(n)?.failReason;

const SendLogRow: React.FC<{
  n: DashboardNotification;
  /** 當天的信寄出時間不一致時，在明細裡顯示這封信的時間 */
  showTime: boolean;
}> = ({ n, showTime }) => {
  const [open, setOpen] = useState(false);
  const kind = kindOf(n) as LogKind;
  const tasks = tasksOf(n);
  const failReason = failReasonOf(n);
  return (
    <div className="dash-mail" data-testid="send-log-row">
      <button
        type="button"
        className="dash-mail-head"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="dash-block dash-mail-kind">
          {KIND_META[kind].icon}
          <span className="dash-mail-kind-text">{KIND_META[kind].label}</span>
        </span>
        <span style={{ flex: 1, minWidth: 0 }}>
          <span className="dash-mail-title">
            {recipientText(n)}&nbsp;{' '}
            <span className="dash-mail-actions">
              {ACTIONS.map((a) => {
                const count = tasks.filter((t) => t.action === a).length;
                if (count === 0) return null;
                const { label, color, icon } = ACTION_META[a];
                return (
                  <span
                    key={a}
                    role="img"
                    title={`${label} ${count}`}
                    aria-label={`${label} ${count}`}
                  >
                    <CatPill icon={icon} color={color}>
                      {count}
                    </CatPill>
                  </span>
                );
              })}
            </span>
          </span>
          {failReason && (
            <span className="dash-mail-fail">
              <ExclamationCircleOutlined /> 寄送失敗：{failReason}
            </span>
          )}
        </span>
        <span className="dash-mail-count">
          {tasks.length} 項任務 {open ? <UpOutlined /> : <DownOutlined />}
        </span>
      </button>
      {open && (
        <div className="dash-mail-detail" data-testid="send-log-detail">
          {showTime && !failReason && (
            <div className="dash-mail-time">
              <TimeText>{sentHm(n.sentAt ?? n.createdAt)} 寄出</TimeText>
            </div>
          )}
          {tasks.map((t, i) => {
            const { label, color, icon } = ACTION_META[t.action];
            return (
              <div key={`${t.taskId ?? ''}-${i}`} className="dash-mail-task">
                <CatPill icon={icon} color={color}>
                  {label}
                </CatPill>
                <div className="dash-mail-task-body">
                  <span className="dash-mail-task-when">
                    {[dayLabel(t.taskDate), t.shift, timeText(t.taskTime, t.flexible)]
                      .filter(Boolean)
                      .join(' ')}
                  </span>
                  {/* 寄給客戶的信：收件人就是公司＋分店，不重複列，改列任務內容 */}
                  {kind === 'CUSTOMER' ? (
                    <span className="dash-mail-task-contents">
                      {(t.contents ?? []).map((c) => (
                        <ContentTag key={c}>{c}</ContentTag>
                      ))}
                    </span>
                  ) : (
                    <span>
                      {t.groupName} · {t.branchName}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

const SendLogCard: React.FC = () => {
  const user = useUserStore((s) => s.user);
  const navigate = useNavigate();
  const { data } = useNotificationList({ page: 1, pageSize: 100 });
  const [filter, setFilter] = useState<Filter>('ALL');
  // 手動展開／收合；沒操作過的日期：最新一天展開、其餘收合
  const [toggled, setToggled] = useState<Record<string, boolean>>({});

  const items = useMemo(
    () => filterSendLog((data?.list ?? []) as DashboardNotification[], user),
    [data, user],
  );

  // 先依日期分組，再套用類別篩選：時間的顯示位置看整天的信，切換分頁不會跳動
  const groups = useMemo(() => {
    const m = new Map<string, DashboardNotification[]>();
    items.forEach((n) => {
      const day = sentDay(n.createdAt);
      m.set(day, [...(m.get(day) ?? []), n]);
    });
    return Array.from(m.entries())
      .map(([day, all]) => {
        const times = new Set(all.filter((n) => !failReasonOf(n)).map((n) => sentHm(n.createdAt)));
        return {
          day,
          list: all.filter((n) => filter === 'ALL' || kindOf(n) === filter),
          mixedTime: times.size > 1,
          time: times.size === 1 ? [...times][0] : undefined,
        };
      })
      .filter((g) => g.list.length > 0);
  }, [items, filter]);

  // 摘要：今天（Asia/Taipei）寄出幾封、客戶／員工各幾封、失敗幾封
  const todayStr = sentDay(new Date().toISOString());
  const todayItems = items.filter((n) => sentDay(n.createdAt) === todayStr);
  const todaySent = todayItems.filter((n) => !failReasonOf(n));
  const todayFailed = todayItems.length - todaySent.length;
  const todayCustomer = todaySent.filter((n) => kindOf(n) === 'CUSTOMER').length;

  return (
    <Card
      data-testid="send-log-card"
      title={
        <Space size={8}>
          <SendOutlined />
          近期通知發送紀錄
        </Space>
      }
      extra={
        <a onClick={() => navigate('/notification')} data-testid="notify-settings-link">
          通知設定
        </a>
      }
    >
      {items.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="沒有發送紀錄" />
      ) : (
        <>
          <div className="dash-chip-track">
            {FILTERS.map((f) => (
              <button
                key={f.value}
                type="button"
                className="dash-chip"
                aria-pressed={filter === f.value}
                onClick={() => setFilter(f.value)}
              >
                {f.label}
              </button>
            ))}
          </div>
          <div className="dash-summary" style={{ marginBottom: 10 }} data-testid="send-log-summary">
            {todayItems.length > 0
              ? `今天已寄 ${todaySent.length} 封 · 客戶 ${todayCustomer} · 員工 ${todaySent.length - todayCustomer}`
              : '今天尚未寄出'}
            {todayFailed > 0 && (
              <span className="dash-mail-fail-text"> · 失敗 {todayFailed} 封</span>
            )}
          </div>
          <div className="dash-scroll" data-testid="send-log-list">
            {groups.map((g, i) => {
              const open = toggled[g.day] ?? i === 0;
              return (
                <div key={g.day} data-testid="send-log-group">
                  <button
                    type="button"
                    className="dash-group"
                    aria-expanded={open}
                    onClick={() => setToggled((t) => ({ ...t, [g.day]: !open }))}
                  >
                    {open ? <DownOutlined /> : <RightOutlined />}
                    {dayLabel(g.day)}
                    {g.time && <span className="dash-group-sub">{g.time} 寄出</span>}
                    <span className="dash-group-count">共 {g.list.length} 封</span>
                  </button>
                  {open &&
                    g.list.map((n) => <SendLogRow key={n.id} n={n} showTime={g.mixedTime} />)}
                </div>
              );
            })}
          </div>
        </>
      )}
    </Card>
  );
};

export default SendLogCard;
