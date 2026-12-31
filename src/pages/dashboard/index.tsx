import type { FC } from 'react';
import { Row, Col, Typography } from 'antd';
import { useUserStore } from '@/stores/useUserStore';
import PersonalTaskCard from './components/PersonalTaskCard';
import TaskChangeCard from './components/TaskChangeCard';
import SystemNotificationCard from './components/SystemNotificationCard';
import SendLogCard from './components/SendLogCard';

const { Text, Title } = Typography;

/**
 * Dashboard 首頁（依角色顯示三種版面）
 *
 * - 員工：個人任務（日／週／月）＋ 近期任務異動
 * - 主任：今日班表（自己轄區）＋ 系統通知（審核結果、證照到期）＋ 近期通知發送紀錄
 * - 副理／管理員：今日班表（全部轄區）＋ 近期通知發送紀錄
 *
 * 三種版面共用同一套排法：卡片置中、間距相同，問候語的寬度 = 卡片加總，左緣就會跟最左邊的卡片對齊。
 */
const DashboardPage: FC = () => {
  const user = useUserStore((state) => state.user);
  const role = user?.role || 'ADMIN';

  // 每張卡片在電腦版佔幾格（一列共 24 格）
  const cards =
    role === 'STAFF'
      ? [
          { key: 'personal', span: 11, node: <PersonalTaskCard variant="personal" /> },
          { key: 'changes', span: 11, node: <TaskChangeCard /> },
        ]
      : role === 'LEADER'
        ? [
            { key: 'today', span: 8, node: <PersonalTaskCard variant="today" /> },
            { key: 'system', span: 8, node: <SystemNotificationCard /> },
            { key: 'sendLog', span: 8, node: <SendLogCard /> },
          ]
        : [
            { key: 'today', span: 11, node: <PersonalTaskCard variant="today" /> },
            { key: 'sendLog', span: 11, node: <SendLogCard /> },
          ];
  const totalSpan = cards.reduce((sum, c) => sum + c.span, 0);

  return (
    <div className="dashboard-page" data-testid="dashboard-page">
      <Row gutter={[18, 16]} align="top" justify="center">
        {/* 問候語：寬度 = 卡片加總，左緣就會跟最左邊的卡片對齊 */}
        <Col xs={24} lg={totalSpan}>
          <Title level={3} style={{ margin: 0, fontWeight: 700, color: '#1f1f1f' }}>
            Hi, {user?.name || '使用者'}！
          </Title>
          <Text type="secondary" style={{ fontSize: 13 }}>
            歡迎使用藝康排班系統
          </Text>
        </Col>
        {cards.map((c) => (
          <Col key={c.key} xs={24} lg={c.span}>
            {c.node}
          </Col>
        ))}
      </Row>
    </div>
  );
};

export default DashboardPage;
