// 轄區範圍管理頁 (RegionScopePage) 單元測試
// 測試對象：src/pages/region-scope/index.tsx，涵蓋大區／群組列表、尚未分配行政區、開啟新增視窗
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi } from 'vitest';
import RegionScopePage from './index';
import { createMockRegionScope } from './mockData';

Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })),
});

const mutation = () => ({ mutate: vi.fn(), mutateAsync: vi.fn().mockResolvedValue(undefined) });

vi.mock('@/queries/useRegionScopeQueries', () => ({
  useRegionScope: () => ({ data: createMockRegionScope(), isLoading: false }),
  useSaveGroup: () => mutation(),
  useDeleteGroup: () => mutation(),
  useSaveZone: () => mutation(),
  useDeleteZone: () => mutation(),
  useSetZoneManagers: () => mutation(),
}));

describe('RegionScopePage', () => {
  it('顯示大區與群組，群組列出涵蓋的每個縣市', () => {
    render(<RegionScopePage />);
    expect(screen.getByText('轄區範圍')).toBeInTheDocument();
    expect(screen.getByText('桃竹晚')).toBeInTheDocument();
    expect(screen.getByText('嘉義')).toBeInTheDocument();
    // 桃竹晚跨 4 個縣市：只顯示前 2 個，其餘收合成「＋2 縣市」
    expect(screen.getAllByText('＋2 縣市').length).toBeGreaterThan(0);
  });

  it('只顯示有客戶卻沒被規劃到轄區的行政區', () => {
    render(<RegionScopePage />);
    expect(screen.getByText('有客戶但尚未分配的行政區')).toBeInTheDocument();
    expect(screen.getByText('宜蘭縣（2 區・5 位客戶）')).toBeInTheDocument();
    // 已被群組涵蓋的縣市、沒有客戶的縣市都不會出現在這個區塊
    expect(screen.queryByText(/^台中市（/)).not.toBeInTheDocument();
    expect(screen.queryByText(/^澎湖縣（/)).not.toBeInTheDocument();
  });

  it('點「新增群組」會開啟編輯視窗', async () => {
    render(<RegionScopePage />);
    await userEvent.click(screen.getByTestId('add-group-btn'));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('新增群組')).toBeInTheDocument();
    expect(within(dialog).getByTestId('group-name-input')).toBeInTheDocument();
  });
});
