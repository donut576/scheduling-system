/**
 * 客戶定位狀態：卡片上的小標籤，以及編輯視窗裡的定位區塊（重新定位、手動輸入座標）。
 * 後端欄位：geocodeStatus = PENDING 待定位／OK／LOW_ACCURACY 低精度／FAILED 失敗／MANUAL 手動座標
 */
import type { FC } from 'react';
import { Alert, Button, Form, InputNumber, Space, Tag, message } from 'antd';
import { EnvironmentOutlined } from '@ant-design/icons';
import type { Customer, GeocodeStatus } from '@/types/customer';
import { useRetryGeocode } from '@/queries/useCustomerQueries';

const GEOCODE_STATUS_META: Record<
  GeocodeStatus,
  { label: string; color: string; alert: 'success' | 'info' | 'warning' | 'error' }
> = {
  OK: { label: '已定位', color: 'green', alert: 'success' },
  PENDING: { label: '待定位', color: 'gold', alert: 'info' },
  LOW_ACCURACY: { label: '低精度', color: 'orange', alert: 'warning' },
  FAILED: { label: '定位失敗', color: 'red', alert: 'error' },
  MANUAL: { label: '手動座標', color: 'blue', alert: 'info' },
};

const GEOCODE_ERROR_TEXT: Record<string, string> = {
  ZERO_RESULTS: '找不到這個地址',
  REQUEST_DENIED: '定位服務拒絕請求，請聯絡管理員',
  OVER_QUERY_LIMIT: '定位服務暫時忙碌',
};

const hasCoords = (c: Pick<Customer, 'latitude' | 'longitude'>) =>
  typeof c.latitude === 'number' && typeof c.longitude === 'number';

/** 卡片／表格用：只有需要處理的狀態（待定位、低精度、失敗）才顯示小標籤 */
export const GeocodeStatusTag: FC<{ customer: Customer; block?: boolean }> = ({
  customer,
  block,
}) => {
  const status = customer.geocodeStatus;
  if (!status || status === 'OK' || status === 'MANUAL') return null;
  const meta = GEOCODE_STATUS_META[status];
  const tag = (
    <Tag color={meta.color} icon={<EnvironmentOutlined />} style={{ marginInlineEnd: 0 }}>
      {meta.label}
    </Tag>
  );
  // block：卡片用，自己獨立一行（不需要顯示時整行都不產生，不會多出空白）
  return block ? <div style={{ marginTop: -6 }}>{tag}</div> : tag;
};

const describe = (c: Customer) => {
  switch (c.geocodeStatus) {
    case 'PENDING':
      return '儲存後系統會在背景查詢座標，稍後重新整理就會更新。';
    case 'LOW_ACCURACY':
      return '只找到大概位置（例如路名或行政區），地圖上的標記可能不準。請確認地址，或在下方手動輸入座標。';
    case 'FAILED': {
      const reason = c.geocodeError ? (GEOCODE_ERROR_TEXT[c.geocodeError] ?? c.geocodeError) : '';
      return `${reason ? `${reason}。` : ''}請修正地址後儲存，或在下方手動輸入座標；沒有座標的客戶不會出現在地圖上。`;
    }
    case 'MANUAL':
      return '座標是手動輸入的，系統不會自動重新查詢；之後改了地址會改回自動定位。';
    default:
      return '已依地址查到座標。';
  }
};

interface GeocodePanelProps {
  customer: Customer;
  canEdit: boolean;
  onUpdated: (c: Customer) => void;
}

/** 客戶編輯視窗用：要放在 <Form> 裡（手動座標欄位名稱：manualLat／manualLng） */
export const GeocodePanel: FC<GeocodePanelProps> = ({ customer, canEdit, onUpdated }) => {
  const retry = useRetryGeocode();
  const status = customer.geocodeStatus ?? 'PENDING';
  const meta = GEOCODE_STATUS_META[status];

  const handleRetry = async () => {
    try {
      const updated = await retry.mutateAsync(customer.id);
      onUpdated(updated);
      const s = updated.geocodeStatus;
      if (s === 'OK') message.success('已重新定位');
      else if (s === 'LOW_ACCURACY') message.warning('已定位，但精度較低，請確認');
      else message.error('仍然找不到這個地址，請修正地址或手動輸入座標');
    } catch (e) {
      message.error((e as Error).message || '重新定位失敗');
    }
  };

  return (
    <Form.Item label="地圖定位">
      <Alert
        type={meta.alert}
        showIcon
        message={
          <Space size={8} wrap>
            <span>{meta.label}</span>
            {hasCoords(customer) && (
              <span style={{ color: '#8c8c8c' }}>
                {customer.latitude?.toFixed(6)}, {customer.longitude?.toFixed(6)}
              </span>
            )}
          </Space>
        }
        description={describe(customer)}
        action={
          canEdit && status !== 'MANUAL' && status !== 'OK' ? (
            <Button size="small" loading={retry.isPending} onClick={handleRetry}>
              重新定位
            </Button>
          ) : undefined
        }
        style={{ marginBottom: canEdit ? 8 : 0 }}
      />
      {canEdit && (
        <Space.Compact block>
          <Form.Item name="manualLat" noStyle>
            <InputNumber
              placeholder="緯度，例如 25.033964"
              min={-90}
              max={90}
              step={0.000001}
              style={{ width: '50%' }}
            />
          </Form.Item>
          <Form.Item name="manualLng" noStyle>
            <InputNumber
              placeholder="經度，例如 121.564468"
              min={-180}
              max={180}
              step={0.000001}
              style={{ width: '50%' }}
            />
          </Form.Item>
        </Space.Compact>
      )}
    </Form.Item>
  );
};
