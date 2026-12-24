/**
 * 群組色彩指派工具模組。
 *
 * 以決定性（deterministic）方式為每個員工群組指派一個唯一的顏色代碼。
 *
 * 設計原則 (Property 21: 群組色彩唯一性)：
 * 顏色依群組識別碼「第一次出現」之順序，從固定且有序的調色盤中依序指派。
 * 只要不重複的群組數量不超過調色盤長度 (`GROUP_COLOR_PALETTE.length`)，
 * 即可保證每個群組獲得之顏色皆與其他群組不同（兩兩唯一）。
 * 若不重複的群組數量超過調色盤長度，顏色會循環重複使用（取模運算），
 * 此時無法再保證唯一性——若系統需支援比調色盤更多的同時存在群組，
 * 應擴充調色盤內容。
 *
 * Validates: Requirements 11.4
 */

/**
 * 地區標準主題色彩（莫蘭迪柔和雅緻調色：台北 #7a69c0、新竹 #69c0a5、台中 #c09569、台南 #c06984）
 */
export const AREA_COLOR_MAP: Record<string, string> = {
  台北: '#7a69c0',
  新竹: '#69c0a5',
  台中: '#c09569',
  台南: '#c06984',
  // PE 新規則的 12 個群組（同區同色系：北＝紫、桃＝綠、中＝褐、嘉＝藍、南＝紅；與後端 seed.sql 的 regions.color 一致）
  北早: '#7a69c0',
  北一晚: '#5d4ba8',
  北二晚: '#9a8bd6',
  北午: '#CBB2E8',
  桃一早: '#69c0a5',
  桃二早: '#4fa88c',
  桃竹晚: '#8fd3bd',
  中區早: '#c09569',
  中區晚: '#a87a4d',
  嘉義早: '#69a5c0',
  嘉義晚: '#4a87a3',
  南區早: '#c06984',
  南區晚: '#a24a67',
};

/** 12 個群組名稱（北三、桃三、中嘉南各分早晚）。比對時長的名稱放前面 */
const GROUP_NAMES_9 = [
  '北一晚',
  '北二晚',
  '北午晚',
  '桃一早',
  '桃二早',
  '桃竹晚',
  '北早',
  '中區早',
  '中區晚',
  '嘉義早',
  '嘉義晚',
  '南區早',
  '南區晚',
] as const;

/**
 * 群組色彩指派所使用之現代高質感固定調色盤。
 * 所有顏色在視覺上具備高品質質感，且適合用作 Ant Design `Tag` 與行事曆事件色塊。
 */
export const GROUP_COLOR_PALETTE: readonly string[] = [
  '#7a69c0',
  '#69c0a5',
  '#c09569',
  '#c06984',
  '#69a5c0',
  '#c069b2',
  '#69c07e',
  '#c07b69',
  '#8469c0',
  '#2563EB',
  '#059669',
  '#D97706',
  '#7C3AED',
  '#E11D48',
  '#0D9488',
  '#4F46E5',
  '#EA580C',
  '#0891B2',
  '#9333EA',
];

/**
 * 純函式：依「第一次出現」之順序，為 `groupIds` 中每個不重複的群組識別碼指派一個唯一顏色。
 *
 * 保證：若不重複的群組識別碼數量 <= GROUP_COLOR_PALETTE.length，
 * 則所有指派之顏色皆兩兩唯一（不會有兩個不同群組共用同一顏色）。
 *
 * @param groupIds 群組識別碼清單（可包含重複值；順序會影響指派結果）
 * @returns 由群組識別碼對應至指派之 hex 色碼的 Map
 */
export function assignGroupColors(groupIds: string[]): Map<string, string> {
  const colorMap = new Map<string, string>();
  let nextIndex = 0;

  for (const groupId of groupIds) {
    if (!colorMap.has(groupId)) {
      // 依調色盤長度取模，確保索引超出調色盤長度時能循環使用
      const color = GROUP_COLOR_PALETTE[nextIndex % GROUP_COLOR_PALETTE.length] as string;
      colorMap.set(groupId, color);
      nextIndex += 1;
    }
  }

  return colorMap;
}

/**
 * 模組層級的顏色註冊表，用於在整個應用程式生命週期中記憶（memoize）顏色指派結果，
 * 確保同一個群組識別碼一旦指派過顏色後，之後查詢都會回傳相同顏色，
 * 且呼叫端不需每次都傳入完整的已知群組清單。
 */
const groupColorRegistry = new Map<string, string>();
let registryNextIndex = 0;

/**
 * 取得 `groupId` 對應之顏色。
 * 若群組識別碼包含地區關鍵字（台北、新竹、台中、台南），直接對應至與地圖一致之四大責任轄區專屬色；
 * 各班別（大夜班、早班、午班）均統一採用該地區主題色彩，不同地區才作區分。
 * 若為自訂或未匹配之群組 ID，則從調色盤指派顏色並快取。
 *
 * @param groupId 群組識別碼或地區字串
 * @returns 指派給該群組之 hex 色碼
 */
export function getGroupColor(groupId: string): string {
  if (!groupId) return AREA_COLOR_MAP['台北'] || '#7a69c0';

  const text = String(groupId).trim().replace(/臺/g, '台');
  const matched9 = GROUP_NAMES_9.find((name) => text.includes(name));
  if (matched9) return AREA_COLOR_MAP[matched9] as string;
  if (
    text.includes('台北') ||
    text.includes('taipei') ||
    text.includes('北區') ||
    text.includes('北組')
  ) {
    return AREA_COLOR_MAP['台北'] || '#7a69c0';
  }
  if (
    text.includes('新竹') ||
    text.includes('hsinchu') ||
    text.includes('竹區') ||
    text.includes('竹組')
  ) {
    return AREA_COLOR_MAP['新竹'] || '#69c0a5';
  }
  if (
    text.includes('台中') ||
    text.includes('taichung') ||
    text.includes('中區') ||
    text.includes('中組')
  ) {
    return AREA_COLOR_MAP['台中'] || '#c09569';
  }
  if (
    text.includes('台南') ||
    text.includes('tainan') ||
    text.includes('南區') ||
    text.includes('南組')
  ) {
    return AREA_COLOR_MAP['台南'] || '#c06984';
  }

  const cached = groupColorRegistry.get(groupId);
  if (cached) {
    return cached;
  }

  const color = GROUP_COLOR_PALETTE[registryNextIndex % GROUP_COLOR_PALETTE.length] as string;
  registryNextIndex += 1;
  groupColorRegistry.set(groupId, color);
  return color;
}

/**
 * 清空模組層級的顏色註冊表。主要用於測試時重置狀態，避免測試間互相污染。
 */
export function resetGroupColorRegistry(): void {
  groupColorRegistry.clear();
  registryNextIndex = 0;
}
