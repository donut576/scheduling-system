/**
 * 「有客戶但尚未分配的行政區」分頁內容：
 * 一個行政區一列，列出該行政區的客戶（集團 - 分店），按「加入群組」先選大區、再複選底下的群組。
 *
 * - 後端有回傳 unassignedCustomers 時顯示客戶名稱；沒有時（舊資料、測試假資料）只顯示客戶數。
 * - 大區的「涵蓋縣市」是由底下群組的行政區算出來的，所以行政區加進群組後，縣市會自動出現在該大區。
 * - 沒有主任的群組也可以加入（管理員可代填，主任之後再補）。
 * - 勾「新建群組」會在儲存完其他勾選的群組後，開啟原本的新增群組視窗。
 */
import { useMemo, useState } from 'react';
import {
  Button,
  Checkbox,
  Empty,
  Modal,
  Select,
  Table,
  Tooltip,
  Typography,
  message,
  theme,
} from 'antd';
import { UsergroupAddOutlined } from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import { TAIWAN_DISTRICTS } from '@/constants/taiwanDistricts';
import { useSaveGroup } from '@/queries/useRegionScopeQueries';
import type { GroupAreas, RegionScopeData } from '@/types/regionScope';
import { unassignedDistricts } from './utils';

const { Text } = Typography;

const MAX_NAMES = 3;

interface Row {
  key: string;
  city: string;
  district: string;
  names: string[];
  total: number;
}

/** 把一個行政區加進涵蓋範圍，行政區依官方順序排列 */
const addDistrict = (areas: GroupAreas, city: string, district: string): GroupAreas => {
  const picked = new Set([...(areas[city] ?? []), district]);
  return {
    ...areas,
    [city]: (TAIWAN_DISTRICTS[city] ?? []).filter((d) => picked.has(d)),
  };
};

interface Props {
  data: RegionScopeData;
  /** 勾了「新建群組」時，開啟新增群組視窗（預設大區） */
  onNewGroup: (zoneId: string) => void;
}

function UnassignedAreas({ data, onNewGroup }: Props) {
  const saveGroup = useSaveGroup();
  const { token } = theme.useToken();
  const [target, setTarget] = useState<Row | null>(null);
  const [zoneId, setZoneId] = useState<string | undefined>();
  const [picked, setPicked] = useState<string[]>([]);
  const [wantNew, setWantNew] = useState(false);
  const [showError, setShowError] = useState(false);
  const [saving, setSaving] = useState(false);

  const rows = useMemo<Row[]>(() => {
    const list = data.unassignedCustomers;
    if (list) {
      const map = new Map<string, Row>();
      for (const c of list) {
        const key = `${c.city}|${c.district}`;
        const row = map.get(key) ?? {
          key,
          city: c.city,
          district: c.district,
          names: [],
          total: 0,
        };
        row.names.push(`${c.groupName} - ${c.branchName}`);
        row.total += 1;
        map.set(key, row);
      }
      return [...map.values()];
    }
    // 沒有客戶清單時，退回只顯示每個行政區的客戶數
    return unassignedDistricts(data.groups, data.customerCounts ?? {}).flatMap((u) =>
      u.items.map((x) => ({
        key: `${u.city}|${x.district}`,
        city: u.city,
        district: x.district,
        names: [`${x.customers} 位客戶`],
        total: x.customers,
      })),
    );
  }, [data]);

  const zoneGroups = useMemo(
    () => data.groups.filter((g) => g.zoneId === zoneId),
    [data.groups, zoneId],
  );
  const zoneName = data.zones.find((z) => z.id === zoneId)?.name ?? '';
  // 這個大區原本就涵蓋該縣市時，不用提示縣市會多出來
  const cityIsNewToZone =
    target !== null &&
    zoneId !== undefined &&
    !zoneGroups.some((g) => (g.areas[target.city]?.length ?? 0) > 0);

  const open = (row: Row) => {
    setTarget(row);
    setZoneId(undefined);
    setPicked([]);
    setWantNew(false);
    setShowError(false);
  };

  const submit = async () => {
    if (!target || !zoneId || (picked.length === 0 && !wantNew)) {
      setShowError(true);
      return;
    }
    setSaving(true);
    try {
      for (const id of picked) {
        const g = data.groups.find((x) => x.id === id);
        if (!g) continue;
        await saveGroup.mutateAsync({
          ...g,
          areas: addDistrict(g.areas, target.city, target.district),
        });
      }
      if (picked.length > 0) {
        message.success(`已將 ${target.city}${target.district} 加入 ${picked.length} 個群組`);
      }
      const { city, district } = target;
      setTarget(null);
      if (wantNew) {
        message.info(`請在新群組的涵蓋範圍加入「${city}${district}」`);
        onNewGroup(zoneId);
      }
    } catch {
      // 錯誤訊息已由共用攔截器顯示；留在視窗內讓使用者調整
    } finally {
      setSaving(false);
    }
  };

  const columns: ColumnsType<Row> = [
    {
      title: '縣市行政區',
      key: 'area',
      width: '33.33%',
      align: 'center',
      render: (_, r) => `${r.city} ${r.district}`,
    },
    {
      title: '客戶',
      key: 'customers',
      width: '33.33%',
      align: 'center',
      render: (_, r) => (
        <div>
          {r.names.slice(0, MAX_NAMES).map((n) => (
            <div key={n}>{n}</div>
          ))}
          {r.total > MAX_NAMES && <Text type="secondary">…等 {r.total} 位</Text>}
        </div>
      ),
    },
    {
      title: '操作',
      key: 'actions',
      width: '33.33%',
      align: 'center',
      render: (_, r) => (
        <Tooltip title="加入群組">
          <Button
            type="text"
            aria-label="加入群組"
            icon={<UsergroupAddOutlined style={{ color: token.colorPrimary, fontSize: 18 }} />}
            data-testid={`assign-btn-${r.key}`}
            onClick={() => open(r)}
          />
        </Tooltip>
      ),
    },
  ];

  if (rows.length === 0) {
    return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="沒有尚未分配的行政區" />;
  }

  return (
    <>
      <Text type="secondary" style={{ display: 'block', marginBottom: 12 }}>
        請點右側圖示，將行政區加入群組；加入後該縣市會顯示在大區的涵蓋縣市
      </Text>
      <Table
        rowKey="key"
        size="middle"
        tableLayout="fixed"
        columns={columns}
        dataSource={rows}
        pagination={false}
      />
      <Modal
        open={target !== null}
        title="加入群組"
        okText="加入"
        cancelText="取消"
        confirmLoading={saving}
        onOk={submit}
        onCancel={() => setTarget(null)}
        destroyOnHidden
      >
        {target && (
          <div style={{ display: 'grid', gap: 12 }}>
            <Text type="secondary">
              {target.city} {target.district}
            </Text>
            <div>
              <div style={{ marginBottom: 4 }}>大區</div>
              <Select
                style={{ width: '100%' }}
                placeholder="請選擇大區"
                value={zoneId}
                options={data.zones.map((z) => ({ value: z.id, label: z.name }))}
                onChange={(v) => {
                  setZoneId(v);
                  setPicked([]);
                  setWantNew(false);
                  setShowError(false);
                }}
              />
            </div>
            <div>
              <div style={{ marginBottom: 4 }}>群組（可複選）</div>
              {zoneId === undefined ? (
                <Text type="secondary">請先選擇大區</Text>
              ) : (
                <div style={{ display: 'grid', gap: 6 }}>
                  <Checkbox.Group
                    style={{ display: 'grid', gap: 6 }}
                    value={picked}
                    onChange={(v) => {
                      setPicked(v as string[]);
                      setShowError(false);
                    }}
                    options={zoneGroups.map((g) => ({
                      value: g.id,
                      label: g.name,
                    }))}
                  />
                  <Checkbox
                    checked={wantNew}
                    onChange={(e) => {
                      setWantNew(e.target.checked);
                      setShowError(false);
                    }}
                  >
                    ＋ 新建群組
                  </Checkbox>
                </div>
              )}
            </div>
            {cityIsNewToZone && (
              <Text type="secondary" style={{ fontSize: 13 }}>
                {target.city}將一併顯示在「{zoneName}」的涵蓋縣市
              </Text>
            )}
            {showError && <Text type="danger">請選擇大區，並至少選一個群組</Text>}
          </div>
        )}
      </Modal>
    </>
  );
}

export default UnassignedAreas;
