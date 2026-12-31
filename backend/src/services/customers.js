import { query } from '../db.js';
import { validate, parseId } from '../utils/validate.js';
import { parsePaging, toPage } from '../utils/pagination.js';
import { getScope,getDataScope, customerScopeCondition, customerRegionNamesSql, CUSTOMER_REGION_JOIN, customerHasMyTask } from './scope.js';

const LIST_SCHEMA = {
  keyword: { type: 'string', max: 50 },
  groupId: { type: 'string', max: 18 },
  // 主任的客戶頁只列自己負責群組的客戶（班表、任務表單仍看得到同大區、互看大區）；其他角色忽略
  ownRegionsOnly: { type: 'enum', values: ['true', 'false'] },
};

const likeEscape = (s) => s.replace(/[\\%_]/g, (m) => `\\${m}`);

// 資料表的「證照限制」→ 前端的 requiredLicenses 清單
const LICENSES_BY_RESTRICTION = { PROFESSIONAL: ['PROFESSIONAL'], SAFETY_6HR: ['SAFETY_6HR'], CUSTOM: [] };

const FROM_SQL = `FROM customers c
  JOIN customer_groups g ON g.id = c.group_id
  ${CUSTOMER_REGION_JOIN}
  LEFT JOIN customer_contacts p ON p.customer_id = c.id AND p.slot = 1`;
export const mapCustomer = (row) => ({
  id: String(row.id),
  groupId: String(row.group_id),
  groupName: row.group_name,
  branchId: String(row.id),
  branchName: row.name,
  city: row.city || '',
  district: row.district || '',
  regions: row.region_names || [], // 依縣市＋行政區算出的所屬群組（北早、北一晚…）
  address: row.address || '',
  latitude: row.latitude ?? undefined,
  longitude: row.longitude ?? undefined,
  contactName: row.contact_name || '',
  contactPhone: row.contact_phone || '',
  contactMobile: row.contact_mobile || '',
  contactEmail: row.contact_email || '',
  backups: row.backups || [], // 備用窗口（只有一位，選填）：[{ name, phone, email }]，phone 是「電話／手機」
  notifyEmails: row.notify_emails || [], // 通知信箱：寄信時當副本（Cc），只有信箱
  backupName: row.backups?.[0]?.name || '', // 第一位備用窗口（舊欄位，相容用）
  backupPhone: row.backups?.[0]?.phone || '',
  backupEmail: row.backups?.[0]?.email || '',
  requiredLicenses: (row.license_restrictions || []).flatMap((x) => LICENSES_BY_RESTRICTION[x] || []),
  licenseRestrictions: row.license_restrictions || [], // 證照限制（可複選）：PROFESSIONAL／SAFETY_6HR／CUSTOM，空陣列＝無
  licenseRestriction: row.license_restrictions?.[0] || 'NONE', // 舊欄位（單選），相容用：第一個限制
  licenseRestrictionNote: row.license_restriction_note || undefined,
  remarks: row.remarks || '',
  geocodeStatus: row.geocode_status, // PENDING 待定位／OK／LOW_ACCURACY 低精度請確認／FAILED／MANUAL 手動座標
  geocodeAccuracy: row.geocode_accuracy || undefined,
  geocodedAt: row.geocoded_at ? new Date(row.geocoded_at).toISOString() : undefined,
  geocodeError: row.geocode_error || undefined, // 定位失敗原因（ZERO_RESULTS…）
});

const SELECT_SQL = `SELECT c.id, c.name, c.city, c.district, ${customerRegionNamesSql('c')} AS region_names, c.address, c.latitude::float8 AS latitude, c.longitude::float8 AS longitude,
  c.license_restrictions, c.license_restriction_note, c.remarks, c.notify_emails,
  c.geocode_status, c.geocode_accuracy, c.geocoded_at, c.geocode_error,
  g.id AS group_id, g.name AS group_name, p.name AS contact_name, p.phone AS contact_phone, p.mobile AS contact_mobile, p.email AS contact_email,
  COALESCE((SELECT json_agg(json_build_object('name', x.name, 'phone', x.phone, 'email', x.email) ORDER BY x.slot)
    FROM customer_contacts x WHERE x.customer_id = c.id AND x.slot >= 2), '[]'::json) AS backups`;

// 只列出啟用中的客戶，並套用登入者的轄區範圍
export const buildCustomerFilter = (filters, scope, user = null) => {
  const values = [];
  const where = ['c.is_active'];
  const sc = customerScopeCondition(scope, values);
  if (sc) {
    const mine = customerHasMyTask(user, values);
    where.push(mine ? `(${sc} OR ${mine})` : sc);
  }
  if (filters.keyword) {
    values.push(`%${likeEscape(filters.keyword)}%`);
    where.push(`(c.name ILIKE $${values.length} OR g.name ILIKE $${values.length} OR c.address ILIKE $${values.length})`);
  }
  if (filters.groupId) {
    values.push(parseId(filters.groupId));
    where.push(`g.id = $${values.length}::bigint`);
  }
  return { whereSql: `WHERE ${where.join(' AND ')}`, values };
};

export const listCustomers = async (user, rawQuery) => {
  const filters = validate(rawQuery, LIST_SCHEMA);
  const paging = parsePaging(rawQuery);
  const ownOnly = filters.ownRegionsOnly === 'true' && user.role === 'LEADER';
  const { whereSql, values } = buildCustomerFilter(filters, ownOnly ? await getDataScope(user) : await getScope(user), user);
  const n = values.length;
  const [rows, total] = await Promise.all([
    query(`${SELECT_SQL} ${FROM_SQL} ${whereSql} ORDER BY g.name, c.name, c.id LIMIT $${n + 1} OFFSET $${n + 2}`,
      [...values, paging.limit, paging.offset]),
    query(`SELECT count(*)::int AS total ${FROM_SQL} ${whereSql}`, values),
  ]);
  return toPage(rows.rows.map(mapCustomer), total.rows[0].total, paging);
};

// 單一客戶（套用登入者範圍）；找不到回 null
export const getCustomer = async (user, id) => {
  const { whereSql, values } = buildCustomerFilter({}, await getScope(user), user);
  const rows = await query(`${SELECT_SQL} ${FROM_SQL} ${whereSql} AND c.id = $${values.length + 1}::bigint`, [...values, parseId(id)]);
  return rows.rows[0] ? mapCustomer(rows.rows[0]) : null;
};

// 客戶群組＋底下的分店（新增任務的「集團／分店」下拉用）
// 客戶群組＋底下的分店（新增任務的「集團／分店」下拉用）
// 主任帶 ownRegionsOnly=true（任務表單）：只列自己負責群組的客戶，因為主任只能替自己的群組新增任務
export const listCustomerGroups = async (user, rawQuery = {}) => {
  const ownOnly = rawQuery.ownRegionsOnly === 'true' && user.role === 'LEADER';
  const { whereSql, values } = buildCustomerFilter({}, ownOnly ? await getDataScope(user) : await getScope(user), user);
const rows = await query(`${SELECT_SQL} ${FROM_SQL} ${whereSql} ORDER BY g.name, c.name, c.id`, values);
  const groups = new Map();
  for (const row of rows.rows) {
    const c = mapCustomer(row);
    if (!groups.has(c.groupId)) groups.set(c.groupId, { id: c.groupId, name: c.groupName, branches: [] });
    groups.get(c.groupId).branches.push({
      id: c.id, groupId: c.groupId, name: c.branchName, city: c.city, district: c.district, regions: c.regions, address: c.address,
      latitude: c.latitude, longitude: c.longitude, contactName: c.contactName, contactPhone: c.contactPhone, contactMobile: c.contactMobile,
      backups: c.backups, backupName: c.backupName, backupPhone: c.backupPhone,
      requiredLicenses: c.requiredLicenses, licenseRestrictionNote: c.licenseRestrictionNote,
    });
  }
  return [...groups.values()];
};
