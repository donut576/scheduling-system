import { query } from '../db.js';
import { resolveScope } from './scopeResolve.js';

// 讀出登入者的所屬群組、副理管的大區，再交給 resolveScope 決定可看、可改的群組。
// 找不到登入者對應的員工（uid 是空的）時什麼都看不到；管理員不查資料庫。
const loadScope = async (user) => {
  // SYSADMIN（系統維運）、OTHER_STAFF（其他員工，全頁唯讀）本來就不屬於任何組別/大區，視為全區
  if (['ADMIN', 'SYSADMIN', 'OTHER_STAFF'].includes(user.role)) return { all: true };
  if (!user.uid) return { regionNames: [], writeRegionNames: [], dataRegionNames: [] };
  const [me, zones, regions] = await Promise.all([
    query(`SELECT u.id,
        COALESCE((SELECT array_agg(DISTINCT x.region_id) FROM (
          SELECT ur.region_id FROM user_regions ur WHERE ur.user_id = u.id
          UNION SELECT u.region_id WHERE u.region_id IS NOT NULL
          UNION SELECT rl.region_id FROM region_leaders rl WHERE rl.user_id = u.id) x), '{}') AS own_regions,
        COALESCE((SELECT array_agg(zm.zone_id) FROM zone_managers zm WHERE zm.user_id = u.id), '{}') AS managed_zones
      FROM users u WHERE u.id = $1::bigint`, [user.uid]),
    query(`SELECT z.id, z.leader_scope,
        COALESCE((SELECT array_agg(zp.peer_zone_id) FROM zone_peers zp JOIN zones pz ON pz.id = zp.peer_zone_id AND pz.is_active
          WHERE zp.zone_id = z.id), '{}') AS peers FROM zones z WHERE z.is_active`),
    query('SELECT id, name, zone_id FROM regions WHERE is_active'),
  ]);
  if (me.rows.length === 0) return { regionNames: [], writeRegionNames: [], dataRegionNames: [] };
  const row = me.rows[0];
  return resolveScope({
    role: user.role,
    ownRegionIds: row.own_regions,
    managedZoneIds: row.managed_zones,
    zones: zones.rows.map((z) => ({ id: z.id, leaderScope: z.leader_scope, peerZoneIds: z.peers })),
    regions: regions.rows.map((r) => ({ id: r.id, name: r.name, zoneId: r.zone_id })),
  });
};

// 登入者可以「看」的範圍（任務、班表、客戶、員工的列表共用同一套規則；含互看大區）。
// 回傳 { all: true }（不限制）或 { regionNames: [...] }（空陣列代表什麼都看不到）。
export const getScope = async (user) => {
  const s = await loadScope(user);
  return s.all ? s : { regionNames: s.regionNames };
};


// 可以新增、修改任務與排班的範圍。主任只有自己負責的群組（大區、互看大區只能看）；副理含互看大區（代排班）。
// isWriteScope 讓寫入時分得出「看得到但不能改」，回 403 而不是 404。
// groupIds（只有主任有）：任務本身所屬的群組也要是其中之一（見 taskWrite.js requireTaskGroup）。
export const getWriteScope = async (user) => {
  const s = await loadScope(user);
  if (s.all) return s;
  return { regionNames: s.writeRegionNames, isWriteScope: true, ...(s.writeGroupIds ? { groupIds: s.writeGroupIds } : {}) };
};

// 寫入被範圍擋下時的訊息（看得到但不是自己負責的群組）
export const OUT_OF_WRITE_SCOPE = '這不是你負責的群組，只能查看，不能新增或修改';

// 可以修改員工、客戶「主檔資料」的範圍（不含互看大區：互看只能看與代排班，不能改對方的主檔）
export const getDataScope = async (user) => {
  const s = await loadScope(user);
  return s.all ? s : { regionNames: s.dataRegionNames };
};

// ===== 客戶 ↔ 群組（北早、北一晚…）=====
// 客戶的群組由客戶的縣市、行政區比對 region_areas 算出；一個客戶可能屬於多個群組。
// c 是客戶資料表在 SQL 裡的別名（通常是 'c'）。
const areaMatch = (c) => `ra.city = ${c}.city AND (ra.district IS NULL OR ra.district = ${c}.district)`;

// 客戶的「主要群組」（顯示名稱、顏色用）：符合的群組裡 id 最小的一個。用法：放在 FROM 後面，之後用 r.name、r.color。
export const CUSTOMER_REGION_JOIN = `LEFT JOIN regions r ON r.id = (
  SELECT ra.region_id FROM region_areas ra WHERE ${areaMatch('c')} ORDER BY ra.region_id LIMIT 1)`;

// 客戶所屬的全部群組名稱（字串陣列；沒有符合的群組時是 NULL）
export const customerRegionNamesSql = (c) => `(SELECT array_agg(DISTINCT rg.name ORDER BY rg.name)
  FROM region_areas ra JOIN regions rg ON rg.id = ra.region_id WHERE ${areaMatch(c)})`;

// 客戶是否屬於指定名稱的群組之一。placeholder 是已經放進 values 的參數位置（例如 '$3'，內容是字串陣列）。
export const customerInRegionNames = (c, placeholder) => `EXISTS (
  SELECT 1 FROM region_areas ra JOIN regions rg ON rg.id = ra.region_id
  WHERE ${areaMatch(c)} AND rg.name = ANY(${placeholder}::text[]))`;

// 客戶是否屬於指定 id 的群組（placeholder 的內容是群組 id）
export const customerInRegionId = (c, placeholder) => `EXISTS (
  SELECT 1 FROM region_areas ra WHERE ra.region_id = ${placeholder}::bigint AND ${areaMatch(c)})`;

// 登入者的範圍 → 客戶的 SQL 條件。不限範圍回傳 null；沒有任何群組可看回傳 'FALSE'。
export const customerScopeCondition = (scope, values, c = 'c') => {
  if (scope.all) return null;
  if (scope.regionNames.length === 0) return 'FALSE';
  values.push(scope.regionNames);
  return customerInRegionNames(c, `$${values.length}`);
};

// 把範圍轉成 SQL 條件（員工用：員工自己所屬群組的名稱欄位）。regionNameSql 是轄區名稱欄位（例如 'r.name'）。
// 不限範圍回傳 null；沒有任何轄區可看回傳 'FALSE'。值一律放進 values 用參數傳入。
export const scopeCondition = (scope, regionNameSql, values) => {
  if (scope.all) return null;
  if (scope.regionNames.length === 0) return 'FALSE';
  values.push(scope.regionNames);
  return `${regionNameSql} = ANY($${values.length}::text[])`;
};
// 「指派給我」的任務條件（跨區支援：自己的任務不受轄區限制）。t 是任務資料表別名。
export const taskAssignedToMe = (user, values, t = 't') => {
  if (!user?.uid) return null;
  values.push(user.uid);
  return `EXISTS (SELECT 1 FROM task_assignees ta
    WHERE ta.task_id = ${t}.id AND ta.user_id = $${values.length}::bigint)`;
};

// 「這個客戶有指派給我的有效任務」條件。c 是客戶資料表別名。
export const customerHasMyTask = (user, values, c = 'c') => {
  if (!user?.uid) return null;
  values.push(user.uid);
  return `EXISTS (SELECT 1 FROM tasks t2
    JOIN task_assignees ta ON ta.task_id = t2.id
    WHERE t2.customer_id = ${c}.id AND ta.user_id = $${values.length}::bigint
      AND t2.status NOT IN ('UNSCHEDULED', 'CANCELLED'))`;
};
