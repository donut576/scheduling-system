#!/usr/bin/env python3
"""在專案根目錄執行：python3 patch_remove_override.py
移除「特許放行」流程（前端，第二階段）：
  排班預檢有違規時只顯示警告訊息，不再要求備註、不再有「確認特許」；
  排班頁拖曳遇到後端警示（422）時直接顯示後端訊息並放回原位，不再跳「特許備註」視窗；
  刪除 ConflictPanel 元件與其測試。
可重複執行；找不到錨點會停下，不會改任何檔案、也不會刪檔。"""
import pathlib, shutil, sys

pending, applied = {}, []
ROOT = pathlib.Path('.')

def load(path):
    p = ROOT / path
    if not p.exists():
        sys.exit(f'找不到 {path}，請在專案根目錄執行')
    pending.setdefault(path, p.read_text(encoding='utf-8'))
    return pending[path]

def sub(path, old, new, label):
    s = load(path)
    if s.count(old) != 1:
        sys.exit(f'找不到錨點（{path}：{label}），沒有修改任何檔案。請把該檔案相關內容貼給我')
    pending[path] = s.replace(old, new)

def cut(path, start_marker, end_marker, new, label, include_end=True):
    """把 start_marker 到 end_marker 之間整段換成 new"""
    s = load(path)
    a = s.find(start_marker)
    if a < 0 or s.count(start_marker) != 1:
        sys.exit(f'找不到錨點（{path}：{label}），沒有修改任何檔案。請把該檔案相關內容貼給我')
    b = s.find(end_marker, a)
    if b < 0:
        sys.exit(f'找不到錨點（{path}：{label}結尾），沒有修改任何檔案。請把該檔案相關內容貼給我')
    if include_end:
        b += len(end_marker)
    pending[path] = s[:a] + new + s[b:]

def edit(path, still_there, fn):
    if still_there not in load(path):
        applied.append(f'略過 {path}（已套用）')
    else:
        fn(); applied.append(f'已修改 {path}')

# ---------------- TaskForm ----------------
T = 'src/components/business/TaskForm/index.tsx'
def task_form():
    sub(T, "若偵測到違規則跳出警示並要求填寫必填備註說明後特許排入。", "若偵測到違規則顯示警告訊息（僅提醒，不阻擋儲存）。", '檔頭說明')
    sub(T, "import type { AlertValidationResult, AlertContext } from '@/types/alert';", "import type { AlertContext } from '@/types/alert';", 'alert 型別 import')
    sub(T, "import ConflictPanel from '@/components/business/ConflictPanel';\n", "", 'ConflictPanel import')
    sub(T, "  const [alertResults, setAlertResults] = useState<AlertValidationResult | null>(null);\n", "", 'alertResults state')
    sub(T, "      form.setFieldsValue({ branchId: onlyNoBranchId });\n      setAlertResults(null);\n", "      form.setFieldsValue({ branchId: onlyNoBranchId });\n", 'handleGroupChange')
    sub(T, "    (overrideRemark?: string): TaskFormData | null => {\n", "    (): TaskFormData | null => {\n", 'buildFormData 參數')
    sub(T, "        overrideRemark: overrideRemark || values.overrideRemark,\n", "", 'overrideRemark 欄位')
    cut(T, "  // 處理 ConflictPanel 之覆蓋操作", "    [buildFormData, onSubmit, setStoreAlertResults, isRecurringTask],\n  );\n\n", "", 'handleOverride')
    sub(T, "      if (!result.isValid) {\n        setAlertResults(result);\n        setStoreAlertResults(result);\n        return;\n      }\n",
        "      // 違規只提醒，不阻擋儲存（沒有特許／覆蓋流程）\n      if (!result.isValid) {\n        setStoreAlertResults(result);\n        message.warning(`排班警示：${result.violations.map((v) => v.message).join('；')}`);\n      }\n", '預檢結果')
    sub(T, "  // 表單送出處理：先執行前端警示規則預檢，若有違規則暫停送出並顯示 ConflictPanel 要求必填備註\n",
        "  // 表單送出處理：先執行前端警示規則預檢，有違規時顯示警告訊息後照常送出\n", 'handleFinish 註解')
    sub(T, "    setAlertResults(null);\n    setStoreAlertResults(null);\n  }, [form, setStoreAlertResults]);", "    setStoreAlertResults(null);\n  }, [form, setStoreAlertResults]);", 'handleClearAll')
    cut(T, "        {/* ConflictPanel - 當偵測到", "        {/* Form Actions", "", 'ConflictPanel JSX', include_end=False)
edit(T, 'ConflictPanel', task_form)

# TaskForm 測試
TT = 'src/components/business/TaskForm/TaskForm.test.tsx'
def tt():
    cut(TT, "vi.mock('@/components/business/ConflictPanel', () => ({", "  ),\n}));\n\n", "", 'ConflictPanel mock')
    s = load(TT).replace("使用 mock 的 ConflictPanel、EmployeeSelect", "使用 mock 的 EmployeeSelect")
    pending[TT] = s
edit(TT, "vi.mock('@/components/business/ConflictPanel'", tt)

TI = 'src/components/business/TaskForm/TaskForm.integration.test.tsx'
def ti():
    cut(TI, "    // 預檢觸發：ConflictPanel（真實元件）顯示", "    await user.click(overrideButton);\n\n",
        "    // 預檢有違規只顯示警告，不阻擋：onSubmit 會直接被呼叫（沒有特許流程）\n", '特許測試')
edit(TI, '確認特許', ti)

# ---------------- 排班頁 ----------------
S = 'src/pages/schedule/index.tsx'
def schedule():
    cut(S, "/** 後端回 422 的排班警示", "const SchedulePage: FC = () => {",
        "/** 後端回 422 的排班警示（42202 一般警示、42203 證照不符）時，回傳要顯示的訊息；其他錯誤回傳 null */\n"
        "const getAlertConflictMessage = (err: unknown): string | null => {\n"
        "  const res = (\n"
        "    err as { response?: { status?: number; data?: { code?: number; message?: string } } }\n"
        "  )?.response;\n"
        "  const code = res?.data?.code;\n"
        "  if (res?.status !== 422 || (code !== 42202 && code !== 42203)) return null;\n"
        "  return res.data?.message ?? '排班警示';\n"
        "};\n\n", '特許函式', include_end=False)
    # handleExternalDrop
    sub(S, "      const submit = async (overrideRemark?: string): Promise<void> => {\n        try {\n          const saved = await updateTaskMutation.mutateAsync({\n            id: taskId,\n            data: {\n              ...(overrideRemark ? { overrideRemark } : {}),\n",
        "      const submit = async (): Promise<void> => {\n        try {\n          await updateTaskMutation.mutateAsync({\n            id: taskId,\n            data: {\n", '拖曳 submit')
    sub(S, "          if (saved?.status === 'PENDING_APPROVAL') {\n            message.info('排班警示，已送出核准申請，經理（副總）核准後才會正式排入班表');\n            return;\n          }\n          if (newStatus === 'SCHEDULED') {",
        "          if (newStatus === 'SCHEDULED') {", '拖曳核准分支')
    sub(S, "          const conflict = getAlertConflict(err);\n          if (conflict) {\n            promptOverrideRemark(conflict, submit);\n            return;\n          }\n          message.error('排班失敗，請稍後再試');",
        "          message.error(getAlertConflictMessage(err) ?? '排班失敗，請稍後再試');", '拖曳錯誤')
    # handleEventMove
    sub(S, "      const submit = async (overrideRemark?: string): Promise<void> => {\n        try {\n          const saved = await updateTaskMutation.mutateAsync({\n            id: se.taskId,\n            data: { ...data, ...(overrideRemark ? { overrideRemark } : {}) },\n          });\n          if (saved?.status === 'PENDING_APPROVAL') {\n            arg.revert();\n            message.info('排班警示，已送出核准申請，經理（副總）核准後才會正式排入班表');\n            return;\n          }\n",
        "      const submit = async (): Promise<void> => {\n        try {\n          await updateTaskMutation.mutateAsync({ id: se.taskId, data });\n", '移動 submit')
    sub(S, "          const conflict = getAlertConflict(err);\n          if (conflict) {\n            promptOverrideRemark(conflict, submit, () => arg.revert());\n            return;\n          }\n          arg.revert();\n          message.error('更新排班失敗，請稍後再試');",
        "          arg.revert();\n          message.error(getAlertConflictMessage(err) ?? '更新排班失敗，請稍後再試');", '移動錯誤')
    s = load(S)
    import re
    rest = s.replace("  Input,\n", "", 1)
    if not re.search(r'\bInput\b', rest):
        pending[S] = rest
edit(S, 'promptOverrideRemark', schedule)

# 刪除 ConflictPanel（所有錨點都通過後才刪）
for path, text in pending.items():
    (ROOT / path).write_text(text, encoding='utf-8')
p = ROOT / 'src/components/business/ConflictPanel'
if p.exists():
    shutil.rmtree(p); applied.append('已刪除 src/components/business/ConflictPanel/')
print('\n'.join(applied))
