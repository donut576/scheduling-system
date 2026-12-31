/**
 * TaskForm 元件
 *
 * 業務用途：建立/編輯排班任務之主表單，整合集團→分店連動選擇、員工指派、
 * 循環頻率設定，並於送出前執行前端警示規則預檢（證照資格、連續7日上班、日工時超10H、
 * 時段重複、指定休假等）。若偵測到違規則顯示警告訊息（僅提醒，不阻擋儲存）。
 */
import React, { useState, useCallback, useMemo } from 'react';
import {
  Form,
  Select,
  DatePicker,
  InputNumber,
  Input,
  Button,
  Space,
  Divider,
  Checkbox,
  Radio,
  Typography,
  Row,
  Col,
  Card,
  Tag,
  Switch,
  message,
} from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import type { Dayjs } from 'dayjs';
import { useTranslation } from 'react-i18next';
import type {
  Task,
  TaskFormData,
  TaskType,
  TaskContent,
  RecurrenceRule,
  TaskStatus,
  TimeMode,
} from '@/types/task';
import type { AlertContext } from '@/types/alert';
import type { Customer, CustomerGroup } from '@/types/customer';
import { useDictStore } from '@/stores/useDictStore';
import { useTaskStore } from '@/stores/useTaskStore';
import { useCustomerGroups } from '@/queries/useCustomerQueries';
import { useEmployeeList } from '@/queries/useEmployeeQueries';
import { useTaskList } from '@/queries/useTaskQueries';
import { runAlertChecks } from '@/utils/alertRules';
import { isHoliday } from '@/utils/date';
import { getBranchLabel } from '@/utils/branchLabel';
import { HOLIDAYS_2026 } from '@/constants/holidays';
import { getRegionByAddress, REGION_NAMES_MAP } from '@/utils/regionMapping';
import { getGroupColor } from '@/utils/groupColor';
import EmployeeSelect from '@/components/business/EmployeeSelect';
import TaskRegionSelect from '@/components/business/TaskRegionSelect';
import { isRealApi } from '@/utils/dataSource';
import { useUserStore } from '@/stores/useUserStore';
import TimeSelect from '@/components/business/TimeSelect';
import RecurrenceEditor from '@/components/business/RecurrenceEditor';
import RecurrenceModifyScopeDialog from './RecurrenceModifyScope';
import type { RecurrenceModifyScope } from './RecurrenceModifyScope';
import AlertConfirmDialog from './AlertConfirmDialog';
import QuickCreateCustomerModal from './QuickCreateCustomerModal';

const { Text } = Typography;
const { TextArea } = Input;

export interface TaskFormProps {
  mode: 'create' | 'edit';
  initialData?: Task;
  onSubmit: (task: TaskFormData) => Promise<void>;
  onCancel: () => void;
}

/**
 * 任務類型單選（以 checkbox 呈現，但行為為單選）
 */
interface TaskTypeCheckboxGroupProps {
  value?: TaskType;
  onChange?: (value: TaskType) => void;
  options: { label: string; value: string | number }[];
}

const TaskTypeCheckboxGroup: React.FC<TaskTypeCheckboxGroupProps> = ({
  value,
  onChange,
  options,
}) => (
  <Space size="large" wrap>
    {options.map((opt) => (
      <Checkbox
        key={opt.value}
        checked={value === opt.value}
        onChange={(e) => {
          if (e.target.checked) onChange?.(opt.value as TaskType);
        }}
      >
        <span style={{ fontSize: 14, fontWeight: value === opt.value ? 600 : 400 }}>
          {opt.label}
        </span>
      </Checkbox>
    ))}
  </Space>
);

const DEFAULT_RECURRENCE_RULE: RecurrenceRule = {
  frequency: 'weekly',
  interval: 1,
  endType: 'count',
  endCount: 10,
};

/**
 * TaskForm - 任務建立/編輯表單
 */
const TaskForm: React.FC<TaskFormProps> = ({ mode, initialData, onSubmit, onCancel }) => {
  const { t } = useTranslation();
  const [form] = Form.useForm();
  const [submitting, setSubmitting] = useState(false);
  // 新增預設「無週期」（單次任務）；編輯循環任務時顯示既有規則（唯讀，要改規則請取消之後的任務再重新建立）
  const [enableRecurrence, setEnableRecurrence] = useState(
    mode === 'edit' && Boolean(initialData?.recurrenceId),
  );
  const [recurrenceRule, setRecurrenceRule] = useState<RecurrenceRule>(
    initialData?.recurrenceRule ?? DEFAULT_RECURRENCE_RULE,
  );
  const [showModifyScope, setShowModifyScope] = useState(false);
  const [pendingFormData, setPendingFormData] = useState<TaskFormData | null>(null);
  const [showAlertConfirm, setShowAlertConfirm] = useState(false);
  const [pendingAlertViolations, setPendingAlertViolations] = useState<string[]>([]);
  const [selectedGroupId, setSelectedGroupId] = useState<string | undefined>(initialData?.groupId);
  const [quickCreateOpen, setQuickCreateOpen] = useState(false);
  const [quickCreateIsNewGroup, setQuickCreateIsNewGroup] = useState(true);
  const [groupSearchText, setGroupSearchText] = useState('');
  const [branchSearchText, setBranchSearchText] = useState('');

  // 判斷目前是否為編輯週期任務之某一實例，若是則送出前需詢問修改範圍
  const isRecurringTask = mode === 'edit' && !!initialData?.recurrenceId;

  // Store references
  const { taskTypes, shifts, routes, contents } = useDictStore();
  const { setAlertResults: setStoreAlertResults } = useTaskStore();

  const reportTypeOptions = useMemo(
    () => [
      { label: t('task.reportTypeApp'), value: 'APP' },
      { label: t('task.reportTypeEdm'), value: 'EDM' },
      { label: t('task.reportTypePaper'), value: 'PAPER' },
      { label: t('task.reportTypePhoto'), value: 'PHOTO' },
    ],
    [t],
  );

  const localizedTaskTypes = useMemo(
    () =>
      taskTypes.map((opt) => ({
        label:
          opt.value === 'CONTRACT'
            ? t('task.contract')
            : opt.value === 'ONETIME'
              ? t('task.onetime')
              : opt.value === 'ESR'
                ? t('task.esr')
                : opt.label,
        value: opt.value,
      })),
    [taskTypes, t],
  );

  const localizedShifts = useMemo(
    () =>
      shifts.map((opt) => {
        const str = String(opt.value);
        let label = opt.label;
        if (str === '早班') label = t('task.shifts.morning');
        else if (str === '午班') label = t('task.shifts.afternoon');
        else if (str === '晚班') label = t('task.shifts.evening');
        else if (str === '大夜班') label = t('task.shifts.night');
        return { label, value: opt.value };
      }),
    [shifts, t],
  );

  const localizedRoutes = useMemo(() => {
    const routeMap: Record<string, string> = {
      第一路: t('task.routes.route1'),
      第二路: t('task.routes.route2'),
      第三路: t('task.routes.route3'),
      第四路: t('task.routes.route4'),
      第五路: t('task.routes.route5'),
      第六路: t('task.routes.route6'),
      第七路: t('task.routes.route7'),
      第八路: t('task.routes.route8'),
      第九路: t('task.routes.route9'),
      第十路: t('task.routes.route10'),
      第十一路: t('task.routes.route11'),
    };
    return routes.map((opt) => ({
      label: routeMap[String(opt.value)] ?? opt.label,
      value: opt.value,
    }));
  }, [routes, t]);

  const localizedContents = useMemo(() => {
    const contentMap: Record<string, string> = {
      P: t('task.contents.P'),
      RESIDUAL: t('task.contents.RESIDUAL'),
      SPOT: t('task.contents.SPOT'),
      R: t('task.contents.R'),
      S: t('task.contents.S'),
      STERILIZE: t('task.contents.STERILIZE'),
      TERMITE: t('task.contents.TERMITE'),
      FIRE_ANT: t('task.contents.FIRE_ANT'),
      BED_BUG: t('task.contents.BED_BUG'),
      VEHICLE_MAINTENANCE: t('task.contents.VEHICLE_MAINTENANCE'),
      TRAINING: t('task.contents.TRAINING'),
      TRAINING_MEETING: t('task.contents.TRAINING'),
      OTHER: t('task.contents.OTHER'),
    };
    return contents.map((opt) => ({
      label: contentMap[String(opt.value)] ?? opt.label,
      value: opt.value,
    }));
  }, [contents, t]);

  // Fetch customer groups for cascading group → branch
  // 主任只能替自己負責的群組新增任務，所以集團／分店只列自己群組的客戶
  const isLeader = useUserStore((state) => state.user?.role === 'LEADER');
  const { data: customerGroups = [] } = useCustomerGroups({ ownRegionsOnly: isLeader });
  const [localCustomerGroups, setLocalCustomerGroups] = useState<CustomerGroup[]>([]);

  const mergedCustomerGroups = useMemo(() => {
    const map = new Map<string, CustomerGroup>();
    for (const g of customerGroups) {
      map.set(g.id, { ...g, branches: [...g.branches] });
    }
    for (const lg of localCustomerGroups) {
      if (map.has(lg.id)) {
        const existing = map.get(lg.id)!;
        const branchMap = new Map(existing.branches.map((b) => [b.id, b]));
        for (const b of lg.branches) {
          branchMap.set(b.id, b);
        }
        existing.branches = Array.from(branchMap.values());
      } else {
        map.set(lg.id, lg);
      }
    }

    // 確保編輯時 initialData 帶有的集團與分店名稱能正確代入選項，避免顯示流水號 ID
    if (initialData?.groupId) {
      const gName =
        initialData.groupName && !initialData.groupName.startsWith('group-')
          ? initialData.groupName
          : undefined;
      const bName =
        initialData.branchName && !initialData.branchName.startsWith('branch-')
          ? initialData.branchName
          : undefined;

      if (map.has(initialData.groupId)) {
        const existing = map.get(initialData.groupId)!;
        if (gName && (!existing.name || existing.name.startsWith('group-'))) {
          existing.name = gName;
        }
        if (initialData.branchId) {
          const bIndex = existing.branches.findIndex((b) => b.id === initialData.branchId);
          if (bIndex === -1) {
            existing.branches.push({
              id: initialData.branchId,
              groupId: initialData.groupId,
              name: bName || initialData.branchName || initialData.branchId,
              address: '',
              contactName: '',
              contactPhone: '',
              requiredLicenses: [],
            });
          } else if (
            bName &&
            (!existing.branches[bIndex]!.name ||
              existing.branches[bIndex]!.name.startsWith('branch-'))
          ) {
            existing.branches[bIndex]!.name = bName;
          }
        }
      } else {
        map.set(initialData.groupId, {
          id: initialData.groupId,
          name: gName || initialData.groupName || initialData.groupId,
          branches: initialData.branchId
            ? [
                {
                  id: initialData.branchId,
                  groupId: initialData.groupId,
                  name: bName || initialData.branchName || initialData.branchId,
                  address: '',
                  contactName: '',
                  contactPhone: '',
                  requiredLicenses: [],
                },
              ]
            : [],
        });
      }
    }

    return Array.from(map.values());
  }, [customerGroups, initialData, localCustomerGroups]);

  // Fetch employees for alert context
  const { data: employeeData } = useEmployeeList({ page: 1, pageSize: 500 });
  const employees = useMemo(() => employeeData?.list ?? [], [employeeData]);

  // Fetch existing tasks for alert context (same date)
  const watchDate = Form.useWatch('date', form);
  const watchGroupId = Form.useWatch('groupId', form);
  const watchBranchId = Form.useWatch('branchId', form);
  const watchRegionId: string | undefined = Form.useWatch('regionId', form);
  const assigneesValue: string[] = Form.useWatch('assignees', form) ?? [];
  const contentsValue: TaskContent[] = Form.useWatch('contents', form) ?? [];
  const timeModeValue: TimeMode | undefined = Form.useWatch('timeMode', form);
  const isFlexible = timeModeValue === 'FLEXIBLE';
  const currentDate = watchDate ? dayjs(watchDate).format('YYYY-MM-DD') : undefined;
  const activeGroupId = watchGroupId || selectedGroupId;

  const { data: existingTaskData } = useTaskList({
    page: 1,
    pageSize: 200,
    startDate: currentDate,
    endDate: currentDate,
  });
  // 預檢用的既有任務：要排除「正在編輯的這一筆」本身（否則會和自己重複排班），也排除已取消的任務
  const editingTaskId = mode === 'edit' ? initialData?.id : undefined;
  const existingTasks = useMemo(
    () =>
      (existingTaskData?.list ?? []).filter(
        (task) => task.id !== editingTaskId && task.status !== 'CANCELLED',
      ),
    [existingTaskData, editingTaskId],
  );

  // 國定假日列表，用於日期選擇器紅字標示
  const holidays: string[] = HOLIDAYS_2026;

  // Compute branches based on selected group
  const branchOptions = useMemo(() => {
    if (!activeGroupId) return [];
    const group = mergedCustomerGroups.find((g: CustomerGroup) => g.id === activeGroupId);
    if (!group) return [];
    return group.branches.map((b) => ({
      label: getBranchLabel(b.name, t('customer.noBranch')),
      value: b.id,
    }));
  }, [activeGroupId, mergedCustomerGroups, t]);

  // Group options from customer groups
  const groupOptions = useMemo(() => {
    return mergedCustomerGroups.map((g: CustomerGroup) => ({
      label: g.name,
      value: g.id,
    }));
  }, [mergedCustomerGroups]);

  const selectedBranch = useMemo(() => {
    if (!activeGroupId || !watchBranchId) return undefined;
    const group = mergedCustomerGroups.find((g: CustomerGroup) => g.id === activeGroupId);
    return group?.branches.find((b) => b.id === watchBranchId);
  }, [activeGroupId, watchBranchId, mergedCustomerGroups]);

  const detectedRegion = useMemo(() => {
    if (!selectedBranch) return undefined;
    return getRegionByAddress(selectedBranch.address || selectedBranch.name);
  }, [selectedBranch]);

  // Compute required licenses from selected branch
  const requiredLicenses = useMemo(() => {
    return selectedBranch?.requiredLicenses ?? [];
  }, [selectedBranch]);

  const currentGroupName = useMemo(() => {
    if (!activeGroupId) return '';
    const group = mergedCustomerGroups.find((g: CustomerGroup) => g.id === activeGroupId);
    return group?.name || '';
  }, [activeGroupId, mergedCustomerGroups]);

  const handleQuickCreateSuccess = useCallback(
    (createdCustomer: Customer) => {
      const targetBranchId = createdCustomer.branchId || createdCustomer.id;
      const newBranch = {
        id: targetBranchId,
        groupId: createdCustomer.groupId,
        name: createdCustomer.branchName,
        address: createdCustomer.address,
        contactName: createdCustomer.contactName,
        contactPhone: createdCustomer.contactPhone,
        requiredLicenses: createdCustomer.requiredLicenses || [],
      };
      setLocalCustomerGroups((prev) => {
        const idx = prev.findIndex(
          (g) => g.id === createdCustomer.groupId || g.name === createdCustomer.groupName,
        );
        if (idx !== -1) {
          const updated = [...prev];
          const existing = updated[idx]!;
          updated[idx] = {
            ...existing,
            branches: [...existing.branches.filter((b) => b.id !== targetBranchId), newBranch],
          };
          return updated;
        }
        return [
          {
            id: createdCustomer.groupId,
            name: createdCustomer.groupName,
            branches: [newBranch],
          },
          ...prev,
        ];
      });

      setSelectedGroupId(createdCustomer.groupId);
      form.setFieldsValue({
        groupId: createdCustomer.groupId,
        branchId: targetBranchId,
      });
      setGroupSearchText('');
      setBranchSearchText('');
    },
    [form],
  );

  interface RawTaskData extends Partial<Task> {
    customer?: { id: string; groupId?: string };
    assignedEmployees?: { id: string; name?: string }[];
    content?: string;
    shiftType?: Task['shift'];
    reportRemarks?: string;
    uploadedPhotos?: { id: string; filename?: string; url?: string; size?: number }[];
  }

  // Form initial values
  const defaultFormValues = useMemo(() => {
    if (initialData) {
      const raw = initialData as unknown as RawTaskData;
      const assigneesList: string[] = Array.isArray(raw.assignees)
        ? raw.assignees.map((a) => (typeof a === 'string' ? a : a.employeeId))
        : Array.isArray(raw.assignedEmployees)
          ? raw.assignedEmployees.map((a) => a.id)
          : [];

      const contentsList = Array.isArray(raw.contents)
        ? raw.contents
        : raw.content
          ? [raw.content]
          : [];

      return {
        groupId: raw.groupId ?? raw.customer?.groupId,
        branchId: raw.branchId ?? raw.customer?.id,
        taskType: raw.taskType,
        date: raw.date ? dayjs(raw.date) : undefined,
        startTime: raw.startTime,
        endTime: raw.endTime,
        timeMode: initialData.timeMode ?? 'FIXED',
        timeRemark: initialData.timeRemark,
        headcount: raw.headcount,
        shift: raw.shift ?? raw.shiftType,
        regionId: raw.regionId,
        route: raw.route,
        contents: contentsList,
        otherContentNote: raw.otherContentNote,
        assignees: assigneesList,
        remarks: raw.remarks,
        isMakeup: Boolean(raw.isMakeup),
        originalDate: raw.originalDate ? dayjs(raw.originalDate) : undefined,
        makeupReason: raw.makeupReason,
        photoCount: raw.photoCount,
        reportTypes:
          raw.reportTypes && raw.reportTypes.length > 0
            ? raw.reportTypes
            : raw.requirePhotos
              ? ['PHOTO']
              : [],
        photos:
          raw.photos ??
          raw.uploadedPhotos?.map((p) => ({
            uid: p.id,
            name: p.filename || p.id,
            url: p.url,
            size: p.size,
          })) ??
          [],
        reportNotes: raw.reportNotes ?? raw.reportRemarks ?? '',
      };
    }
    return {
      taskType: 'CONTRACT',
      timeMode: 'FIXED',
      headcount: 1,
      shift: shifts[0]?.value as string,
      route: undefined,
      contents: [],
      isMakeup: false,
      photoCount: undefined,
      reportTypes: [],
      photos: [],
      reportNotes: '',
    };
  }, [initialData, shifts, routes]);

  // Handle group change: clear branch
  const handleGroupChange = useCallback(
    (groupId: string) => {
      setSelectedGroupId(groupId);
      const group = mergedCustomerGroups.find((g: CustomerGroup) => g.id === groupId);
      const onlyBranch = group?.branches.length === 1 ? group.branches[0] : undefined;
      const onlyNoBranchId = onlyBranch && !onlyBranch.name?.trim() ? onlyBranch.id : undefined;
      form.setFieldsValue({ branchId: onlyNoBranchId });
    },
    [form, mergedCustomerGroups],
  );

  // Holiday date cell render for DatePicker
  const dateRender = useCallback(
    (current: Dayjs) => {
      const dateStr = current.format('YYYY-MM-DD');
      const isHol = isHoliday(dateStr, holidays);
      return (
        <div className="ant-picker-cell-inner" style={{ color: isHol ? '#ff4d4f' : undefined }}>
          {current.date()}
        </div>
      );
    },
    [holidays],
  );

  // Build TaskFormData from form values
  const buildFormData = useCallback((): TaskFormData | null => {
    const values = form.getFieldsValue(true);
    if (!values.groupId || !values.branchId) return null;

    const isOther = values.contents?.includes('OTHER') || values.contents?.includes('其他');

    const isFullyStaffed =
      Array.isArray(values.assignees) &&
      values.assignees.length > 0 &&
      values.assignees.length >= (values.headcount ?? 1);
    const isFlexibleTask = values.timeMode === 'FLEXIBLE';
    const hasDate = Boolean(values.date);
    const hasTime = isFlexibleTask || Boolean(values.startTime || values.endTime);
    const computedStatus: TaskStatus =
      isFullyStaffed && hasDate && hasTime ? 'SCHEDULED' : 'UNSCHEDULED';

    const isPhotoChecked =
      Array.isArray(values.reportTypes) && values.reportTypes.includes('PHOTO');

    const selectedGroup = mergedCustomerGroups.find((g) => g.id === values.groupId);
    const selectedBranchObj = selectedGroup?.branches.find((b) => b.id === values.branchId);
    const groupName =
      selectedGroup?.name ||
      (initialData && initialData.groupId === values.groupId ? initialData.groupName : undefined);
    const branchName =
      selectedBranchObj?.name ||
      (initialData && initialData.branchId === values.branchId
        ? initialData.branchName
        : undefined);

    return {
      groupId: values.groupId,
      groupName,
      branchId: values.branchId,
      branchName,
      taskType: values.taskType || 'CONTRACT',
      date: values.date ? dayjs(values.date).format('YYYY-MM-DD') : '',
      startTime: isFlexibleTask ? '' : values.startTime || '',
      endTime: isFlexibleTask ? '' : values.endTime || '',
      timeMode: isFlexibleTask ? 'FLEXIBLE' : 'FIXED',
      timeRemark: isFlexibleTask ? values.timeRemark : undefined,
      headcount: values.headcount ?? 1,
      // 真後端：選轄區，班別由後端依轄區決定；模擬資料沒有轄區，維持選班別
      regionId: isRealApi ? values.regionId : undefined,
      shift: isRealApi ? undefined : values.shift || (shifts[0]?.value as string) || '早班',
      route: values.route ?? '',
      contents: values.contents ?? [],
      otherContentNote: isOther ? values.otherContentNote : undefined,
      // 循環任務建立時，指派人員只會套用到第一筆（其餘筆建好後再逐筆指派）
      assignees: values.assignees ?? [],
      remarks: values.remarks,
      isMakeup: Boolean(values.isMakeup),
      originalDate:
        values.isMakeup && values.originalDate
          ? dayjs(values.originalDate).format('YYYY-MM-DD')
          : undefined,
      makeupReason: values.isMakeup ? values.makeupReason : undefined,
      requirePhotos: isPhotoChecked,
      photoCount: undefined,
      reportTypes: values.reportTypes ?? [],
      photos: isPhotoChecked ? (values.photos ?? []) : [],
      reportNotes: values.reportNotes,
      recurrence: enableRecurrence && mode === 'create' ? recurrenceRule : undefined,
      status: computedStatus,
    };
  }, [form, enableRecurrence, recurrenceRule, shifts, mode]);

  // Submit form data after all checks pass
  const submitFormData = useCallback(
    async (formData: TaskFormData) => {
      setSubmitting(true);
      try {
        await onSubmit(formData);
      } finally {
        setSubmitting(false);
      }
    },
    [onSubmit],
  );

  // Handle recurrence modify scope confirmation
  const handleModifyScopeConfirm = useCallback(
    async (scope: RecurrenceModifyScope) => {
      setShowModifyScope(false);
      if (!pendingFormData) return;

      const dataWithScope = {
        ...pendingFormData,
        recurrenceModifyScope: scope,
      };

      await submitFormData(dataWithScope as TaskFormData);
      setPendingFormData(null);
    },
    [pendingFormData, submitFormData],
  );

  // Handle recurrence modify scope cancel
  const handleModifyScopeCancel = useCallback(() => {
    setShowModifyScope(false);
    setPendingFormData(null);
  }, []);

  // 排班警示確認：使用者確認後直接儲存（若為週期任務則接著詢問修改範圍）
  const handleAlertConfirm = useCallback(() => {
    setShowAlertConfirm(false);
    setPendingAlertViolations([]);
    if (!pendingFormData) return;

    if (isRecurringTask) {
      setShowModifyScope(true);
      return;
    }

    submitFormData(pendingFormData);
    setPendingFormData(null);
  }, [pendingFormData, isRecurringTask, submitFormData]);

  // 排班警示取消：返回表單修改，不儲存
  const handleAlertCancel = useCallback(() => {
    setShowAlertConfirm(false);
    setPendingAlertViolations([]);
    setPendingFormData(null);
  }, []);

  // 表單送出處理：先執行前端警示規則預檢，有違規時顯示警告訊息後照常送出
  const handleFinish = useCallback(async () => {
    const formData = buildFormData();
    if (!formData) return;

    // 新增模式下禁止排定過去時間之任務
    if (mode === 'create' && formData.date) {
      const selectedDate = dayjs(formData.date).startOf('day');
      const today = dayjs().startOf('day');
      if (selectedDate.isBefore(today)) {
        message.error(t('task.pastDateError'));
        return;
      }
      if (selectedDate.isSame(today) && formData.startTime) {
        const [h, m] = formData.startTime.split(':').map(Number);
        const taskStartTime = dayjs()
          .hour(h ?? 0)
          .minute(m ?? 0)
          .second(0);
        if (taskStartTime.isBefore(dayjs())) {
          message.error(t('task.pastTimeError'));
          return;
        }
      }
    }

    // 當已填寫日期與時間時，執行排班預檢（含人數不足、證照不符、連續上班等）
    if (
      formData.date &&
      (formData.startTime || formData.endTime || formData.timeMode === 'FLEXIBLE')
    ) {
      const alertContext: AlertContext = {
        employees,
        existingTasks,
        customerLicenses: requiredLicenses,
        holidays,
      };

      const result = runAlertChecks(formData, alertContext);

      // 有違規時彈出確認視窗，待使用者確認後才繼續送出（不再直接存檔）
      if (!result.isValid) {
        setStoreAlertResults(result);
        setPendingFormData(formData);
        setPendingAlertViolations(result.violations.map((v) => v.message));
        setShowAlertConfirm(true);
        return;
      }
    }

    // 若正在編輯週期任務實例，送出前先詢問修改範圍
    if (isRecurringTask) {
      setPendingFormData(formData);
      setShowModifyScope(true);
      return;
    }

    // 無違規且非週期任務編輯 → 直接送出
    await submitFormData(formData);
  }, [
    buildFormData,
    mode,
    t,
    employees,
    existingTasks,
    requiredLicenses,
    holidays,
    isRecurringTask,
    submitFormData,
    setStoreAlertResults,
  ]);

  // 全部清除
  const handleClearAll = useCallback(() => {
    form.resetFields();
    setSelectedGroupId(undefined);
    setEnableRecurrence(false);
    setRecurrenceRule(DEFAULT_RECURRENCE_RULE);
    setStoreAlertResults(null);
  }, [form, setStoreAlertResults]);

  const showOtherContentNote =
    contentsValue.includes('OTHER') || (contentsValue as string[]).includes('其他');

  return (
    <div data-testid="task-form" style={{ padding: '4px 0' }}>
      <Form form={form} layout="vertical" onFinish={handleFinish} initialValues={defaultFormValues}>
        <Row gutter={[16, 16]}>
          {/* 左欄：基本資訊 ＋ 排程循環 */}
          <Col xs={24} lg={12}>
            {/* 區塊 1: 基本任務資訊 */}
            <Card
              size="small"
              title={t('task.basicInfo')}
              style={{ marginBottom: 16, borderRadius: 8 }}
            >
              <Row gutter={12}>
                <Col span={12}>
                  <Form.Item
                    name="groupId"
                    label={t('task.group')}
                    rules={[{ required: true, message: t('task.groupRequired') }]}
                  >
                    <Select
                      placeholder={t('task.groupSearchPlaceholder')}
                      options={groupOptions}
                      onChange={handleGroupChange}
                      showSearch
                      searchValue={groupSearchText}
                      onSearch={setGroupSearchText}
                      filterOption={(input, option) =>
                        String(option?.label ?? '')
                          .toLowerCase()
                          .includes(input.toLowerCase())
                      }
                      aria-label={t('task.group')}
                      popupRender={(menu) => (
                        <>
                          {menu}
                          <Divider style={{ margin: '8px 0' }} />
                          <div style={{ padding: '0 8px 4px' }}>
                            <Button
                              type="dashed"
                              icon={<PlusOutlined />}
                              block
                              onClick={() => {
                                setQuickCreateIsNewGroup(true);
                                setQuickCreateOpen(true);
                              }}
                              data-testid="quick-create-group-btn"
                              style={{ textAlign: 'left', display: 'flex', alignItems: 'center' }}
                            >
                              {groupSearchText?.trim()
                                ? `建立新集團／公司「${groupSearchText.trim()}」`
                                : '建立新客戶集團／公司與分店'}
                            </Button>
                          </div>
                        </>
                      )}
                    />
                  </Form.Item>
                </Col>
                <Col span={12}>
                  <Form.Item
                    name="branchId"
                    label={t('task.branch')}
                    rules={[{ required: true, message: t('task.branchRequired') }]}
                  >
                    <Select
                      placeholder={
                        activeGroupId
                          ? t('task.branchSearchPlaceholder')
                          : t('task.selectGroupFirst')
                      }
                      options={branchOptions}
                      disabled={!activeGroupId}
                      showSearch
                      searchValue={branchSearchText}
                      onSearch={setBranchSearchText}
                      filterOption={(input, option) =>
                        String(option?.label ?? '')
                          .toLowerCase()
                          .includes(input.toLowerCase())
                      }
                      aria-label={t('task.branch')}
                      popupRender={(menu) => (
                        <>
                          {menu}
                          <Divider style={{ margin: '8px 0' }} />
                          <div style={{ padding: '0 8px 4px' }}>
                            <Button
                              type="dashed"
                              icon={<PlusOutlined />}
                              block
                              disabled={!activeGroupId}
                              onClick={() => {
                                setQuickCreateIsNewGroup(false);
                                setQuickCreateOpen(true);
                              }}
                              data-testid="quick-create-branch-btn"
                              style={{ textAlign: 'left', display: 'flex', alignItems: 'center' }}
                            >
                              {branchSearchText?.trim()
                                ? `為「${currentGroupName}」新增分店「${branchSearchText.trim()}」`
                                : `為「${currentGroupName}」新增分店`}
                            </Button>
                          </div>
                        </>
                      )}
                    />
                  </Form.Item>
                </Col>
              </Row>

              {selectedBranch && (selectedBranch.regions?.length || detectedRegion) && (
                <div
                  style={{
                    marginTop: -8,
                    marginBottom: 12,
                    padding: '4px 8px',
                    background: '#f8fafc',
                    borderRadius: 6,
                  }}
                >
                  <Text type="secondary" style={{ fontSize: 13 }}>
                    責任轄區歸屬：
                    {selectedBranch.regions?.length ? (
                      selectedBranch.regions.map((name) => (
                        <Tag key={name} color={getGroupColor(name)} style={{ marginLeft: 6 }}>
                          {name}
                        </Tag>
                      ))
                    ) : (
                      <Tag color="geekblue" style={{ marginLeft: 6 }}>
                        {detectedRegion ? REGION_NAMES_MAP[detectedRegion] : ''}
                      </Tag>
                    )}
                  </Text>
                </div>
              )}

              <Form.Item
                name="taskType"
                label={t('task.taskType')}
                rules={[{ required: true, message: t('task.taskTypeRequired') }]}
                style={{ marginBottom: 8 }}
              >
                <TaskTypeCheckboxGroup options={localizedTaskTypes} />
              </Form.Item>
            </Card>

            {/* 區塊 1.5: 任務時間類型（固定／彈性） */}
            <Card
              size="small"
              title={t('task.timeModeSection')}
              style={{ marginBottom: 16, borderRadius: 8 }}
            >
              <Form.Item name="timeMode" style={{ marginBottom: isFlexible ? 12 : 0 }}>
                <Radio.Group
                  onChange={(e) => {
                    // 切到彈性時清掉已填的開始/結束時間，避免隱藏欄位殘留舊值
                    if (e.target.value === 'FLEXIBLE') {
                      form.setFieldsValue({ startTime: undefined, endTime: undefined });
                    }
                  }}
                >
                  <Radio.Button value="FIXED">{t('task.timeModeFixed')}</Radio.Button>
                  <Radio.Button value="FLEXIBLE">{t('task.timeModeFlexible')}</Radio.Button>
                </Radio.Group>
              </Form.Item>
              {isFlexible && (
                <>
                  <Text type="secondary" style={{ display: 'block', marginBottom: 12 }}>
                    {t('task.timeModeFlexibleHint')}
                  </Text>
                  <Form.Item
                    name="timeRemark"
                    label={t('task.timeRemark')}
                    style={{ marginBottom: 0 }}
                  >
                    <Input maxLength={100} placeholder={t('task.timeRemarkPlaceholder')} />
                  </Form.Item>
                </>
              )}
            </Card>

            {/* 區塊 2: 排程與循環頻率 */}
            <Card size="small" title={t('task.scheduleAndRecurrence')} style={{ borderRadius: 8 }}>
              <Row gutter={12}>
                <Col span={12}>
                  {isRealApi ? (
                    <Form.Item
                      name="regionId"
                      label={t('task.region')}
                      rules={[{ required: true, message: t('task.regionRequired') }]}
                    >
                      <TaskRegionSelect branch={selectedBranch} />
                    </Form.Item>
                  ) : (
                    <Form.Item
                      name="shift"
                      label={t('task.shift')}
                      rules={[{ required: true, message: t('task.shiftRequired') }]}
                    >
                      <Select
                        placeholder={t('task.shiftPlaceholder')}
                        options={localizedShifts}
                        showSearch
                        optionFilterProp="label"
                        aria-label={t('task.shift')}
                      />
                    </Form.Item>
                  )}
                </Col>
                <Col span={12}>
                  <Form.Item name="route" label={t('task.route')}>
                    <Select
                      placeholder={t('task.routePlaceholder')}
                      options={localizedRoutes}
                      allowClear
                      showSearch
                      optionFilterProp="label"
                      aria-label={t('task.route')}
                    />
                  </Form.Item>
                </Col>
              </Row>

              <Form.Item
                name="date"
                label={t('task.date')}
                rules={[
                  {
                    validator: (_, value) => {
                      if (mode === 'create' && value) {
                        const selectedDate = dayjs(value).startOf('day');
                        const today = dayjs().startOf('day');
                        if (selectedDate.isBefore(today)) {
                          return Promise.reject(new Error(t('task.pastDateError')));
                        }
                      }
                      return Promise.resolve();
                    },
                  },
                ]}
              >
                <DatePicker
                  style={{ width: '100%' }}
                  format="YYYY-MM-DD"
                  placeholder={t('task.selectDatePlaceholder')}
                  disabledDate={(current) =>
                    mode === 'create'
                      ? Boolean(current && current.isBefore(dayjs().startOf('day')))
                      : false
                  }
                  cellRender={(current) => {
                    if (typeof current === 'number' || typeof current === 'string') {
                      return <div className="ant-picker-cell-inner">{current}</div>;
                    }
                    return dateRender(current as Dayjs);
                  }}
                  aria-label={t('task.taskDate')}
                />
              </Form.Item>
              <Text
                type="secondary"
                style={{ display: 'block', marginTop: -8, marginBottom: 12, fontSize: 12 }}
              >
                {t('task.dateExtra')}
              </Text>

              {!isFlexible && (
                <>
                  <Row gutter={12}>
                    <Col span={12}>
                      <Form.Item
                        name="startTime"
                        label={t('task.startTime')}
                        dependencies={['date']}
                        rules={[
                          {
                            validator: (_, value) => {
                              if (mode === 'create' && value) {
                                const dateVal = form.getFieldValue('date');
                                if (dateVal && dayjs(dateVal).isSame(dayjs(), 'day')) {
                                  const [h, m] = value.split(':').map(Number);
                                  const taskStartTime = dayjs()
                                    .hour(h ?? 0)
                                    .minute(m ?? 0)
                                    .second(0);
                                  if (taskStartTime.isBefore(dayjs())) {
                                    return Promise.reject(new Error(t('task.pastTimeError')));
                                  }
                                }
                              }
                              return Promise.resolve();
                            },
                          },
                        ]}
                      >
                        <TimeSelect aria-label={t('task.startTime')} />
                      </Form.Item>
                    </Col>
                    <Col span={12}>
                      <Form.Item name="endTime" label={t('task.endTime')}>
                        <TimeSelect aria-label={t('task.endTime')} />
                      </Form.Item>
                    </Col>
                  </Row>
                  <Text
                    type="secondary"
                    style={{ display: 'block', marginTop: -8, marginBottom: 12, fontSize: 12 }}
                  >
                    {t('task.overnightHint')}
                  </Text>
                </>
              )}

              <Divider style={{ margin: '12px 0' }} />

              {/* 改期補做設定 */}
              <div
                style={{
                  marginBottom: 16,
                  padding: '10px 12px',
                  background: '#fffbe6',
                  borderRadius: 6,
                  border: '1px solid #ffe58f',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: 8,
                  }}
                >
                  <Space size={6} align="center">
                    <span style={{ fontWeight: 600, fontSize: 13, color: '#d48806' }}>
                      {t('task.isMakeup')}
                    </span>
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      ({t('task.isMakeupHint')})
                    </Text>
                  </Space>
                  <Form.Item name="isMakeup" valuePropName="checked" noStyle>
                    <Switch size="small" aria-label={t('task.isMakeup')} />
                  </Form.Item>
                </div>

                <Form.Item
                  noStyle
                  shouldUpdate={(prevValues, currentValues) =>
                    prevValues.isMakeup !== currentValues.isMakeup
                  }
                >
                  {({ getFieldValue }) =>
                    getFieldValue('isMakeup') ? (
                      <Row gutter={10} style={{ marginTop: 10 }}>
                        <Col span={12}>
                          <Form.Item
                            name="originalDate"
                            label={t('task.originalDate')}
                            rules={[{ required: true, message: t('task.originalDatePlaceholder') }]}
                            style={{ marginBottom: 0 }}
                          >
                            <DatePicker
                              style={{ width: '100%' }}
                              format="YYYY-MM-DD"
                              placeholder={t('task.originalDatePlaceholder')}
                              aria-label={t('task.originalDate')}
                            />
                          </Form.Item>
                        </Col>
                        <Col span={12}>
                          <Form.Item
                            name="makeupReason"
                            label={t('task.makeupReason')}
                            style={{ marginBottom: 0 }}
                          >
                            <Input
                              placeholder={t('task.makeupReasonPlaceholder')}
                              aria-label={t('task.makeupReason')}
                            />
                          </Form.Item>
                        </Col>
                      </Row>
                    ) : null
                  }
                </Form.Item>
              </div>

              <Form.Item label={t('task.recurrence')} required style={{ marginBottom: 8 }}>
                <Radio.Group
                  value={enableRecurrence ? 'yes' : 'no'}
                  onChange={(e) => setEnableRecurrence(e.target.value === 'yes')}
                  disabled={mode === 'edit'}
                  style={{ marginBottom: enableRecurrence ? 12 : 0 }}
                >
                  <Radio.Button value="no">{t('task.noRecurrence')}</Radio.Button>
                  <Radio.Button value="yes">{t('task.hasRecurrence')}</Radio.Button>
                </Radio.Group>

                {enableRecurrence && (
                  <div
                    style={{
                      marginTop: 12,
                      padding: '12px 14px',
                      background: '#fafafa',
                      borderRadius: 6,
                      border: '1px solid #f0f0f0',
                    }}
                  >
                    <RecurrenceEditor
                      value={recurrenceRule}
                      onChange={setRecurrenceRule}
                      startDate={currentDate}
                      disabled={mode === 'edit'}
                    />
                    {mode === 'create' && (
                      <Text
                        type="secondary"
                        style={{ fontSize: 12, display: 'block', marginTop: 8 }}
                      >
                        指派人員只會套用到第一筆，其餘筆請建立後在班表上逐筆拖曳指派。
                      </Text>
                    )}
                  </div>
                )}
              </Form.Item>
            </Card>
          </Col>

          {/* 右欄：內容與指派 ＋ 備註 */}
          <Col xs={24} lg={12}>
            {/* 區塊 3: 內容與指派人員 */}
            <Card
              size="small"
              title={t('task.contentAndAssignees')}
              style={{ marginBottom: 16, borderRadius: 8 }}
            >
              <Form.Item
                name="contents"
                label={t('task.content')}
                rules={[{ required: true, message: t('task.contentRequired'), type: 'array' }]}
              >
                <Checkbox.Group options={localizedContents} />
              </Form.Item>

              {showOtherContentNote && (
                <Form.Item
                  name="otherContentNote"
                  label={t('task.otherContentNote')}
                  rules={[{ required: true, message: t('task.otherContentNoteRequired') }]}
                >
                  <Input
                    placeholder={t('task.otherContentNotePlaceholder')}
                    aria-label={t('task.otherContentNote')}
                  />
                </Form.Item>
              )}

              <Form.Item name="headcount" label={t('task.headcount')}>
                <InputNumber
                  min={1}
                  max={50}
                  style={{ width: '100%' }}
                  placeholder={t('task.headcountPlaceholder')}
                  aria-label={t('task.headcount')}
                />
              </Form.Item>

              <Form.Item name="assignees" label={t('task.assigneesSelection')}>
                <EmployeeSelect
                  value={assigneesValue}
                  onChange={(ids) => form.setFieldValue('assignees', ids)}
                  date={currentDate}
                  requiredLicenses={requiredLicenses}
                  taskRegion={watchRegionId}
                />
              </Form.Item>
            </Card>

            {/* 區塊 4: 施作回報與照片要求 */}
            <Card
              size="small"
              title={t('task.reportSection')}
              style={{ marginBottom: 16, borderRadius: 8 }}
            >
              <Form.Item name="reportTypes" label={t('task.reportTypes')}>
                <Checkbox.Group options={reportTypeOptions} />
              </Form.Item>

              <Form.Item
                noStyle
                shouldUpdate={(prevValues, currentValues) =>
                  prevValues.reportTypes !== currentValues.reportTypes
                }
              >
                {({ getFieldValue }) => {
                  const currentReportTypes: string[] = getFieldValue('reportTypes') || [];
                  const isPhotoChecked = currentReportTypes.includes('PHOTO');

                  if (!isPhotoChecked) return null;

                  return null;
                }}
              </Form.Item>

              <Form.Item
                name="reportNotes"
                label={t('task.reportNotes')}
                style={{ marginBottom: 0 }}
              >
                <Input
                  placeholder={t('task.reportNotesPlaceholder')}
                  aria-label={t('task.reportNotes')}
                />
              </Form.Item>
            </Card>

            {/* 區塊 5: 備註說明 */}
            <Card size="small" title={t('task.remarksSection')} style={{ borderRadius: 8 }}>
              <Form.Item name="remarks" style={{ marginBottom: 0 }}>
                <TextArea
                  rows={3}
                  maxLength={500}
                  showCount
                  placeholder={t('task.remarksPlaceholder')}
                  aria-label={t('task.remarks')}
                />
              </Form.Item>
            </Card>
          </Col>
        </Row>

        <Divider style={{ margin: '16px 0' }} />

        {/* Form Actions：取消在左，儲存（確認）在右 */}
        <Form.Item style={{ marginBottom: 0 }}>
          <Space style={{ width: '100%', justifyContent: 'flex-end' }}>
            <Button htmlType="button" onClick={handleClearAll} aria-label={t('common.clearAll')}>
              {t('common.clearAll')}
            </Button>
            <Button htmlType="button" onClick={onCancel} aria-label={t('common.cancel')}>
              {t('common.cancel')}
            </Button>
            <Button
              type="primary"
              htmlType="submit"
              loading={submitting}
              aria-label={t('common.save')}
            >
              {t('common.save')}
            </Button>
          </Space>
        </Form.Item>
      </Form>

      {/* Recurrence Modify Scope Dialog */}
      <RecurrenceModifyScopeDialog
        open={showModifyScope}
        onConfirm={handleModifyScopeConfirm}
        onCancel={handleModifyScopeCancel}
      />

      {/* Alert Violation Confirm Dialog */}
      <AlertConfirmDialog
        open={showAlertConfirm}
        violationMessages={pendingAlertViolations}
        onConfirm={handleAlertConfirm}
        onCancel={handleAlertCancel}
      />

      {/* Quick Create Customer Group & Branch Dialog */}
      <QuickCreateCustomerModal
        open={quickCreateOpen}
        initialGroupId={selectedGroupId}
        initialGroupName={quickCreateIsNewGroup ? groupSearchText.trim() : currentGroupName}
        initialBranchName={branchSearchText.trim()}
        isNewGroup={quickCreateIsNewGroup}
        onClose={() => setQuickCreateOpen(false)}
        onSuccess={handleQuickCreateSuccess}
      />
    </div>
  );
};

export default TaskForm;
