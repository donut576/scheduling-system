import { query } from '../db.js';
import { validate, parseId } from '../utils/validate.js';
import { parsePaging, toPage } from '../utils/pagination.js';
import { AppError, ERROR_CODES } from '../utils/response.js';
import { getScope, getDataScope } from './scope.js';

// 員工是否屬於指定名稱的群組之一（placeholder 的內容是字串陣列）
const EXISTS_REGION_NAMES = (placeholder) => `EXISTS (SELECT 1 FROM user_regions ur JOIN regions r2 ON r2.id = ur.region_id
    WHERE ur.user_id = u.id AND r2.name = ANY(${placeholder}::text[]))`;

const LIST_SCHEMA = {
  keyword: { type: 'string', max: 50 },
  groupId: { type: 'string', max: 18 },
  area: { type: 'string', max: 20 },
  shift: { type: 'string', max: 20 },
  position: { type: 'string', max: 20 },
  license: { type: 'string', max: 30 },
    // 主任的員工頁只列自己負責群組的員工（排班時的指派人員選單仍看得到同大區、互看大區，才能找人支援）；其他角色忽略
  ownRegionsOnly: { type: 'enum', values: ['true', 'false'] },
};

const likeEscape = (s) => s.replace(/[\\%_]/g, (m) => `\\${m}`);

const FROM_SQL = `FROM users u
  JOIN positions p ON p.id = u.position_id
  LEFT JOIN regions rg ON rg.id = u.region_id
  LEFT JOIN shifts sh ON sh.id = u.shift_id`;

// 密碼等敏感欄位完全不查。持有證照只算「今天有效」的；指定休假把區間展開成每一天。
const SELECT_SQL = `SELECT u.id, u.name, u.phone, u.email, u.employee_no, u.is_active, p.code AS position,
  rg.id AS region_id, rg.name AS region_name, rg.color, sh.name AS shift_name,
  COALESCE((SELECT json_agg(json_build_object('id', r2.id::text, 'name', r2.name) ORDER BY r2.id)
    FROM user_regions ur JOIN regions r2 ON r2.id = ur.region_id WHERE ur.user_id = u.id), '[]'::json) AS regions,
  COALESCE((SELECT json_agg(json_build_object('id', z.id::text, 'name', z.name) ORDER BY z.sort_order, z.id)
    FROM zone_managers zm JOIN zones z ON z.id = zm.zone_id AND z.is_active WHERE zm.user_id = u.id), '[]'::json) AS zones,
  (SELECT ul.leave_type FROM user_leaves ul WHERE ul.user_id = u.id ORDER BY ul.start_date DESC LIMIT 1) AS leave_type,
  COALESCE((SELECT json_agg(json_build_object('start', to_char(ul.start_date, 'YYYY-MM-DD'), 'end', to_char(ul.end_date, 'YYYY-MM-DD'),
      'leaveType', ul.leave_type) ORDER BY ul.start_date) FROM user_leaves ul WHERE ul.user_id = u.id), '[]'::json) AS leave_periods,
  COALESCE((SELECT array_agg(DISTINCT to_char(d, 'YYYY-MM-DD')) FROM user_leaves ul
    CROSS JOIN LATERAL generate_series(ul.start_date::timestamp, ul.end_date::timestamp, interval '1 day') d
    WHERE ul.user_id = u.id), '{}') AS leaves,
  COALESCE((SELECT array_agg(l.code ORDER BY l.id) FROM user_licenses x JOIN licenses l ON l.id = x.license_id
    WHERE x.user_id = u.id
      AND (x.effective_on IS NULL OR x.effective_on <= current_date)
      AND (x.expires_on IS NULL OR x.expires_on >= current_date)), '{}') AS licenses,
  COALESCE((SELECT json_agg(json_build_object('code', l.code, 'effectiveOn', to_char(x.effective_on, 'YYYY-MM-DD'),
      'expiresOn', to_char(x.expires_on, 'YYYY-MM-DD')) ORDER BY l.id)
    FROM user_licenses x JOIN licenses l ON l.id = x.license_id WHERE x.user_id = u.id), '[]'::json) AS license_details`;

export const mapEmployee = (row) => ({
  id: String(row.id),
  name: row.name,
  phone: row.phone || '',
  email: row.email || '',
  employeeNo: row.employee_no,
  position: row.position,
  groupId: row.region_id ? String(row.region_id) : '', // 主要群組（第一個）
  groupName: row.region_name || '', // 新群組名稱已含早／晚班（北早、北一晚…），不再接班別
  // 全部所屬群組：主任、副理可多個，其他職位只有一個。沒有 user_regions 資料時退回主要群組
  groupIds: row.regions?.length ? row.regions.map((r) => r.id) : (row.region_id ? [String(row.region_id)] : []),
  groupNames: row.regions?.length ? row.regions.map((r) => r.name) : (row.region_name ? [row.region_name] : []),
  // 副理負責的大區（只有副理有值；副理、行政、其他人員的組別是空的）
  zoneIds: (row.zones || []).map((z) => z.id),
  zoneNames: (row.zones || []).map((z) => z.name),
  area: row.region_name || '',
  shift: row.shift_name || '',
  groupColor: row.color || '',
  leaveType: row.leave_type || undefined,
  leaves: row.leave_periods || [], // 每一段排休各有自己的假別 [{ start, end, leaveType }]
  designatedLeaves: [...(row.leaves || [])].sort(), // 展開成每一天（排班警示、選員工沿用）
  licenses: row.licenses || [], // 今天有效的證照代碼（排班、舊功能沿用）
  licenseDetails: row.license_details || [], // 全部證照含生效日、到期日（沒有日期為 null）
  isActive: row.is_active,
});

// 主任只管組員：一般員工、約聘員工、主任；看不到副理、行政
export const LEADER_VISIBLE_POSITIONS = ['STAFF', 'CONTRACT_STAFF', 'LEADER'];

export const buildEmployeeFilter = (filters, scope, excludeUserId = null, onlyPositions = null) => {
  const values = [];
  const where = ['u.is_active'];
  // 範圍：主要群組在範圍內，或任一所屬群組在範圍內（主任、副理可有多個群組）
  if (!scope.all) {
    if (scope.regionNames.length === 0) where.push('FALSE');
    else {
      values.push(scope.regionNames);
      where.push(`(rg.name = ANY($${values.length}::text[]) OR ${EXISTS_REGION_NAMES(`$${values.length}`)})`);
    }
  }
  const add = (sql, v) => { values.push(v); where.push(sql.replace('?', `$${values.length}`)); };
  if (filters.keyword) {
    values.push(`%${likeEscape(filters.keyword)}%`);
    const p = `$${values.length}`;
    where.push(`(u.name ILIKE ${p} OR u.employee_no ILIKE ${p} OR u.phone ILIKE ${p} OR u.email ILIKE ${p})`);
  }
  if (excludeUserId) add('u.id <> ?::bigint', excludeUserId);
  if (onlyPositions) add('p.code = ANY(?::text[])', onlyPositions);
  if (filters.groupId) {
    values.push(parseId(filters.groupId));
    where.push(`(rg.id = $${values.length}::bigint OR EXISTS (SELECT 1 FROM user_regions ur WHERE ur.user_id = u.id AND ur.region_id = $${values.length}::bigint))`);
  }
  if (filters.area) {
    values.push(filters.area);
    where.push(`(rg.name = $${values.length} OR ${EXISTS_REGION_NAMES(`ARRAY[$${values.length}]::text[]`)})`);
  }
  if (filters.shift) add('sh.name = ?', filters.shift);
  if (filters.position) add('p.code = ?', filters.position);
  if (filters.license) {
    add(`EXISTS (SELECT 1 FROM user_licenses x JOIN licenses l ON l.id = x.license_id
      WHERE x.user_id = u.id AND l.code = ?
        AND (x.effective_on IS NULL OR x.effective_on <= current_date)
        AND (x.expires_on IS NULL OR x.expires_on >= current_date))`, filters.license);
  }
  return { whereSql: where.length ? `WHERE ${where.join(' AND ')}` : '', values };
};

export const listEmployees = async (user, rawQuery) => {
  const filters = validate(rawQuery, LIST_SCHEMA);
  const paging = parsePaging(rawQuery);
    // 主任只看組員（一般、約聘、主任），列表不含自己；管理員、經理看全部
  const isLeader = user.role === 'LEADER';
  const scope = isLeader && filters.ownRegionsOnly === 'true' ? await getDataScope(user) : await getScope(user);
  const { whereSql, values } = buildEmployeeFilter(filters, scope,
    isLeader ? user.uid : null, isLeader ? LEADER_VISIBLE_POSITIONS : null);
  const n = values.length;
  const [rows, total] = await Promise.all([
    query(`${SELECT_SQL} ${FROM_SQL} ${whereSql} ORDER BY rg.name NULLS LAST, sh.id NULLS LAST, u.employee_no NULLS LAST, u.id LIMIT $${n + 1} OFFSET $${n + 2}`,
      [...values, paging.limit, paging.offset]),
    query(`SELECT count(*)::int AS total ${FROM_SQL} ${whereSql}`, values),
  ]);
  return toPage(rows.rows.map(mapEmployee), total.rows[0].total, paging);
};

export const getEmployee = async (user, id) => {
  const empId = parseId(id);
  const { whereSql, values } = buildEmployeeFilter({}, await getScope(user), null,
    user.role === 'LEADER' ? LEADER_VISIBLE_POSITIONS : null);
  const cond = `${whereSql ? `${whereSql} AND` : 'WHERE'} u.id = $${values.length + 1}::bigint`;
  const rows = await query(`${SELECT_SQL} ${FROM_SQL} ${cond}`, [...values, empId]);
  if (rows.rows.length === 0) throw new AppError(404, ERROR_CODES.EMPLOYEE_NOT_FOUND, '找不到此員工');
  return mapEmployee(rows.rows[0]);
};
