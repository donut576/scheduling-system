/**
 * ZoneModal - 新增／編輯大區（名稱、副理、互看並可代排班的大區）。
 */
import { useState } from 'react';
import { Col, Input, Row, Select, Typography, message } from 'antd';
import BaseModal from '@/components/base/BaseModal';
import type { RegionScopeData, Zone } from '@/types/regionScope';

const { Text } = Typography;

interface ZoneModalProps {
  /** 要編輯的大區；null 代表新增 */
  zone: Zone | null;
  data: RegionScopeData;
  onCancel: () => void;
  onSave: (zone: Zone) => Promise<void> | void;
}

function ZoneModal({ zone, data, onCancel, onSave }: ZoneModalProps) {
  const [draft, setDraft] = useState<Zone>(
    () =>
      zone ?? {
        id: `z${Date.now()}`,
        name: '',
        sortOrder: Math.max(0, ...data.zones.map((z) => z.sortOrder)) + 1,
        managerIds: [],
        peerZoneIds: [],
      },
  );

  const handleOk = async () => {
    const name = draft.name.trim();
    if (!name) {
      message.error('請輸入大區名稱');
      return;
    }
    if (data.zones.some((z) => z.id !== draft.id && z.name === name)) {
      message.error('已有相同名稱的大區');
      return;
    }
    await onSave({ ...draft, name });
  };

  return (
    <BaseModal
      title={zone ? `編輯大區：${zone.name}` : '新增大區'}
      open
      width={560}
      onOk={handleOk}
      onCancel={onCancel}
    >
      <Row gutter={[16, 12]}>
        <Col span={24}>
          <Text type="secondary">大區名稱</Text>
          <Input
            value={draft.name}
            maxLength={20}
            placeholder="例如：北區"
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            data-testid="zone-name-input"
          />
        </Col>
        <Col span={24}>
          <Text type="secondary">副理（可多選）</Text>
          <Select
            mode="multiple"
            style={{ width: '100%' }}
            value={draft.managerIds}
            onChange={(managerIds) => setDraft({ ...draft, managerIds })}
            options={data.people
              .filter((p) => p.role === 'MANAGER')
              .map((p) => ({ value: p.id, label: p.name }))}
            placeholder="選擇副理"
            optionFilterProp="label"
          />
        </Col>
        <Col span={24}>
          <Text type="secondary">互看並可代排班的大區（雙向，僅限班表與任務指派）</Text>
          <Select
            mode="multiple"
            style={{ width: '100%' }}
            value={draft.peerZoneIds}
            onChange={(peerZoneIds) => setDraft({ ...draft, peerZoneIds })}
            options={data.zones
              .filter((z) => z.id !== draft.id)
              .map((z) => ({ value: z.id, label: z.name }))}
            placeholder="無"
          />
        </Col>
      </Row>
    </BaseModal>
  );
}

export default ZoneModal;
