/**
 * 測試對象：MapView 元件
 * 驗證僅具有效經緯度之客戶會顯示標記、標記色彩指派（自訂色彩／預設藍色）、
 * 點擊標記彈出視窗內容，以及地圖中心點/縮放層級傳遞是否正確。
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import MapView from './index';
import type { Customer } from '@/types/customer';

// Google Maps 需要真實瀏覽器環境與網路載入腳本，jsdom 無法執行。
// 以輕量替身取代 @vis.gl/react-google-maps，只暴露斷言需要的屬性。
vi.mock('@vis.gl/react-google-maps', () => ({
  APIProvider: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="mock-api-provider">{children}</div>
  ),
  Map: ({
    children,
    defaultCenter,
    defaultZoom,
  }: {
    children: React.ReactNode;
    defaultCenter: { lat: number; lng: number };
    defaultZoom: number;
  }) => (
    <div
      data-testid="mock-map-container"
      data-center={JSON.stringify([defaultCenter.lat, defaultCenter.lng])}
      data-zoom={defaultZoom}
    >
      {children}
    </div>
  ),
  AdvancedMarker: ({ children, onClick }: { children: React.ReactNode; onClick?: () => void }) => (
    <button type="button" onClick={() => onClick?.()}>
      {children}
    </button>
  ),
  InfoWindow: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  useMap: () => null,
}));

const baseCustomer: Customer = {
  id: 'cust-1',
  groupId: 'group-1',
  groupName: '集團A',
  branchId: 'branch-1',
  branchName: '分店A1',
  address: '台北市信義區',
  latitude: 25.033,
  longitude: 121.5654,
  contactName: '王先生',
  contactPhone: '0912345678',
  requiredLicenses: [],
};

describe('MapView', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_GOOGLE_MAPS_API_KEY', 'test-key');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('shows a warning instead of the map when the API key is missing', () => {
    vi.stubEnv('VITE_GOOGLE_MAPS_API_KEY', '');
    render(<MapView customers={[baseCustomer]} />);

    expect(screen.getByTestId('map-missing-key')).toBeInTheDocument();
    expect(screen.queryByTestId('mock-map-container')).not.toBeInTheDocument();
  });

  it('renders markers only for customers with valid coordinates', () => {
    const customers: Customer[] = [
      baseCustomer,
      { ...baseCustomer, id: 'cust-2', latitude: undefined, longitude: undefined },
    ];

    render(<MapView customers={customers} />);

    expect(screen.getByTestId('map-marker-cust-1')).toBeInTheDocument();
    expect(screen.queryByTestId('map-marker-cust-2')).not.toBeInTheDocument();
  });

  it('uses provided marker colors and falls back to Ecolab blue', () => {
    const customerA: Customer = { ...baseCustomer, id: 'cust-a', groupId: 'group-a' };
    const customerB: Customer = {
      ...baseCustomer,
      id: 'cust-b',
      groupId: 'group-b',
      latitude: 25.05,
      longitude: 121.55,
    };

    render(
      <MapView
        customers={[customerA, customerB]}
        markerColorByCustomerId={{ 'cust-a': '#fa8c16' }}
      />,
    );

    const markerA = screen.getByTestId('map-marker-cust-a');
    const markerB = screen.getByTestId('map-marker-cust-b');

    expect(markerA.getAttribute('data-color')).toBe('#fa8c16');
    expect(markerB.getAttribute('data-color')).toBe('#0067a0');
  });

  it('shows a popup with group name, branch name and address on marker click', async () => {
    const user = userEvent.setup();
    render(<MapView customers={[baseCustomer]} />);

    // 資訊視窗只在點擊標記後才出現
    expect(screen.queryByTestId('map-popup-cust-1')).not.toBeInTheDocument();
    const marker = screen.getByTestId('map-marker-cust-1');
    await user.click(marker);

    const popup = screen.getByTestId('map-popup-cust-1');
    expect(popup).toHaveTextContent('集團A');
    expect(popup).toHaveTextContent('分店A1');
    expect(popup).toHaveTextContent('台北市信義區');
  });

  it('calls onMarkerClick with the clicked customer', async () => {
    const user = userEvent.setup();
    const onMarkerClick = vi.fn();
    render(<MapView customers={[baseCustomer]} onMarkerClick={onMarkerClick} />);

    await user.click(screen.getByTestId('map-marker-cust-1'));

    expect(onMarkerClick).toHaveBeenCalledWith(baseCustomer);
  });

  it('uses provided center and default zoom when passed to the map', () => {
    render(<MapView customers={[baseCustomer]} center={{ lat: 24, lng: 121 }} zoom={12} />);

    const container = screen.getByTestId('mock-map-container');
    expect(container.getAttribute('data-center')).toBe(JSON.stringify([24, 121]));
    expect(container.getAttribute('data-zoom')).toBe('12');
  });
});
