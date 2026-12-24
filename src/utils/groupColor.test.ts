/**
 * 測試對象：src/utils/groupColor.ts
 * 涵蓋 assignGroupColors 與 getGroupColor（含記憶化註冊表）之群組色彩指派邏輯，
 * 包含 property-based tests（fast-check）驗證色彩唯一性與指派結果之一致性。
 */
import { describe, it, expect, beforeEach } from 'vitest';
import * as fc from 'fast-check';
import {
  assignGroupColors,
  getGroupColor,
  resetGroupColorRegistry,
  registerRegionColors,
  resetRegionColors,
  getRegionColor,
  GROUP_COLOR_PALETTE,
  AREA_COLOR_MAP,
} from './groupColor';

/**
 * **Validates: Requirements 11.4**
 *
 * Property 21: 群組色彩唯一性
 * 驗證：for any 兩個不同員工群組，系統指派之色彩編碼互不相同
 */

// Generator for a set of distinct group identifiers, bounded by palette size
// so uniqueness is guaranteed by design (see groupColor.ts doc comments).
const arbDistinctGroupIds = fc.uniqueArray(fc.string({ minLength: 1, maxLength: 10 }), {
  minLength: 0,
  maxLength: GROUP_COLOR_PALETTE.length,
});

describe('Property 21: 群組色彩唯一性', () => {
  it('assignGroupColors: 任意兩個不同群組 ID 所指派之色彩互不相同', () => {
    fc.assert(
      fc.property(arbDistinctGroupIds, (groupIds) => {
        const colorMap = assignGroupColors(groupIds);
        const colors = [...colorMap.values()];
        const uniqueColors = new Set(colors);

        // Number of unique colors assigned must equal number of distinct groups
        expect(uniqueColors.size).toBe(colorMap.size);
      }),
      { numRuns: 200 },
    );
  });

  it('assignGroupColors: 每個群組皆指派一個色彩編碼', () => {
    fc.assert(
      fc.property(arbDistinctGroupIds, (groupIds) => {
        const colorMap = assignGroupColors(groupIds);
        for (const groupId of groupIds) {
          expect(colorMap.has(groupId)).toBe(true);
          expect(typeof colorMap.get(groupId)).toBe('string');
        }
      }),
      { numRuns: 200 },
    );
  });

  it('assignGroupColors: 相同輸入多次呼叫結果一致（相同群組指派相同色彩）', () => {
    fc.assert(
      fc.property(arbDistinctGroupIds, (groupIds) => {
        const colorMap1 = assignGroupColors(groupIds);
        const colorMap2 = assignGroupColors(groupIds);

        for (const groupId of groupIds) {
          expect(colorMap1.get(groupId)).toBe(colorMap2.get(groupId));
        }
      }),
      { numRuns: 200 },
    );
  });

  describe('getGroupColor (memoized registry)', () => {
    beforeEach(() => {
      resetGroupColorRegistry();
    });

    it('任意兩個不同群組 ID（數量不超過調色盤大小）指派之色彩互不相同', () => {
      fc.assert(
        fc.property(arbDistinctGroupIds, (groupIds) => {
          resetGroupColorRegistry();
          const colors = groupIds.map((id) => getGroupColor(id));
          const uniqueColors = new Set(colors);
          expect(uniqueColors.size).toBe(groupIds.length);
        }),
        { numRuns: 200 },
      );
    });

    it('同一群組 ID 重複查詢應回傳相同色彩', () => {
      fc.assert(
        fc.property(fc.string({ minLength: 1, maxLength: 10 }), (groupId) => {
          resetGroupColorRegistry();
          const color1 = getGroupColor(groupId);
          const color2 = getGroupColor(groupId);
          expect(color1).toBe(color2);
        }),
        { numRuns: 100 },
      );
    });

    it('各地區員工（不論早班/大夜班）均直接對應至與地圖一致之地區主題色彩', () => {
      expect(getGroupColor('台北')).toBe(AREA_COLOR_MAP['台北']);
      expect(getGroupColor('台北 早班')).toBe(AREA_COLOR_MAP['台北']);
      expect(getGroupColor('台北 大夜班')).toBe(AREA_COLOR_MAP['台北']);
      expect(getGroupColor('taipei-morning')).toBe(AREA_COLOR_MAP['台北']);

      expect(getGroupColor('新竹')).toBe(AREA_COLOR_MAP['新竹']);
      expect(getGroupColor('新竹 早班')).toBe(AREA_COLOR_MAP['新竹']);
      expect(getGroupColor('新竹 大夜班')).toBe(AREA_COLOR_MAP['新竹']);

      expect(getGroupColor('台中')).toBe(AREA_COLOR_MAP['台中']);
      expect(getGroupColor('台中 早班')).toBe(AREA_COLOR_MAP['台中']);
      expect(getGroupColor('台中 大夜班')).toBe(AREA_COLOR_MAP['台中']);

      expect(getGroupColor('台南')).toBe(AREA_COLOR_MAP['台南']);
      expect(getGroupColor('台南 早班')).toBe(AREA_COLOR_MAP['台南']);
      expect(getGroupColor('台南 大夜班')).toBe(AREA_COLOR_MAP['台南']);
    });
  });
});

describe('PE 新規則 12 個群組的顏色', () => {
  it('每個群組名稱對到自己的顏色，且 12 個顏色互不相同（桃、北各自同色系但不同深淺）', () => {
    const names = [
      '北早',
      '北一晚',
      '北二晚',
      '桃一早',
      '桃二早',
      '桃竹晚',
      '中區早',
      '中區晚',
      '嘉義早',
      '嘉義晚',
      '南區早',
      '南區晚',
    ];
    const colors = names.map((n) => getGroupColor(n));
    names.forEach((n, i) => expect(colors[i]).toBe(AREA_COLOR_MAP[n]));
    // 北早與中區、南區等不會撞色；北早與台北舊色相同是刻意的（沿用既有紫色）
    expect(new Set(colors).size).toBe(names.length);
  });

  it('名稱帶其他字也能比對（例如「北一晚 大夜班」）；北一晚不會被「北早」搶走', () => {
    expect(getGroupColor('北一晚 大夜班')).toBe(AREA_COLOR_MAP['北一晚']);
    expect(getGroupColor('桃竹晚')).toBe(AREA_COLOR_MAP['桃竹晚']);
  });
});

describe('資料庫的群組顏色（regions.color）優先', () => {
  beforeEach(() => resetRegionColors());

  it('登記後改用資料庫顏色，寫死名單沒有的群組（北午）也有固定顏色', () => {
    registerRegionColors([
      { name: '北午', color: '#c9b6e4' },
      { name: '北早', color: '#111111' },
    ]);
    expect(getGroupColor('北午')).toBe('#c9b6e4');
    expect(getGroupColor('北早')).toBe('#111111');
    expect(getGroupColor('北午 主任')).toBe('#c9b6e4');
  });

  it('資料庫沒有的群組照舊用寫死名單；數字 id 不會被誤認成群組名稱', () => {
    registerRegionColors([{ name: '北午', color: '#c9b6e4' }]);
    expect(getRegionColor('北一晚')).toBe(AREA_COLOR_MAP['北一晚']);
    expect(getRegionColor('不存在的群組')).toBeUndefined();
    expect(getGroupColor('3')).not.toBe('#c9b6e4');
  });

  it('清空後回到寫死名單', () => {
    registerRegionColors([{ name: '北早', color: '#111111' }]);
    resetRegionColors();
    expect(getGroupColor('北早')).toBe(AREA_COLOR_MAP['北早']);
  });
});
