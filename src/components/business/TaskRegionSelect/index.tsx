/**
 * TaskRegionSelect 元件
 *
 * 任務表單的「轄區」選單（取代原本的班別；班別由後端依轄區決定）。
 * 選項：分店歸屬的轄區排前面，再來是同大區與可互看大區的轄區，不列全部。
 * - 分店只歸屬一個轄區時自動帶入
 * - 換分店後，原本選的轄區若不適用就清空，請使用者重新選
 */
import React, { useEffect, useMemo } from 'react';
import { Select } from 'antd';
import { useTranslation } from 'react-i18next';
import { useRegionAreas } from '@/queries/useRegionQueries';
import { getTaskRegionChoices } from '@/utils/regionOptions';
import type { CustomerBranch } from '@/types/customer';

export interface TaskRegionSelectProps {
  value?: string;
  onChange?: (regionId: string | undefined) => void;
  /** 目前選的分店；還沒選分店時選單停用 */
  branch?: Pick<CustomerBranch, 'regions'>;
  disabled?: boolean;
  id?: string;
}

const TaskRegionSelect: React.FC<TaskRegionSelectProps> = ({
  value,
  onChange,
  branch,
  disabled,
  id,
}) => {
  const { t } = useTranslation();
  const { data, isLoading } = useRegionAreas();

  const choices = useMemo(
    () => (data && branch ? getTaskRegionChoices(data, branch.regions) : undefined),
    [data, branch],
  );

  const options = useMemo(() => {
    if (!choices) return [];
    const toOption = (r: { id: string; name: string }) => ({ label: r.name, value: r.id });
    const { own, visible, all } = choices;
    return [
      { label: t('task.regionGroupOwn'), options: own.map(toOption) },
      { label: t('task.regionGroupVisible'), options: visible.map(toOption) },
      { label: t('task.regionGroupAll'), options: all.map(toOption) },
    ].filter((g) => g.options.length > 0);
  }, [choices, t]);

  useEffect(() => {
    if (!choices || disabled) return;
    const { own, visible, all } = choices;
    const valid = [...own, ...visible, ...all].some((r) => r.id === value);
    if (valid) return;
    const next = own.length === 1 ? own[0]!.id : undefined;
    if (next !== value) onChange?.(next);
  }, [choices, value, disabled, onChange]);

  return (
    <Select
      id={id}
      value={value}
      onChange={onChange}
      options={options}
      disabled={disabled || !branch}
      loading={isLoading}
      showSearch
      optionFilterProp="label"
      placeholder={branch ? t('task.regionPlaceholder') : t('task.regionNeedBranch')}
      aria-label={t('task.region')}
    />
  );
};

export default TaskRegionSelect;
