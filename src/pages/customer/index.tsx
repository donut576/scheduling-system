import { useCallback, useState, useMemo } from 'react';
import type { FC } from 'react';
import {
  Avatar,
  Button,
  Card,
  Form,
  Input,
  Select,
  Space,
  Tag,
  message,
  Modal,
  AutoComplete,
} from 'antd';
import { PlusOutlined, DeleteOutlined } from '@ant-design/icons';
import { useTranslation } from 'react-i18next';
import BaseTable, { type ColumnDef, type QueryResult } from '@/components/base/BaseTable';
import BaseSearchForm, { type SearchFieldConfig } from '@/components/base/BaseSearchForm';
import BaseModal from '@/components/base/BaseModal';
import { GeocodePanel, GeocodeStatusTag } from '@/components/business/GeocodeStatus';
import {
  useCustomerList,
  useCustomerGroups,
  useCreateCustomer,
  useUpdateCustomer,
  useDeleteCustomer,
} from '@/queries/useCustomerQueries';
import { useUserStore } from '@/stores/useUserStore';
import { usePermissionStore } from '@/stores/usePermissionStore';
import { LICENSE_TYPE_MAP } from '@/constants/licenseTypes';
import { getGroupColor } from '@/utils/groupColor';
import { checkCustomerDuplicate } from '@/utils/customerValidation';
import AddressField from '@/components/business/CityDistrictFields';
import NotifyEmailsField from '@/components/business/NotifyEmailsField';
import { parseEmailList } from '@/utils/emailList';
import type { CustomerListParams, CustomerFormData } from '@/api/customer';
import type { BackupContact, Customer } from '@/types/customer';
import type { PaginatedResponse } from '@/types/common';

const { TextArea } = Input;

/**
 * 客戶資料管理頁面
 * 整合 BaseTable + BaseSearchForm，提供客戶集團/分店資料 CRUD 與搜尋篩選功能
 *
 * Validates: Requirements 10.1, 10.2, 10.3, 10.4
 */

const DEFAULT_FILTERS: CustomerListParams = { page: 1, pageSize: 18 };

/** 表單欄位：備用窗口只有一位（backup）；通知信箱用整段文字輸入（notifyEmailsText），送出時再整理成陣列 */
type CustomerFormValues = CustomerFormData & {
  backup?: Partial<BackupContact>;
  notifyEmailsText?: string;
  /** 手動座標（編輯視窗「地圖定位」區塊），兩個都填才會送出 */
  manualLat?: number;
  manualLng?: number;
};

/** 證照限制下拉選項的代碼：無、需專技、需一般安全衛生6小時、其他（可複選，「無」不能和其他並存） */
type LicenseRestriction = 'NONE' | 'PROFESSIONAL' | 'SAFETY_6HR' | 'CUSTOM';

/** 後端傳來的客戶資料 → 證照限制（複選）的代碼清單；空清單代表「無」 */
function restrictionsOf(record: Customer): LicenseRestriction[] {
  if (record.licenseRestrictions) {
    return record.licenseRestrictions.filter((x): x is LicenseRestriction => x !== 'NONE');
  }
  // 後端沒回 licenseRestrictions（舊資料、示範資料）時，用所需證照與說明推算
  const licenses = record.requiredLicenses ?? [];
  const list: LicenseRestriction[] = [];
  if (licenses.includes('PROFESSIONAL')) list.push('PROFESSIONAL');
  if (licenses.includes('SAFETY_6HR')) list.push('SAFETY_6HR');
  if (
    record.licenseRestrictionNote ||
    licenses.some((lic) => lic !== 'PROFESSIONAL' && lic !== 'SAFETY_6HR')
  ) {
    list.push('CUSTOM');
  }
  return list;
}

/** 「其他」的說明文字：優先用填寫的說明，沒有就列出要求的證照名稱 */
function customRestrictionText(record: Customer, t: (key: string) => string): string {
  return (
    record.licenseRestrictionNote ||
    (record.requiredLicenses ?? [])
      .filter((lic) => lic !== 'PROFESSIONAL' && lic !== 'SAFETY_6HR')
      .map((lic) => LICENSE_TYPE_MAP[lic] ?? lic)
      .join('、') ||
    t('customer.licenseCustom')
  );
}

/** 單一證照限制的顯示文字與標籤顏色 */
function restrictionText(
  record: Customer,
  code: LicenseRestriction,
  t: (key: string) => string,
): { text: string; color?: string } {
  switch (code) {
    case 'PROFESSIONAL':
      return { text: t('customer.licenseProfessional'), color: 'purple' };
    case 'SAFETY_6HR':
      return { text: t('customer.licenseSafety6hr'), color: 'blue' };
    case 'CUSTOM':
      return { text: customRestrictionText(record, t), color: 'orange' };
    default:
      return { text: t('customer.licenseNone') };
  }
}

/** 證照限制的顯示文字（匯出用，多項以「、」分隔） */
function restrictionLabel(record: Customer, t: (key: string) => string): string {
  const list = restrictionsOf(record);
  if (list.length === 0) return t('customer.licenseNone');
  return list.map((code) => restrictionText(record, code, t).text).join('、');
}

/** 證照限制的標籤（列表、卡片共用；複選時並排顯示） */
function renderRestrictionTag(record: Customer, t: (key: string) => string) {
  const list = restrictionsOf(record);
  if (list.length === 0) return <Tag>{t('customer.licenseNone')}</Tag>;
  return (
    <>
      {list.map((code) => {
        const { text, color } = restrictionText(record, code, t);
        return (
          <Tag key={code} color={color}>
            {text}
          </Tag>
        );
      })}
    </>
  );
}

/** 備用窗口清單（新格式 backups；後端若只回舊的單一欄位，也當成一位） */
function backupsOf(record: Customer): BackupContact[] {
  if (record.backups && record.backups.length > 0) return record.backups;
  if (record.backupName) {
    return [
      { name: record.backupName, phone: record.backupPhone ?? '', email: record.backupEmail ?? '' },
    ];
  }
  return [];
}

/** 一位備用窗口的顯示文字：姓名 電話／手機 */
const backupText = (b: BackupContact) => `${b.name} ${b.phone ?? ''}`.trim();

/**
 * 行動裝置（< 768px）卡片檢視渲染函式。
 *
 * Validates: Requirements 16.1
 */
function renderCustomerCard(
  record: Customer,
  onDelete: (record: Customer) => void,
  t: (key: string) => string,
  canDelete = true,
  isStaff = false,
) {
  const avatarColor = getGroupColor(record.regions?.[0] ?? record.groupId ?? record.groupName);
  const notifyCount = record.notifyEmails?.length ?? 0;

  return (
    <Card
      hoverable
      className={`management-card customer-management-card${isStaff ? ' customer-card-fixed' : ''}`}
      data-testid={`customer-card-${record.id}`}
    >
      <Space direction="vertical" size={12} style={{ width: '100%' }}>
        <Space align="start" style={{ justifyContent: 'space-between', width: '100%' }}>
          <Space align="center" style={{ flex: 1, minWidth: 0 }}>
            <Avatar style={{ backgroundColor: avatarColor, flexShrink: 0 }}>
              {record.groupName.slice(0, 1)}
            </Avatar>
            <div style={{ minWidth: 0 }}>
              <div className="management-card-title" title={record.groupName}>
                {record.groupName}
              </div>
              <div className="management-card-subtitle" title={record.branchName}>
                {record.branchName || '\u00A0'}
              </div>
            </div>
          </Space>
          {canDelete && (
            <Button
              type="text"
              danger
              icon={<DeleteOutlined />}
              aria-label={t('customer.deleteCustomer')}
              onClick={(e) => {
                e.stopPropagation();
                onDelete(record);
              }}
            />
          )}
        </Space>
        <div className="management-card-info management-card-address">{record.address}</div>
        <GeocodeStatusTag customer={record} block />
        <div className="management-card-info">
          <div>{`${t('customer.contactName')}：${record.contactName}`}</div>
          <div>{`${t('customer.contactPhoneShort')}：${record.contactPhone}`}</div>
          {record.contactMobile && (
            <div>{`${t('customer.contactMobile')}：${record.contactMobile}`}</div>
          )}
          {/* 員工不顯示信箱（聯絡信箱、通知信箱） */}
          {!isStaff && record.contactEmail && (
            <div>{`${t('customer.contactEmail')}：${record.contactEmail}`}</div>
          )}
          {backupsOf(record).map((b, i) => (
            <div key={`${b.name}-${i}`}>{`${t('customer.backupContact')}：${backupText(b)}`}</div>
          ))}
          {!isStaff && notifyCount > 0 && (
            <div>
              {t('customer.notifyEmails')}：
              {t('customer.notifyEmailsCount').replace('{{count}}', String(notifyCount))}
            </div>
          )}

          <div style={{ marginTop: 4 }}>
            <span>{t('customer.requiredLicenses')}：</span>
            {renderRestrictionTag(record, t)}
          </div>
          <div
            style={{ marginTop: 6, paddingTop: 6, borderTop: '1px dashed #f0f0f0' }}
            className="management-card-note"
          >
            <div>{t('customer.remarks')}：</div>
            <div
              style={{
                minHeight: '2.8em',
                lineHeight: '1.4',
                color: record.remarks ? 'inherit' : '#bfbfbf',
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
              }}
            >
              {record.remarks || '-'}
            </div>
          </div>
        </div>
      </Space>
    </Card>
  );
}

/**
 * 客戶資料管理頁面主元件
 * 負責搜尋條件、分頁、新增/編輯 Modal 與刪除確認的狀態管理
 */
const CustomerPage: FC = () => {
  const { t } = useTranslation();
  const [filters, setFilters] = useState<CustomerListParams>({
    ...DEFAULT_FILTERS,
  });
  const [modalOpen, setModalOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [form] = Form.useForm<CustomerFormValues>();
  // 備用窗口（只有一位）：只要填了其中一欄，姓名、電話／手機、信箱就都要填；整位留白會在送出時略過
  const backupItemRequired = (messageKey: string) => ({
    validator: (_rule: unknown, value?: string) => {
      const item = form.getFieldValue('backup') as Partial<BackupContact> | undefined;
      const anyFilled =
        !!item && Object.values(item).some((x) => typeof x === 'string' && x.trim());
      if (anyFilled && !(value && value.trim())) return Promise.reject(new Error(t(messageKey)));
      return Promise.resolve();
    },
  });
  // 員工（現場人員）看客戶總覽：不顯示信箱，卡片固定高度
  const isStaff = useUserStore((state) => state.user?.role === 'STAFF');
  // 主任的客戶頁只列自己負責群組的客戶（同大區、互看大區的客戶在班表總覽看）
  const isLeader = useUserStore((state) => state.user?.role === 'LEADER');
  const hasCustomerCreate = usePermissionStore((state) => state.hasPermission('customer:create'));
  const hasCustomerEdit = usePermissionStore((state) => state.hasPermission('customer:edit'));
  const hasCustomerDelete = usePermissionStore((state) => state.hasPermission('customer:delete'));

  // 換成
  const allCustomerQuery = useCustomerList({
    page: 1,
    pageSize: 1000,
    ...(isLeader ? { ownRegionsOnly: true } : {}),
  });

  const customerSearchOptions = useMemo(() => {
    const list = allCustomerQuery.data?.list ?? [];
    const optionsMap = new Map<string, { label: string; value: string }>();
    list.forEach((c) => {
      if (c.groupName && !optionsMap.has(`group-${c.groupName}`)) {
        optionsMap.set(`group-${c.groupName}`, {
          label: `${c.groupName} (${t('customer.groupTag')})`,
          value: c.groupName,
        });
      }
      if (c.branchName && !optionsMap.has(`branch-${c.branchName}`)) {
        optionsMap.set(`branch-${c.branchName}`, {
          label: `${c.branchName} (${c.groupName})`,
          value: c.branchName,
        });
      }
    });
    return Array.from(optionsMap.values());
  }, [allCustomerQuery.data?.list, t]);

  const localizedSearchFields: SearchFieldConfig[] = [
    {
      name: 'keyword',
      label: t('common.keyword'),
      type: 'autoComplete',
      placeholder: t('customer.searchPlaceholder'),
      options: customerSearchOptions,
    },
  ];

  // 取得客戶集團列表供防呆判定
  const { data: customerGroups = [] } = useCustomerGroups();

  const watchGroupName = Form.useWatch('groupName', form) || '';
  const watchBranchName = Form.useWatch('branchName', form) || '';
  const groupNameOptions = useMemo(
    () => customerGroups.map((g) => ({ value: g.name })),
    [customerGroups],
  );

  const validationResult = useMemo(() => {
    if (editingCustomer || !watchGroupName) {
      return { isExactCustomerDuplicate: false, similarGroups: [] };
    }
    return checkCustomerDuplicate(watchGroupName, watchBranchName, customerGroups);
  }, [editingCustomer, watchGroupName, watchBranchName, customerGroups]);

  const showNoBranchHint =
    Boolean(validationResult.hasNoBranchRecord) && watchBranchName.trim() !== '';

  // 建立/更新/刪除客戶資料的 mutation hooks
  const createMutation = useCreateCustomer();
  const updateMutation = useUpdateCustomer();
  const deleteMutation = useDeleteCustomer();

  // Wraps useCustomerList with page-local filters, satisfying BaseTable's
  // queryHook signature `() => QueryResult<PaginatedResponse<T>>`.
  function useCustomerListQuery(): QueryResult<PaginatedResponse<Customer>> {
    return useCustomerList({
      ...filters,
      ...(isLeader ? { ownRegionsOnly: true } : {}),
    }) as QueryResult<PaginatedResponse<Customer>>;
  }

  // 依關鍵字搜尋，重設回第一頁
  const handleSearch = useCallback((values: Record<string, unknown>) => {
    setFilters((prev) => ({
      ...prev,
      keyword: (values.keyword as string) || undefined,
      page: 1,
    }));
  }, []);

  // 重置搜尋條件為預設值
  const handleReset = useCallback(() => {
    setFilters({ ...DEFAULT_FILTERS });
  }, []);

  // 開啟新增客戶的 Modal
  const handleAddClick = useCallback(() => {
    setEditingCustomer(null);
    form.resetFields();
    setModalOpen(true);
  }, [form]);

  // 點擊資料列時，帶入現有資料並開啟編輯 Modal
  const handleEditClick = useCallback(
    (record: Customer) => {
      setEditingCustomer(record);

      const licenseRestrictions = restrictionsOf(record);

      form.setFieldsValue({
        groupName: record.groupName,
        branchName: record.branchName,
        address: record.address,
        contactName: record.contactName,
        contactPhone: record.contactPhone,
        contactMobile: record.contactMobile,
        contactEmail: record.contactEmail,
        backup: backupsOf(record)[0],
        notifyEmailsText: (record.notifyEmails ?? []).join('\n'),
        licenseRestrictions,
        licenseRestrictionNote: record.licenseRestrictionNote,
        remarks: record.remarks,
        manualLat: undefined,
        manualLng: undefined,
      });
      setModalOpen(true);
    },
    [form],
  );

  // 取消 Modal 並清空表單
  const handleModalCancel = useCallback(() => {
    setModalOpen(false);
    setEditingCustomer(null);
    form.resetFields();
  }, [form]);

  // 客戶所在地區還沒分配到任何群組：存成功了，但提醒去轄區範圍新增
  const warnIfUnassigned = (c?: Customer) => {
    if (c && Array.isArray(c.regions) && c.regions.length === 0) {
      message.warning(
        `${c.city ?? ''}${c.district ?? ''}尚未分配到任何群組，請管理員到「轄區範圍」新增，客戶才會歸屬到群組`,
        6,
      );
    }
  };

  const submitCustomer = useCallback(
    async (payload: CustomerFormData) => {
      if (editingCustomer) {
        const updated = await updateMutation.mutateAsync({ id: editingCustomer.id, data: payload });
        message.success(t('customer.updateSuccess'));
        warnIfUnassigned(updated);
      } else {
        const created = await createMutation.mutateAsync(payload);
        message.success(t('customer.createSuccess'));
        warnIfUnassigned(created);
      }

      setModalOpen(false);
      setEditingCustomer(null);
      form.resetFields();
    },
    [editingCustomer, updateMutation, createMutation, t, form],
  );

  // 送出表單：依是否為編輯模式呼叫更新或建立 API（含防呆驗證）
  const handleModalOk = useCallback(async () => {
    const values = await form.validateFields();

    const licenseRestrictions = ((values.licenseRestrictions ?? []) as string[]).filter(
      (x) => x !== 'NONE',
    );
    const requiredLicenses = licenseRestrictions.filter(
      (x) => x === 'PROFESSIONAL' || x === 'SAFETY_6HR',
    );

    // 備用窗口（只有一位）：去掉空白，整位留白就略過
    const backup = {
      name: (values.backup?.name ?? '').trim(),
      phone: (values.backup?.phone ?? '').trim(),
      email: (values.backup?.email ?? '').trim(),
    };
    const backups = backup.name || backup.phone || backup.email ? [backup] : [];
    // 通知信箱：整理成不重複、小寫的清單
    const notifyEmails = parseEmailList(values.notifyEmailsText).valid;

    const payload: CustomerFormData = {
      groupName: values.groupName.trim(),
      branchName: (values.branchName ?? '').trim(),
      address: values.address.trim(),
      contactName: values.contactName.trim(),
      contactPhone: values.contactPhone.trim(),
      contactMobile: (values.contactMobile ?? '').trim(),
      contactEmail: (values.contactEmail ?? '').trim(),
      backups,
      notifyEmails,
      requiredLicenses,
      licenseRestrictions,
      licenseRestrictionNote: licenseRestrictions.includes('CUSTOM')
        ? values.licenseRestrictionNote?.trim()
        : undefined,
      remarks: values.remarks?.trim(),
    };

    // 手動座標：兩個都有填才送（只填一個不算）；沒填就不送，讓後端照地址自動定位
    if (typeof values.manualLat === 'number' && typeof values.manualLng === 'number') {
      payload.latitude = values.manualLat;
      payload.longitude = values.manualLng;
    }

    if (!editingCustomer) {
      const check = checkCustomerDuplicate(payload.groupName, payload.branchName, customerGroups);

      if (check.isExactCustomerDuplicate) {
        message.error(`已存在相同客戶「${check.exactCustomerName}」，請勿重複建立！`);
        return;
      }
      // 與既有集團同名（不分大小寫）時，統一使用既有集團的名稱
      if (check.exactGroupMatch) {
        payload.groupName = check.exactGroupMatch.name;
      }
    }

    await submitCustomer(payload);
  }, [form, editingCustomer, customerGroups, submitCustomer]);

  // 彈出刪除確認 Modal，確認後呼叫刪除 API
  const handleDelete = useCallback(
    (record: Customer) => {
      Modal.confirm({
        title: t('customer.deleteTitle'),
        content: t('customer.deleteConfirm', {
          name: [record.groupName, record.branchName].filter(Boolean).join(' '),
        }),
        okText: t('customer.confirmDelete'),
        cancelText: t('common.cancel'),
        okButtonProps: { danger: true },
        onOk: async () => {
          await deleteMutation.mutateAsync(record.id);
          message.success(t('customer.deleteSuccess'));
        },
      });
    },
    [deleteMutation, t],
  );

  const columns: ColumnDef<Customer>[] = [
    {
      title: t('customer.groupName'),
      dataIndex: 'groupName',
      key: 'groupName',
      width: 120,
      ellipsis: true,
      exportHeader: t('customer.groupName'),
      exportKey: 'groupName',
    },
    {
      title: t('customer.branchName'),
      dataIndex: 'branchName',
      key: 'branchName',
      width: 120,
      ellipsis: true,
      // 定位狀態標籤放前面，地址太長被截斷時也看得到
      render: (_: unknown, record: Customer) => (
        <>
          <GeocodeStatusTag customer={record} /> {record.address}
        </>
      ),
      exportHeader: t('customer.branchName'),
      exportKey: 'branchName',
    },
    {
      title: t('customer.address'),
      dataIndex: 'address',
      key: 'address',
      width: 220,
      ellipsis: true,
      exportHeader: t('customer.address'),
      exportKey: 'address',
    },
    {
      title: t('customer.contactName'),
      dataIndex: 'contactName',
      key: 'contactName',
      width: 100,
      exportHeader: t('customer.contactName'),
      exportKey: 'contactName',
    },
    {
      title: t('customer.contactPhone'),
      dataIndex: 'contactPhone',
      key: 'contactPhone',
      width: 120,
      exportHeader: t('customer.contactPhone'),
      exportKey: 'contactPhone',
    },
    {
      title: t('customer.contactMobile'),
      dataIndex: 'contactMobile',
      key: 'contactMobile',
      width: 120,
      render: (_value, record) => record.contactMobile || '-',
      exportHeader: t('customer.contactMobile'),
      exportKey: 'contactMobile',
    },
    {
      title: t('customer.backupContact'),
      key: 'backupContact',
      width: 180,
      render: (_value, record) => {
        const list = backupsOf(record);
        if (list.length === 0) return '-';
        return (
          <>
            {list.map((b, i) => (
              <div key={`${b.name}-${i}`}>{backupText(b)}</div>
            ))}
          </>
        );
      },
      exportHeader: t('customer.backupContact'),
      exportKey: (record) => backupsOf(record).map(backupText).join('；'),
    },
    {
      title: t('customer.notifyEmails'),
      key: 'notifyEmails',
      width: 160,
      render: (_value, record) => {
        const list = record.notifyEmails ?? [];
        if (list.length === 0) return '-';
        return (
          <span title={list.join('\n')}>
            {t('customer.notifyEmailsCount', { count: list.length })}
          </span>
        );
      },
      exportHeader: t('customer.notifyEmails'),
      exportKey: (record) => (record.notifyEmails ?? []).join('；'),
    },
    {
      title: t('customer.requiredLicenses'),
      key: 'requiredLicenses',
      width: 220,
      render: (_value, record) => (
        <Space size={[4, 4]} wrap>
          {renderRestrictionTag(record, t)}
        </Space>
      ),
      exportHeader: t('customer.requiredLicenses'),
      exportKey: (record) => restrictionLabel(record, t),
    },
    {
      title: t('customer.remarks'),
      dataIndex: 'remarks',
      key: 'remarks',
      width: 150,
      ellipsis: true,
      exportHeader: t('customer.remarks'),
      exportKey: 'remarks',
    },
    ...(hasCustomerDelete
      ? [
          {
            title: t('common.actions'),
            key: 'actions',
            width: 90,
            fixed: 'right' as const,
            render: (_value: unknown, record: Customer) => (
              <Button
                type="link"
                danger
                icon={<DeleteOutlined />}
                aria-label={t('customer.deleteCustomer')}
                onClick={(e) => {
                  e.stopPropagation();
                  handleDelete(record);
                }}
              />
            ),
          },
        ]
      : []),
  ];

  return (
    <div className="customer-page">
      <BaseSearchForm
        fields={localizedSearchFields}
        onSearch={handleSearch}
        onReset={handleReset}
      />

      <BaseTable<Customer>
        columns={columns}
        queryHook={useCustomerListQuery}
        toolbarExtra={
          hasCustomerCreate ? (
            <Button type="primary" icon={<PlusOutlined />} onClick={handleAddClick}>
              {t('customer.createButton')}
            </Button>
          ) : undefined
        }
        onRowClick={hasCustomerEdit ? handleEditClick : undefined}
        cardRender={(record) =>
          renderCustomerCard(record, handleDelete, t, hasCustomerDelete, isStaff)
        }
        cardLayout="always"
        rowKey="id"
        onPaginationChange={(page, pageSize) => setFilters((prev) => ({ ...prev, page, pageSize }))}
      />

      <BaseModal
        title={editingCustomer ? t('customer.edit') : t('customer.create')}
        open={modalOpen}
        onOk={handleModalOk}
        onCancel={handleModalCancel}
        width={600}
      >
        <Form form={form} layout="vertical">
          <Form.Item
            name="groupName"
            label={t('customer.groupName')}
            rules={[{ required: true, message: t('customer.groupNameRequired') }]}
            validateStatus={
              !editingCustomer &&
              !validationResult.exactGroupMatch &&
              validationResult.similarGroups.length > 0
                ? 'warning'
                : undefined
            }
            help={
              !editingCustomer && (watchGroupName ?? '').trim() ? (
                <div style={{ marginBottom: 12 }}>
                  {validationResult.exactGroupMatch ? (
                    <div style={{ color: '#1677ff', fontSize: 13, marginTop: 4 }}>
                      ✓ 已選取既有集團／公司
                    </div>
                  ) : (
                    <>
                      <div style={{ color: '#8c8c8c', fontSize: 13, marginTop: 4 }}>
                        準備建立新集團／公司「{(watchGroupName ?? '').trim()}」
                      </div>
                      {validationResult.similarGroups.length > 0 && (
                        <div style={{ color: '#d48806', fontSize: 13, marginTop: 4 }}>
                          ⚠️ 系統中已有類似的集團／公司，是否為「
                          {validationResult.similarGroups.map((g) => g.name).join('」或「')}
                          」？如是，請從選單選擇或輸入完全相同的名稱。
                        </div>
                      )}
                    </>
                  )}
                </div>
              ) : undefined
            }
          >
            <AutoComplete
              options={groupNameOptions}
              placeholder={t('customer.groupNamePlaceholder')}
              filterOption={(input, option) =>
                String(option?.value ?? '')
                  .toLowerCase()
                  .includes(input.trim().toLowerCase())
              }
            />
          </Form.Item>
          <Form.Item
            name="branchName"
            label={t('customer.branchName')}
            validateStatus={
              !editingCustomer && validationResult.isExactCustomerDuplicate
                ? 'error'
                : !editingCustomer && showNoBranchHint
                  ? 'warning'
                  : undefined
            }
            help={
              !editingCustomer && validationResult.isExactCustomerDuplicate ? (
                <div style={{ color: '#ff4d4f', fontSize: 13, marginTop: 4, marginBottom: 12 }}>
                  ⚠️{' '}
                  {watchBranchName.trim()
                    ? `此集團／公司已存在相同分店名稱（${validationResult.exactCustomerName}）`
                    : '此集團／公司已有一筆「無分店」資料，請勿重複建立'}
                </div>
              ) : !editingCustomer && showNoBranchHint ? (
                <div style={{ color: '#d48806', fontSize: 13, marginTop: 4, marginBottom: 12 }}>
                  ⚠️ {t('customer.noBranchRecordHint')}
                </div>
              ) : undefined
            }
          >
            <Input placeholder={t('customer.branchNamePlaceholder')} />
          </Form.Item>
          <AddressField
            label={t('customer.address')}
            requiredMessage={t('customer.addressRequired')}
            placeholder={t('customer.addressPlaceholder')}
          />
          {editingCustomer && (
            <GeocodePanel
              customer={editingCustomer}
              canEdit={hasCustomerEdit}
              onUpdated={setEditingCustomer}
            />
          )}
          <Form.Item
            name="contactName"
            label={t('customer.contactName')}
            rules={[{ required: true, message: t('customer.contactNameRequired') }]}
          >
            <Input placeholder={t('customer.contactNamePlaceholder')} />
          </Form.Item>
          <Form.Item
            name="contactPhone"
            label={t('customer.contactPhone')}
            rules={[{ required: true, message: t('customer.contactPhoneRequired') }]}
          >
            <Input placeholder={t('customer.contactPhonePlaceholder')} />
          </Form.Item>
          <Form.Item name="contactMobile" label={t('customer.contactMobile')}>
            <Input placeholder={t('customer.contactMobilePlaceholder')} />
          </Form.Item>
          <Form.Item
            name="contactEmail"
            label={t('customer.contactEmail')}
            rules={[
              { required: true, message: t('customer.contactEmailRequired') },
              { type: 'email', message: t('customer.contactEmailInvalid') },
            ]}
          >
            <Input placeholder={t('customer.contactEmailPlaceholder')} />
          </Form.Item>
          <div
            style={{
              border: '1px dashed var(--ant-color-border, #d9d9d9)',
              borderRadius: 8,
              padding: '10px 12px',
              marginBottom: 16,
            }}
          >
            <div style={{ marginBottom: 8, fontWeight: 500 }}>
              {t('customer.backupContact')}
              <span style={{ marginInlineStart: 8, fontWeight: 400, opacity: 0.65, fontSize: 12 }}>
                {t('customer.backupContactOptional')}
              </span>
            </div>
            <Form.Item
              name={['backup', 'name']}
              label={t('customer.backupName')}
              dependencies={[
                ['backup', 'phone'],
                ['backup', 'email'],
              ]}
              rules={[backupItemRequired('customer.backupNameRequired')]}
            >
              <Input placeholder={t('customer.backupNamePlaceholder')} />
            </Form.Item>
            <Form.Item
              name={['backup', 'phone']}
              label={t('customer.backupPhone')}
              dependencies={[
                ['backup', 'name'],
                ['backup', 'email'],
              ]}
              rules={[backupItemRequired('customer.backupPhoneRequired')]}
            >
              <Input placeholder={t('customer.backupPhonePlaceholder')} />
            </Form.Item>
            <Form.Item
              name={['backup', 'email']}
              label={t('customer.backupEmail')}
              dependencies={[
                ['backup', 'name'],
                ['backup', 'phone'],
              ]}
              rules={[
                backupItemRequired('customer.backupEmailRequired'),
                { type: 'email', message: t('customer.contactEmailInvalid') },
              ]}
            >
              <Input placeholder={t('customer.backupEmailPlaceholder')} />
            </Form.Item>
            <div style={{ fontSize: 12, opacity: 0.65 }}>{t('customer.backupContactHint')}</div>
          </div>
          <NotifyEmailsField />
          <Form.Item
            name="licenseRestrictions"
            label={t('customer.requiredLicenses')}
            initialValue={[]}
            // 「無」和其他選項不能並存：選了「無」就清掉其他，選了其他就拿掉「無」
            getValueFromEvent={(next: string[]) => {
              if (next.includes('NONE') && next.length > 1) {
                const prev: string[] = form.getFieldValue('licenseRestrictions') ?? [];
                return prev.includes('NONE') ? next.filter((x) => x !== 'NONE') : ['NONE'];
              }
              return next;
            }}
          >
            <Select
              mode="multiple"
              allowClear
              placeholder={t('customer.licenseRestrictionPlaceholder')}
              options={[
                { label: t('customer.licenseNone'), value: 'NONE' },
                { label: t('customer.licenseProfessional'), value: 'PROFESSIONAL' },
                { label: t('customer.licenseSafety6hr'), value: 'SAFETY_6HR' },
                { label: t('customer.licenseCustom'), value: 'CUSTOM' },
              ]}
            />
          </Form.Item>
          <Form.Item
            noStyle
            shouldUpdate={(prevValues, currentValues) =>
              prevValues.licenseRestrictions !== currentValues.licenseRestrictions
            }
          >
            {({ getFieldValue }) =>
              ((getFieldValue('licenseRestrictions') ?? []) as string[]).includes('CUSTOM') ? (
                <Form.Item
                  name="licenseRestrictionNote"
                  label={t('customer.licenseRestrictionNote')}
                  rules={[
                    { required: true, message: t('customer.licenseRestrictionNoteRequired') },
                  ]}
                >
                  <Input placeholder={t('customer.licenseRestrictionNotePlaceholder')} />
                </Form.Item>
              ) : null
            }
          </Form.Item>
          <Form.Item name="remarks" label={t('customer.remarks')}>
            <TextArea rows={3} placeholder={t('customer.remarksPlaceholder')} />
          </Form.Item>
        </Form>
      </BaseModal>
    </div>
  );
};

export default CustomerPage;
