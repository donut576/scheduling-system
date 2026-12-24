import { useEffect, useMemo, useState } from 'react';
import type { FC } from 'react';
import { useLocation } from 'react-router-dom';
import {
  Card,
  DatePicker,
  Empty,
  message,
  Popover,
  Select,
  Space,
  Tag,
  TimePicker,
  Typography,
} from 'antd';
import { ClockCircleOutlined, UnorderedListOutlined } from '@ant-design/icons';
import '../dashboard/dashboardCards.css';
import { hexToTint } from '../dashboard/sharedUtils';
import { formatMonthDayWeek } from '../dashboard/personalTasks';
import dayjs from 'dayjs';
import type { Dayjs } from 'dayjs';
import { useTranslation } from 'react-i18next';
import MapView from '@/components/business/MapView';
import MapPopupContent from './MapPopupContent';
import { useCustomerList } from '@/queries/useCustomerQueries';
import { useEmployeeList } from '@/queries/useEmployeeQueries';
import { useTaskList, useUpdateTask } from '@/queries/useTaskQueries';
import { filterCustomersByLocation, filterTasksByTime } from '@/utils/mapFilter';
import { getGroupColor, AREA_COLOR_MAP } from '@/utils/groupColor';
import { ROUTE_OPTIONS, ROUTE_BADGE_LABEL } from '@/constants/taskStatus';
import type { Customer } from '@/types/customer';
import type { Task } from '@/types/task';
import { getToday } from '@/utils/date';
import { useUserStore } from '@/stores/useUserStore';
import { usePermissionStore } from '@/stores/usePermissionStore';

const { Text } = Typography;
const { RangePicker } = DatePicker;
const ECOLAB_BLUE = '#0067a0';
const DATE_FORMAT = 'YYYY-MM-DD';
const TIME_FORMAT = 'HH:mm';

interface MapNavigationState {
  groupId?: string;
  branchId?: string;
}

/**
 * 地圖檢視頁面
 *
 * 以「日期」與「時段」篩選任務，地圖上只顯示這段時間內有任務的客戶分店，
 * 點開標記可看到該分店在這段時間的任務（日期、時間、施作同仁），方便排車次。
 *
 * 從任務列表、排班總覽、任務建立頁帶入 groupId/branchId 時，仍會限定在該分店，
 * 以標籤顯示，可按 × 取消。
 *
 * Validates: Requirements 15.3, 15.4
 */
const MapPage: FC = () => {
  const { t } = useTranslation();
  const location = useLocation();
  const navState = (location.state as MapNavigationState | null) ?? null;

  const today = getToday();
  const [dateRange, setDateRange] = useState<[Dayjs, Dayjs]>([dayjs(today), dayjs(today)]);
  const [timeRange, setTimeRange] = useState<[Dayjs | null, Dayjs | null] | null>(null);
  const [groupId, setGroupId] = useState<string | undefined>(navState?.groupId);
  const [branchId, setBranchId] = useState<string | undefined>(navState?.branchId);

  const startDate = dateRange[0].format(DATE_FORMAT);
  const endDate = dateRange[1].format(DATE_FORMAT);
  const startTime = timeRange?.[0]?.format(TIME_FORMAT);
  const endTime = timeRange?.[1]?.format(TIME_FORMAT);

  const { data: customerData } = useCustomerList({ page: 1, pageSize: 1000 });
  const user = useUserStore((state) => state.user);
  // 現場專員與約聘員工（登入角色皆為 STAFF）僅能看到自己被指派的任務
  const isStaff = user?.role === 'STAFF';
  // 主任只看自己轄區的任務：車次由任務所屬轄區的主任安排，互看轄區的任務不顯示
  const isLeader = user?.role === 'LEADER';
  const { data: taskData } = useTaskList({
    page: 1,
    pageSize: 1000,
    startDate,
    endDate,
    ...(isLeader ? { ownRegionsOnly: true } : {}),
  });
  const { data: employeeData } = useEmployeeList({ page: 1, pageSize: 1000 });

  const customers = useMemo(() => customerData?.list ?? [], [customerData]);
  const employees = useMemo(() => employeeData?.list ?? [], [employeeData]);

  // 符合日期、時段（以及現場人員只看自己）的任務，依日期、開始時間排序
  const visibleTasks = useMemo(() => {
    const list = filterTasksByTime(taskData?.list ?? [], {
      startDate,
      endDate,
      startTime,
      endTime,
    });
    return list
      .filter((task) => !isStaff || task.assignees.some((a) => a.employeeId === user?.id))
      .sort((a, b) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`));
  }, [taskData, startDate, endDate, startTime, endTime, isStaff, user?.id]);

  const tasksByBranchId = useMemo(() => {
    const map = new Map<string, Task[]>();
    for (const task of visibleTasks) {
      map.set(task.branchId, [...(map.get(task.branchId) ?? []), task]);
    }
    return map;
  }, [visibleTasks]);

  // 從導覽帶入之 state 初始化篩選條件（例如自排班總覽/任務列表/任務建立頁點擊地圖按鈕）
  useEffect(() => {
    if (navState?.groupId) setGroupId(navState.groupId);
    if (navState?.branchId) setBranchId(navState.branchId);
    // 僅於導覽 state 變化時重新套用，避免使用者取消限定後又被覆蓋
  }, [navState?.groupId, navState?.branchId]);

  // 有符合任務的客戶才顯示標記（再套用導覽帶入的集團／分店限定）
  const filteredCustomers: Customer[] = useMemo(
    () =>
      filterCustomersByLocation(
        customers.filter((c) => tasksByBranchId.has(c.branchId)),
        { groupId, branchId },
      ),
    [customers, tasksByBranchId, groupId, branchId],
  );
  // 有任務但沒有座標的地點：地圖上畫不出來，列在摘要旁提醒
  const customersWithoutCoords = useMemo(
    () =>
      filteredCustomers.filter(
        (c) => typeof c.latitude !== 'number' || typeof c.longitude !== 'number',
      ),
    [filteredCustomers],
  );

  const markerColorByCustomerId = useMemo(() => {
    const employeeColorById = new Map(
      employees.map((employee) => [
        employee.id,
        (employee.area && AREA_COLOR_MAP[employee.area]) ||
          employee.groupColor ||
          getGroupColor(employee.groupId),
      ]),
    );
    return Object.fromEntries(
      filteredCustomers.map((customer) => {
        const task = (tasksByBranchId.get(customer.branchId) ?? []).find(
          (x) => x.assignees.length > 0,
        );
        const assigneeId = task?.assignees[0]?.employeeId;
        const color =
          (customer.regions?.[0] && AREA_COLOR_MAP[customer.regions[0]]) ||
          (assigneeId && employeeColorById.get(assigneeId)) ||
          getGroupColor(customer.groupId) ||
          ECOLAB_BLUE;
        return [customer.id, color];
      }),
    );
  }, [employees, filteredCustomers, tasksByBranchId]);

  // 地圖標記右上角角標：同一分店這段時間的任務路次一致才顯示該路次編號；
  // 沒有任何任務指定路次顯示「?」；同分店出現不同路次（代表排車次還沒排好）顯示「!」
  const markerBadgeByCustomerId = useMemo(() => {
    return Object.fromEntries(
      filteredCustomers.map((customer) => {
        const routes = new Set(
          (tasksByBranchId.get(customer.branchId) ?? [])
            .map((task) => task.route)
            .filter((route): route is string => Boolean(route)),
        );
        const badge =
          routes.size === 0
            ? '?'
            : routes.size === 1
              ? (ROUTE_BADGE_LABEL[[...routes][0] ?? ''] ?? '?')
              : '!';
        return [customer.id, badge];
      }),
    );
  }, [filteredCustomers, tasksByBranchId]);

  // 只給有「任務管理（編輯）」權限的角色（ADMIN／MANAGER／LEADER）快速改路次，其他角色唯讀
  const hasPermission = usePermissionStore((state) => state.hasPermission);
  const canEditRoute = hasPermission('task:edit');
  const updateTask = useUpdateTask();
  const routeLabelByValue: Record<string, string> = {
    第一路: t('task.routes.route1'),
    第二路: t('task.routes.route2'),
    第三路: t('task.routes.route3'),
    第四路: t('task.routes.route4'),
    第五路: t('task.routes.route5'),
    第六路: t('task.routes.route6'),
    第七路: t('task.routes.route7'),
    第八路: t('task.routes.route8'),
  };
  const routeSelectOptions = useMemo(
    () => [
      { label: t('map.routeUnset'), value: '' },
      ...ROUTE_OPTIONS.map((opt) => ({
        label: routeLabelByValue[String(opt.value)] ?? opt.label,
        value: opt.value,
      })),
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [t],
  );
  const handleRouteChange = (taskId: string, route: string) => {
    updateTask.mutate(
      { id: taskId, data: { route } },
      { onError: () => message.error(t('map.routeUpdateFailed')) },
    );
  };

  // 任務列表面板：只列出目前地圖上有顯示標記的那些分店（套用了集團／分店限定的話也會跟著限定）
  const filteredBranchIds = useMemo(
    () => new Set(filteredCustomers.map((c) => c.branchId)),
    [filteredCustomers],
  );
  const listTasks = useMemo(
    () => visibleTasks.filter((task) => filteredBranchIds.has(task.branchId)),
    [visibleTasks, filteredBranchIds],
  );
  const customerByBranchId = useMemo(
    () => new Map(customers.map((c) => [c.branchId, c])),
    [customers],
  );
  // 任務列表依日期分組（listTasks 已依日期、開始時間排序），同一天用一個日期標題分隔
  const listTasksByDate = useMemo(() => {
    const out: { date: string; items: Task[] }[] = [];
    listTasks.forEach((task) => {
      const last = out[out.length - 1];
      if (last && last.date === task.date) last.items.push(task);
      else out.push({ date: task.date, items: [task] });
    });
    return out;
  }, [listTasks]);

  // 若帶有 branchId，定位至該分店；否則使用預設中心（台灣全視角）
  const center = useMemo(() => {
    if (branchId) {
      const target = filteredCustomers.find((c) => c.branchId === branchId);
      if (target && typeof target.latitude === 'number' && typeof target.longitude === 'number') {
        return { lat: target.latitude, lng: target.longitude };
      }
    }
    return undefined;
  }, [branchId, filteredCustomers]);

  const zoom = branchId ? 14 : 8;

  const limitedCustomer = branchId ? customers.find((c) => c.branchId === branchId) : undefined;
  const limitLabel = limitedCustomer
    ? `${limitedCustomer.groupName} ${limitedCustomer.branchName}`
    : groupId
      ? (customers.find((c) => c.groupId === groupId)?.groupName ?? groupId)
      : undefined;

  const taskCount = filteredCustomers.reduce(
    (sum, c) => sum + (tasksByBranchId.get(c.branchId)?.length ?? 0),
    0,
  );

  return (
    <div
      className="map-page"
      data-testid="map-page"
      style={{ height: 'calc((100vh - 64px) * 0.8)', display: 'flex', flexDirection: 'column' }}
    >
      <Space wrap style={{ marginBottom: 8 }} data-testid="map-filter-panel">
        <Text strong>{t('map.filter')}：</Text>
        <Text>{t('map.dateRange')}</Text>
        <RangePicker
          aria-label={t('map.dateRange')}
          value={dateRange}
          allowClear={false}
          format={DATE_FORMAT}
          onChange={(value) => {
            if (value?.[0] && value?.[1]) setDateRange([value[0], value[1]]);
          }}
        />
        <Text>{t('map.timeRange')}</Text>
        <TimePicker.RangePicker
          aria-label={t('map.timeRange')}
          value={timeRange}
          format={TIME_FORMAT}
          minuteStep={5}
          allowEmpty={[true, true]}
          onChange={(value) => setTimeRange(value)}
        />
        {limitLabel && (
          <Tag
            closable
            data-testid="map-location-limit"
            onClose={() => {
              setGroupId(undefined);
              setBranchId(undefined);
            }}
          >
            {limitLabel}
          </Tag>
        )}
      </Space>
      <div style={{ marginBottom: 8 }} data-testid="map-summary">
        <Text type="secondary">
          {taskCount > 0
            ? t('map.summary', { tasks: taskCount, places: filteredCustomers.length })
            : t('map.empty')}
        </Text>
        {taskCount > 0 && customersWithoutCoords.length > 0 && (
          <Popover
            title="以下地點沒有座標，地圖上不會顯示"
            content={
              <div style={{ maxHeight: 240, overflow: 'auto', minWidth: 220 }}>
                {customersWithoutCoords.map((c) => (
                  <div key={c.id} style={{ padding: '2px 0' }}>
                    {c.groupName}
                    {c.branchName ? ` · ${c.branchName}` : ''}
                  </div>
                ))}
                <div style={{ marginTop: 8, color: '#8c8c8c', fontSize: 12 }}>
                  請到「客戶資料」修正地址或手動輸入座標
                </div>
              </div>
            }
          >
            <Tag
              color="orange"
              style={{ marginLeft: 8, cursor: 'pointer' }}
              data-testid="map-no-coords"
            >
              {`${customersWithoutCoords.length} 個地點沒有座標`}
            </Tag>
          </Popover>
        )}
      </div>

      <div
        style={{
          flex: 1,
          minHeight: 0,
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 1.3fr) minmax(260px, 1fr)',
          gridTemplateRows: 'minmax(0, 1fr)',
          gap: 12,
        }}
      >
        <MapView
          customers={filteredCustomers}
          center={center}
          zoom={zoom}
          markerColorByCustomerId={markerColorByCustomerId}
          markerBadgeByCustomerId={markerBadgeByCustomerId}
          renderPopup={(customer) => (
            <MapPopupContent
              customer={customer}
              tasks={tasksByBranchId.get(customer.branchId) ?? []}
              accent={markerColorByCustomerId[customer.id] ?? ECOLAB_BLUE}
              canEdit={!isStaff}
              onEditTask={() => message.info('編輯功能即將開放')}
            />
          )}
        />

        <Card
          data-testid="map-task-list"
          title={
            <Space size={8}>
              <UnorderedListOutlined />
              {t('map.taskListTitle')}
            </Space>
          }
          style={{ height: '100%', display: 'flex', flexDirection: 'column' }}
          styles={{ body: { flex: 1, overflow: 'auto', padding: '4px 20px' } }}
        >
          {listTasks.length === 0 ? (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('map.empty')} />
          ) : (
            listTasksByDate.map((group) => (
              <div key={group.date}>
                <div className="dash-date">
                  {formatMonthDayWeek(group.date)}
                  {group.date === today && <span className="dash-today-tag">今天</span>}
                </div>
                {group.items.map((task) => {
                  const customer = customerByBranchId.get(task.branchId);
                  const flexible = task.timeMode === 'FLEXIBLE';
                  const routeColor =
                    (customer && markerColorByCustomerId[customer.id]) || ECOLAB_BLUE;
                  return (
                    <div
                      key={task.id}
                      className="dash-item"
                      data-testid={`map-task-row-${task.id}`}
                    >
                      <div
                        className={flexible ? 'dash-block dash-block-flex' : 'dash-block'}
                        style={{ background: hexToTint(routeColor, 0.18), color: '#1F2933' }}
                        data-testid={`map-task-row-time-${task.id}`}
                      >
                        {flexible ? (
                          <>
                            <ClockCircleOutlined style={{ fontSize: 17 }} />
                            <span className="dash-block-s">彈性</span>
                          </>
                        ) : (
                          <span className="dash-block-n">
                            {(task.startTime ?? '').replace(':', '') || '—'}
                          </span>
                        )}
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div
                          className="dash-d1"
                          style={{
                            flexWrap: 'nowrap',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {customer
                            ? `${customer.groupName} · ${customer.branchName}`
                            : task.branchId}
                        </div>
                        <div className="dash-d2">
                          {task.isOvernight && <span>跨夜</span>}
                          {task.assignees.length > 0 && (
                            <span>{task.assignees.map((a) => a.employeeName).join('、')}</span>
                          )}
                        </div>
                      </div>
                      {canEditRoute ? (
                        <Select
                          size="small"
                          style={{ width: 100, flex: 'none' }}
                          value={task.route || ''}
                          options={routeSelectOptions}
                          aria-label={t('map.routeColumn')}
                          onChange={(value) => handleRouteChange(task.id, value)}
                        />
                      ) : (
                        <Text
                          type="secondary"
                          style={{ width: 100, flex: 'none', fontSize: 12, textAlign: 'right' }}
                        >
                          {task.route
                            ? (routeLabelByValue[task.route] ?? task.route)
                            : t('map.routeUnset')}
                        </Text>
                      )}
                    </div>
                  );
                })}
              </div>
            ))
          )}
        </Card>
      </div>
    </div>
  );
};

export default MapPage;
