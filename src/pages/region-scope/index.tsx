/**
 * RegionScopePage - 轄區範圍管理頁（僅管理員）
 *
 * 管理大區（副理、互看大區）、群組（班別、顏色、主任、涵蓋縣市與行政區），
 * 並列出尚未分配到任何群組的行政區。需具備 system:settings 權限才能進入。
 *
 * 資料來自後端 /region-scope（見 queries/useRegionScopeQueries.ts）。
 */
import { useMemo, useState } from 'react';
import {
  Button,
  Card,
  Collapse,
  ConfigProvider,
  Empty,
  Modal,
  Select,
  Space,
  Table,
  Tag,
  Tooltip,
  Typography,
  message,
} from 'antd';
import { DeleteOutlined, EditOutlined, LockOutlined, PlusOutlined } from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import {
  useDeleteGroup,
  useDeleteZone,
  useRegionScope,
  useSaveGroup,
  useSaveZone,
  useSetZoneManagers,
} from '@/queries/useRegionScopeQueries';
import type { RegionScopeGroup, Zone } from '@/types/regionScope';
import GroupModal from './GroupModal';
import ZoneModal from './ZoneModal';
import { coveredCities, coverageLabel, saveGroupInto, unassignedDistricts } from './utils';

const { Title, Text } = Typography;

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
  const setManagers = useSetZoneManagers();

  // null 代表新增；undefined 代表沒有開啟
  const [groupEditing, setGroupEditing] = useState<RegionScopeGroup | null | undefined>(undefined);
  const [groupDefaultZone, setGroupDefaultZone] = useState<string | undefined>();
  const [zoneEditing, setZoneEditing] = useState<Zone | null | undefined>(undefined);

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
      render: (_, z) => {
        const cities = new Set(
          data.groups
            .filter((g) => g.zoneId === z.id)
            .flatMap((g) => coveredCities(g.areas).map((c) => c.city)),
        );
        return (
          <Space size={[0, 4]} wrap>
            {[...cities].map((c) => (
              <Tag key={c}>{c}</Tag>
            ))}
            {cities.size > 1 && <Text type="secondary">共 {cities.size} 縣市</Text>}
            {cities.size === 0 && <Text type="secondary">尚無群組</Text>}
          </Space>
        );
      },
    },
    {
      title: '副理',
      key: 'managers',
      width: 220,
      render: (_, z) => (
        <Select
          mode="multiple"
          variant="borderless"
          style={{ width: '100%' }}
          value={z.managerIds}
          placeholder={<Tag color="error">尚無副理</Tag>}
          onChange={(managerIds) => setManagers.mutate({ zone: z, managerIds })}
          options={data.people
            .filter((p) => p.role === 'MANAGER')
            .map((p) => ({ value: p.id, label: p.name }))}
          optionFilterProp="label"
          data-testid={`zone-managers-${z.id}`}
        />
      ),
    },
    {
      title: '主任（來自群組）',
      key: 'leaders',
      render: (_, z) => {
        const ids = [
          ...new Set(data.groups.filter((g) => g.zoneId === z.id).flatMap((g) => g.leaderIds)),
        ];
        return ids.length > 0 ? (
          <Space size={[0, 4]} wrap>
            {ids.map((id) => (
              <Tag key={id}>{personName(id)}</Tag>
            ))}
          </Space>
        ) : (
          <Tag color="error">尚無主任</Tag>
        );
      },
    },
    {
      title: '跨大區支援',
      key: 'peers',
      render: (_, z) =>
        z.peerZoneIds.length > 0 ? (
          <Tag color="success">與{z.peerZoneIds.map(zoneName).join('、')}互看・可代排班</Tag>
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
                type="text"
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
      width: 170,
      render: (_, g) =>
        g.leaderIds.length > 0 ? (
          <Space size={[0, 4]} wrap>
            {g.leaderIds.map((id) => (
              <Tag key={id} color="blue">
                {personName(id)}
              </Tag>
            ))}
          </Space>
        ) : (
          <Tag color="error">尚無主任</Tag>
        ),
    },
    {
      title: '涵蓋縣市（行政區數）',
      key: 'areas',
      render: (_, g) => {
        const cities = coveredCities(g.areas);
        return cities.length === 0 ? (
          <Text type="secondary">尚未設定行政區</Text>
        ) : (
          <Space size={[0, 4]} wrap>
            {cities.map((c) => (
              <Tag key={c.city}>
                {c.city} <Text style={{ color: '#005EB8' }}>{coverageLabel(c.count, c.total)}</Text>
              </Tag>
            ))}
            {cities.length > 1 && <Text type="secondary">共 {cities.length} 縣市</Text>}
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
              type="text"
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
            <Space align="center" size={10}>
              <Title level={4} style={{ margin: 0 }}>
                轄區範圍
              </Title>
              <Tag color="blue" icon={<LockOutlined />}>
                僅管理員可編輯
              </Tag>
            </Space>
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

        <Card
          title="大區"
          extra={<Text type="secondary">副理可直接在表格內增減；每個大區至少要有一位主任</Text>}
          style={{ marginBottom: 16 }}
        >
          <Table
            rowKey="id"
            size="middle"
            columns={zoneColumns}
            dataSource={zones}
            pagination={false}
            scroll={{ x: 'max-content' }}
          />
        </Card>

        <Card
          title="群組"
          extra={<Text type="secondary">同大區的主任可互相編輯班表</Text>}
          style={{ marginBottom: 16 }}
        >
          <Table
            rowKey="id"
            size="middle"
            columns={groupColumns}
            dataSource={groups}
            pagination={false}
            bordered
            scroll={{ x: 'max-content' }}
          />
        </Card>

        <Card
          title={
            <Space>
              有客戶但尚未分配的行政區
              <Tag color={unassignedCustomers > 0 ? 'warning' : 'success'}>
                {unassignedCustomers} 位客戶
              </Tag>
            </Space>
          }
          extra={
            <Text type="secondary">只列出有客戶的行政區；這些客戶不屬於任何群組，主任看不到</Text>
          }
        >
          {unassigned.length === 0 ? (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="所有有客戶的行政區都已分配" />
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
        </Card>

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
