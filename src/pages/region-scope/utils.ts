/**
 * 轄區範圍頁的純函式：行政區歸屬、未分配清單、變更比對與儲存前檢查。
 */
import { TAIWAN_CITIES, TAIWAN_DISTRICTS } from '@/constants/taiwanDistricts';
import type { GroupAreas, RegionScopeGroup } from '@/types/regionScope';

/** 行政區的唯一鍵，例如「桃園市|龜山區」 */
export const areaKey = (city: string, district: string) => `${city}|${district}`;

/** 群組涵蓋的 [縣市, 行政區數] 清單（略過沒有行政區的縣市，依縣市順序排列） */
export function coveredCities(areas: GroupAreas): { city: string; count: number; total: number }[] {
  return TAIWAN_CITIES.filter((c) => (areas[c]?.length ?? 0) > 0).map((city) => ({
    city,
    count: areas[city]?.length ?? 0,
    total: TAIWAN_DISTRICTS[city]?.length ?? 0,
  }));
}

/** 縣市涵蓋行政區的顯示文字：全部涵蓋顯示「全」，否則顯示「N 區」 */
export const coverageLabel = (count: number, total: number) =>
  count >= total ? '全' : `${count} 區`;

/** 每個行政區目前屬於哪些群組（key 為 areaKey） */
export function districtOwners(groups: RegionScopeGroup[]): Map<string, RegionScopeGroup[]> {
  const map = new Map<string, RegionScopeGroup[]>();
  for (const g of groups) {
    for (const [city, districts] of Object.entries(g.areas)) {
      for (const d of districts) {
        const k = areaKey(city, d);
        map.set(k, [...(map.get(k) ?? []), g]);
      }
    }
  }
  return map;
}

/**
 * 有客戶、卻沒有被任何群組涵蓋的行政區（依縣市分組）。
 * 沒有客戶的行政區不列出，避免清單被離島、山區等用不到的行政區塞滿。
 */
export function unassignedDistricts(
  groups: RegionScopeGroup[],
  customerCounts: Record<string, number>,
): { city: string; items: { district: string; customers: number }[]; customers: number }[] {
  const owners = districtOwners(groups);
  return TAIWAN_CITIES.map((city) => {
    const items = (TAIWAN_DISTRICTS[city] ?? [])
      .map((district) => ({ district, customers: customerCounts[areaKey(city, district)] ?? 0 }))
      .filter((x) => x.customers > 0 && !owners.has(areaKey(city, x.district)));
    return { city, items, customers: items.reduce((n, x) => n + x.customers, 0) };
  }).filter((x) => x.items.length > 0);
}

/** 兩份涵蓋範圍的差異：新增、移除的行政區 */
export function diffAreas(before: GroupAreas, after: GroupAreas) {
  const toSet = (a: GroupAreas) =>
    new Set(Object.entries(a).flatMap(([c, ds]) => ds.map((d) => areaKey(c, d))));
  const b = toSet(before);
  const a = toSet(after);
  return {
    added: [...a].filter((k) => !b.has(k)),
    removed: [...b].filter((k) => !a.has(k)),
  };
}

/**
 * 儲存群組。回傳新的群組清單；
 * 行政區若同時被其他大區的群組使用，視為「覆蓋」，會從那些群組移除（同一行政區只能屬於一個大區）。
 * 其他群組若因此變成沒有任何行政區，仍然保留（群組存在，只是範圍是空的）。
 */
export function saveGroupInto(
  groups: RegionScopeGroup[],
  next: RegionScopeGroup,
): { groups: RegionScopeGroup[]; overridden: string[] } {
  const mine = new Set(
    Object.entries(next.areas).flatMap(([c, ds]) => ds.map((d) => areaKey(c, d))),
  );
  const overridden: string[] = [];
  const others = groups
    .filter((g) => g.id !== next.id)
    .map((g) => {
      if (g.zoneId === next.zoneId) return g;
      const areas: GroupAreas = {};
      for (const [city, ds] of Object.entries(g.areas)) {
        const keep = ds.filter((d) => {
          const hit = mine.has(areaKey(city, d));
          if (hit) overridden.push(areaKey(city, d));
          return !hit;
        });
        if (keep.length) areas[city] = keep;
      }
      return { ...g, areas };
    });
  const exists = groups.some((g) => g.id === next.id);
  const merged = exists
    ? groups.map((g) => (g.id === next.id ? next : (others.find((o) => o.id === g.id) ?? g)))
    : [...others, next];
  return { groups: merged, overridden };
}

/** 儲存前檢查，回傳錯誤訊息；沒有問題回傳 null */
export function validateGroup(
  groups: RegionScopeGroup[],
  draft: RegionScopeGroup,
  isNew: boolean,
): string | null {
  const name = draft.name.trim();
  if (!name) return '請輸入群組名稱';
  if (groups.some((g) => g.id !== draft.id && g.name === name)) return '已有相同名稱的群組';
  if (!draft.zoneId) return '請選擇所屬大區';
  if (draft.leaderIds.length === 0) return '請至少選擇一位主任';
  const original = groups.find((g) => g.id === draft.id);
  if (!isNew && original && original.zoneId !== draft.zoneId) {
    // 換大區時，不能和原大區其他群組共用行政區（同一行政區只能屬於一個大區）
    const owners = districtOwners(groups.filter((g) => g.id !== draft.id));
    const clash = Object.entries(draft.areas).some(([c, ds]) =>
      ds.some((d) => (owners.get(areaKey(c, d)) ?? []).some((g) => g.zoneId === original.zoneId)),
    );
    if (clash) return '部分行政區仍被原大區的其他群組使用，請先移除這些行政區再換大區';
  }
  return null;
}
