/**
 * 測試對象：EmployeeSelect 接真後端時的「轄區」篩選
 * 驗證選項來自 /regions/areas（不是寫死的清單），並以轄區 id 篩選；任務選了轄區時篩選會自動帶入。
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
  it('選項依大區分組顯示資料庫的轄區；選取後依轄區 id 篩選', async () => {
    const user = userEvent.setup();
    render(<EmployeeSelect value={[]} onChange={vi.fn()} />);

    await user.click(screen.getByRole('combobox', { name: '篩選轄區' }));
    expect(await screen.findByText('桃竹區')).toBeInTheDocument();
    expect(screen.queryByText('沒有群組的大區')).not.toBeInTheDocument();
    expect(screen.queryByTitle('北早')).not.toBeInTheDocument(); // 寫死清單裡的名稱不該出現

    await user.click(screen.getByTitle('新竹假日晚'));
    expect(screen.queryByTestId('employee-tag-甲')).not.toBeInTheDocument();
    expect(screen.getByTestId('employee-tag-乙')).toBeInTheDocument();
    expect(screen.getByTestId('employee-tag-丙')).toBeInTheDocument(); // 同時屬於多個轄區
  });

  const tags = () =>
    screen
      .getAllByTestId(/^employee-tag-/)
      .map((el) => el.dataset.testid!.slice('employee-tag-'.length));

  it('任務轄區改變時篩選自動帶入；可自己改；任務轄區清空時列出全部；不會自動勾人', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { rerender } = render(<EmployeeSelect value={[]} onChange={onChange} />);
    expect(tags()).toEqual(['甲', '乙', '丙']);

    rerender(<EmployeeSelect value={[]} onChange={onChange} taskRegion="4" />);
    expect(tags()).toEqual(['甲', '丙']);

    await user.click(screen.getByRole('combobox', { name: '篩選轄區' }));
    await user.click(await screen.findByTitle('新竹假日晚'));
    expect(tags()).toEqual(['乙', '丙']);

    rerender(<EmployeeSelect value={[]} onChange={onChange} />);
    expect(tags()).toEqual(['甲', '乙', '丙']);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('已選的人不論篩選都在最前面且可取消；點選當下位置不變，切換篩選才重排', async () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <EmployeeSelect value={['乙']} onChange={onChange} taskRegion="4" />,
    );
    expect(tags()).toEqual(['乙', '甲', '丙']); // 乙不屬於桃一早，但已選

    rerender(<EmployeeSelect value={['乙', '丙']} onChange={onChange} taskRegion="4" />);
    expect(tags()).toEqual(['乙', '甲', '丙']);
    rerender(<EmployeeSelect value={['乙', '丙']} onChange={onChange} taskRegion="99" />);
    expect(tags()).toEqual(['乙', '丙']);

    await userEvent.click(screen.getByTestId('employee-tag-乙'));
    expect(onChange).toHaveBeenCalledWith(['丙']);
  });
});
