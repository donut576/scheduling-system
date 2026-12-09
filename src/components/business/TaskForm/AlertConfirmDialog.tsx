/**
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
