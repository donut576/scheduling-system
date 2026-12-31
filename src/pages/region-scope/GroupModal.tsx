/**
 * GroupModal - 新增／編輯群組。
 *
 * 可設定名稱、所屬大區、班別、顏色、主任，以及群組涵蓋的縣市與行政區。
 * 行政區若已屬於其他大區的群組，會以虛線標示；點選可「覆蓋」，儲存時會從原群組移除。
 */
import { useMemo, useState } from 'react';
import {
  Alert,
  Button,
  ColorPicker,
  Col,
  Input,
  Row,
  Select,
  Space,
  Tag,
  Tooltip,
  Typography,
  message,
} from 'antd';
import BaseModal from '@/components/base/BaseModal';
import { TAIWAN_CITIES, TAIWAN_DISTRICTS } from '@/constants/taiwanDistricts';
import type { RegionScopeData, RegionScopeGroup, RegionShift } from '@/types/regionScope';
import { areaKey, coverageLabel, diffAreas, districtOwners, validateGroup } from './utils';

const { Text } = Typography;

const SHIFT_OPTIONS: RegionShift[] = ['早班', '午班', '晚班', '不分班'];

/** 調色盤：9 個色系 × 5 種深淺（深到淺） */
export const COLOR_PRESETS = [
  ['#0B3D91', '#005EB8', '#378ADD', '#85B7EB', '#B5D4F4'],
  ['#0A5C5E', '#0E9AA7', '#3DBFC9', '#8ADBE0', '#C4EEF0'],
  ['#1F6B2E', '#3BAF52', '#6CCB7E', '#A5E0B0', '#D2F0D8'],
  ['#8A5A00', '#F2A900', '#F7C948', '#FADB7F', '#FCEDBA'],
  ['#A04100', '#E8590C', '#F58A4B', '#F9B58A', '#FCDCC6'],
  ['#8F0F14', '#D71920', '#EC6A6F', '#F4A3A6', '#FAD3D5'],
  ['#8E1F57', '#D63384', '#E877AE', '#F2AACB', '#F9D5E5'],
  ['#4B2A85', '#8E5FC5', '#AB86D6', '#CBB2E8', '#E4D7F3'],
  ['#1F2933', '#52606D', '#8A97A3', '#B9C2CB', '#E1E6EB'],
];

interface GroupModalProps {
  /** 要編輯的群組；null 代表新增 */
  group: RegionScopeGroup | null;
  data: RegionScopeData;
  /** 新增群組時預設的大區 */
  defaultZoneId?: string;
  onCancel: () => void;
  onSave: (group: RegionScopeGroup) => Promise<void> | void;
}

const emptyGroup = (zoneId: string): RegionScopeGroup => ({
  id: `g${Date.now()}`,
  name: '',
  zoneId,
  shift: '早班',
  color: '#005EB8',
  leaderIds: [],
  areas: {},
});

function GroupModal({ group, data, defaultZoneId, onCancel, onSave }: GroupModalProps) {
  const isNew = group === null;
  // 開啟時固定一份原始資料，編輯過程中不隨外部資料改變
  const [original] = useState<RegionScopeGroup>(
    () => group ?? emptyGroup(defaultZoneId ?? data.zones[0]?.id ?? ''),
  );
  const [draft, setDraft] = useState<RegionScopeGroup>(() => structuredClone(original));
  const firstCovered = TAIWAN_CITIES.find((c) => (original.areas[c]?.length ?? 0) > 0);
  // 新增群組時還沒有涵蓋任何縣市，先放一個預設縣市頁籤讓使用者開始選
  const [extraCities, setExtraCities] = useState<string[]>(() =>
    firstCovered || !TAIWAN_CITIES[0] ? [] : [TAIWAN_CITIES[0]],
  );
  const [activeCity, setActiveCity] = useState<string>(firstCovered ?? TAIWAN_CITIES[0] ?? '');

  const patch = (p: Partial<RegionScopeGroup>) => setDraft((d) => ({ ...d, ...p }));

  // 其他群組對行政區的佔用情形
  const owners = useMemo(
    () => districtOwners(data.groups.filter((g) => g.id !== draft.id)),
    [data.groups, draft.id],
  );

  const cityTabs = TAIWAN_CITIES.filter(
    (c) => (draft.areas[c]?.length ?? 0) > 0 || extraCities.includes(c),
  );
  const addableCities = TAIWAN_CITIES.filter((c) => !cityTabs.includes(c));

  const districts = TAIWAN_DISTRICTS[activeCity] ?? [];
  const selected = new Set(draft.areas[activeCity] ?? []);

  /** 此行政區目前被其他大區的群組使用嗎（回傳群組名稱） */
  const otherZoneOwners = (city: string, d: string) =>
    (owners.get(areaKey(city, d)) ?? []).filter((g) => g.zoneId !== draft.zoneId);
  const sameZoneOwners = (city: string, d: string) =>
    (owners.get(areaKey(city, d)) ?? []).filter((g) => g.zoneId === draft.zoneId);

  const setCityDistricts = (city: string, next: string[]) =>
    setDraft((d) => {
      const areas = { ...d.areas };
      if (next.length) areas[city] = (TAIWAN_DISTRICTS[city] ?? []).filter((x) => next.includes(x));
      else delete areas[city];
      return { ...d, areas };
    });

  const toggle = (d: string) => {
    const next = new Set(selected);
    if (next.has(d)) next.delete(d);
    else next.add(d);
    setCityDistricts(activeCity, [...next]);
  };

  const selectAllFree = () =>
    setCityDistricts(
      activeCity,
      districts.filter((d) => selected.has(d) || otherZoneOwners(activeCity, d).length === 0),
    );

  const diff = diffAreas(original.areas, draft.areas);
  const overrides = Object.entries(draft.areas).flatMap(([c, ds]) =>
    ds.filter((d) => otherZoneOwners(c, d).length > 0).map((d) => areaKey(c, d)),
  );
  const fromZones = new Set(
    overrides.flatMap((k) => {
      const [c = '', d = ''] = k.split('|');
      return otherZoneOwners(c, d).map(
        (g) => data.zones.find((z) => z.id === g.zoneId)?.name ?? '',
      );
    }),
  );
  const sameColor = data.groups.find(
    (g) => g.id !== draft.id && g.color.toLowerCase() === draft.color.toLowerCase(),
  );
  const leaders = data.people.filter((p) => p.role === 'LEADER');

  const handleOk = async () => {
    const error = validateGroup(data.groups, { ...draft, name: draft.name.trim() }, isNew);
    if (error) {
      message.error(error);
      return;
    }
    await onSave({ ...draft, name: draft.name.trim() });
  };

  return (
    <BaseModal
      title={isNew ? '新增群組' : `編輯群組：${original.name}`}
      open
      width={860}
      onOk={handleOk}
      onCancel={onCancel}
    >
      <Row gutter={[16, 12]}>
        <Col xs={24} md={9}>
          <Text type="secondary">群組名稱</Text>
          <Input
            value={draft.name}
            maxLength={20}
            placeholder="例如：北早"
            onChange={(e) => patch({ name: e.target.value })}
            data-testid="group-name-input"
          />
        </Col>
        <Col xs={12} md={6}>
          <Text type="secondary">所屬大區</Text>
          <Select
            style={{ width: '100%' }}
            value={draft.zoneId}
            onChange={(zoneId) => patch({ zoneId })}
            options={data.zones.map((z) => ({ value: z.id, label: z.name }))}
          />
        </Col>
        <Col xs={12} md={5}>
          <Text type="secondary">班別</Text>
          <Select
            style={{ width: '100%' }}
            value={draft.shift}
            onChange={(shift) => patch({ shift })}
            options={SHIFT_OPTIONS.map((s) => ({ value: s, label: s }))}
          />
        </Col>
        <Col xs={24} md={4}>
          <div>
            <Text type="secondary">顏色</Text>
          </div>
          <ColorPicker
            value={draft.color}
            disabledAlpha
            showText
            presets={[{ label: '調色盤', colors: COLOR_PRESETS.flat() }]}
            onChange={(c) => patch({ color: c.toHexString().toUpperCase() })}
          />
        </Col>
        {sameColor && (
          <Col span={24}>
            <Text type="warning">這個顏色和「{sameColor.name}」相同，建議換一個以便區分。</Text>
          </Col>
        )}
        <Col span={24}>
          <Text type="secondary">
            主任（選填；可先不選，之後再補。可多選，主任可編輯整個大區的班表）
          </Text>
          <Select
            mode="multiple"
            style={{ width: '100%' }}
            value={draft.leaderIds}
            onChange={(leaderIds) => patch({ leaderIds })}
            options={leaders.map((p) => ({ value: p.id, label: p.name }))}
            placeholder="選擇主任"
            optionFilterProp="label"
          />
        </Col>
      </Row>

      <div style={{ marginTop: 20 }}>
        <Text strong>涵蓋範圍</Text>
        <Text type="secondary" style={{ marginLeft: 8 }}>
          此群組涵蓋 {cityTabs.length} 個縣市，點選縣市切換行政區
        </Text>
        <div style={{ marginTop: 8 }}>
          <Space size={[8, 8]} wrap>
            {cityTabs.map((c) => (
              <Tag.CheckableTag
                key={c}
                checked={c === activeCity}
                onChange={() => setActiveCity(c)}
              >
                {c}
                {(draft.areas[c]?.length ?? 0) > 0 &&
                  ` · ${coverageLabel(draft.areas[c]?.length ?? 0, TAIWAN_DISTRICTS[c]?.length ?? 0)}`}
              </Tag.CheckableTag>
            ))}
            <Select
              size="small"
              style={{ width: 150 }}
              showSearch
              value={null}
              placeholder="＋ 加入縣市"
              options={addableCities.map((c) => ({ value: c, label: c }))}
              onChange={(c: string) => {
                setExtraCities((x) => [...x, c]);
                setActiveCity(c);
              }}
            />
          </Space>
        </div>

        <div
          style={{
            border: '1px solid #D7E2EA',
            borderRadius: 8,
            padding: 12,
            marginTop: 12,
            background: '#FAFCFE',
          }}
        >
          <Space style={{ marginBottom: 8, justifyContent: 'space-between', width: '100%' }} wrap>
            <Text type="secondary">
              {activeCity} ｜ 藍底＝此群組 ｜ 橘底＝將從其他大區移入 ｜
              虛線＝屬於其他大區（點選可覆蓋）
            </Text>
            <Space size={4}>
              <Button size="small" onClick={selectAllFree}>
                全選
              </Button>
              <Button size="small" onClick={() => setCityDistricts(activeCity, [])}>
                清除
              </Button>
            </Space>
          </Space>
          <Space size={[8, 8]} wrap data-testid="district-list">
            {districts.map((d) => {
              const other = otherZoneOwners(activeCity, d);
              const same = sameZoneOwners(activeCity, d);
              const isMine = selected.has(d);
              if (other.length > 0) {
                const names = other.map((g) => g.name).join('、');
                return (
                  <Tooltip
                    key={d}
                    title={isMine ? `將從「${names}」移入` : `目前屬於「${names}」，點選可覆蓋`}
                  >
                    <Tag
                      color={isMine ? 'orange' : undefined}
                      style={
                        isMine
                          ? { cursor: 'pointer' }
                          : { cursor: 'pointer', borderStyle: 'dashed', color: '#9AA5B1' }
                      }
                      onClick={() => toggle(d)}
                    >
                      {d}
                      {!isMine && `（${names}）`}
                    </Tag>
                  </Tooltip>
                );
              }
              return (
                <Tooltip
                  key={d}
                  title={
                    same.length > 0
                      ? `同大區的「${same.map((g) => g.name).join('、')}」也有這個行政區`
                      : undefined
                  }
                >
                  <Tag.CheckableTag checked={isMine} onChange={() => toggle(d)}>
                    {d}
                    {same.length > 0 && ' ＊'}
                  </Tag.CheckableTag>
                </Tooltip>
              );
            })}
          </Space>
        </div>
      </div>

      {overrides.length > 0 && (
        <Alert
          style={{ marginTop: 12 }}
          type="warning"
          showIcon
          message={`有 ${overrides.length} 個行政區將從${[...fromZones].join('、')}移入`}
          description="原大區的主任會看不到這些行政區的客戶；歷史任務仍保留原群組。"
        />
      )}
      {!isNew && (diff.added.length > 0 || diff.removed.length > 0) && (
        <Text type="secondary" style={{ display: 'block', marginTop: 8 }}>
          本次變更：新增 {diff.added.length} 個、移除 {diff.removed.length}{' '}
          個行政區。儲存後會影響人員權限與客戶歸屬。
        </Text>
      )}
    </BaseModal>
  );
}

export default GroupModal;
