import { evaluateAlerts } from './alertRules.js';

// 客戶的證照限制 → 要求的證照代碼（與客戶 API 的 requiredLicenses 同一套對應）
const REQUIRED_BY_RESTRICTION = { PROFESSIONAL: ['PROFESSIONAL'], SAFETY_6HR: ['SAFETY_6HR'] };

// 從資料庫載入檢查需要的資料。注意：這裡查的是這些員工「全部」的任務，不套用登入者的可視範圍，
// 否則看不到的轄區任務會造成漏判。
export const loadAlertContext = async (q, state) => {
  const ids = state.assigneeIds;
  const ctx = { licensesByEmployee: {}, onLeave: [], otherTasks: [] };
  if (ids.length === 0) return ctx;

  // 證照：排班日當天有效（沒有日期就以今天為準）
  const lic = await q(`SELECT ul.user_id::text AS uid, l.code FROM user_licenses ul JOIN licenses l ON l.id = ul.license_id
    WHERE ul.user_id = ANY($1::bigint[])
      AND (ul.effective_on IS NULL OR ul.effective_on <= COALESCE($2::date, CURRENT_DATE))
      AND (ul.expires_on IS NULL OR ul.expires_on >= COALESCE($2::date, CURRENT_DATE))`, [ids, state.date]);
  for (const r of lic.rows) (ctx.licensesByEmployee[r.uid] ||= []).push(r.code);

  if (!state.date) return ctx; // 沒有日期：休假、連續天數、工時、時段都無法判斷

  const leave = await q(`SELECT DISTINCT user_id::text AS uid FROM user_leaves
    WHERE user_id = ANY($1::bigint[]) AND $2::date BETWEEN start_date AND end_date`, [ids, state.date]);
  ctx.onLeave = leave.rows.map((r) => r.uid);

  // 前後各 7 天的其他任務就足夠判斷連續天數；排除自己與已取消的任務
  const tasks = await q(`SELECT t.id::text AS id, t.task_date::text AS date, t.time_mode,
      to_char(t.start_time, 'HH24:MI') AS start_time, to_char(t.end_time, 'HH24:MI') AS end_time,
      array_agg(ta.user_id::text) AS assignee_ids
    FROM tasks t JOIN task_assignees ta ON ta.task_id = t.id
    WHERE ta.user_id = ANY($1::bigint[]) AND t.status <> 'CANCELLED' AND t.task_date IS NOT NULL
      AND t.task_date BETWEEN ($2::date - 7) AND ($2::date + 7)
      AND ($3::bigint IS NULL OR t.id <> $3::bigint)
    GROUP BY t.id`, [ids, state.date, state.taskId ?? null]);
  ctx.otherTasks = tasks.rows.map((r) => ({
    date: r.date,
    timeMode: r.time_mode,
    startTime: r.start_time,
    endTime: r.end_time,
    assigneeIds: r.assignee_ids.filter((x) => ids.includes(x)),
  }));
  return ctx;
};

const requiredLicensesOf = async (q, customerId) => {
  const r = await q('SELECT license_restrictions FROM customers WHERE id = $1::bigint', [customerId]);
  return (r.rows[0]?.license_restrictions ?? []).flatMap((x) => REQUIRED_BY_RESTRICTION[x] || []);
};

// state：{ taskId?, customerId, date, timeMode, startTime, endTime, headcount, assigneeIds }（id 都是字串）
export const runAlerts = async (q, state) => {
  const ctx = await loadAlertContext(q, state);
  const requiredLicenses = state.assigneeIds.length > 0 ? await requiredLicensesOf(q, state.customerId) : [];
  return evaluateAlerts({ ...state, requiredLicenses }, ctx);
};

// 存檔前的檢查：排班警示只提醒、不擋（特許核准已拿掉）。
// 沒有違規 → CLEAN；有違規 → VIOLATED，任務照樣存檔，違規內容記在 task_alerts。
export const enforceAlerts = async (q, state) => {
  const result = await runAlerts(q, state);
  return { result, alertStatus: result.violations.length === 0 ? 'CLEAN' : 'VIOLATED' };
};


// 把結果寫進資料庫：任務的警示狀態、違規清單（task_alerts）
export const recordAlerts = async (q, taskId, enforced) => {
  const { result, alertStatus } = enforced;
  await q('UPDATE tasks SET alert_status = $2 WHERE id = $1::bigint', [taskId, alertStatus]);
  await q('DELETE FROM task_alerts WHERE task_id = $1::bigint', [taskId]);
  for (const v of result.violations) {
    await q(`INSERT INTO task_alerts (task_id, rule_id, severity, message, details)
      VALUES ($1::bigint, $2, $3, $4, $5::jsonb)`,
    [taskId, v.ruleId, v.severity, v.message, JSON.stringify({ ...v.details, affectedEmployees: v.affectedEmployees ?? [] })]);
  }
};

