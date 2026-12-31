/**
 * 轄區範圍管理頁（/region-scope）使用的型別。
 * 大區（Zone）底下有多個群組（Group），群組涵蓋多個縣市的部分或全部行政區。
 * 同一個行政區只能屬於一個大區，但可以同時屬於同大區內的多個群組。
 */

/** 班別 */
export type RegionShift = '早班' | '午班' | '晚班' | '不分班';

/** 可被指派為主任／副理的人員（之後改由員工 API 提供） */
export interface RegionPerson {
  id: string;
  name: string;
  role: 'LEADER' | 'MANAGER';
}

/** 大區 */
export interface Zone {
  id: string;
  name: string;
  sortOrder: number;
  /** 管理此大區的副理（可多位，一位副理也可管多個大區） */
  managerIds: string[];
  /** 互看並可代排班的其他大區 */
  peerZoneIds: string[];
  /** 主任可編輯的範圍：ZONE＝整個大區、GROUP＝只有自己的群組（後端預設 ZONE） */
  leaderScope?: 'ZONE' | 'GROUP';
  /** 後端的最後更新時間，儲存時原樣送回，用來偵測有人同時修改 */
  updatedAt?: string;
}

/** 縣市 → 該群組涵蓋的行政區 */
export type GroupAreas = Record<string, string[]>;

/** 群組（北早、北晚、桃竹晚…） */
export interface RegionScopeGroup {
  id: string;
  name: string;
  zoneId: string;
  shift: RegionShift;
  /** 群組代表色（hex） */
  color: string;
  /** 負責此群組的主任（可多位） */
  leaderIds: string[];
  areas: GroupAreas;
  /** 後端的最後更新時間；沒有代表尚未儲存的新群組 */
  updatedAt?: string;
}

/** 有客戶、但行政區沒被任何群組涵蓋的客戶 */
export interface UnassignedCustomer {
  id: string;
  groupName: string;
  branchName: string;
  city: string;
  district: string;
}

/** 轄區範圍頁的完整資料 */
export interface RegionScopeData {
  zones: Zone[];
  groups: RegionScopeGroup[];
  people: RegionPerson[];
  /** 各行政區目前的客戶數（key 為「縣市|行政區」），用來找出有客戶卻沒被規劃到轄區的行政區 */
  customerCounts: Record<string, number>;
  /** 未分配行政區的客戶清單（舊資料沒有這個欄位） */
  unassignedCustomers?: UnassignedCustomer[];
}
