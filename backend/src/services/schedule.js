import { query } from '../db.js';
import { validate, parseId } from '../utils/validate.js';
import { AppError, ERROR_CODES } from '../utils/response.js';
import { getScope, getWriteScope, scopeCondition, customerScopeCondition, customerInRegionNames, customerInRegionId, CUSTOMER_REGION_JOIN } from './scope.js';
import { BASE_SELECT, loadRelations, mapTask } from './tasks.js';
import { shiftOfRegion } from './taskRegion.js';

export const DIMENSIONS = ['overview', 'customer', 'employee'];
// 排班可指派的職位（與前端 ASSIGNABLE_POSITIONS 一致）
const ASSIGNABLE_POSITIONS = ['STAFF', 'CONTRACT_STAFF'];
// 一次最多查 62 天（月檢視含前後補齊的週），避免一次撈太多
export const MAX_RANGE_DAYS = 62;

const QUERY_SCHEMA = {
  dimension: { type: 'enum', values: DIMENSIONS },
  startDate: { type: 'date', required: true },
  endDate: { type: 'date', required: true },
  groupId: { type: 'string', max: 18 },
  branchId: { type: 'string', max: 18 },
  employeeId: { type: 'string', max: 18 },
  areaId: { type: 'string', max: 18 },
  area: { type: 'string', max: 20 },
  shift: { type: 'string', max: 20 },
};

const fail = (msg) => new AppError(422, ERROR_CODES.VALIDATION_ERROR, msg);
const dayNumber = (ymd) => Math.round(Date.parse(`${ymd}T00:00:00Z`) / 86400000);
export const addDays = (ymd, n) => new Date((dayNumber(ymd) + n) * 86400000).toISOString().slice(0, 10);

// 任務 → 日曆事件的起訖時間。彈性任務整天；跨夜任務的結束落在隔天。
export const eventRange = ({ date, time_mode: timeMode, start_time: start, end_time: end, is_overnight: overnight }) => {
  if (timeMode === 'FLEXIBLE') return { start: `${date}T00:00:00+08:00`, end: `${date}T23:59:00+08:00` };
  return {
    start: `${date}T${start}:00+08:00`,
    end: `${overnight ? addDays(date, 1) : date}T${end}:00+08:00`,
  };
};

// 事件的結束日期是否落在查詢範圍內（跨夜任務可能前一天開始）
export const overlapsRange = (range, startDate, endDate) =>
  range.end.slice(0, 10) >= startDate && range.start.slice(0, 10) <= endDate;

const parseQuery = (raw) => {
  const q = validate(raw, QUERY_SCHEMA);
  if (q.endDate < q.startDate) throw fail('資料驗證失敗：endDate 不可早於 startDate');
  if (dayNumber(q.endDate) - dayNumber(q.startDate) + 1 > MAX_RANGE_DAYS) {
    throw fail(`資料驗證失敗：查詢範圍最多 ${MAX_RANGE_DAYS} 天`);
  }
  return { ...q, dimension: q.dimension || 'customer' };
};

const eventsSql = (q, scope, user) => {
  const values = [q.startDate, q.endDate];
  const where = [
    "t.status NOT IN ('UNSCHEDULED', 'CANCELLED')",
    't.task_date IS NOT NULL',
    "t.task_date BETWEEN ($1::date - 1) AND $2::date", // 往前多抓一天，找跨夜任務
  ];
  const add = (sql, v) => { values.push(v); where.push(sql.replace('?', `$${values.length}`)); };
  const cond = customerScopeCondition(scope, values);
  if (cond) {
    // 轄區範圍之外，「指派給自己」的任務仍然看得到（例如員工被指派去別的轄區的客戶）
    values.push(user?.uid ?? null);
    where.push(`(${cond} OR EXISTS (SELECT 1 FROM task_assignees tam
      WHERE tam.task_id = t.id AND tam.user_id = $${values.length}::bigint))`);
  }
  if (q.groupId && q.dimension === 'customer') add('g.id = ?::bigint', parseId(q.groupId));
  if (q.branchId) add('c.id = ?::bigint', parseId(q.branchId));
  if (q.employeeId) add('EXISTS (SELECT 1 FROM task_assignees ta WHERE ta.task_id = t.id AND ta.user_id = ?::bigint)', parseId(q.employeeId));
  // 員工維度的轄區、班別是篩「員工列」，不是篩任務
  if (q.dimension !== 'employee') {
    if (q.area) { values.push([q.area]); where.push(customerInRegionNames('c', `$${values.length}`)); }
    if (q.areaId) { values.push(parseId(q.areaId)); where.push(customerInRegionId('c', `$${values.length}`)); }
    if (q.shift) add('s.name = ?', q.shift);
  }
  return { sql: `${BASE_SELECT} WHERE ${where.join(' AND ')} ORDER BY t.task_date, t.start_time NULLS FIRST, t.id`, values };
};

const customerResources = async (q, scope) => {
  const values = [];
  const where = ['c.is_active'];
  const add = (sql, v) => { values.push(v); where.push(sql.replace('?', `$${values.length}`)); };
  const cond = customerScopeCondition(scope, values);
  if (cond) where.push(cond);
  if (q.groupId) add('g.id = ?::bigint', parseId(q.groupId));
  if (q.branchId) add('c.id = ?::bigint', parseId(q.branchId));
  if (q.area) { values.push([q.area]); where.push(customerInRegionNames('c', `$${values.length}`)); }
  if (q.areaId) { values.push(parseId(q.areaId)); where.push(customerInRegionId('c', `$${values.length}`)); }
  const rows = await query(`SELECT g.id AS gid, g.name AS gname, c.id AS cid, c.name AS cname, r.color
    FROM customers c JOIN customer_groups g ON g.id = c.group_id ${CUSTOMER_REGION_JOIN}
    WHERE ${where.join(' AND ')} ORDER BY g.id, c.id`, values);
  const groups = new Map();
  for (const r of rows.rows) {
    const g = groups.get(r.gid) || { id: String(r.gid), title: r.gname, groupColor: r.color || undefined, children: [] };
    g.children.push({ id: String(r.cid), title: r.cname, groupColor: r.color || undefined });
    groups.set(r.gid, g);
  }
  return [...groups.values()];
};

const employeeResources = async (q, scope) => {
  const values = [ASSIGNABLE_POSITIONS];
  const where = ['u.is_active', 'p.code = ANY($1::text[])'];
  const add = (sql, v) => { values.push(v); where.push(sql.replace('?', `$${values.length}`)); };
  const cond = scopeCondition(scope, 'rg.name', values);
  if (cond) where.push(cond);
  if (q.employeeId) add('u.id = ?::bigint', parseId(q.employeeId));
  if (q.area) add('rg.name = ?', q.area);
  if (q.areaId) add('rg.id = ?::bigint', parseId(q.areaId));
  if (q.shift) add('sh.name = ?', q.shift);
    const rows = await query(`SELECT u.id, u.employee_no, u.name, u.region_id::text AS region_id, rg.name AS region, rg.color, sh.name AS shift
    FROM users u JOIN positions p ON p.id = u.position_id
    LEFT JOIN regions rg ON rg.id = u.region_id LEFT JOIN shifts sh ON sh.id = u.shift_id
    WHERE ${where.join(' AND ')} ORDER BY rg.name NULLS LAST, sh.id NULLS LAST, u.employee_no NULLS LAST, u.id`, values);
  return rows.rows.map((r) => {
    // 轄區名稱已含班別（北早、北一晚…），只寫轄區；沒有轄區的才寫班別
    const tag = r.region || r.shift || '';
    return { id: String(r.id), employeeNo: r.employee_no, title: tag ? `${r.name} (${tag})` : r.name, groupColor: r.color || undefined, regionId: r.region_id };
  });
};

// 任務詳細要顯示的客戶資料（地址、聯絡窗口、備用窗口）與同仁電話。
// 直接跟著班表事件回傳，不讓前端另外查客戶／員工清單——那兩份清單有轄區限制，跨區支援的任務會查不到。
const taskContacts = async (taskRows, assigneesOf) => {
  const customerIds = [...new Set(taskRows.map((r) => r.customer_id))];
  const userIds = [...new Set(taskRows.flatMap((r) => (assigneesOf.get(r.id) || []).map((a) => a.employeeId)))];
  const [cu, us] = await Promise.all([
    customerIds.length ? query(`SELECT c.id::text AS cid, c.address, cc.slot, cc.name, cc.phone FROM customers c
      LEFT JOIN customer_contacts cc ON cc.customer_id = c.id WHERE c.id = ANY($1::bigint[])`, [customerIds]) : { rows: [] },
    userIds.length ? query('SELECT id::text AS id, phone FROM users WHERE id = ANY($1::bigint[]) AND phone IS NOT NULL', [userIds]) : { rows: [] },
  ]);
  const customers = new Map();
  for (const r of cu.rows) {
    const c = customers.get(r.cid) || { address: r.address || undefined };
    if (r.slot === 1) { c.contactName = r.name; c.contactPhone = r.phone || undefined; }
    if (r.slot === 2) { c.backupName = r.name; c.backupPhone = r.phone || undefined; }
    customers.set(r.cid, c);
  }
  return { customers, phones: Object.fromEntries(us.rows.map((r) => [r.id, r.phone])) };
};

// 主任（寫入範圍有 groupIds）：哪些客戶是自己負責的群組（可以排班、修改）。其他角色回傳 null（不限制）
const writableCustomers = async (writeScope, customerIds) => {
  if (!writeScope.groupIds) return null;
  if (customerIds.length === 0) return new Set();
  const values = [customerIds];
  const cond = customerScopeCondition(writeScope, values);
  const r = await query(`SELECT c.id::text AS id FROM customers c WHERE c.id = ANY($1::bigint[]) ${cond ? `AND ${cond}` : ''}`, values);
  return new Set(r.rows.map((x) => x.id));
};

// 主任班表的列排序：每個群組一個順位（數字越小越前面）。其他角色回傳 null（照原本順序）。
//   1. 自己負責的群組 → 2. 同大區其他群組 → 3. 互看大區的群組
//   同一層內：早班、午班、晚班（不分班的最後），同班別依群組 id（例：北一晚在北二晚前面）
const SHIFT_RANK = { 早班: 0, 午班: 1, 晚班: 2 };
export const leaderGroupRanks = async (writeScope) => {
  if (!writeScope.groupIds) return null;
  const own = new Set(writeScope.groupIds);
  const [regions, peers] = await Promise.all([
    query('SELECT id::text AS id, name, shift, zone_id::text AS zone_id FROM regions WHERE is_active'),
    query('SELECT zone_id::text AS zone_id, peer_zone_id::text AS peer FROM zone_peers'),
  ]);
  const ownZones = new Set(regions.rows.filter((r) => own.has(r.id)).map((r) => r.zone_id));
  const peerZones = new Set(peers.rows.filter((p) => ownZones.has(p.zone_id)).map((p) => p.peer));
  const tierOf = (r) => {
    if (own.has(r.id)) return 0;
    if (ownZones.has(r.zone_id)) return 1;
    return peerZones.has(r.zone_id) ? 2 : 3;
  };
  const key = (r) => [tierOf(r), SHIFT_RANK[shiftOfRegion(r)] ?? 3, Number(r.id)];
  const sorted = [...regions.rows].sort((a, b) => {
    const [x, y] = [key(a), key(b)];
    return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
  });
  return new Map(sorted.map((r, i) => [r.id, { rank: i, isOwn: own.has(r.id) }]));
};

// 客戶屬於哪些群組（依地址比對 region_areas；一個客戶可能屬於多個群組）
const customerGroupIds = async (customerIds) => {
  const out = new Map();
  if (customerIds.length === 0) return out;
  const r = await query(`SELECT DISTINCT c.id::text AS cid, ra.region_id::text AS rid FROM customers c
    JOIN region_areas ra ON ra.city = c.city AND (ra.district IS NULL OR ra.district = c.district)
    WHERE c.id = ANY($1::bigint[])`, [customerIds]);
  for (const x of r.rows) out.set(x.cid, [...(out.get(x.cid) || []), x.rid]);
  return out;
};

export const getSchedule = async (user, rawQuery) => {
  const q = parseQuery(rawQuery);
  const [scope, writeScope] = await Promise.all([getScope(user), getWriteScope(user)]);
  const { sql, values } = eventsSql(q, scope, user);
  const rows = (await query(sql, values)).rows;

  const inRange = rows
    .map((r) => ({ row: r, range: eventRange(r) }))
    .filter((x) => overlapsRange(x.range, q.startDate, q.endDate));
  const taskRows = inRange.map((x) => x.row);
  const rel = await loadRelations(taskRows);

  const ids = taskRows.map((r) => r.id);
  const customerIds = [...new Set(taskRows.map((r) => r.customer_id))];
  const [colors, alerts] = taskRows.length === 0 ? [{ rows: [] }, { rows: [] }] : await Promise.all([
    query(`SELECT c.id, r.color FROM customers c ${CUSTOMER_REGION_JOIN} WHERE c.id = ANY($1::bigint[])`, [customerIds]),
    query(`SELECT task_id, string_agg(message, '；' ORDER BY id) AS reason FROM task_alerts
           WHERE task_id = ANY($1::bigint[]) GROUP BY task_id`, [ids]),
  ]);
  const contacts = await taskContacts(taskRows, rel.assignees);
  const colorOf = new Map(colors.rows.map((r) => [String(r.id), r.color || undefined]));
  const reasonOf = new Map(alerts.rows.map((r) => [String(r.task_id), r.reason]));

  // 改期補做只給主任（含）以上看；一般員工、其他員工的回應拿掉補做相關欄位
  const hideMakeup = ['STAFF', 'OTHER_STAFF'].includes(user?.role);

  const baseEvents = inRange.map(({ row: rawRow, range }) => {
    const row = hideMakeup ? { ...rawRow, is_makeup: false, original_date: null, makeup_reason: null } : rawRow;
    const assignees = rel.assignees.get(row.id) || [];
    const region = rel.regions.get(String(row.id));
    const task = mapTask(row, { contents: rel.contents.get(row.id) || [], assignees, series: rel.series.get(row.series_id) || null, region });
    const color = region?.color || colorOf.get(String(row.customer_id));
    return {
      id: `event-${row.id}`,
      taskId: String(row.id),
      regionId: region?.id ? String(region.id) : undefined,
      resourceId: String(row.customer_id),
      title: `${row.group_name} - ${row.branch_name}`,
      start: range.start,
      end: range.end,
      groupName: row.group_name,
      branchName: row.branch_name,
      alertStatus: row.alert_status,
      isRecurring: row.series_id != null,
      isOvernight: row.is_overnight,
      isMakeup: row.is_makeup || undefined,
      originalDate: row.original_date || undefined,
      backgroundColor: color,
      borderColor: color,
      extendedProps: {
        taskType: row.task_type,
        shift: row.shift || '',
        assignees,
        contents: task.contents,
        reportTypes: task.reportTypes,
        reportNotes: task.reportNotes,
        isFromPending: task.isFromPending,
        isMakeup: row.is_makeup || undefined,
        originalDate: row.original_date || undefined,
        makeupReason: task.makeupReason,
        violationReason: row.alert_status === 'CLEAN' ? undefined : reasonOf.get(String(row.id)),
        overrideReason: task.overrideRemark,
        headcount: row.headcount,
        remarks: row.remarks || '',
        customerInfo: contacts.customers.get(String(row.customer_id)),
        assigneePhones: Object.fromEntries((assignees || []).filter((a) => contacts.phones[a.employeeId]).map((a) => [a.employeeId, contacts.phones[a.employeeId]])),
        regionName: region?.name,
        regionColor: region?.color,
        timeMode: row.time_mode,
        timeRemark: row.time_remark || undefined,
        route: row.route || '',
        task,
      },
    };
  });

    // 主任只能改自己負責群組的任務（跟 taskWrite.js 的檢查一致：客戶在自己的群組，任務所屬群組也是自己的）。
  // editable: false 的任務，前端不能拖曳、不顯示編輯按鈕；其他角色一律 true（照原本的權限判斷）
  const customerResourceList = q.dimension === 'customer' ? await customerResources(q, scope) : [];
  const ownGroups = writeScope.groupIds ? new Set(writeScope.groupIds) : null;
  const writable = await writableCustomers(writeScope, [...new Set([
    ...customerIds.map(String), ...customerResourceList.flatMap((g) => g.children.map((b) => b.id)),
  ])]);
  const withEditable = (e) => {
    const { regionId, ...rest } = e;
    if (!ownGroups) return { ...rest, editable: true };
    return { ...rest, editable: writable.has(e.resourceId) && (!regionId || ownGroups.has(regionId)) };
  };
  // baseEvents 的 resourceId 還是客戶 id（員工維度之後才換成員工），所以在這裡先算好 editable
  const editableEvents = baseEvents.map(withEditable);

  if (q.dimension === 'overview') return { events: editableEvents, resources: [] };

  // 主任：每一列帶 groupRank（排序順位，見 leaderGroupRanks）與 isOwn；其他角色不帶
  const ranks = await leaderGroupRanks(writeScope);
  const NO_GROUP = Number.MAX_SAFE_INTEGER; // 沒有群組的排最後

  if (q.dimension === 'customer') {
    const groupsOf = ranks ? await customerGroupIds(customerResourceList.flatMap((g) => g.children.map((b) => b.id))) : null;
    // 客戶同時屬於多個群組時，用排最前面的那個（例：同時在北早、北一晚 → 算北早）
    const rankOfCustomer = (cid) => Math.min(NO_GROUP, ...(groupsOf.get(cid) || []).map((rid) => ranks.get(rid)?.rank ?? NO_GROUP));
    const resources = customerResourceList.map((g) => ({
      ...g,
      children: g.children.map((b) => (ranks ? { ...b, isOwn: writable.has(b.id), groupRank: rankOfCustomer(b.id) } : b)),
    }));
    const valid = new Set(resources.flatMap((g) => g.children.map((b) => b.id)));
    return { events: editableEvents.filter((e) => valid.has(e.resourceId)), resources };
  }

  // 員工維度：每位指派人員一筆事件；只保留出現在員工列上的
  const resources = (await employeeResources(q, scope)).map(({ regionId, ...r }) => (ranks
    ? { ...r, isOwn: Boolean(regionId && ownGroups.has(regionId)), groupRank: ranks.get(regionId)?.rank ?? NO_GROUP }
    : r));
  const valid = new Set(resources.map((r) => r.id));
  const events = editableEvents.flatMap((e) => e.extendedProps.assignees
    .filter((a) => valid.has(a.employeeId))
    .map((a) => ({ ...e, id: `${e.id}-${a.employeeId}`, resourceId: a.employeeId })));
  return { events, resources };
};
