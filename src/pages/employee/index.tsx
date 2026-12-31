import { useCallback, useState, useMemo, useEffect, useRef } from 'react';
import type { FC } from 'react';
import {
  Alert,
  Avatar,
  Button,
  Card,
  Col,
  Form,
  Input,
  Radio,
  Row,
  Select,
  Space,
  Tag,
  message,
  DatePicker,
  Modal,
  Divider,
} from 'antd';
import {
  PlusOutlined,
  CloseOutlined,
  DeleteOutlined,
  KeyOutlined,
  WarningOutlined,
} from '@ant-design/icons';
import { useTranslation } from 'react-i18next';
import type { Dayjs } from 'dayjs';
import BaseTable, { type ColumnDef, type QueryResult } from '@/components/base/BaseTable';
import BaseSearchForm, { type SearchFieldConfig } from '@/components/base/BaseSearchForm';
import BaseModal from '@/components/base/BaseModal';
import {
  useEmployeeList,
  useCreateEmployee,
  useUpdateEmployee,
  useDeleteEmployee,
} from '@/queries/useEmployeeQueries';
import { usePermissionStore } from '@/stores/usePermissionStore';
import { useUserStore } from '@/stores/useUserStore';
import { LICENSE_TYPE_MAP } from '@/constants/licenseTypes';
import { MULTI_GROUP_POSITIONS, NO_GROUP_POSITIONS, POSITION_MAP } from '@/constants/positions';
import { PERMISSIONS } from '@/constants/permissions';
import { hasLicenseConflict, hasOnlyPestControlLicense } from '@/utils/licenseValidation';
import { getGroupColor } from '@/utils/groupColor';
import { formatPhone } from '@/utils/format';
import { normalizeRegion, getAreaShortLabel } from '@/utils/regionMapping';
import { isRealApi } from '@/utils/dataSource';
import { employeeApi } from '@/api/employee';
import type { EmployeeFormData, EmployeeListParams } from '@/api/employee';
import {
  LEAVE_TYPE_MAP,
  type Employee,
  type LeaveType,
  type LicenseDetail,
  type PositionType,
} from '@/types/employee';
import LicenseChip from '@/components/business/LicenseChip';
import LicensePeriodEditor from '@/components/business/LicensePeriodEditor';
import { buildLicenseDetails } from '@/utils/licenseExpiry';
import type { LicenseType } from '@/types/alert';
import type { PaginatedResponse } from '@/types/common';
import { useRegionAreas } from '@/queries/useRegionQueries';
import { toRegionOptions } from '@/utils/regionOptions';
import {
  addPeriod,
  expandPeriods,
  formatPeriod,
  getLeavePeriods,
  type LeavePeriod,
} from '@/utils/leavePeriods';
/**
 * 員工資料管理頁面
 * 整合 BaseTable，提供員工資料 CRUD、群組色彩編碼、指定休假設定與證照衝突驗證
 *
 * Validates: Requirements 11.1, 11.2, 11.3, 11.4, 11.5, 11.6
 */

const DEFAULT_PARAMS = { page: 1, pageSize: 18 };

const getPositionLabel = (pos: string | undefined, t: (k: string) => string): string => {
  if (!pos) return '-';
  const map: Record<string, string> = {
    STAFF: t('employee.positions.staff'),
    LEADER: t('employee.positions.leader'),
    MANAGER: t('employee.positions.manager'),
    ADMIN_STAFF: t('employee.positions.adminStaff'),
    CONTRACT_STAFF: t('employee.positions.contractStaff'),
    SYSADMIN: t('employee.positions.sysadmin'),
    OTHER_STAFF: t('employee.positions.otherStaff'),
  };
  return map[pos] ?? POSITION_MAP[pos as keyof typeof POSITION_MAP] ?? pos;
};

const getLicenseLabel = (lic: LicenseType | string, t: (k: string) => string): string => {
  const map: Record<string, string> = {
    NONE: t('customer.licenseNone'),
    PROFESSIONAL: t('employee.licensesMap.professional'),
    PEST_CONTROL: t('employee.licensesMap.pestControl'),
    FIRE_ANT: t('employee.licensesMap.fireAnt'),
    SAFETY_6HR: t('employee.licensesMap.safety6hr'),
    SAFETY_MANAGER_A: t('employee.licensesMap.safetyManagerA'),
    SAFETY_MANAGER_B: t('employee.licensesMap.safetyManagerB'),
    SAFETY_MANAGER_C: t('employee.licensesMap.safetyManagerC'),
  };
  return map[lic] ?? LICENSE_TYPE_MAP[lic as LicenseType] ?? lic;
};

// 員工的證照清單：有期限資料就用 licenseDetails，沒有（舊資料、假資料）就用 licenses 轉成沒有日期的
const getLicenseItems = (record: Employee): LicenseDetail[] =>
  record.licenseDetails ??
  (record.licenses ?? []).map((code) => ({ code, effectiveOn: null, expiresOn: null }));

const getLeaveTypeLabel = (lt: string | undefined, t: (k: string) => string): string => {
  if (!lt) return '';
  const map: Record<string, string> = {
    REGULAR_LEAVE: t('employee.leaveTypes.regular'),
    ANNUAL_LEAVE: t('employee.leaveTypes.annual'),
    OTHER_LEAVE: t('employee.leaveTypes.other'),
  };
  return map[lt] ?? LEAVE_TYPE_MAP[lt as keyof typeof LEAVE_TYPE_MAP] ?? lt;
};

const LEAVE_TYPE_COLORS: Record<string, string> = {
  REGULAR_LEAVE: 'orange',
  ANNUAL_LEAVE: 'blue',
};

/** 一段排休：假別標籤＋日期（同一個 Tag，日期單獨一個 span） */
const LeavePeriodTag: FC<{
  period: LeavePeriod;
  onClose?: () => void;
  closeLabel?: string;
}> = ({ period, onClose, closeLabel }) => {
  const { t } = useTranslation();
  return (
    <Tag
      color={LEAVE_TYPE_COLORS[period.leaveType]}
      closable={!!onClose}
      onClose={onClose}
      closeIcon={onClose ? <CloseOutlined aria-label={closeLabel} /> : undefined}
    >
      <span>{getLeaveTypeLabel(period.leaveType, t)}</span> <span>{formatPeriod(period)}</span>
    </Tag>
  );
};

interface DesignatedLeavesEditorProps {
  value?: LeavePeriod[];
  onChange?: (value: LeavePeriod[]) => void;
  /** 是否停用編輯（例如目前使用者不具備 employee:designate_leave 權限，僅組長／經理／
   * 管理員可鍵入已知休假日），停用時僅顯示現有休假日清單，不可新增或移除 */
  disabled?: boolean;
  pickerOpen?: boolean;
  onPickerOpenChange?: (open: boolean) => void;
}

/**
 * 指定排休設定介面
 * 先選假別，再選日期區間新增；每一段各自記錄假別。
 * 和已有的排休重疊時不新增並提示；日期相連且假別相同會自動合併。
 */
const DesignatedLeavesEditor: FC<DesignatedLeavesEditorProps> = ({
  value = [],
  onChange,
  disabled = false,
  pickerOpen,
  onPickerOpenChange,
}) => {
  const { t } = useTranslation();
  const [leaveType, setLeaveType] = useState<LeaveType>('REGULAR_LEAVE');
  const [error, setError] = useState('');
  // 日期選擇器關閉時可能把同一段日期再通知一次；剛新增成功的那一段不要當成重疊
  const lastAdded = useRef<{ key: string; at: number } | null>(null);

  const handleAdd = useCallback(
    (dates: [Dayjs | null, Dayjs | null] | null) => {
      if (!dates?.[0] || !dates?.[1]) return;
      const start = dates[0].format('YYYY-MM-DD');
      const end = dates[1].format('YYYY-MM-DD');
      const key = `${start}|${end}|${leaveType}`;
      if (lastAdded.current?.key === key && Date.now() - lastAdded.current.at < 1000) return;
      const result = addPeriod(value, { start, end, leaveType });
      onPickerOpenChange?.(false);
      if (!result.ok) {
        setError(t('employee.leaveOverlap'));
        return;
      }
      setError('');
      lastAdded.current = { key, at: Date.now() };
      onChange?.(result.periods);
    },
    [value, leaveType, onChange, onPickerOpenChange, t],
  );

  // 移除一段
  const handleRemove = useCallback(
    (p: LeavePeriod) => {
      setError('');
      onChange?.(
        value.filter(
          (x) => !(x.start === p.start && x.end === p.end && x.leaveType === p.leaveType),
        ),
      );
    },
    [value, onChange],
  );

  return (
    <Space direction="vertical" style={{ width: '100%' }} size="small">
      <Radio.Group
        value={leaveType}
        disabled={disabled}
        onChange={(e) => {
          setLeaveType(e.target.value as LeaveType);
          setError('');
          onPickerOpenChange?.(true);
        }}
      >
        <Radio value="REGULAR_LEAVE">{t('employee.leaveTypes.regular')}</Radio>
        <Radio value="ANNUAL_LEAVE">{t('employee.leaveTypes.annual')}</Radio>
        <Radio value="OTHER_LEAVE">{t('employee.leaveTypes.other')}</Radio>
      </Radio.Group>
      <DatePicker.RangePicker
        open={pickerOpen}
        onOpenChange={(open) => {
          if (open) setError('');
          onPickerOpenChange?.(open);
        }}
        style={{ width: '100%' }}
        format="YYYY-MM-DD"
        value={null}
        onChange={handleAdd}
        placeholder={[t('employee.leaveStart'), t('employee.leaveEnd')]}
        disabled={disabled}
        status={error ? 'error' : undefined}
      />
      {error && (
        <div role="alert" style={{ color: 'var(--ant-color-error, #ff4d4f)' }}>
          {error}
        </div>
      )}
      <Space size={[4, 4]} wrap>
        {value.map((p) => (
          <LeavePeriodTag
            key={`${p.start}-${p.end}-${p.leaveType}`}
            period={p}
            onClose={disabled ? undefined : () => handleRemove(p)}
            closeLabel={t('employee.removeDesignatedLeave', { date: formatPeriod(p) })}
          />
        ))}
      </Space>
    </Space>
  );
};

const getAreaLabel = (area: string | undefined, t: (k: string) => string): string => {
  if (!area) return '';
  const map: Record<string, string> = {
    台北: t('employee.areas.taipei'),
    新竹: t('employee.areas.hsinchu'),
    台中: t('employee.areas.taichung'),
    台南: t('employee.areas.tainan'),
  };
  return map[area] ?? area;
};

// 員工一覽、匯出的「組別」：群組名稱已含早／晚（北早、北一晚…），不再另外顯示班別
const getDisplayGroup = (record: Employee, t: (k: string) => string): string => {
  // 副理、行政、其他人員不屬於任何組別；副理顯示負責的大區
  if (NO_GROUP_POSITIONS.includes(record.position)) {
    return record.zoneNames?.length ? record.zoneNames.join('、') : '-';
  }
  // 主任、副理可有多個組別：全部列出
  if ((record.groupNames?.length ?? 0) > 1) {
    return (record.groupNames ?? []).map((n) => getAreaLabel(n, t)).join('、');
  }
  if (record.area) return getAreaLabel(record.area, t);
  return record.groupName || '-';
};

/**
 * 行動裝置（< 768px）卡片檢視渲染函式。
 *
 * Validates: Requirements 16.1
 */
function renderEmployeeCard(
  record: Employee,
  onDelete: (record: Employee) => void,
  t: (key: string) => string,
  canDelete: boolean,
) {
  const groupColor = record.groupColor || getGroupColor(record.area || record.groupId);
  const displayGroup = getDisplayGroup(record, t);
  const isOnlyPest = hasOnlyPestControlLicense(record.licenses ?? []);
  const licenseItems = getLicenseItems(record);

  return (
    <Card
      hoverable
      className="management-card employee-management-card"
      data-testid={`employee-card-${record.id}`}
    >
      <Space direction="vertical" size={12} style={{ width: '100%' }}>
        <Space align="start" style={{ justifyContent: 'space-between', width: '100%' }}>
          <Space align="center" style={{ flex: 1, minWidth: 0 }}>
            <Avatar style={{ backgroundColor: groupColor, flexShrink: 0 }}>
              {record.name.slice(0, 1)}
            </Avatar>
            <div style={{ minWidth: 0 }}>
              <div className="management-card-title" title={record.name}>
                {record.name}
              </div>
            </div>
          </Space>
          {canDelete && (
            <Button
              type="text"
              danger
              icon={<DeleteOutlined />}
              aria-label={t('employee.deleteEmployee')}
              style={{ flexShrink: 0 }}
              onClick={(e) => {
                e.stopPropagation();
                onDelete(record);
              }}
            />
          )}
        </Space>
        <div className="management-card-info">
          {/* 職位行：移除「職位：」前綴，字體加黑加粗，並在下方空一行/留邊距 */}
          <div style={{ fontWeight: 700, color: '#000', fontSize: 15, marginBottom: 8 }}>
            {getPositionLabel(record.position, t)}
          </div>
          <div>{`${t('employee.phoneLabel')}：${formatPhone(record.phone)}`}</div>
          {record.email && <div>{`${t('employee.emailLabel')}：${record.email}`}</div>}
          <div className="management-card-group-line">
            <span>{t('employee.group')}：</span>
            {/* 組別以地區色彩 + 文字呈現 */}
            <span
              className="management-card-group-dot"
              style={{ backgroundColor: groupColor }}
              aria-hidden="true"
            />
            <span className="management-card-group-name" title={displayGroup}>
              {displayGroup}
            </span>
          </div>
        </div>
        <div className="management-card-note" style={{ minHeight: '2.8em', marginBottom: 8 }}>
          <span>{t('employee.designatedLeave')}：</span>
          {getLeavePeriods(record).length > 0 ? (
            <Space size={[4, 4]} wrap>
              {getLeavePeriods(record).map((p) => (
                <LeavePeriodTag key={`${p.start}-${p.end}-${p.leaveType}`} period={p} />
              ))}
            </Space>
          ) : (
            <span>-</span>
          )}
        </div>
        <div className="management-card-licenses">
          <Space size={[4, 4]} wrap>
            {licenseItems.length > 0 ? (
              licenseItems.map((d) => (
                <LicenseChip key={d.code} detail={d} label={getLicenseLabel(d.code, t)} />
              ))
            ) : (
              <Tag>{t('customer.licenseNone')}</Tag>
            )}
            {isOnlyPest && (
              <Tag color="error" icon={<WarningOutlined />}>
                {t('employee.onlyPestControlWarningTitle')}
              </Tag>
            )}
          </Space>
        </div>
      </Space>
    </Card>
  );
}

/**
 * 員工資料管理頁面主元件
 * 負責搜尋條件、分頁、新增/編輯 Modal 與刪除確認的狀態管理
 */
const EmployeePage: FC = () => {
  const { t } = useTranslation();
  const user = useUserStore((state) => state.user);
  const isStaff = user?.role === 'STAFF';
  const isLeader = user?.role === 'LEADER';

  // 組長僅能查看與管理所屬組別（例如：台北組）的組員資料；經理與管理員可查看全體
  const leaderArea = useMemo(() => {
    if (!isLeader) return undefined;
    if (isRealApi) return undefined; // 真後端：範圍由後端決定
    return normalizeRegion((user as unknown as { area?: string })?.area || user?.groupId);
  }, [isLeader, user]);

  const [filters, setFilters] = useState<EmployeeListParams>({
    ...DEFAULT_PARAMS,
    area: isLeader ? leaderArea : undefined,
  });
  const [modalOpen, setModalOpen] = useState(false);
  const [editingEmployee, setEditingEmployee] = useState<Employee | null>(null);
  const [form] = Form.useForm<EmployeeFormData>();
  const canEditLicense =
    user?.role === 'ADMIN' || user?.role === 'MANAGER' || user?.role === 'LEADER';
  const watchedLicenses = (Form.useWatch('licenses', form) as string[] | undefined) ?? [];
  // 職位是主任時，組別可以多選；副理改選負責大區；行政、其他人員不屬於任何組別
  const watchedPosition = Form.useWatch('position', form) as string | undefined;
  const multiGroup = MULTI_GROUP_POSITIONS.includes(watchedPosition as PositionType);
  const noGroup = NO_GROUP_POSITIONS.includes(watchedPosition as PositionType);
  const isManagerPosition = watchedPosition === 'MANAGER';
  const { data: regionData } = useRegionAreas();

  // 組別選單：依大區分組，值是群組 id
  const localizedAreaOptions = useMemo(() => toRegionOptions(regionData), [regionData]);

  // 大區選單（副理負責的大區）
  const zoneOptions = useMemo(
    () => (regionData?.zones ?? []).map((z) => ({ label: z.name, value: z.id })),
    [regionData],
  );

  // 員工班別跟著群組設定的班別；不分班的群組看名稱，以「晚」結尾是晚班，其餘早班
  const shiftOfGroup = useCallback(
    (groupId?: string) => {
      const region = regionData?.regions.find((r) => r.id === groupId);
      if (region?.shift && region.shift !== '不分班') return region.shift;
      return (region?.name ?? '').endsWith('晚') ? '晚班' : '早班';
    },
    [regionData],
  );
  const [datePickerOpen, setDatePickerOpen] = useState(false);

  // 取得員工資料（組長僅撈取所屬組別，經理/管理員撈取全量），供 AutoComplete 動態產生姓名與員工編號模糊搜尋
  const allEmployeeQuery = useEmployeeList({
    page: 1,
    pageSize: 500,
    area: isLeader ? leaderArea : undefined,
    // 主任的員工頁只列自己負責群組的員工（同大區、互看大區的員工在班表總覽看）
    ...(isLeader ? { ownRegionsOnly: true } : {}),
  });

  // 判斷是否為組長本人（組長管理組員，不應包含組長自己）
  const isLeaderSelf = useCallback(
    (e: Employee) => {
      if (!isLeader) return false;
      // 真後端：登入者的 id 就是員工資料的 id（users.id），用 id 比對；員工編號可能是空的，不能拿來認人
      if (isRealApi) return Boolean(user?.id) && e.id === user?.id;
      return (
        e.id === user?.id ||
        (Boolean(user?.employeeNo) && e.employeeNo === user?.employeeNo) ||
        (Boolean(user?.name) && e.name === user?.name) ||
        e.id === 'emp-leader' ||
        e.employeeNo === 'LDR01'
      );
    },
    [isLeader, user?.employeeNo, user?.id, user?.name],
  );

  const employeeSearchOptions = useMemo(() => {
    let list = allEmployeeQuery.data?.list ?? [];
    if (isLeader) {
      list = list.filter((e) => !isLeaderSelf(e));
    }
    const optionsMap = new Map<string, { label: string; value: string }>();
    list.forEach((e) => {
      if (e.name && !optionsMap.has(`name-${e.name}`)) {
        optionsMap.set(`name-${e.name}`, {
          label: e.name,
          value: e.name,
        });
      }
    });
    return Array.from(optionsMap.values());
  }, [allEmployeeQuery.data?.list, isLeader, isLeaderSelf]);

  const localizedSearchFields: SearchFieldConfig[] = [
    {
      name: 'keyword',
      label: t('common.keyword'),
      type: 'autoComplete',
      placeholder: t('employee.searchPlaceholder'),
      options: employeeSearchOptions,
    },
  ];

  // 指定排休功能僅組長／經理／管理員（具備 employee:designate_leave 權限者）可鍵入
  const canDesignateLeave = usePermissionStore((state) =>
    state.hasPermission(PERMISSIONS.EMPLOYEE_DESIGNATE_LEAVE),
  );
  const canDelete = usePermissionStore((state) => state.hasPermission(PERMISSIONS.EMPLOYEE_DELETE));
  const canResetPassword = usePermissionStore((state) =>
    state.hasPermission(PERMISSIONS.EMPLOYEE_RESET_PASSWORD),
  );
  const createMutation = useCreateEmployee();
  const updateMutation = useUpdateEmployee();
  const deleteMutation = useDeleteEmployee();

  const [staffForm] = Form.useForm<EmployeeFormData>();
  const watchedStaffLicenses = (Form.useWatch('licenses', staffForm) as string[] | undefined) ?? [];

  // Wraps useEmployeeList to satisfy BaseTable's queryHook signature
  function useEmployeeListQuery(): QueryResult<PaginatedResponse<Employee>> {
    const effectiveParams = {
      ...filters,
      area: isLeader ? leaderArea : filters.area,
      ...(isLeader ? { ownRegionsOnly: true } : {}),
    };
    const query = useEmployeeList(effectiveParams) as QueryResult<PaginatedResponse<Employee>>;
    const rawData = query.data;

    // 用 useMemo 固定結果：資料沒變就回傳同一個物件，BaseTable 的 useEffect 才不會一直觸發
    const data = useMemo(() => {
      if (!isLeader || isRealApi || !rawData) return rawData;
      const filtered = rawData.list.filter((e) => !isLeaderSelf(e));
      return {
        ...rawData,
        list: filtered,
        total: rawData.total - (rawData.list.length - filtered.length),
      };
    }, [rawData]);

    return isLeader ? { ...query, data } : query;
  }

  const { data: allEmployeesData } = useEmployeeList({ page: 1, pageSize: 500 });
  const currentStaffEmployee = useMemo(() => {
    if (!isStaff) return null;
    return (
      allEmployeesData?.list.find(
        (e) =>
          e.id === user?.id ||
          (user?.employeeNo && e.employeeNo === user.employeeNo) ||
          (user?.name && e.name === user.name),
      ) ||
      (user
        ? ({
            id: user.id || 'emp-staff',
            name: user.name || '員工',
            employeeNo: user.employeeNo || 'STAFF01',
            phone: '0912-345-678',
            email: 'staff@example.com',
            position: 'SPECIALIST',
            area: '台北',
            shift: '早班',
            groupName: '台北 早班',
            groupId: '台北-早班',
            leaveType: 'REGULAR_LEAVE',
            designatedLeaves: [],
            licenses: ['PEST_CONTROL'],
          } as unknown as Employee)
        : null)
    );
  }, [allEmployeesData?.list, isStaff, user]);

  useEffect(() => {
    if (isStaff && currentStaffEmployee) {
      staffForm.setFieldsValue({
        name: currentStaffEmployee.name,
        phone: currentStaffEmployee.phone,
        email: currentStaffEmployee.email,
        employeeNo: currentStaffEmployee.employeeNo,
        position: currentStaffEmployee.position,
        area: currentStaffEmployee.area || undefined,
        shift: currentStaffEmployee.shift || undefined,
        leaves: getLeavePeriods(currentStaffEmployee),
        licenses:
          (currentStaffEmployee.licenses ?? []).length > 0
            ? currentStaffEmployee.licenses
            : ['NONE'],
        licenseDetails: getLicenseItems(currentStaffEmployee),
      });
    }
  }, [currentStaffEmployee, isStaff, staffForm]);

  const handleStaffSave = useCallback(async () => {
    if (!currentStaffEmployee) return;
    // 員工自己只能改姓名、電話；組別、班別、Email 不送出（表單裡只是顯示用，Email 只有行政可以改）
    const {
      area: _area,
      shift: _shift,
      email: _email,
      ...values
    } = await staffForm.validateFields();
    const payload = {
      ...values,
      position: currentStaffEmployee.position,
      employeeNo: currentStaffEmployee.employeeNo,
      leaves: getLeavePeriods(currentStaffEmployee),
      designatedLeaves: currentStaffEmployee.designatedLeaves || [],
    };
    await updateMutation.mutateAsync({ id: currentStaffEmployee.id, data: payload });
    message.success(t('employee.updateSuccess'));
  }, [currentStaffEmployee, staffForm, updateMutation, t]);

  // 依關鍵字（姓名/員工編號）搜尋，重設回第一頁
  const handleSearch = useCallback((values: Record<string, unknown>) => {
    setFilters({
      ...DEFAULT_PARAMS,
      keyword: (values.keyword as string) || undefined,
    });
  }, []);

  // 重置搜尋條件為預設值
  const handleReset = useCallback(() => {
    setFilters(DEFAULT_PARAMS);
  }, []);

  // 開啟新增員工的 Modal
  const handleAddClick = useCallback(() => {
    setEditingEmployee(null);
    form.resetFields();
    setModalOpen(true);
  }, [form]);

  // 點擊資料列時，帶入現有資料並開啟編輯 Modal；若該員工僅持有施藥證（缺乏其他
  // 安全衛生相關證照），先彈出提醒對話框告知管理者留意資格是否足夠
  const handleEditClick = useCallback(
    (record: Employee) => {
      if (hasOnlyPestControlLicense(record.licenses)) {
        Modal.warning({
          title: t('employee.onlyPestControlWarningTitle'),
          content: t('employee.onlyPestControlWarningContent'),
        });
      }

      setEditingEmployee(record);
      form.setFieldsValue({
        name: record.name,
        phone: record.phone,
        email: record.email,
        employeeNo: record.employeeNo,
        position: record.position,
        area: record.groupId,
        groupIds: record.groupIds?.length
          ? record.groupIds
          : record.groupId
            ? [record.groupId]
            : [],
        zoneIds: record.zoneIds ?? [],
        shift: record.shift || '早班',
        leaves: getLeavePeriods(record),
        licenses: (record.licenses ?? []).length > 0 ? record.licenses : ['NONE'],
        licenseDetails: record.licenseDetails ?? [],
      });
      setModalOpen(true);
    },
    [form, t],
  );

  // 取消 Modal 並清空表單
  const handleModalCancel = useCallback(() => {
    setModalOpen(false);
    setEditingEmployee(null);
    form.resetFields();
  }, [form]);

  // 送出表單：依是否為編輯模式呼叫更新或建立 API
  const handleModalOk = useCallback(async () => {
    const values = await form.validateFields();
    // 主任可多選組別，一般員工只有一個（第一個是主要組別）；副理、行政、其他人員不屬於任何組別
    const groupIds = NO_GROUP_POSITIONS.includes(values.position as PositionType)
      ? []
      : MULTI_GROUP_POSITIONS.includes(values.position as PositionType)
        ? (values.groupIds ?? [])
        : values.area
          ? [values.area]
          : [];
    const primaryGroupId = groupIds[0] ?? '';
    const payload = {
      ...values,
      groupId: primaryGroupId,
      groupIds,
      // 副理負責的大區：只有管理員可以設定，其他人不送，避免被後端擋下
      zoneIds:
        values.position === 'MANAGER' && user?.role === 'ADMIN'
          ? (values.zoneIds ?? [])
          : undefined,
      // 每一段排休各有假別（leaves）；同時帶展開成每一天的清單，相容舊的使用端
      designatedLeaves: expandPeriods(values.leaves ?? []),
      // 畫面上不再選班別：由群組名稱決定（「…晚」＝晚班，其餘早班），後端資料維持一致
      shift: primaryGroupId ? shiftOfGroup(primaryGroupId) : undefined,
      licenseDetails: canEditLicense
        ? buildLicenseDetails(values.licenses ?? [], values.licenseDetails)
        : undefined,
    };

    if (editingEmployee) {
      await updateMutation.mutateAsync({ id: editingEmployee.id, data: payload });
      message.success(t('employee.updateSuccess'));
    } else {
      await createMutation.mutateAsync(payload);
      message.success(t('employee.createSuccess'));
    }

    setModalOpen(false);
    setEditingEmployee(null);
    form.resetFields();
  }, [form, shiftOfGroup, editingEmployee, createMutation, updateMutation, t, canEditLicense]);

  // 彈出刪除確認 Modal，確認後呼叫刪除 API
  const handleDelete = useCallback(
    (record: Employee) => {
      Modal.confirm({
        title: t('employee.deleteTitle'),
        content: (
          <>
            <div>
              {t('employee.deleteConfirm', {
                name: record.employeeNo ? `${record.name} ${record.employeeNo}` : record.name,
              })}
            </div>
            <div style={{ marginTop: 8, opacity: 0.65 }}>{t('employee.deleteHint')}</div>
          </>
        ),
        okText: t('employee.confirmDelete'),
        cancelText: t('common.cancel'),
        okButtonProps: { danger: true },
        onOk: async () => {
          await deleteMutation.mutateAsync(record.id);
          message.success(t('employee.deleteSuccess'));
        },
      });
    },
    [deleteMutation, t],
  );
  // 重設密碼：改回預設密碼 Ecolab1234，員工下次登入時會被要求變更密碼
  const handleResetPassword = useCallback(() => {
    if (!editingEmployee) return;
    Modal.confirm({
      title: '重設密碼',
      content: (
        <>
          <div>
            確定要把「{editingEmployee.name}」的密碼重設為預設密碼 <code>Ecolab1234</code>？
          </div>
          <div style={{ marginTop: 8, opacity: 0.65 }}>員工下次登入時，系統會要求他變更密碼。</div>
        </>
      ),
      okText: '確認重設',
      cancelText: t('common.cancel'),
      onOk: async () => {
        try {
          await employeeApi.resetPassword(editingEmployee.id);
          message.success('密碼已重設為預設密碼');
        } catch (e) {
          message.error((e as Error).message || '重設密碼失敗');
          throw e;
        }
      },
    });
  }, [editingEmployee, t]);
  const localizedPositionOptions = useMemo(
    () =>
      [
        { label: t('employee.positions.staff'), value: 'STAFF' },
        { label: t('employee.positions.contractStaff'), value: 'CONTRACT_STAFF' },
        { label: t('employee.positions.leader'), value: 'LEADER' },
        { label: t('employee.positions.manager'), value: 'MANAGER' },
        { label: t('employee.positions.adminStaff'), value: 'ADMIN_STAFF' },
        { label: t('employee.positions.sysadmin'), value: 'SYSADMIN' },
        { label: t('employee.positions.otherStaff'), value: 'OTHER_STAFF' },
        // System Admin 這個職位只有登入者本身就是 SYSADMIN 時才看得到，
        // 避免行政(ADMIN)在員工表單上把別人設成 System Admin
      ].filter((opt) => opt.value !== 'SYSADMIN' || user?.role === 'SYSADMIN'),
    [t, user?.role],
  );

  const localizedLicenseOptions = useMemo(
    () => [
      { label: t('customer.licenseNone'), value: 'NONE' },
      { label: t('employee.licensesMap.professional'), value: 'PROFESSIONAL' },
      { label: t('employee.licensesMap.pestControl'), value: 'PEST_CONTROL' },
      { label: t('employee.licensesMap.fireAnt'), value: 'FIRE_ANT' },
      { label: t('employee.licensesMap.safety6hr'), value: 'SAFETY_6HR' },
      { label: t('employee.licensesMap.safetyManagerA'), value: 'SAFETY_MANAGER_A' },
      { label: t('employee.licensesMap.safetyManagerB'), value: 'SAFETY_MANAGER_B' },
      { label: t('employee.licensesMap.safetyManagerC'), value: 'SAFETY_MANAGER_C' },
    ],
    [t],
  );

  const columns: ColumnDef<Employee>[] = [
    {
      title: t('employee.name'),
      dataIndex: 'name',
      key: 'name',
      width: 100,
      exportHeader: t('employee.name'),
      exportKey: 'name',
    },
    {
      title: t('employee.phone'),
      dataIndex: 'phone',
      key: 'phone',
      width: 120,
      exportHeader: t('employee.phone'),
      exportKey: 'phone',
    },
    {
      title: t('employee.email'),
      dataIndex: 'email',
      key: 'email',
      width: 180,
      ellipsis: true,
      render: (_value, record) => record.email || '-',
      exportHeader: t('employee.email'),
      exportKey: 'email',
    },
    {
      title: t('employee.employeeNo'),
      dataIndex: 'employeeNo',
      key: 'employeeNo',
      width: 100,
      exportHeader: t('employee.employeeNo'),
      exportKey: 'employeeNo',
    },
    {
      title: t('employee.position'),
      key: 'position',
      width: 100,
      render: (_value, record) => getPositionLabel(record.position, t),
      exportHeader: t('employee.position'),
      exportKey: (record) => getPositionLabel(record.position, t),
    },
    {
      title: t('employee.group'),
      key: 'group',
      width: 160,
      render: (_value, record) => {
        const displayGroup = getDisplayGroup(record, t);
        return (
          <Tag color={record.groupColor || getGroupColor(record.area || record.groupId)}>
            {displayGroup}
          </Tag>
        );
      },
      exportHeader: t('employee.group'),
      exportKey: (record) => getDisplayGroup(record, t),
    },
    {
      title: t('employee.designatedLeave'),
      key: 'designatedLeaves',
      width: 220,
      render: (_value, record) => (
        <Space size={[4, 4]} wrap>
          {getLeavePeriods(record).map((p) => (
            <LeavePeriodTag key={`${p.start}-${p.end}-${p.leaveType}`} period={p} />
          ))}
        </Space>
      ),
      exportHeader: t('employee.designatedLeave'),
      exportKey: (record) =>
        getLeavePeriods(record)
          .map((p) => `${getLeaveTypeLabel(p.leaveType, t)} ${formatPeriod(p)}`)
          .join('、'),
    },
    {
      title: t('employee.licenses'),
      key: 'licenses',
      width: 220,
      render: (_value, record) => {
        const items = getLicenseItems(record);
        return items.length > 0 ? (
          <Space size={[4, 4]} wrap>
            {items.map((d) => (
              <LicenseChip key={d.code} detail={d} label={getLicenseLabel(d.code, t)} />
            ))}
          </Space>
        ) : (
          <Tag>{t('customer.licenseNone')}</Tag>
        );
      },
      exportHeader: t('employee.licenses'),
      exportKey: (record) =>
        getLicenseItems(record)
          .map(
            (d) => `${getLicenseLabel(d.code, t)}${d.expiresOn ? `（${d.expiresOn} 到期）` : ''}`,
          )
          .join(', '),
    },
    {
      title: t('common.actions'),
      key: 'actions',
      width: 90,
      fixed: 'right',
      render: (_value, record) => (
        <Button
          type="link"
          danger
          icon={<DeleteOutlined />}
          aria-label={t('employee.deleteEmployee')}
          onClick={(e) => {
            e.stopPropagation();
            handleDelete(record);
          }}
        />
      ),
    },
  ];
  const visibleColumns = canDelete ? columns : columns.filter((c) => c.key !== 'actions');
  const staffArea = currentStaffEmployee?.area;
  return (
    <div className="employee-page">
      {isStaff ? (
        <div style={{ maxWidth: 720, margin: '0 auto' }}>
          <Card
            title={
              <Space>
                <Avatar
                  style={{
                    backgroundColor: staffArea ? getGroupColor(staffArea) : '#bfbfbf',
                  }}
                >
                  {staffArea ? getAreaShortLabel(staffArea) : '－'}
                </Avatar>
                <span style={{ fontSize: 16, fontWeight: 700 }}>員工個人資料</span>
                {/* 沒有組別時顯示「未分組」，不要預設成台北組 */}
                <Tag
                  color={staffArea ? getGroupColor(staffArea) : undefined}
                  style={{ fontWeight: 700, marginInlineStart: 4 }}
                >
                  {staffArea ? `${getAreaShortLabel(staffArea)} · ${staffArea}組` : '未分組'}
                </Tag>
              </Space>
            }
            style={{ borderRadius: 12, boxShadow: '0 2px 10px rgba(0,0,0,0.05)' }}
          >
            <Form form={staffForm} layout="vertical">
              <Form.Item
                name="name"
                label={t('employee.name')}
                rules={[{ required: true, message: t('employee.nameRequired') }]}
              >
                <Input placeholder={t('employee.namePlaceholder')} />
              </Form.Item>
              <Form.Item
                name="phone"
                label={t('employee.phone')}
                rules={[{ required: true, message: t('employee.phoneRequired') }]}
              >
                <Input placeholder={t('employee.phonePlaceholder')} />
              </Form.Item>
              <div style={{ textAlign: 'right', marginBottom: 8 }}>
                <Button type="primary" loading={updateMutation.isPending} onClick={handleStaffSave}>
                  儲存
                </Button>
              </div>

              <Divider>以下僅供查看</Divider>
              <Form.Item
                name="email"
                label={t('employee.email')}
                extra="Email 是登入帳號，需要修改請聯絡行政"
              >
                <Input disabled />
              </Form.Item>
              <Form.Item
                name="employeeNo"
                label={t('employee.employeeNo')}
                extra="員工編號不可修改"
              >
                <Input disabled />
              </Form.Item>
              <Form.Item name="position" label={t('employee.position')}>
                <Select disabled options={localizedPositionOptions} />
              </Form.Item>
              <Form.Item label={t('employee.group')} style={{ marginBottom: 16 }}>
                <Row gutter={12}>
                  <Col span={24}>
                    <Form.Item name="area" noStyle>
                      <Select disabled options={localizedAreaOptions} style={{ width: '100%' }} />
                    </Form.Item>
                  </Col>
                </Row>
              </Form.Item>

              <Alert
                type="info"
                showIcon
                message={t('employee.leaveAndLicensePermissionHint')}
                style={{ marginBottom: 12 }}
              />

              <Form.Item label={t('employee.designatedLeave')}>
                <Form.Item name="leaves" initialValue={[]}>
                  <DesignatedLeavesEditor disabled={true} />
                </Form.Item>
              </Form.Item>

              <Form.Item label={t('employee.licenses')}>
                <Form.Item name="licenses" initialValue={['NONE']} hidden>
                  <Select mode="multiple" options={localizedLicenseOptions} />
                </Form.Item>
                {watchedStaffLicenses.filter((c) => c !== 'NONE').length === 0 ? (
                  <Tag>{t('customer.licenseNone')}</Tag>
                ) : (
                  <Form.Item name="licenseDetails" initialValue={[]} noStyle>
                    <LicensePeriodEditor
                      licenses={watchedStaffLicenses}
                      getLabel={(c) => getLicenseLabel(c, t)}
                      disabled
                    />
                  </Form.Item>
                )}
              </Form.Item>
            </Form>
          </Card>
        </div>
      ) : (
        <>
          <BaseSearchForm
            fields={localizedSearchFields}
            onSearch={handleSearch}
            onReset={handleReset}
          />

          <BaseTable<Employee>
            columns={visibleColumns}
            queryHook={useEmployeeListQuery}
            toolbarExtra={
              <Button type="primary" icon={<PlusOutlined />} onClick={handleAddClick}>
                {t('employee.createButton')}
              </Button>
            }
            onRowClick={handleEditClick}
            cardRender={(record) => renderEmployeeCard(record, handleDelete, t, canDelete)}
            cardLayout="always"
            rowKey="id"
            onPaginationChange={(page, pageSize) =>
              setFilters((prev) => ({ ...prev, page, pageSize }))
            }
          />
        </>
      )}

      <BaseModal
        title={editingEmployee ? t('employee.edit') : t('employee.create')}
        open={modalOpen}
        onOk={handleModalOk}
        onCancel={handleModalCancel}
        width={600}
      >
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 16 }}
          message="系統登入帳號說明"
          description={
            <div style={{ fontSize: 13, lineHeight: 1.6 }}>
              <div>
                • <strong>預設登入帳號</strong>：即為下方所填寫之「員工編號」（例如：E001、STAFF01）
              </div>
              <div>
                • <strong>預設初始密碼</strong>：<code>Ecolab1234</code>
                （新進員工首次登入時可自訂專屬密碼）
              </div>
              <div>
                • <strong>系統權限</strong>：將依所選「職位」自動指派系統操作權限
              </div>
            </div>
          }
        />
        {editingEmployee && canResetPassword && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              marginBottom: 16,
              padding: '8px 12px',
              background: '#fafafa',
              borderRadius: 8,
            }}
          >
            <span style={{ fontSize: 13, color: '#595959' }}>
              員工忘記密碼時，可以重設為預設密碼
            </span>
            <Button icon={<KeyOutlined />} onClick={handleResetPassword}>
              重設密碼
            </Button>
          </div>
        )}
        <Form form={form} layout="vertical">
          <Form.Item
            name="name"
            label={t('employee.name')}
            rules={[{ required: true, message: t('employee.nameRequired') }]}
          >
            <Input placeholder={t('employee.namePlaceholder')} />
          </Form.Item>
          <Form.Item
            name="phone"
            label={t('employee.phone')}
            rules={[{ required: true, message: t('employee.phoneRequired') }]}
          >
            <Input placeholder={t('employee.phonePlaceholder')} />
          </Form.Item>
          <Form.Item
            name="email"
            label={t('employee.email')}
            rules={[
              { required: true, message: t('employee.emailRequired') },
              { type: 'email', message: t('employee.emailInvalid') },
            ]}
            extra={
              editingEmployee && user?.role !== 'ADMIN'
                ? 'Email 是登入帳號，只有行政可以修改'
                : undefined
            }
          >
            <Input
              placeholder={t('employee.emailPlaceholder')}
              disabled={Boolean(editingEmployee) && user?.role !== 'ADMIN'}
            />
          </Form.Item>
          <Form.Item
            name="employeeNo"
            label={t('employee.employeeNo')}
            extra="非必填；有填的話不可與其他員工重複"
          >
            <Input placeholder="例如：E001、STAFF01" />
          </Form.Item>
          <Form.Item
            name="position"
            label={t('employee.position')}
            rules={[{ required: true, message: t('employee.positionRequired') }]}
          >
            <Select
              placeholder={t('employee.positionPlaceholder')}
              options={localizedPositionOptions}
              onChange={(next: string) => {
                // 職位切換時整理組別：不屬於任何組別的職位清掉組別；主任可多選、一般員工只能選一個，帶著已選的組別過去
                const toMulti = MULTI_GROUP_POSITIONS.includes(next as PositionType);
                const { area, groupIds } = form.getFieldsValue(['area', 'groupIds']);
                if (next !== 'MANAGER') form.setFieldsValue({ zoneIds: undefined });
                if (NO_GROUP_POSITIONS.includes(next as PositionType)) {
                  form.setFieldsValue({ area: undefined, groupIds: undefined });
                } else if (toMulti) {
                  if (!(groupIds?.length ?? 0) && area) form.setFieldsValue({ groupIds: [area] });
                } else if (groupIds?.length) {
                  form.setFieldsValue({ area: groupIds[0], groupIds: undefined });
                }
              }}
            />
          </Form.Item>
          {noGroup ? (
            isManagerPosition ? (
              <Form.Item
                name="zoneIds"
                label={t('employee.zone')}
                extra={t('employee.zoneHint')}
                rules={[{ required: true, message: t('employee.zoneRequired') }]}
                style={{ marginBottom: 16 }}
              >
                <Select
                  mode="multiple"
                  placeholder={t('employee.zonePlaceholder')}
                  options={zoneOptions}
                  disabled={user?.role !== 'ADMIN'}
                  style={{ width: '100%' }}
                />
              </Form.Item>
            ) : (
              <Form.Item label={t('employee.group')} style={{ marginBottom: 16 }}>
                <Select
                  disabled
                  placeholder={t('employee.noGroupHint')}
                  style={{ width: '100%' }}
                />
              </Form.Item>
            )
          ) : (
            <Form.Item
              label={t('employee.group')}
              required
              style={{ marginBottom: 16 }}
              extra={multiGroup ? t('employee.groupMultiHint') : undefined}
            >
              <Row gutter={12}>
                <Col span={24}>
                  {multiGroup ? (
                    <Form.Item
                      name="groupIds"
                      noStyle
                      rules={[{ required: true, message: t('employee.groupRequired') }]}
                    >
                      <Select
                        mode="multiple"
                        placeholder={t('employee.groupMultiPlaceholder')}
                        options={localizedAreaOptions}
                        style={{ width: '100%' }}
                      />
                    </Form.Item>
                  ) : (
                    <Form.Item
                      name="area"
                      noStyle
                      rules={[{ required: true, message: t('employee.groupRequired') }]}
                    >
                      <Select
                        placeholder={t('employee.groupPlaceholder')}
                        options={localizedAreaOptions}
                        style={{ width: '100%' }}
                      />
                    </Form.Item>
                  )}
                </Col>
              </Row>
            </Form.Item>
          )}

          <Form.Item label={t('employee.designatedLeave')}>
            <Form.Item
              name="leaves"
              initialValue={[]}
              extra={!canDesignateLeave ? t('employee.designatedLeavePermissionHint') : undefined}
            >
              <DesignatedLeavesEditor
                disabled={!canDesignateLeave}
                pickerOpen={datePickerOpen}
                onPickerOpenChange={setDatePickerOpen}
              />
            </Form.Item>
          </Form.Item>

          <Form.Item
            name="licenses"
            label={t('employee.licenses')}
            initialValue={['NONE']}
            rules={[
              {
                validator: (_rule, value: LicenseType[] = []) => {
                  if (hasLicenseConflict(value)) {
                    return Promise.reject(new Error(t('employee.licenseConflict')));
                  }
                  return Promise.resolve();
                },
              },
            ]}
          >
            <Select
              mode="multiple"
              placeholder={t('employee.licensesPlaceholder')}
              options={localizedLicenseOptions}
              allowClear
              onChange={(selectedValues: LicenseType[]) => {
                let newValues = selectedValues;
                if (selectedValues.includes('NONE')) {
                  if (selectedValues[selectedValues.length - 1] === 'NONE') {
                    newValues = ['NONE'];
                  } else {
                    newValues = selectedValues.filter((v) => v !== 'NONE');
                  }
                }
                if (newValues.length === 0) {
                  newValues = ['NONE'];
                }
                form.setFieldsValue({ licenses: newValues });
              }}
            />
          </Form.Item>

          <Form.Item name="licenseDetails" initialValue={[]} noStyle>
            <LicensePeriodEditor
              licenses={watchedLicenses}
              getLabel={(c) => getLicenseLabel(c, t)}
              disabled={!canEditLicense}
            />
          </Form.Item>

          <Form.Item
            noStyle
            shouldUpdate={(prevValues, currentValues) =>
              prevValues.licenses !== currentValues.licenses
            }
          >
            {({ getFieldValue }) => {
              const currentLicenses: LicenseType[] = getFieldValue('licenses') || [];
              if (hasOnlyPestControlLicense(currentLicenses)) {
                return (
                  <Alert
                    type="warning"
                    message={`${t('employee.onlyPestControlWarningTitle')}：${t('employee.onlyPestControlWarningContent')}`}
                    showIcon
                    style={{ marginTop: 8 }}
                  />
                );
              }
              return null;
            }}
          </Form.Item>
        </Form>
      </BaseModal>
    </div>
  );
};

export default EmployeePage;
