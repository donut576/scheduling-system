/**
 * RegionScopePage - 轄區範圍管理頁（僅管理員）
 *
 * 管理大區（副理、互看大區）、群組（班別、顏色、主任、涵蓋縣市與行政區），
 * 並列出尚未分配到任何群組的行政區。需具備 system:settings 權限才能進入。
 *
 * 資料來自後端 /region-scope（見 queries/useRegionScopeQueries.ts）。
 */
import { useMemo, useState } from 'react';
import type { CSSProperties } from 'react';
import {
  Button,
  Collapse,
  ConfigProvider,
  Empty,
  Modal,
  Space,
  Table,
  Tabs,
  Tag,
  Tooltip,
  Typography,
  message,
} from 'antd';
import { DeleteOutlined, EditOutlined, PlusOutlined } from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import {
  useDeleteGroup,
  useDeleteZone,
  useRegionScope,
  useSaveGroup,
  useSaveZone,
} from '@/queries/useRegionScopeQueries';
import type { RegionScopeGroup, Zone } from '@/types/regionScope';
import GroupModal from './GroupModal';
import ZoneModal from './ZoneModal';
import { coveredCities, coverageLabel, saveGroupInto, unassignedDistricts } from './utils';

const { Title, Text } = Typography;

/** 涵蓋範圍膠囊：與通知發送紀錄「任務・客戶」同色的淡灰底全圓膠囊，字體沿用 Tag 原本大小 */
const AREA_PILL: CSSProperties = {
  margin: 0,
  color: '#595959',
  background: 'rgba(89, 89, 89, 0.1)',
  borderRadius: 999,
  padding: '0 10px',
};

/** 欄位名稱與內容都置中 */
const centerColumns = <T,>(cols: ColumnsType<T>): ColumnsType<T> =>
  cols.map((c) => ({ ...c, align: 'center' as const }));

/** 群組名稱前的小圓點（群組代表色） */
const Dot = ({ color }: { color: string }) => (
  <span
    style={{
      display: 'inline-block',
      width: 10,
      height: 10,
      borderRadius: '50%',
      background: color,
      marginRight: 8,
    }}
  />
);

/** 這頁資訊密度高，整體字級比預設大一級（內文 15px、標籤 14px），表格與標籤也一併放大 */
const PAGE_THEME = {
  token: { fontSize: 15, fontSizeSM: 14 },
  components: { Table: { cellPaddingBlock: 12 } },
};

function RegionScopePage() {
  const { data, isLoading } = useRegionScope();
  const saveGroup = useSaveGroup();
  const deleteGroup = useDeleteGroup();
  const saveZone = useSaveZone();
  const deleteZone = useDeleteZone();

  // null 代表新增；undefined 代表沒有開啟
  const [groupEditing, setGroupEditing] = useState<RegionScopeGroup | null | undefined>(undefined);
  const [groupDefaultZone, setGroupDefaultZone] = useState<string | undefined>();
  const [zoneEditing, setZoneEditing] = useState<Zone | null | undefined>(undefined);
  const [activeTab, setActiveTab] = useState('zones');

  const zones = useMemo(
    () => [...(data?.zones ?? [])].sort((a, b) => a.sortOrder - b.sortOrder),
    [data],
  );
  const groups = useMemo(() => {
    const order = new Map(zones.map((z, i) => [z.id, i]));
    return [...(data?.groups ?? [])].sort(
      (a, b) => (order.get(a.zoneId) ?? 99) - (order.get(b.zoneId) ?? 99),
    );
  }, [data, zones]);
  const unassigned = useMemo(
    () => unassignedDistricts(data?.groups ?? [], data?.customerCounts ?? {}),
    [data],
  );
  const unassignedCustomers = unassigned.reduce((n, x) => n + x.customers, 0);

  if (!data) {
    return <div data-testid="region-scope-page">{isLoading ? '載入中...' : null}</div>;
  }

  const personName = (id: string) => data.people.find((p) => p.id === id)?.name ?? id;
  const zoneName = (id: string) => data.zones.find((z) => z.id === id)?.name ?? '';

  const handleDeleteGroup = (g: RegionScopeGroup) => {
    Modal.confirm({
      title: `刪除群組「${g.name}」？`,
      content:
        '員工會保留原群組並標示「群組已刪除」；涵蓋的行政區會列入「尚未分配」，客戶改顯示「未分配群組」。歷史任務仍保留原群組名稱。',
      okText: '刪除',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        await deleteGroup.mutateAsync(g);
        message.success('群組已刪除');
      },
    });
  };

  const handleDeleteZone = (z: Zone) => {
    Modal.confirm({
      title: `刪除大區「${z.name}」？`,
      okText: '刪除',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        await deleteZone.mutateAsync(z);
        message.success('大區已刪除');
      },
    });
  };

  const handleSaveGroup = async (g: RegionScopeGroup) => {
    const { overridden } = saveGroupInto(data.groups, g);
    await saveGroup.mutateAsync(g);
    setGroupEditing(undefined);
    message.success(
      overridden.length > 0
        ? `已儲存，並從其他大區移入 ${overridden.length} 個行政區`
        : '已儲存群組',
    );
  };

  const zoneColumns: ColumnsType<Zone> = [
    { title: '大區', dataIndex: 'name', key: 'name', width: 110 },
    {
      title: '涵蓋縣市',
      key: 'cities',
      width: 220,
      render: (_, z) => {
        const cities = new Set(
          data.groups
            .filter((g) => g.zoneId === z.id)
            .flatMap((g) => coveredCities(g.areas).map((c) => c.city)),
        );
        return cities.size > 0 ? (
          <Text>{[...cities].join('、')}</Text>
        ) : (
          <Text type="secondary">尚無群組</Text>
        );
      },
    },
    {
      title: '副理',
      key: 'managers',
      width: 200,
      render: (_, z) =>
        z.managerIds.length > 0 ? (
          <Text>{z.managerIds.map(personName).join('、')}</Text>
        ) : (
          <Tag color="error" style={{ margin: 0 }}>
            尚無副理
          </Tag>
        ),
    },
    {
      title: (
        <Tooltip title="同一大區的主任權限相同，皆可編輯整個大區的班表；名單來自各群組的主任設定">
          <span>負責主任</span>
        </Tooltip>
      ),
      key: 'leaders',
      width: 260,
      render: (_, z) => {
        const ids = [
          ...new Set(data.groups.filter((g) => g.zoneId === z.id).flatMap((g) => g.leaderIds)),
        ];
        return ids.length > 0 ? (
          <Text>{ids.map(personName).join('、')}</Text>
        ) : (
          <Tag color="error">尚無主任</Tag>
        );
      },
    },
    {
      title: '互看',
      key: 'peers',
      width: 150,
      render: (_, z) =>
        z.peerZoneIds.length > 0 ? (
          <Text>{z.peerZoneIds.map(zoneName).join('、')}</Text>
        ) : (
          <Text type="secondary">各自管理</Text>
        ),
    },
    {
      title: '操作',
      key: 'actions',
      width: 90,
      render: (_, z) => {
        const hasGroups = data.groups.some((g) => g.zoneId === z.id);
        return (
          <Space size={0}>
            <Tooltip title="編輯大區">
              <Button
                type="link"
                aria-label="編輯大區"
                icon={<EditOutlined />}
                onClick={() => setZoneEditing(z)}
              />
            </Tooltip>
            <Tooltip title={hasGroups ? '大區內還有群組，不能刪除' : '刪除大區'}>
              <Button
                type="text"
                danger
                aria-label="刪除大區"
                icon={<DeleteOutlined />}
                disabled={hasGroups}
                onClick={() => handleDeleteZone(z)}
              />
            </Tooltip>
          </Space>
        );
      },
    },
  ];

  // 同大區的第一列才顯示大區名稱，並合併儲存格
  const firstOfZone = new Map<string, string>();
  for (const g of groups) if (!firstOfZone.has(g.zoneId)) firstOfZone.set(g.zoneId, g.id);

  const groupColumns: ColumnsType<RegionScopeGroup> = [
    {
      title: '大區',
      key: 'zone',
      width: 110,
      onCell: (g) => ({
        rowSpan:
          firstOfZone.get(g.zoneId) === g.id
            ? groups.filter((x) => x.zoneId === g.zoneId).length
            : 0,
      }),
      render: (_, g) => zoneName(g.zoneId),
    },
    {
      title: '群組',
      key: 'name',
      width: 130,
      render: (_, g) => (
        <span>
          <Dot color={g.color} />
          {g.name}
        </span>
      ),
    },
    {
      title: '班別',
      dataIndex: 'shift',
      key: 'shift',
      width: 90,
      render: (s: string) => <Tag>{s}</Tag>,
    },
    {
      title: '主任',
      key: 'leaders',
      width: 300,
      render: (_, g) =>
        g.leaderIds.length > 0 ? (
          <Text style={{ whiteSpace: 'nowrap' }}>{g.leaderIds.map(personName).join('、')}</Text>
        ) : (
          <Tag color="error" style={{ margin: 0 }}>
            尚無主任
          </Tag>
        ),
    },
    {
      title: '涵蓋範圍',
      key: 'areas',
      render: (_, g) => {
        const cities = coveredCities(g.areas);
        const MAX_CITIES = 2;
        const shown = cities.slice(0, MAX_CITIES);
        const hidden = cities.slice(MAX_CITIES);
        return cities.length === 0 ? (
          <Text type="secondary">尚未設定行政區</Text>
        ) : (
          <Space size={[8, 8]} wrap>
            {shown.map((c) => (
              <Tag key={c.city} bordered={false} style={AREA_PILL}>
                {c.city} {coverageLabel(c.count, c.total)}
              </Tag>
            ))}
            {hidden.length > 0 && (
              <Tooltip
                title={hidden.map((c) => `${c.city} ${coverageLabel(c.count, c.total)}`).join('、')}
              >
                <Tag bordered={false} style={AREA_PILL}>
                  ＋{hidden.length} 縣市
                </Tag>
              </Tooltip>
            )}
          </Space>
        );
      },
    },
    {
      title: '操作',
      key: 'actions',
      width: 90,
      render: (_, g) => (
        <Space size={0}>
          <Tooltip title="編輯群組">
            <Button
              type="link"
              aria-label="編輯群組"
              icon={<EditOutlined />}
              onClick={() => setGroupEditing(g)}
            />
          </Tooltip>
          <Tooltip title="刪除群組">
            <Button
              type="text"
              danger
              aria-label="刪除群組"
              icon={<DeleteOutlined />}
              onClick={() => handleDeleteGroup(g)}
            />
          </Tooltip>
        </Space>
      ),
    },
  ];

  return (
    <ConfigProvider theme={PAGE_THEME}>
      <div
        data-testid="region-scope-page"
        style={{ maxWidth: 1200, margin: '0 auto', paddingBottom: 24 }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            marginBottom: 20,
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <div>
            <Title level={4} style={{ margin: 0 }}>
              轄區範圍
            </Title>
            <div>
              <Text type="secondary" style={{ fontSize: 14 }}>
                管理大區、群組與各群組涵蓋的縣市、行政區
              </Text>
            </div>
          </div>
          <Space>
            <Button
              icon={<PlusOutlined />}
              onClick={() => setZoneEditing(null)}
              data-testid="add-zone-btn"
            >
              新增大區
            </Button>
            <Button
              type="primary"
              icon={<PlusOutlined />}
              onClick={() => {
                setGroupDefaultZone(undefined);
                setGroupEditing(null);
              }}
              data-testid="add-group-btn"
            >
              新增群組
            </Button>
          </Space>
        </div>

        <Tabs
          activeKey={activeTab}
          onChange={setActiveTab}
          items={[
            {
              key: 'zones',
              label: '大區',
              forceRender: true,
              children: (
                <>
                  <Text type="secondary" style={{ display: 'block', marginBottom: 12 }}>
                    副理請點右側「編輯」設定；每個大區至少要有一位主任
                  </Text>
                  <Table
                    rowKey="id"
                    size="middle"
                    columns={centerColumns(zoneColumns)}
                    dataSource={zones}
                    pagination={false}
                    scroll={{ x: 'max-content' }}
                  />
                </>
              ),
            },
            {
              key: 'groups',
              label: '群組',
              forceRender: true,
              children: (
                <>
                  <Text type="secondary" style={{ display: 'block', marginBottom: 12 }}>
                    同大區的主任可互相編輯班表
                  </Text>
                  <Table
                    rowKey="id"
                    size="middle"
                    columns={centerColumns(groupColumns)}
                    dataSource={groups}
                    pagination={false}
                    bordered
                    scroll={{ x: 'max-content' }}
                  />
                </>
              ),
            },
            {
              key: 'unassigned',
              label: (
                <Space>
                  有客戶但尚未分配的行政區
                  <Tag color={unassignedCustomers > 0 ? 'warning' : 'success'}>
                    {unassignedCustomers} 位客戶
                  </Tag>
                </Space>
              ),
              forceRender: true,
              children: (
                <>
                  <Text type="secondary" style={{ display: 'block', marginBottom: 12 }}>
                    只列出有客戶的行政區；這些客戶不屬於任何群組，主任看不到
                  </Text>
                  {unassigned.length === 0 ? (
                    <Empty
                      image={Empty.PRESENTED_IMAGE_SIMPLE}
                      description="所有有客戶的行政區都已分配"
                    />
                  ) : (
                    <Collapse
                      ghost
                      defaultActiveKey={unassigned.map((u) => u.city)}
                      items={unassigned.map((u) => ({
                        key: u.city,
                        label: `${u.city}（${u.items.length} 區・${u.customers} 位客戶）`,
                        children: (
                          <Space size={[0, 8]} wrap>
                            {u.items.map((x) => (
                              <Tag key={x.district}>
                                {x.district} · {x.customers} 位
                              </Tag>
                            ))}
                          </Space>
                        ),
                      }))}
                    />
                  )}
                </>
              ),
            },
          ]}
        />

        {groupEditing !== undefined && (
          <GroupModal
            key={groupEditing?.id ?? 'new-group'}
            group={groupEditing}
            data={data}
            defaultZoneId={groupDefaultZone}
            onCancel={() => setGroupEditing(undefined)}
            onSave={handleSaveGroup}
          />
        )}
        {zoneEditing !== undefined && (
          <ZoneModal
            key={zoneEditing?.id ?? 'new-zone'}
            zone={zoneEditing}
            data={data}
            onCancel={() => setZoneEditing(undefined)}
            onSave={async (z) => {
              await saveZone.mutateAsync(z);
              setZoneEditing(undefined);
              message.success('已儲存大區');
            }}
          />
        )}
      </div>
    </ConfigProvider>
  );
}

export default RegionScopePage;
