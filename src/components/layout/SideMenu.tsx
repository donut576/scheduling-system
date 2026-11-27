/**
 * SideMenu - 側邊導覽選單元件
 *
 * 根據權限系統產生的選單樹（menuTree）渲染巢狀選單項目，
 * 並依目前路徑（location.pathname）標示選中狀態，點選項目時導航至對應路由。
 */
import React from 'react';
import { Badge, Menu, Space } from 'antd';
import { useNavigate, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { usePermissionStore } from '@/stores/usePermissionStore';
import { useUserStore } from '@/stores/useUserStore';
import { useApprovalList } from '@/queries/useApprovalQueries';
import type { MenuItem } from '@/types/common';
import type { MenuProps } from 'antd';

type AntMenuItem = Required<MenuProps>['items'][number];

// 選單項目 key 對應到 i18n 翻譯字串的鍵值，用於顯示多語系選單文字
const MENU_TRANSLATION_KEYS: Record<string, string> = {
  '/dashboard': 'menu.dashboard',
  '/task': 'menu.task',
  '/schedule': 'menu.schedule',
  '/customer': 'menu.customer',
  '/employee': 'menu.employee',
  '/notification': 'menu.notification',
  '/approval': 'menu.approval',
  '/pending-customer': 'menu.pendingCustomer',
  '/region-scope': 'menu.regionScope',
  '/map': 'menu.map',
};

// 將權限系統產生的 MenuItem 結構（遞迴）轉換為 Ant Design Menu 所需的 items 格式
function mapMenuItems(items: (MenuItem & { labelNode?: React.ReactNode })[]): AntMenuItem[] {
  return items.map((item) => ({
    key: item.key,
    icon: item.icon,
    label: item.labelNode ?? item.label,
    children: item.children ? mapMenuItems(item.children) : undefined,
  }));
}

interface SideMenuProps {
  /** 點選選單項目導航後的回呼（例如關閉 Drawer） */
  onNavigate?: () => void;
}

/** 側邊選單主元件：依權限產生的選單樹渲染巢狀導覽選單 */
const SideMenu: React.FC<SideMenuProps> = ({ onNavigate }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const { t } = useTranslation();
  const { menuTree, hasPermission } = usePermissionStore();
  const canApprove = hasPermission('approval:approve');
  const user = useUserStore((state) => state.user);
  const isStaff = user?.role === 'STAFF';
  const isLeader = user?.role === 'LEADER';
  const isApplicantRole = !canApprove || isLeader || isStaff;

  // 只有能看核准的角色才查（一般員工沒有權限，查了會跳「無此操作權限」）；數量也只有核准人會用到
  const { data: pendingStatsData } = useApprovalList(
    { status: 'PENDING', pageSize: 1 },
    { enabled: !isApplicantRole && hasPermission('approval:view') },
  );
  const pendingCount = !isApplicantRole ? (pendingStatsData?.total ?? 0) : 0;

  // 先將選單樹的 label 依 i18n 翻譯（找不到對應 key 時 fallback 為原始 label）
  const translatedMenuTree = menuTree.map((item) => {
    let labelKey = MENU_TRANSLATION_KEYS[item.key] ?? item.key;
    if (isStaff) {
      if (item.key === '/customer') labelKey = 'menu.customerStaff';
      if (item.key === '/employee') labelKey = 'menu.employeeStaff';
      if (item.key === '/notification') labelKey = 'menu.notificationStaff';
    }
    const label = t(labelKey, item.label);

    let labelNode: React.ReactNode = label;
    if (!isApplicantRole && item.key === '/approval' && pendingCount > 0) {
      labelNode = (
        <Space size={6} align="center" style={{ width: '100%', justifyContent: 'space-between' }}>
          <span>{label}</span>
          <Badge count={pendingCount} size="small" style={{ backgroundColor: '#ff4d4f' }} />
        </Space>
      );
    }

    return {
      ...item,
      label,
      labelNode,
    };
  });
  const items = mapMenuItems(translatedMenuTree);

  // 點選選單項目時導航至對應路由，並通知外部（例如關閉 Drawer）
  const handleClick: MenuProps['onClick'] = ({ key }) => {
    navigate(key);
    onNavigate?.();
  };

  return (
    <Menu
      mode="inline"
      selectedKeys={[location.pathname]}
      items={items}
      onClick={handleClick}
      style={{ borderRight: 0 }}
    />
  );
};

export default SideMenu;
