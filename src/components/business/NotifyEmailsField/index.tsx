import React, { useMemo } from 'react';
import { Button, Form, Input } from 'antd';
import { useTranslation } from 'react-i18next';
import { MAX_NOTIFY_EMAILS, parseEmailList, removeEmailAt } from '@/utils/emailList';

const { TextArea } = Input;

export interface NotifyEmailsFieldProps {
  /** 表單裡這個欄位的名稱（存的是整段文字，送出時再整理成陣列），預設 notifyEmailsText */
  name?: string;
}

/**
 * 通知信箱：寄通知信時當副本（Cc），只填信箱。
 * 可以直接從 Excel 貼上整欄（一行一個），也能用逗號、分號分隔。
 * 欄位下方只列出格式有問題的信箱（可個別移除），其餘用一行摘要說明。
 */
export const NotifyEmailsField: React.FC<NotifyEmailsFieldProps> = ({
  name = 'notifyEmailsText',
}) => {
  const { t } = useTranslation();
  const form = Form.useFormInstance();
  const text = Form.useWatch(name, form) as string | undefined;
  const parsed = useMemo(() => parseEmailList(text), [text]);
  const hasText = parsed.valid.length + parsed.invalid.length + parsed.duplicates > 0;
  const hasError = parsed.invalid.length > 0 || parsed.valid.length > MAX_NOTIFY_EMAILS;

  let summary = t('customer.notifyEmailsSummary', { count: parsed.valid.length });
  if (parsed.duplicates > 0) {
    summary += t('customer.notifyEmailsDuplicates', { count: parsed.duplicates });
  }
  if (parsed.valid.length > MAX_NOTIFY_EMAILS) {
    summary += t('customer.notifyEmailsTooMany', { max: MAX_NOTIFY_EMAILS });
  } else if (parsed.invalid.length > 0) {
    summary += t('customer.notifyEmailsInvalid', { count: parsed.invalid.length });
  } else {
    summary += t('customer.notifyEmailsAllValid');
  }

  return (
    <div
      style={{
        border: '1px dashed var(--ant-color-border, #d9d9d9)',
        borderRadius: 8,
        padding: '10px 12px',
        marginBottom: 16,
      }}
    >
      <div style={{ marginBottom: 8, fontWeight: 500 }}>
        {t('customer.notifyEmails')}
        <span style={{ marginInlineStart: 8, fontWeight: 400, opacity: 0.65, fontSize: 12 }}>
          {t('customer.notifyEmailsOptional')}
        </span>
      </div>
      <Form.Item
        name={name}
        style={{ marginBottom: 4 }}
        rules={[
          {
            validator: (_rule: unknown, value?: string) => {
              const r = parseEmailList(value);
              if (r.invalid.length > 0) {
                return Promise.reject(
                  new Error(t('customer.notifyEmailsInvalidError', { count: r.invalid.length })),
                );
              }
              if (r.valid.length > MAX_NOTIFY_EMAILS) {
                return Promise.reject(
                  new Error(t('customer.notifyEmailsTooManyError', { max: MAX_NOTIFY_EMAILS })),
                );
              }
              return Promise.resolve();
            },
          },
        ]}
      >
        <TextArea
          rows={4}
          placeholder={t('customer.notifyEmailsPlaceholder')}
          aria-label={t('customer.notifyEmails')}
        />
      </Form.Item>
      {hasText ? (
        <div
          style={{
            fontSize: 12,
            color: hasError ? 'var(--ant-color-error, #ff4d4f)' : 'var(--ant-color-text-secondary)',
          }}
        >
          {summary}
        </div>
      ) : null}
      {parsed.invalid.map((x) => (
        <div
          key={`${x.index}-${x.text}`}
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            fontSize: 13,
            marginTop: 6,
            padding: '4px 8px',
            borderRadius: 6,
            background: 'var(--ant-color-error-bg, #fff2f0)',
            color: 'var(--ant-color-error, #ff4d4f)',
          }}
        >
          <span>{t('customer.notifyEmailsInvalidItem', { n: x.index, email: x.text })}</span>
          <Button
            type="link"
            size="small"
            danger
            onClick={() => form.setFieldValue(name, removeEmailAt(text, x.index))}
          >
            {t('customer.notifyEmailsRemove')}
          </Button>
        </div>
      ))}
      <div style={{ marginTop: 6, fontSize: 12, opacity: 0.65 }}>
        {t('customer.notifyEmailsHint', { max: MAX_NOTIFY_EMAILS })}
      </div>
    </div>
  );
};

export default NotifyEmailsField;
