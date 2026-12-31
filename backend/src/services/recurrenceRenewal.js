import { withTransaction, query } from '../db.js';
import { nextDatesAfter, MAX_YEARS } from './recurrence.js';
import { createTaskTx } from './taskWrite.js';
import { getWriteScope } from './scope.js';
import { selectableRegion } from './taskRegion.js';

// 「永不結束」循環任務的自動延續：每天檢查一次，把每個還在使用中的 never 系列
// 補到「今天後 2 年」為止，排班人完全不用手動延長。
// 每個系列各自一個交易，某個系列失敗（例如客戶已停用）不會影響其他系列，下次執行會再重試。
const LOCK_ID = 7302; // 證照到期通知用 7301，這裡換一個避免衝突

const todayStr = () => new Date().toISOString().slice(0, 10);
const limitDateFromToday = () => {
  const d = new Date(`${todayStr()}T00:00:00Z`);
  d.setUTCFullYear(d.getUTCFullYear() + MAX_YEARS);
  return d.toISOString().slice(0, 10);
};

const ROLE_ALIAS = { EMPLOYEE: 'STAFF' };
// 用「建立這個循環任務的人」身份補任務，才能正確套用轄區範圍、排班警示等規則
const seriesCreatorUser = async (q, createdBy) => {
  const r = await q(`SELECT u.id::text AS uid, u.employee_no AS no, ro.code AS role_code FROM users u
    JOIN roles ro ON ro.id = u.role_id WHERE u.id = $1::bigint AND u.is_active`, [createdBy]);
  if (!r.rows[0]) return null;
  return { uid: r.rows[0].uid, no: r.rows[0].no, role: ROLE_ALIAS[r.rows[0].role_code] || r.rows[0].role_code };
};

const renewOne = (seriesId) => withTransaction(async (q) => {
  const lock = await q('SELECT pg_try_advisory_xact_lock($1) AS ok', [LOCK_ID]);
  if (!lock.rows[0].ok) return 0;
  const r = await q(`SELECT rs.frequency, rs.interval_n, rs.days_of_week, rs.day_of_month, rs.created_by, rs.template_body,
      (SELECT max(t.task_date) FROM tasks t WHERE t.series_id = rs.id)::text AS last_date
    FROM recurrence_series rs WHERE rs.id = $1::bigint AND rs.end_type = 'never'`, [seriesId]);
  const row = r.rows[0];
  if (!row || !row.last_date || !row.template_body) return 0;
  const pattern = { frequency: row.frequency, interval: row.interval_n, dayOfMonth: row.day_of_month };
  const dates = nextDatesAfter(row.last_date, pattern, limitDateFromToday());
  if (dates.length === 0) return 0;
  const user = await seriesCreatorUser(q, row.created_by);
  if (!user) return 0; // 建立者帳號已停用／刪除，無法判斷轄區與權限，略過並等待人工處理
  const scope = await getWriteScope(user);
  // 當初選的轄區之後可能被停用或調整範圍：不能再選時就不帶，改由系統推算，避免整個系列補不出任務
  const body = { ...row.template_body };
  if (body.regionId && !(await selectableRegion(q, body.regionId, body.branchId))) delete body.regionId;
  const ids = [];
  for (const date of dates) {
    // eslint-disable-next-line no-await-in-loop
    ids.push(await createTaskTx(q, user, scope, { ...body, date, assignees: [] }));
  }
  await q('UPDATE tasks SET series_id = $1::bigint WHERE id = ANY($2::bigint[])', [seriesId, ids]);
  return ids.length;
});

export const runRecurrenceRenewal = async () => {
  const ids = (await query("SELECT id FROM recurrence_series WHERE end_type = 'never'")).rows.map((r) => r.id);
  let added = 0;
  for (const id of ids) {
    try {
      // eslint-disable-next-line no-await-in-loop
      added += await renewOne(id);
    } catch (e) {
      console.error(`[循環任務延續] 系列 ${id} 失敗，略過（下次會再重試）：`, e.message);
    }
  }
  return { seriesChecked: ids.length, added };
};

// 啟動時跑一次，之後每天一次（同一天重複跑也不會重複產生，因為每次都是從「目前最後一筆」繼續算）
export const startRecurrenceRenewalJob = (intervalMs = 24 * 60 * 60 * 1000) => {
  const run = () => runRecurrenceRenewal()
    .then((s) => console.log(`[循環任務延續] 檢查 ${s.seriesChecked} 個系列，新增 ${s.added} 筆任務`))
    .catch((e) => console.error('[循環任務延續] 執行失敗：', e.message));
  run();
  const timer = setInterval(run, intervalMs);
  timer.unref();
  return timer;
};