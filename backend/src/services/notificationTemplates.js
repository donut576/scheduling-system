// 通知範本：通知設定頁（客戶／員工／證照到期三種範本）讀取與編輯。
// 範本分五段式欄位（header／新增／修改／取消／每筆／結尾），供 mailDigest.js 組信時套用變數代換（{{變數}}）。
import { query } from '../db.js';
import { AppError, ERROR_CODES } from '../utils/response.js';
import { parseId } from '../utils/validate.js';

const TYPES = ['SCHEDULE_REMINDER', 'CUSTOMER_NOTIFY', 'EMPLOYEE_DISPATCH', 'CHANGE_APPROVAL', 'APPROVAL_RESULT', 'CHANGE_DIGEST', 'LICENSE_EXPIRY'];
// 可編輯欄位（白名單；id、type、name 不開放修改）
const EDITABLE_FIELDS = ['subject', 'header', 'createdBlock', 'updatedBlock', 'canceledBlock', 'itemBlock', 'footer'];
// 前端欄位（camelCase）↔ 資料庫欄位（snake_case）
const COLUMN_OF = {
  subject: 'subject', header: 'header', createdBlock: 'created_block',
  updatedBlock: 'updated_block', canceledBlock: 'canceled_block', itemBlock: 'item_block', footer: 'footer',
};

const SELECT_SQL = `SELECT id::text AS id, name, type, subject, content, variables,
    header, created_block AS "createdBlock", updated_block AS "updatedBlock",
    canceled_block AS "canceledBlock", item_block AS "itemBlock", footer
  FROM notification_templates`;

export const listTemplates = async () => (await query(`${SELECT_SQL} ORDER BY id`)).rows;

export const getTemplateByType = async (type) => {
  if (!TYPES.includes(type)) return null;
  return (await query(`${SELECT_SQL} WHERE type = $1`, [type])).rows[0] ?? null;
};

export const updateTemplate = async (id, body) => {
  const templateId = parseId(id);
  const fields = EDITABLE_FIELDS.filter((f) => Object.prototype.hasOwnProperty.call(body ?? {}, f));
  if (fields.length > 0) {
    const sets = fields.map((f, i) => `${COLUMN_OF[f]} = $${i + 2}`);
    const values = [templateId, ...fields.map((f) => String(body[f] ?? ''))];
    const r = await query(`UPDATE notification_templates SET ${sets.join(', ')} WHERE id = $1::bigint RETURNING id`, values);
    if (r.rows.length === 0) throw new AppError(404, ERROR_CODES.TEMPLATE_NOT_FOUND, '找不到該範本');
  }
  const tpl = (await query(`${SELECT_SQL} WHERE id = $1::bigint`, [templateId])).rows[0];
  if (!tpl) throw new AppError(404, ERROR_CODES.TEMPLATE_NOT_FOUND, '找不到該範本');
  return tpl;
};