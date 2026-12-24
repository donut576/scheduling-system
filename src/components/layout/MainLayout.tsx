import React, { useEffect } from 'react';
import { Drawer, Layout } from 'antd';
import { Outlet, useLocation } from 'react-router-dom';
import { useAppStore } from '@/stores/useAppStore';
import { useDictStore } from '@/stores/useDictStore';
import { useRegionAreas } from '@/queries/useRegionQueries';
import SideMenu from './SideMenu';
import AppHeader from './AppHeader';
import MapFloatingButton from './MapFloatingButton';
import ForceChangePasswordModal from '@/components/business/ForceChangePasswordModal';

const { Content } = Layout;

/**
 * MainLayout - 主版面配置
 *
 * 固定左側可收合 Sidebar 作為唯一導覽方式，點選選單項目直接切換頁面（無多分頁標籤列）。
 * 響應式：< 768px 時 Sidebar 摺疊為 Drawer（使用共用 useIsMobile hook 判斷斷點）
 *
 * Validates: Requirements 16.2（此處為 Sidebar/Drawer 切換部分）
 */
const MainLayout: React.FC = () => {
  const { sidebarCollapsed, setSidebarCollapsed } = useAppStore();
  const loadDict = useDictStore((state) => state.loadDict);
  // 儀表板的卡片自己有白底，外框不再加白底，讓問候語直接放在灰色背景上
  const isDashboard = useLocation().pathname === '/dashboard';

  // 進入系統（已登入）時，從後端載入班別等下拉選單選項
  useEffect(() => {
    void loadDict();
  }, [loadDict]);

  // 進入系統時先載入轄區群組（含資料庫設定的群組顏色），群組標籤、班表、地圖的顏色都以它為準
  useRegionAreas();

  // 元件掛載時預設收合側邊選單，避免進入頁面時 Drawer 自動展開
  useEffect(() => {
    setSidebarCollapsed(true);
  }, [setSidebarCollapsed]);

  // 關閉側邊選單 Drawer（點選選單項目或點擊遮罩時觸發）
  const handleDrawerClose = () => {
    setSidebarCollapsed(true);
  };

  return (
    <Layout style={{ minHeight: '100vh' }}>
      {/* 側邊選單以 Drawer 形式呈現，透過 sidebarCollapsed 狀態控制開關 */}
      <Drawer
        placement="left"
        open={!sidebarCollapsed}
        onClose={handleDrawerClose}
        styles={{ body: { padding: 0 } }}
        width={260}
      >
        <div
          style={{
            height: 56,
            display: 'flex',
            alignItems: 'center',
            padding: '0 20px',
            fontWeight: 700,
            fontSize: 18,
            color: '#005EB8',
            borderBottom: '1px solid #f0f0f0',
          }}
        >
          <img
            src={`${import.meta.env.BASE_URL}company-logo.png`}
            alt="Ecolab"
            style={{ height: 32, width: 'auto', display: 'block' }}
          />
        </div>
        <SideMenu onNavigate={handleDrawerClose} />
      </Drawer>

      <Layout>
        <AppHeader />
        {/* Content 區域渲染實際匹配的子路由頁面內容，Header/Sidebar 保持不變 */}
        <Content
          style={{
            margin: 16,
            padding: isDashboard ? '8px 8px 24px' : 24,
            background: isDashboard ? 'transparent' : '#fff',
            borderRadius: 8,
            minHeight: 280,
          }}
        >
          <Outlet />
        </Content>
      </Layout>

      {/* 全域地圖浮動按鈕（右下角） */}
      <MapFloatingButton />
      {/* 使用預設密碼時的強制改密碼視窗（改完才能使用系統） */}
      <ForceChangePasswordModal />
    </Layout>
  );
};

export default MainLayout;
