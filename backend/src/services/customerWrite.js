import { withTransaction } from '../db.js';
import { validate, parseId } from '../utils/validate.js';
import { AppError, ERROR_CODES } from '../utils/response.js';
import { getDataScope, customerScopeCondition } from './scope.js';
import { regionsOfArea, getAreaTree, parseAddressArea } from './regions.js';
import { TAIWAN_DISTRICTS, isValidArea } from '../data/taiwanDistricts.js';
import { getCustomer } from './customers.js';
import { geocodeCustomer, scheduleGeocode } from './geocode.js';

const fail = (msg, details = null) => new AppError(422, ERROR_CODES.VALIDATION_ERROR, `資料驗證失敗：${msg}`, details);
const notFound = () => new AppError(404, ERROR_CODES.CUSTOMER_NOT_FOUND, '找不到此客戶');

// 證照限制可複選：需專技／需一般安全衛生6小時／其他；都不選＝無（舊格式的 'NONE' 仍可傳，視為無）
const RESTRICTIONS = ['PROFESSIONAL', 'SAFETY_6HR', 'CUSTOM'];
const RESTRICTION_INPUTS = ['NONE', ...RESTRICTIONS];
const MAX_BACKUPS = 1; // 備用窗口只有一位
export const MAX_NOTIFY_EMAILS = 50; // 通知信箱（只寄副本、不需姓名電話）上限

// 前端 CustomerFormData 的欄位。groupId 與 groupName 擇一：有 groupId 用既有集團，否則用名稱找（找不到就建立）。
export const CUSTOMER_SCHEMA = {
  groupId: { type: 'string', max: 18 },
  groupName: { type: 'string', max: 100 },
  branchName: { type: 'string', max: 100 },
  city: { type: 'string', max: 20 },
  district: { type: 'string', max: 20 },
  address: { type: 'string', max: 200 },
  contactName: { type: 'string', max: 50 },
  contactPhone: { type: 'string', max: 30 },
  contactMobile: { type: 'string', max: 30 },
  contactEmail: { type: 'string', max: 100 },
  backupName: { type: 'string', max: 50 },
  backupPhone: { type: 'string', max: 30 },
  backupEmail: { type: 'string', max: 100 },
  requiredLicenses: { type: 'array', max: 10, of: { type: 'string', max: 30 } },
  licenseRestrictions: { type: 'array', max: 10, of: { type: 'enum', values: RESTRICTION_INPUTS } },
  licenseRestriction: { type: 'enum', values: RESTRICTION_INPUTS }, // 舊格式（單選），相容用
  licenseRestrictionNote: { type: 'string', max: 200 },
  remarks: { type: 'string', max: 1000 },
};

// 只接受有限的欄位；validate 不支援 number，這裡先把座標轉好再驗
const prepare = (raw) => {
  const src = raw && typeof raw === 'object' ? { ...raw } : {};
  for (const k of ['latitude', 'longitude']) {
    if (src[k] === '' || src[k] === null) delete src[k];
    else if (src[k] !== undefined && typeof src[k] !== 'number') src[k] = Number(src[k]);
  }
  return src;
};

// 證照限制（可複選）：回傳整理過的清單（空陣列＝無），沒帶任何相關欄位回傳 undefined（不動）。
// 優先順序：licenseRestrictions（新）> licenseRestriction（舊的單選）> requiredLicenses 清單（＋「其他」說明）
export const restrictionsFrom = (b) => {
  let list;
  if (b.licenseRestrictions) list = b.licenseRestrictions;
  else if (b.licenseRestriction) list = [b.licenseRestriction];
  else if (b.requiredLicenses) {
    list = b.requiredLicenses.filter((x) => x === 'PROFESSIONAL' || x === 'SAFETY_6HR');
    // 沒有指定證照，但有填「其他」的說明，視為自訂限制
    if (b.licenseRestrictionNote) list.push('CUSTOM');
  } else return undefined;
  return RESTRICTIONS.filter((x) => list.includes(x)); // 去重、固定順序、去掉 NONE
};

const trimmed = (b) => {
  for (const k of ['groupName', 'branchName', 'city', 'district', 'address', 'contactName', 'contactPhone', 'contactMobile', 'contactEmail', 'backupName', 'backupPhone', 'backupEmail', 'licenseRestrictionNote']) {
    if (typeof b[k] === 'string') b[k] = b[k].trim();
  }
  return b;
};

export const validateBody = (raw, { partial }) => {
  const src = prepare(raw);
  const errors = [];
  const b = trimmed(validateWithNumbers(src, errors));
  // 備用窗口只有一位：backups: [{ name, phone, email }]（最多一筆）；舊格式 backupName/backupPhone/backupEmail 也視為一位。
  // 有帶這些欄位（即使是空的）就代表要整組取代；完全沒帶就不動。
  b.backups = parseBackups(src, b, errors);
  b.notifyEmails = parseNotifyEmails(src, errors);
  if (!partial) {
    if (!b.groupId && !b.groupName) errors.push({ field: 'groupName', message: '必填（或提供 groupId）' });
    if (!b.branchName) errors.push({ field: 'branchName', message: '必填' });
    if (!b.address) errors.push({ field: 'address', message: '必填' });
  }
  // 縣市、行政區不用填，會從地址解析；若兩個都有帶（舊格式）就照帶的值，但不能只帶一個
  if (Boolean(b.city) !== Boolean(b.district)) {
    errors.push({ field: b.city ? 'district' : 'city', message: '縣市與行政區必須一起提供（或都不提供，由地址解析）' });
  }
  if (restrictionsFrom(b)?.includes('CUSTOM') && !b.licenseRestrictionNote) {
    errors.push({ field: 'licenseRestrictionNote', message: '證照限制選「其他」時必填' });
  }
  if (b.contactEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.contactEmail)) {
    errors.push({ field: 'contactEmail', message: 'Email 格式錯誤' });
  }
  if (b.backups?.length && !partial && !(b.contactName && b.contactEmail)) {
    errors.push({ field: 'contactName', message: '要先填主要聯絡人（姓名與信箱），才能填備用窗口' });
  }
  if (errors.length) throw fail(errors.map((e) => `${e.field} ${e.message}`).join('；'), errors);
  return b;
};
// 備用窗口（選填，最多 MAX_BACKUPS 位）：每位的姓名、電話／手機、信箱都要填；整位留白的會被略過
const BACKUP_ITEM_SCHEMA = {
  name: { type: 'string', max: 50 },
  phone: { type: 'string', max: 30 },
  email: { type: 'string', max: 100 },
};
const BACKUP_LEGACY_KEYS = ['backupName', 'backupPhone', 'backupEmail'];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// 回傳 undefined（沒帶備用窗口欄位，不動）或整理好的清單（可能是空陣列＝清空）
const parseBackups = (src, b, errors) => {
  let items;
  if (Array.isArray(src.backups)) {
    if (src.backups.length > MAX_BACKUPS) {
      errors.push({ field: 'backups', message: '備用窗口只能有一位；其他人的信箱請填在通知信箱' });
      return undefined;
    }
    items = src.backups.map((x) => (x && typeof x === 'object' ? x : {}));
  } else if (BACKUP_LEGACY_KEYS.some((k) => k in src)) {
    items = [{ name: b.backupName, phone: b.backupPhone, email: b.backupEmail }];
  } else {
    return undefined;
  }
  const out = [];
  items.forEach((raw, i) => {
    const field = `backups[${i}]`;
    let it;
    try { it = validate(raw, BACKUP_ITEM_SCHEMA); } catch (e) { errors.push({ field, message: e.message.replace('資料驗證失敗：', '') }); return; }
    for (const k of Object.keys(it)) it[k] = it[k].trim();
    if (!it.name && !it.phone && !it.email) return; // 整位留白＝沒有這一位
    for (const [k, label] of [['name', '姓名'], ['phone', '電話／手機'], ['email', '信箱']]) {
      if (!it[k]) errors.push({ field: `${field}.${k}`, message: `備用窗口${label}必填（有填備用窗口就要填完整）` });
    }
    if (it.email && !EMAIL.test(it.email)) errors.push({ field: `${field}.email`, message: 'Email 格式錯誤' });
    out.push(it);
  });
  return out;
};
// 通知信箱：只放信箱（寄信時當副本 Cc）。可以是陣列或一整段文字（Excel 整欄貼上：換行、逗號、分號、空白都能分）。
// 回傳 undefined（沒帶，不動）或整理好的清單（轉小寫、去重複；空陣列＝清空）。有格式錯誤、超過上限會記錯誤。
export const splitEmails = (v) => (Array.isArray(v) ? v : [v]).flatMap((x) => String(x ?? '').split(/[\s,;，；、]+/)).map((x) => x.trim()).filter(Boolean);
const parseNotifyEmails = (src, errors) => {
  if (!('notifyEmails' in src) || src.notifyEmails === null) return undefined;
  const v = src.notifyEmails;
  if (typeof v !== 'string' && !Array.isArray(v)) {
    errors.push({ field: 'notifyEmails', message: '必須是信箱清單' });
    return undefined;
  }
  const seen = new Set();
  const out = [];
  splitEmails(v).forEach((raw, i) => {
    if (raw.length > 100 || !EMAIL.test(raw)) {
      errors.push({ field: `notifyEmails[${i}]`, message: `Email 格式錯誤：${raw.slice(0, 60)}` });
      return;
    }
    const e = raw.toLowerCase();
    if (!seen.has(e)) { seen.add(e); out.push(e); }
  });
  if (out.length > MAX_NOTIFY_EMAILS) {
    errors.push({ field: 'notifyEmails', message: `通知信箱最多 ${MAX_NOTIFY_EMAILS} 個` });
  }
  return out;
};
// 座標以外的欄位走共用 validate；座標另外檢查範圍
const validateWithNumbers = (src, errors) => {
  const { latitude, longitude, ...rest } = src;
  const b = validate(rest, CUSTOMER_SCHEMA);
  for (const [k, lim] of [['latitude', 90], ['longitude', 180]]) {
    const v = src[k];
    if (v === undefined) continue;
    if (!Number.isFinite(v) || Math.abs(v) > lim) errors.push({ field: k, message: `必須是 -${lim} 到 ${lim} 之間的數字` });
    else b[k] = v;
  }
  return b;
};

// 全台縣市行政區（地址不在轄區規則內時，用來辨識它是哪個縣市行政區）
const TAIWAN_TREE = Object.entries(TAIWAN_DISTRICTS).map(([city, ds]) => ({ city, districts: ds.map((district) => ({ district })) }));

// 縣市＋行政區必須是台灣真實存在的。還沒分配到任何群組的地區：只有管理員可以建立（客戶先存起來，
// 回傳的 regions 是空陣列，前端提示到「轄區範圍」新增群組）；其他人建立後自己看不到，所以擋下。
// 已有群組的地區：非管理員還要至少屬於自己能看的群組。
const checkArea = async (q, scope, city, district) => {
  if (!isValidArea(city, district)) throw fail('找不到此縣市／行政區', [{ field: 'district', message: '縣市或行政區不正確' }]);
  const regions = await regionsOfArea(q, city, district);
  if (regions.length === 0) {
    if (!scope.all) throw new AppError(403, ERROR_CODES.FORBIDDEN, '此地區尚未分配到任何群組，請管理員先到「轄區範圍」新增');
    return regions;
  }
  if (!scope.all && !regions.some((r) => scope.regionNames.includes(r))) {
    throw new AppError(403, ERROR_CODES.FORBIDDEN, '此地區不在你的轄區範圍內');
  }
  return regions;
};

// 決定這筆客戶的縣市＋行政區：有明確帶（舊格式）就用帶的；否則從地址解析。
// 修改時地址沒變就沿用原本的；地址改了卻解析不出來（例如不在服務轄區）要擋下，不能默默沿用舊區域。
const AREA_FROM_ADDRESS_MSG = '地址開頭要有縣市與行政區（例：台北市內湖區瑞光路588號）';
export const resolveArea = async (q, b, old) => {
  if (b.city && b.district) return { city: b.city, district: b.district };
  if (old && (!b.address || b.address === old.address)) return { city: old.city, district: old.district };
  const hit = b.address ? parseAddressArea(b.address, await getAreaTree(q)) ?? parseAddressArea(b.address, TAIWAN_TREE) : null;
  if (!hit) throw fail(AREA_FROM_ADDRESS_MSG, [{ field: 'address', message: AREA_FROM_ADDRESS_MSG }]);
  return hit;
};

const resolveGroup = async (q, b) => {
  if (b.groupId) {
    const r = await q('SELECT id FROM customer_groups WHERE id = $1::bigint', [parseId(b.groupId)]);
    if (r.rows.length === 0) throw fail('找不到此客戶集團', [{ field: 'groupId', message: '找不到' }]);
    return r.rows[0].id;
  }
  await q('INSERT INTO customer_groups (name) VALUES ($1) ON CONFLICT (name) DO NOTHING', [b.groupName]);
  return (await q('SELECT id FROM customer_groups WHERE name = $1', [b.groupName])).rows[0].id;
};

const ensureBranchNameFree = async (q, groupId, name, exceptId = null) => {
  const r = await q('SELECT 1 FROM customers WHERE group_id = $1 AND name = $2 AND is_active AND ($3::bigint IS NULL OR id <> $3::bigint)', [groupId, name, exceptId]);
  if (r.rows.length) throw fail('此集團下已有同名分店', [{ field: 'branchName', message: '同集團下分店名稱不可重複' }]);
};

// 主要聯絡人（slot 1）：資料表要求 email，所以姓名與 email 都有才會寫入。手機沒帶就不動、帶了空字串就清掉
const upsertContact = async (q, customerId, b) => {
  if (!b.contactName || !b.contactEmail) return;
  await q(`INSERT INTO customer_contacts (customer_id, slot, name, phone, mobile, email) VALUES ($1, 1, $2, $3, $4, $5)
    ON CONFLICT (customer_id, slot) DO UPDATE SET name = EXCLUDED.name, phone = EXCLUDED.phone, mobile = EXCLUDED.mobile, email = EXCLUDED.email`,
  [customerId, b.contactName, b.contactPhone || null, b.contactMobile || null, b.contactEmail]);
};
// 備用窗口（slot 2，只有一位）：有帶 backups 就取代（空陣列＝刪除）；沒帶就不動
const upsertBackups = async (q, customerId, b) => {
  if (b.backups === undefined) return;
  await q('DELETE FROM customer_contacts WHERE customer_id = $1::bigint AND slot >= 2', [customerId]);
  let slot = 2;
  for (const it of b.backups) {
    await q('INSERT INTO customer_contacts (customer_id, slot, name, phone, email) VALUES ($1, $2, $3, $4, $5)',
      [customerId, slot, it.name, it.phone, it.email]);
    slot += 1;
  }
};
const reload = async (user, id) => {
  const found = await getCustomer(user, id);
  if (!found) throw notFound();
  return found;
};

// opts.geocode = false：不在背景馬上查座標（批次匯入用，避免腳本結束時查到一半；由定位排程補查待定位的客戶）
export const createCustomer = async (user, raw, { geocode = true } = {}) => {
  const b = validateBody(raw, { partial: false });
  const scope = await getDataScope(user);
  // 前端有直接給座標就當「手動座標」（不自動查 Google、不過期）；否則存成待定位，儲存後在背景查
  const manualCoords = typeof b.latitude === 'number' && typeof b.longitude === 'number';
  const id = await withTransaction(async (q) => {
    const area = await resolveArea(q, b, null);
    await checkArea(q, scope, area.city, area.district);
    const groupId = await resolveGroup(q, b);
    await ensureBranchNameFree(q, groupId, b.branchName);
    const r = await q(`INSERT INTO customers (group_id, name, city, district, address, latitude, longitude, license_restrictions, license_restriction_note, remarks, notify_emails, geocode_status, geocode_source)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8::text[], $9, $10, $11::text[], $12, $13) RETURNING id`,
    [groupId, b.branchName, area.city, area.district, b.address || null, b.latitude ?? null, b.longitude ?? null,
      restrictionsFrom(b) ?? [], b.licenseRestrictionNote || null, b.remarks || null, b.notifyEmails ?? [],
      manualCoords ? 'MANUAL' : 'PENDING', manualCoords ? 'MANUAL' : null]);
    await upsertContact(q, r.rows[0].id, b);
    await upsertBackups(q, r.rows[0].id, b);
    return r.rows[0].id;
  });
  if (geocode && !manualCoords && b.address) scheduleGeocode(id);  return reload(user, id);
};

export const updateCustomer = async (user, rawId, raw) => {
  const customerId = parseId(rawId);
  const b = validateBody(raw, { partial: true });
  const scope = await getDataScope(user);
  let needGeocode = false;
  const id = await withTransaction(async (q) => {
    const values = [customerId];
    const cond = customerScopeCondition(scope, values);
    const found = await q(`SELECT c.id, c.group_id, c.name, c.city, c.district, c.address FROM customers c
      WHERE c.id = $1::bigint AND c.is_active ${cond ? `AND ${cond}` : ''} FOR UPDATE OF c`, values);
    if (found.rows.length === 0) throw notFound();
    const old = found.rows[0];

    const changesArea = Boolean(b.city || (b.address && b.address !== old.address));
    const area = changesArea ? await resolveArea(q, b, old) : null;
    if (area) await checkArea(q, scope, area.city, area.district);
    const groupId = b.groupId || b.groupName ? await resolveGroup(q, b) : old.group_id;
    if (b.branchName || groupId !== old.group_id) await ensureBranchNameFree(q, groupId, b.branchName || old.name, customerId);

    const sets = []; const vals = [];
    const set = (col, v) => { vals.push(v); sets.push(`${col} = $${vals.length}`); };
    if (groupId !== old.group_id) set('group_id', groupId);
    if (b.branchName) set('name', b.branchName);
    if (area && (area.city !== old.city || area.district !== old.district)) { set('city', area.city); set('district', area.district); }
    for (const [key, col] of [['address', 'address'], ['latitude', 'latitude'], ['longitude', 'longitude'], ['remarks', 'remarks']]) {
      if (key in b) set(col, b[key]);
    }
    // 座標：有給完整座標＝手動座標；地址或行政區改了又沒給座標＝清掉舊座標、改成待定位，儲存後背景重新查
    const addressChanged = ('address' in b && (b.address || null) !== (old.address || null))
      || Boolean(area && (area.city !== old.city || area.district !== old.district));
    if (typeof b.latitude === 'number' && typeof b.longitude === 'number') {
      set('geocode_status', 'MANUAL'); set('geocode_source', 'MANUAL'); set('geocode_accuracy', null);
      set('geocoded_at', null); set('geocode_expires_at', null); set('geocode_error', null);
    } else if (addressChanged) {
      if (!('latitude' in b)) set('latitude', null);
      if (!('longitude' in b)) set('longitude', null);
      set('geocode_status', 'PENDING'); set('geocode_source', null); set('geocode_accuracy', null);
      set('geocoded_at', null); set('geocode_expires_at', null); set('geocode_error', null); set('geocode_attempts', 0);
      needGeocode = true;
    }
    if (b.notifyEmails !== undefined) set('notify_emails', b.notifyEmails);
    const restrictions = restrictionsFrom(b);
    if (restrictions) {
      set('license_restrictions', restrictions);
      set('license_restriction_note', restrictions.includes('CUSTOM') ? b.licenseRestrictionNote : null);
    }
    if (sets.length) {
      vals.push(customerId);
      await q(`UPDATE customers SET ${sets.join(', ')}, updated_at = now() WHERE id = $${vals.length}::bigint`, vals);
    }
    await upsertContact(q, customerId, b);
    await upsertBackups(q, customerId, b);
    return customerId;
  });
  if (needGeocode) scheduleGeocode(id);
  return reload(user, id);
};

// 重新定位：管理者手動重試（會算進每月用量）。座標是手動輸入的客戶不會重查。
export const retryGeocode = async (user, rawId) => {
  const customerId = parseId(rawId);
  await reload(user, customerId); // 找不到或不在自己的轄區範圍會直接 404
  const r = await geocodeCustomer(customerId, { source: 'user' });
  if (r.status === 'QUOTA') throw new AppError(429, ERROR_CODES.VALIDATION_ERROR, '本月地址定位次數已達上限，請下個月再試或聯絡管理員');
  if (r.status === 'SKIPPED' && r.reason === 'NO_API_KEY') throw new AppError(503, ERROR_CODES.INTERNAL_ERROR, '尚未設定地址定位服務');
  return reload(user, customerId);
};

// 「刪除」＝停用：保留歷史任務，客戶從列表消失，同名分店可重新建立
export const disableCustomer = async (user, rawId) => {
  const customerId = parseId(rawId);
  const scope = await getDataScope(user);
  await withTransaction(async (q) => {
    const values = [customerId];
    const cond = customerScopeCondition(scope, values);
    const found = await q(`SELECT c.id FROM customers c WHERE c.id = $1::bigint AND c.is_active ${cond ? `AND ${cond}` : ''} FOR UPDATE OF c`, values);
    if (found.rows.length === 0) throw notFound();
    const open = await q(`SELECT count(*)::int AS n FROM tasks WHERE customer_id = $1::bigint
      AND status NOT IN ('CANCELLED') AND (task_date IS NULL OR task_date >= current_date)`, [customerId]);
    if (open.rows[0].n > 0) throw new AppError(422, ERROR_CODES.VALIDATION_ERROR, `此客戶還有 ${open.rows[0].n} 筆未完成的任務，請先取消或移轉`);
    await q('UPDATE customers SET is_active = FALSE, updated_at = now() WHERE id = $1::bigint', [customerId]);
  });
  return null;
};
