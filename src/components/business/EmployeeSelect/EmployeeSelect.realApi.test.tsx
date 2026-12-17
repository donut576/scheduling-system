/**
 * 測試對象：EmployeeSelect 接真後端時的「轄區」篩選
 * 驗證選項來自 /regions/areas（不是寫死的清單），並以轄區 id 交給後端篩選。
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import EmployeeSelect from './index';
import { useEmployeeList } from '@/queries/useEmployeeQueries';

vi.mock('@/utils/dataSource', () => ({ isRealApi: true, LEGACY_DEFAULT_AREA: undefined }));
vi.mock('@/queries/useRegionQueries', () => ({
  useRegionAreas: () => ({
    isLoading: false,
    data: {
      zones: [
        { id: 'z1', name: '桃竹區' },
        { id: 'z2', name: '沒有群組的大區' },
      ],
      regions: [
        { id: '4', name: '桃一早', color: '#69c0a5', zoneId: 'z1' },
        { id: '99', name: '新竹假日晚', color: '#4fa88c', zoneId: 'z1' }, // 使用者自己新增的群組
      ],
      cities: [],
    },
  }),
}));

const emp = (id: string, groupId: string, groupIds?: string[]) => ({
  id,
  name: id,
  employeeNo: id,
  position: 'STAFF',
  groupId,
  groupIds,
  area: '',
  shift: '',
  licenses: [],
  designatedLeaves: [],
});
vi.mock('@/queries/useEmployeeQueries', () => ({ useEmployeeList: vi.fn() }));

beforeEach(() => {
  vi.mocked(useEmployeeList).mockReturnValue({
    data: { list: [emp('甲', '4'), emp('乙', '99'), emp('丙', '4', ['4', '99'])] },
    isLoading: false,
  } as never);
});

describe('EmployeeSelect 接真後端', () => {
  it('選項依大區分組顯示資料庫的轄區；選取後以 groupId 查詢並篩選', async () => {
    const user = userEvent.setup();
    render(<EmployeeSelect value={[]} onChange={vi.fn()} />);

    await user.click(screen.getByRole('combobox', { name: '篩選轄區' }));
    expect(await screen.findByText('桃竹區')).toBeInTheDocument();
    expect(screen.queryByText('沒有群組的大區')).not.toBeInTheDocument();
    expect(screen.queryByTitle('北早')).not.toBeInTheDocument(); // 寫死清單裡的名稱不該出現

    await user.click(screen.getByTitle('新竹假日晚'));
    expect(vi.mocked(useEmployeeList)).toHaveBeenLastCalledWith(
      expect.objectContaining({ groupId: '99' }),
    );
    expect(screen.queryByTestId('employee-tag-甲')).not.toBeInTheDocument();
    expect(screen.getByTestId('employee-tag-乙')).toBeInTheDocument();
    expect(screen.getByTestId('employee-tag-丙')).toBeInTheDocument(); // 同時屬於多個轄區
  });
});
