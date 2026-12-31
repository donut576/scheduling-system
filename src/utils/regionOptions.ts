import type { SelectProps } from 'antd';
import type { RegionAreas, RegionGroup } from '@/types/region';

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

export interface TaskRegionChoices {
  /** 分店歸屬的轄區 */
  own: RegionGroup[];
  /** 同大區的其他轄區，以及可互看大區的轄區 */
  visible: RegionGroup[];
  /** 分店還沒有歸屬任何轄區時才有：列出全部，避免無法排班 */
  all: RegionGroup[];
}

/** 任務可以選哪些轄區。規則與後端 selectableRegion（services/taskRegion.js）一致 */
export const getTaskRegionChoices = (
  data: RegionAreas,
  branchRegionNames: string[] = [],
): TaskRegionChoices => {
  const own = data.regions.filter((r) => branchRegionNames.includes(r.name));
  if (own.length === 0) return { own, visible: [], all: data.regions };
  const ownZones = new Set(own.map((r) => r.zoneId));
  const zones = new Set(ownZones);
  (data.zones ?? [])
    .filter((z) => ownZones.has(z.id))
    .forEach((z) => z.peerZoneIds?.forEach((id) => zones.add(id)));
  // 同大區的排在互看大區前面
  const others = data.regions.filter((r) => !own.includes(r) && zones.has(r.zoneId));
  const visible = [
    ...others.filter((r) => ownZones.has(r.zoneId)),
    ...others.filter((r) => !ownZones.has(r.zoneId)),
  ];
  return { own, visible, all: [] };
};
