/**
 * 測試對象：MapView 的每月載入次數檢查
 * 後端回 allowed:true 才建立地圖；allowed:false 顯示說明、不載入地圖；查詢失敗時不擋地圖。
 */
import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import MapView from './index';

vi.mock('@/utils/dataSource', () => ({ isRealApi: true, LEGACY_DEFAULT_AREA: undefined }));

const reserveLoad = vi.fn();
vi.mock('@/api/map', () => ({ mapApi: { reserveLoad: (...a: unknown[]) => reserveLoad(...a) } }));

vi.mock('@vis.gl/react-google-maps', () => ({
  APIProvider: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="mock-api-provider">{children}</div>
  ),
  Map: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="mock-map-container">{children}</div>
  ),
  AdvancedMarker: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  InfoWindow: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  useMap: () => null,
}));

describe('MapView 每月載入次數檢查', () => {
  beforeEach(() => {
    vi.useRealTimers();
    reserveLoad.mockReset();
    vi.stubEnv('VITE_GOOGLE_MAPS_API_KEY', 'test-key');
    // 模組內 2 秒去重：每個測試前讓時間往後跳，避免沿用上一個測試的結果
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + Math.floor(Math.random() * 1e9) + 5000);
  });

  it('還有額度：登記一次後顯示地圖', async () => {
    reserveLoad.mockResolvedValue({
      data: { code: 0, data: { allowed: true, used: 1, limit: 9000 } },
    });
    render(<MapView customers={[]} />);
    expect(await screen.findByTestId('mock-map-container')).toBeInTheDocument();
    expect(reserveLoad).toHaveBeenCalledTimes(1);
  });

  it('額度用完：顯示說明、不載入地圖', async () => {
    reserveLoad.mockResolvedValue({
      data: { code: 0, data: { allowed: false, used: 9000, limit: 9000 } },
    });
    render(<MapView customers={[]} />);
    expect(await screen.findByTestId('map-quota-exceeded')).toBeInTheDocument();
    expect(screen.queryByTestId('mock-map-container')).not.toBeInTheDocument();
  });

  it('查不到用量：不擋地圖', async () => {
    reserveLoad.mockRejectedValue(new Error('network'));
    render(<MapView customers={[]} />);
    await waitFor(() => expect(screen.getByTestId('mock-map-container')).toBeInTheDocument());
  });
});
