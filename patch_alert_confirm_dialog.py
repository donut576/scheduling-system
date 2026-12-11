#!/usr/bin/env python3
"""
patch_alert_confirm_dialog.py

在 TaskForm 新增「排班警示確認視窗」：
- 偵測到違規（證照不符／連續上班超過7天／單日工時超過10小時／同時段重複排班／指定休假衝突）時，
  不再只跳 message.warning 直接存檔，而是彈出確認視窗，使用者按「確認仍要儲存」才會存檔
  （若同時是週期任務實例，則接著詢問修改範圍，流程與原本一致）。
- 新增 AlertConfirmDialog.tsx 元件檔（與現有的 RecurrenceModifyScope.tsx 同樣的 Modal 寫法）。
- 新增 i18n 鍵值 alert.confirmProceed / alert.confirmBack（zh-TW、en-US 皆有）。

使用方式：
    python3 patch_alert_confirm_dialog.py /path/to/scheduling-system

此腳本可重複執行（idempotent）：已套用過的部分會自動略過，不會重複套用或報錯。
"""
import re
import sys
from pathlib import Path

ALERT_CONFIRM_DIALOG_CONTENT = '''/**
 * AlertConfirmDialog 元件
 *
 * 業務用途：當排班預檢偵測到違規（證照不符、連續上班超過7天、單日工時超過10小時、
 * 同時段重複排班、指定休假衝突）時，於送出前顯示確認視窗。
 * 使用者按下「確認仍要儲存」會直接觸發儲存（與 RecurrenceModifyScope 的單次點擊存檔邏輯一致），
 * 按下「返回修改」則不儲存、關閉視窗讓使用者調整表單。
 */
import React from 'react';
import { Modal, Space, Typography } from 'antd';
import { useTranslation } from 'react-i18next';

const { Text, Paragraph } = Typography;

export interface AlertConfirmDialogProps {
  open: boolean;
  violationMessages: string[];
  onConfirm: () => void;
  onCancel: () => void;
}

const AlertConfirmDialog: React.FC<AlertConfirmDialogProps> = ({
  open,
  violationMessages,
  onConfirm,
  onCancel,
}) => {
  const { t } = useTranslation();

  return (
    <Modal
      title={t('alert.conflict')}
      open={open}
      onOk={onConfirm}
      onCancel={onCancel}
      okText={t('alert.confirmProceed')}
      cancelText={t('alert.confirmBack')}
      width={440}
      data-testid="alert-confirm-modal"
    >
      <Space direction="vertical" style={{ width: '100%', padding: '16px 0' }}>
        <Text>{t('alert.conflictDescription', { count: violationMessages.length })}</Text>
        <ul style={{ margin: 0, paddingLeft: 20 }}>
          {violationMessages.map((msg, idx) => (
            <li key={idx}>
              <Paragraph style={{ marginBottom: 4 }}>{msg}</Paragraph>
            </li>
          ))}
        </ul>
      </Space>
    </Modal>
  );
};

export default AlertConfirmDialog;
'''


def write_dialog_file(root: Path) -> str:
    path = root / 'src/components/business/TaskForm/AlertConfirmDialog.tsx'
    if path.exists() and path.read_text(encoding='utf-8').strip() == ALERT_CONFIRM_DIALOG_CONTENT.strip():
        return f'略過（已存在且內容相同）：{path}'
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(ALERT_CONFIRM_DIALOG_CONTENT, encoding='utf-8')
    return f'已寫入：{path}'


def patch_i18n(path: Path, confirm_proceed: str, confirm_back: str) -> str:
    text = path.read_text(encoding='utf-8')
    if 'confirmProceed:' in text:
        return f'略過（已套用過）：{path}'

    anchor = re.search(
        r"(    noOverridePermission:\s*(?:'[^']*'|\"[^\"]*\"|\n[^\n]*'[^']*',?\n\s*'[^']*',?)\s*,\n)",
        text,
    )
    if not anchor:
        raise RuntimeError(f'找不到 noOverridePermission 錨點：{path}')

    insertion = f"    confirmProceed: '{confirm_proceed}',\n    confirmBack: '{confirm_back}',\n"
    new_text = text[: anchor.end()] + insertion + text[anchor.end():]
    path.write_text(new_text, encoding='utf-8')
    return f'已修改：{path}'


def patch_task_form(path: Path) -> str:
    text = path.read_text(encoding='utf-8')
    marker = 'AlertConfirmDialog'
    if marker in text and 'showAlertConfirm' in text:
        return f'略過（已套用過）：{path}'

    # 1) import
    import_anchor = "import RecurrenceModifyScopeDialog from './RecurrenceModifyScope';\nimport type { RecurrenceModifyScope } from './RecurrenceModifyScope';\n"
    if import_anchor not in text:
        raise RuntimeError(f'找不到 import 錨點：{path}')
    text = text.replace(
        import_anchor,
        import_anchor + "import AlertConfirmDialog from './AlertConfirmDialog';\n",
        1,
    )

    # 2) state declarations
    state_anchor = (
        "  const [showModifyScope, setShowModifyScope] = useState(false);\n"
        "  const [pendingFormData, setPendingFormData] = useState<TaskFormData | null>(null);\n"
    )
    if state_anchor not in text:
        raise RuntimeError(f'找不到 state 錨點：{path}')
    text = text.replace(
        state_anchor,
        state_anchor
        + "  const [showAlertConfirm, setShowAlertConfirm] = useState(false);\n"
        + "  const [pendingAlertViolations, setPendingAlertViolations] = useState<string[]>([]);\n",
        1,
    )

    # 3) new handlers after handleModifyScopeCancel
    cancel_anchor = (
        "  // Handle recurrence modify scope cancel\n"
        "  const handleModifyScopeCancel = useCallback(() => {\n"
        "    setShowModifyScope(false);\n"
        "    setPendingFormData(null);\n"
        "  }, []);\n"
    )
    if cancel_anchor not in text:
        raise RuntimeError(f'找不到 handleModifyScopeCancel 錨點：{path}')
    new_handlers = (
        "\n"
        "  // 排班警示確認：使用者確認後直接儲存（若為週期任務則接著詢問修改範圍）\n"
        "  const handleAlertConfirm = useCallback(() => {\n"
        "    setShowAlertConfirm(false);\n"
        "    setPendingAlertViolations([]);\n"
        "    if (!pendingFormData) return;\n"
        "\n"
        "    if (isRecurringTask) {\n"
        "      setShowModifyScope(true);\n"
        "      return;\n"
        "    }\n"
        "\n"
        "    submitFormData(pendingFormData);\n"
        "    setPendingFormData(null);\n"
        "  }, [pendingFormData, isRecurringTask, submitFormData]);\n"
        "\n"
        "  // 排班警示取消：返回表單修改，不儲存\n"
        "  const handleAlertCancel = useCallback(() => {\n"
        "    setShowAlertConfirm(false);\n"
        "    setPendingAlertViolations([]);\n"
        "    setPendingFormData(null);\n"
        "  }, []);\n"
    )
    text = text.replace(cancel_anchor, cancel_anchor + new_handlers, 1)

    # 4) handleFinish body: replace violation block
    old_finish_block = (
        "      const result = runAlertChecks(formData, alertContext);\n"
        "\n"
        "      // 違規只提醒，不阻擋儲存（沒有特許／覆蓋流程）\n"
        "      if (!result.isValid) {\n"
        "        setStoreAlertResults(result);\n"
        "        message.warning(`排班警示：${result.violations.map((v) => v.message).join('；')}`);\n"
        "      }\n"
        "    }\n"
    )
    if old_finish_block not in text:
        raise RuntimeError(f'找不到 handleFinish 違規處理錨點：{path}')
    new_finish_block = (
        "      const result = runAlertChecks(formData, alertContext);\n"
        "\n"
        "      // 有違規時彈出確認視窗，待使用者確認後才繼續送出（不再直接存檔）\n"
        "      if (!result.isValid) {\n"
        "        setStoreAlertResults(result);\n"
        "        setPendingFormData(formData);\n"
        "        setPendingAlertViolations(result.violations.map((v) => v.message));\n"
        "        setShowAlertConfirm(true);\n"
        "        return;\n"
        "      }\n"
        "    }\n"
    )
    text = text.replace(old_finish_block, new_finish_block, 1)

    # 5) render AlertConfirmDialog next to RecurrenceModifyScopeDialog
    render_anchor = (
        "      {/* Recurrence Modify Scope Dialog */}\n"
        "      <RecurrenceModifyScopeDialog\n"
        "        open={showModifyScope}\n"
        "        onConfirm={handleModifyScopeConfirm}\n"
        "        onCancel={handleModifyScopeCancel}\n"
        "      />\n"
    )
    if render_anchor not in text:
        raise RuntimeError(f'找不到 Dialog render 錨點：{path}')
    new_render = (
        "\n"
        "      {/* Alert Violation Confirm Dialog */}\n"
        "      <AlertConfirmDialog\n"
        "        open={showAlertConfirm}\n"
        "        violationMessages={pendingAlertViolations}\n"
        "        onConfirm={handleAlertConfirm}\n"
        "        onCancel={handleAlertCancel}\n"
        "      />\n"
    )
    text = text.replace(render_anchor, render_anchor + new_render, 1)

    path.write_text(text, encoding='utf-8')
    return f'已修改：{path}'


def main():
    if len(sys.argv) != 2:
        print('用法: python3 patch_alert_confirm_dialog.py /path/to/scheduling-system')
        sys.exit(1)

    root = Path(sys.argv[1]).resolve()
    if not root.exists():
        print(f'路徑不存在：{root}')
        sys.exit(1)

    results = []
    results.append(write_dialog_file(root))
    results.append(
        patch_i18n(
            root / 'src/i18n/zh-TW/index.ts',
            '確認仍要儲存',
            '返回修改',
        )
    )
    results.append(
        patch_i18n(
            root / 'src/i18n/en-US/index.ts',
            'Confirm and Save',
            'Back to Edit',
        )
    )
    results.append(patch_task_form(root / 'src/components/business/TaskForm/index.tsx'))

    print('\n'.join(results))


if __name__ == '__main__':
    main()
