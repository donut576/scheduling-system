/**
 * 下拉選單字典資料 store
 *
 * 集中管理任務類型、班次、路線、證照、職位、群組等下拉選單選項資料。
 * 預設值取自 constants；接真後端時登入後由 loadDict 向 GET /dict 取得資料庫的班別與任務內容並覆寫，
 * 並以 persist middleware 將部分資料快取於 localStorage。
 */
import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import type { SelectOption } from '@/types/common';
import { dictApi } from '@/api/dict';
import { isRealApi } from '@/utils/dataSource';
import {
  TASK_TYPE_OPTIONS,
  TASK_CONTENT_OPTIONS,
  SHIFT_OPTIONS,
  ROUTE_OPTIONS,
} from '@/constants/taskStatus';
import { LICENSE_TYPE_OPTIONS } from '@/constants/licenseTypes';
import { POSITION_OPTIONS } from '@/constants/positions';
import { EMPLOYEE_GROUP_OPTIONS } from '@/constants/groups';

interface DictState {
  /** 任務類型選項 */
  taskTypes: SelectOption[];
  /** 班次選項 */
  shifts: SelectOption[];
  /** 路線選項 */
  routes: SelectOption[];
  /** 任務內容選項 */
  contents: SelectOption[];
  /** 證照類型選項 */
  licenses: SelectOption[];
  /** 職位選項 */
  positions: SelectOption[];
  /** 群組選項 */
  groups: SelectOption[];
  /** 字典資料版本號，供未來快取失效判斷使用 */
  version: string;

  // Actions
  /** 從後端載入班別與任務內容；失敗時維持目前的選項。模擬資料模式不載入 */
  loadDict: () => Promise<void>;
  /** 設定班次選項 */
  setShifts: (shifts: SelectOption[]) => void;
  /** 設定路線選項 */
  setRoutes: (routes: SelectOption[]) => void;
  /** 設定群組選項 */
  setGroups: (groups: SelectOption[]) => void;
}

/** 內容沒變就沿用原本的陣列：任務表單會在選項陣列改變時重設欄位，避免填到一半被清掉 */
const keepIfSame = (current: SelectOption[], next?: SelectOption[]): SelectOption[] =>
  !next?.length || JSON.stringify(current) === JSON.stringify(next) ? current : next;

/** 下拉選單字典資料 store（persist 至 localStorage） */
export const useDictStore = create<DictState>()(
  persist(
    (set) => ({
      taskTypes: TASK_TYPE_OPTIONS,
      shifts: SHIFT_OPTIONS,
      routes: ROUTE_OPTIONS,
      contents: TASK_CONTENT_OPTIONS,
      licenses: LICENSE_TYPE_OPTIONS,
      positions: POSITION_OPTIONS,
      groups: EMPLOYEE_GROUP_OPTIONS,
      version: '1.0.0',

      loadDict: async () => {
        if (!isRealApi) return;
        try {
          const { shifts, contents } = (await dictApi.get()).data.data;
          set((state) => ({
            shifts: keepIfSame(state.shifts, shifts),
            contents: keepIfSame(state.contents, contents),
          }));
        } catch (error) {
          console.error('載入下拉選單字典失敗，沿用目前的選項', error);
        }
      },

      setShifts: (shifts: SelectOption[]) => set({ shifts }),
      setRoutes: (routes: SelectOption[]) => set({ routes }),
      setGroups: (groups: SelectOption[]) => set({ groups }),
    }),
    {
      name: 'ecolab-dict-store',
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({
        shifts: state.shifts,
        groups: state.groups,
        version: state.version,
      }),
      // 路次是程式內的固定選項，不用瀏覽器存的舊清單（之前存過的也忽略）
      merge: (persisted, current) => ({
        ...current,
        ...(persisted as Partial<typeof current>),
        routes: current.routes,
      }),
    },
  ),
);
