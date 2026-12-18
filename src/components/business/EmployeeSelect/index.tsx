/**
 * EmployeeSelect 元件
 *
 * 業務用途：於任務表單中提供員工指派選擇介面，支援依「轄區」與「證照」
 * 篩選員工，並以按鈕（CheckableTag）呈現員工姓名與工號供點選。
 * 轄區名稱已包含班別（北早、桃竹晚…），所以不另外提供班別篩選；選項來自資料庫的轄區範圍。
 * 點選後即加入/移除指派名單；若所選員工有休假或證照不符，將於送出時由警示引擎觸發警示。
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Select, Tag, Space, Tooltip } from 'antd';
import type { SelectProps } from 'antd';
import EmploymentTag from '@/components/business/EmploymentTag';
import { StarFilled, WarningFilled } from '@ant-design/icons';
import { useTranslation } from 'react-i18next';
import type { Employee } from '@/types/employee';
import type { LicenseType } from '@/types/alert';
import { LICENSE_TYPE_MAP } from '@/constants/licenseTypes';
import { AREA_OPTIONS } from '@/constants/groups';
import { useEmployeeList } from '@/queries/useEmployeeQueries';
import { useRegionAreas } from '@/queries/useRegionQueries';
import { isRealApi } from '@/utils/dataSource';
import { toRegionOptions } from '@/utils/regionOptions';
import { ASSIGNABLE_POSITIONS } from '@/constants/positions';

export interface EmployeeSelectProps {
  value?: string[];
  onChange: (ids: string[]) => void;
  date?: string;
  requiredLicenses?: LicenseType[];
  disabled?: boolean;
  /** 任務選的轄區 id：改變時，轄區篩選自動跟著切換（之後仍可自己改，不會影響任務的轄區） */
  taskRegion?: string;
}

export interface EmployeeSelectFilters {
  /** 轄區 id（模擬資料模式為舊的地區名稱） */
  region?: string;
  licenseType?: LicenseType;
}

const isQualified = (employee: Employee, required: LicenseType[]) =>
  required.every((lic) => employee.licenses.includes(lic));

/** 符合客戶要求證照的排前面，同一類維持原本的順序；客戶沒有要求證照時不變 */
const qualifiedFirst = (list: Employee[], required: LicenseType[]): Employee[] => [
  ...list.filter((emp) => isQualified(emp, required)),
  ...list.filter((emp) => !isQualified(emp, required)),
];

/**
 * 員工選擇器 - 按鈕式指派，支援「轄區」與「證照」篩選
 */
const EmployeeSelect: React.FC<EmployeeSelectProps> = ({
  value = [],
  onChange,
  date,
  requiredLicenses = [],
  disabled = false,
  taskRegion,
}) => {
  const { t } = useTranslation();
  const [filters, setFilters] = useState<EmployeeSelectFilters>({ region: taskRegion });

  useEffect(() => {
    setFilters((prev) => (prev.region === taskRegion ? prev : { ...prev, region: taskRegion }));
  }, [taskRegion]);

  const { data: regionData, isLoading: regionsLoading } = useRegionAreas();

  // 一次取得完整名單（API 層會自動抓完所有分頁），轄區與證照在前端篩選：
  // 切換轄區不用等待，已選但不符合篩選的人也找得到資料可以顯示
  const { data: employeeData, isLoading } = useEmployeeList({ page: 1, pageSize: 500 });

  const employees: Employee[] = useMemo(() => {
    const list = employeeData?.list ?? [];
    return list.filter(
      (emp) =>
        ASSIGNABLE_POSITIONS.includes(emp.position) ||
        (!emp.position && !emp.name.includes('組長') && !emp.name.includes('經理')),
    );
  }, [employeeData]);

  // 判斷該員工於指定日期是否為指定休假日
  const isOnLeave = (employee: Employee): boolean => {
    if (!date) return false;
    return employee.designatedLeaves?.includes(date) ?? false;
  };

  // 判斷該員工是否持有客戶要求之證照
  const hasRequiredLicenses = (employee: Employee): boolean => {
    return requiredLicenses.length > 0 && isQualified(employee, requiredLicenses);
  };

  // 轄區選項：真後端讀資料庫；模擬資料的員工沒有轄區 id，維持舊的四個地區
  const regionOptions = useMemo<NonNullable<SelectProps['options']>>(
    () => (isRealApi ? toRegionOptions(regionData) : [...AREA_OPTIONS]),
    [regionData],
  );

  // 依「轄區」與「證照」篩選出的員工列表
  const filteredEmployees = useMemo(() => {
    let result = employees;

    const { region } = filters;
    if (region) {
      result = result.filter((emp) =>
        isRealApi ? emp.groupId === region || emp.groupIds?.includes(region) : emp.area === region,
      );
    }

    if (filters.licenseType) {
      result = result.filter((emp) => emp.licenses.includes(filters.licenseType!));
    }

    return result;
  }, [employees, filters]);

  // 已選的人固定在最前面，換了篩選也看得到、可以取消。
  // 順序只在切換篩選時重排：點選當下不移動位置，避免按鈕跳動而點錯人
  const valueRef = useRef(value);
  valueRef.current = value;
  const [pinnedIds, setPinnedIds] = useState<string[]>(value);
  useEffect(() => setPinnedIds(valueRef.current), [filters]);

  const displayedEmployees = useMemo(() => {
    const matched = new Set(filteredEmployees.map((emp) => emp.id));
    const hiddenSelected = value.filter((id) => !matched.has(id));
    const front = new Set([...pinnedIds, ...hiddenSelected]);
    const byId = new Map((employeeData?.list ?? []).map((emp) => [emp.id, emp]));
    return [
      ...[...front].flatMap((id) => byId.get(id) ?? []),
      ...qualifiedFirst(
        filteredEmployees.filter((emp) => !front.has(emp.id)),
        requiredLicenses,
      ),
    ];
  }, [filteredEmployees, pinnedIds, value, employeeData, requiredLicenses]);

  // 切換員工選取狀態
  const handleToggle = (employee: Employee, checked: boolean) => {
    if (disabled) return;
    const next = checked ? [...value, employee.id] : value.filter((id) => id !== employee.id);
    onChange(next);
  };

  // 證照篩選下拉選項
  const licenseFilterOptions = useMemo(() => {
    const map: Record<string, string> = {
      PROFESSIONAL: t('employee.licensesMap.professional'),
      PEST_CONTROL: t('employee.licensesMap.pestControl'),
      FIRE_ANT: t('employee.licensesMap.fireAnt'),
      SAFETY_6HR: t('employee.licensesMap.safety6hr'),
      SAFETY_MANAGER_A: t('employee.licensesMap.safetyManagerA'),
      SAFETY_MANAGER_B: t('employee.licensesMap.safetyManagerB'),
      SAFETY_MANAGER_C: t('employee.licensesMap.safetyManagerC'),
    };
    return Object.entries(LICENSE_TYPE_MAP)
      .filter(([key]) => key !== 'NONE')
      .map(([val, label]) => ({ label: map[val] ?? label, value: val }));
  }, [t]);

  return (
    <Space direction="vertical" style={{ width: '100%' }} size="small">
      {/* 篩選列：轄區 ＆ 證照 */}
      <Space wrap size="small" style={{ width: '100%', marginBottom: 4 }}>
        <Select
          placeholder={t('employee.region')}
          allowClear
          showSearch
          optionFilterProp="label"
          disabled={disabled}
          loading={isRealApi && regionsLoading}
          style={{ width: 140 }}
          value={filters.region}
          onChange={(val) => setFilters((prev) => ({ ...prev, region: val }))}
          options={regionOptions}
          aria-label={t('employee.filterRegion')}
        />
        <Select
          placeholder="證照"
          allowClear
          disabled={disabled}
          style={{ width: 150 }}
          value={filters.licenseType}
          onChange={(val) => setFilters((prev) => ({ ...prev, licenseType: val }))}
          options={licenseFilterOptions}
          aria-label={t('employee.filterLicense')}
        />
      </Space>

      {/* 員工名單按鈕式呈現：純員工姓名 (工號) */}
      <div
        role="group"
        aria-label={t('employee.assignEmployees')}
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
          gap: 12,
          padding: 12,
          border: '1px solid #d9d9d9',
          borderRadius: 6,
          minHeight: 48,
          width: '100%',
          boxSizing: 'border-box',
          background: disabled ? '#f5f5f5' : '#fafafa',
          cursor: disabled ? 'not-allowed' : 'default',
        }}
      >
        {isLoading && <span>{t('common.loading')}</span>}
        {!isLoading && displayedEmployees.length === 0 && (
          <span style={{ color: '#8c8c8c' }}>{t('employee.noMatchingEmployees')}</span>
        )}
        {displayedEmployees.map((employee) => {
          const onLeave = isOnLeave(employee);
          const qualified = hasRequiredLicenses(employee);
          const unqualified = requiredLicenses.length > 0 && !qualified;
          const selected = value.includes(employee.id);

          return (
            <Tag.CheckableTag
              key={employee.id}
              data-testid={`employee-tag-${employee.id}`}
              checked={selected}
              onChange={(checked) => handleToggle(employee, checked)}
              aria-label={employee.name}
              style={{
                display: 'block',
                width: '100%',
                minWidth: 0,
                margin: 0,
                boxSizing: 'border-box',
                padding: '8px 12px',
                borderRadius: 6,
                border: selected ? '1px solid #1677ff' : '1px solid #d9d9d9',
                background: selected ? (disabled ? '#bae0ff' : '#e6f4ff') : '#ffffff',
                opacity: disabled && !selected ? 0.6 : 1,
                transition: 'all 0.2s',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  minWidth: 0,
                  width: '100%',
                }}
              >
                {(qualified || unqualified) && (
                  <span style={{ flexShrink: 0, display: 'inline-flex' }}>
                    {qualified && (
                      <Tooltip title={t('employee.licenseQualified')}>
                        <StarFilled
                          style={{ color: '#52c41a' }}
                          aria-label={t('employee.licenseQualified')}
                          role="img"
                        />
                      </Tooltip>
                    )}
                    {unqualified && (
                      <Tooltip title={t('employee.licenseUnqualified')}>
                        <WarningFilled
                          style={{ color: '#faad14' }}
                          aria-label={t('employee.licenseUnqualified')}
                          role="img"
                        />
                      </Tooltip>
                    )}
                  </span>
                )}
                <span
                  title={`${employee.name}${employee.employeeNo ? ` (${employee.employeeNo})` : ''}`}
                  style={{
                    flex: 1,
                    fontWeight: selected ? 600 : 400,
                    color: selected ? '#1677ff' : 'inherit',
                    minWidth: 0,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {employee.name}
                  {employee.employeeNo ? ` (${employee.employeeNo})` : ''}
                </span>
                {onLeave && (
                  <Tag
                    color="error"
                    style={{ marginInlineEnd: 0, fontSize: 11, padding: '0 4px', flexShrink: 0 }}
                  >
                    {t('employee.onLeave')}
                  </Tag>
                )}
                <span style={{ flexShrink: 0, display: 'inline-flex' }}>
                  <EmploymentTag position={employee.position} />
                </span>
              </div>
            </Tag.CheckableTag>
          );
        })}
      </div>
      {disabled && (
        <div style={{ fontSize: 12, color: '#8c8c8c', marginTop: 2 }}>
          📌 未排班任務之人員指派請至「班表總覽」進行拖曳排班。
        </div>
      )}
    </Space>
  );
};

export default EmployeeSelect;
