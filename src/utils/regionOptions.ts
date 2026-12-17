import type { SelectProps } from 'antd';
import type { RegionAreas } from '@/types/region';

/**
 * 轄區下拉選單選項：依大區分組，值預設是轄區（群組）id；
 * 後端以名稱比對的地方（複製班表）傳 'name'。
 * 資料來自 GET /regions/areas（useRegionAreas），與「轄區範圍」頁同一份資料庫資料，
 * 在該頁新增／改名／停用群組後，這裡會跟著更新。
 */
export const toRegionOptions = (
  data?: RegionAreas,
  valueKey: 'id' | 'name' = 'id',
): NonNullable<SelectProps['options']> => {
  const toOption = (r: RegionAreas['regions'][number]) => ({ label: r.name, value: r[valueKey] });
  const regions = data?.regions ?? [];
  const zones = data?.zones ?? [];
  if (zones.length === 0) return regions.map(toOption);
  return zones
    .map((z) => ({
      label: z.name,
      options: regions.filter((r) => r.zoneId === z.id).map(toOption),
    }))
    .filter((g) => g.options.length > 0);
};
