import React, { useMemo } from 'react';
import { Form, Input, Tag, Typography } from 'antd';
import { useRegionAreas } from '@/queries/useRegionQueries';
import { getGroupColor } from '@/utils/groupColor';
import { isRealApi } from '@/utils/dataSource';
import { parseAddressArea } from '@/utils/addressArea';
import { TAIWAN_DISTRICTS } from '@/constants/taiwanDistricts';
import type { RegionCity } from '@/types/region';

const { Text } = Typography;

/** 全台縣市行政區（地址不在轄區規則內時，用來判斷是「還沒分配群組」還是「地址寫錯」） */
const TAIWAN_TREE: RegionCity[] = Object.entries(TAIWAN_DISTRICTS).map(([city, ds]) => ({
  city,
  districts: ds.map((district) => ({ district, regions: [] })),
}));

export interface AddressFieldProps {
  /** 表單裡地址欄位的名稱，預設 address */
  name?: string;
  label: React.ReactNode;
  requiredMessage: string;
  placeholder: string;
  'data-testid'?: string;
}

/**
 * 客戶表單的地址欄位。縣市、行政區不用另外填，後端會從地址解析；
 * 這裡即時在欄位下方顯示所屬群組（北早、北一晚…），解析不出來時提醒使用者（只提醒，不擋送出，最後以後端為準）。
 * 沒有提示可顯示時，欄位間距和其他欄位一樣；有提示時，提示與下一個欄位的間距固定，新增與編輯都一致。
 */
export const AddressField: React.FC<AddressFieldProps> = ({
  name = 'address',
  label,
  requiredMessage,
  placeholder,
  'data-testid': testId,
}) => {
  const form = Form.useFormInstance();
  const { data } = useRegionAreas();
  const address = Form.useWatch(name, form) as string | undefined;

  const area = useMemo(() => parseAddressArea(address, data?.cities), [address, data]);
  const groups = useMemo(
    () =>
      area
        ? (data?.cities
            .find((c) => c.city === area.city)
            ?.districts.find((d) => d.district === area.district)?.regions ?? [])
        : [],
    [area, data],
  );
  const unassignedArea = useMemo(
    () => (area ? null : parseAddressArea(address, TAIWAN_TREE)),
    [area, address],
  );
  const showUnassigned = Boolean(unassignedArea) && isRealApi && Boolean(data);
  const showWarning =
    !area && !unassignedArea && isRealApi && Boolean(address?.trim()) && Boolean(data);
  const hasHint = Boolean(area) || showUnassigned || showWarning;

  return (
    <>
      <Form.Item
        name={name}
        label={label}
        rules={[{ required: true, message: requiredMessage }]}
        style={hasHint ? { marginBottom: 4 } : undefined}
      >
        <Input placeholder={placeholder} data-testid={testId} />
      </Form.Item>
      {area ? (
        <div style={{ fontSize: 12, marginBottom: 24 }}>
          <Text type="secondary">所屬群組：</Text>
          {groups.map((g) => (
            <Tag key={g} color={getGroupColor(g)} style={{ marginLeft: 4 }}>
              {g}
            </Tag>
          ))}
        </div>
      ) : null}
      {showUnassigned && unassignedArea ? (
        <div style={{ fontSize: 12, marginBottom: 24, color: '#d46b08' }}>
          ⚠️ {unassignedArea.city}
          {unassignedArea.district}
          尚未分配到任何群組，仍可儲存；請管理員到「轄區範圍」新增群組，客戶才會歸屬到群組
        </div>
      ) : null}
      {showWarning ? (
        <div style={{ fontSize: 12, marginBottom: 24, color: '#d46b08' }}>
          ⚠️ 地址開頭要有縣市與行政區（例：台北市內湖區瑞光路588號）
        </div>
      ) : null}
    </>
  );
};

export default AddressField;
