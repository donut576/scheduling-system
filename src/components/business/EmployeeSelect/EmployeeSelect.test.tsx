/**
 * 測試對象：EmployeeSelect 元件
 * 驗證依「組別」與「證照」篩選控制項與員工按鈕渲染、休假員工標示、
 * 證照符合／不符合圖示顯示，以及選取/取消選取回呼行為。
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import EmployeeSelect from './index';
import type { Employee } from '@/types/employee';

const mockEmployees: Employee[] = [
  {
    id: 'emp-1',
    name: '王大明',
    phone: '0912345678',
    employeeNo: 'E001',
    position: 'STAFF',
    groupId: 'group-a',
    groupName: 'A組',
    area: '台北',
    shift: '早班',
    groupColor: '#1890ff',
    designatedLeaves: ['2024-12-25'],
    licenses: ['PROFESSIONAL', 'PEST_CONTROL'],
    isActive: true,
  },
  {
    id: 'emp-2',
    name: '李小華',
    phone: '0923456789',
    employeeNo: 'E002',
    position: 'STAFF',
    groupId: 'group-b',
    groupName: 'B組',
    area: '台中',
    shift: '午班',
    groupColor: '#52c41a',
    designatedLeaves: [],
    licenses: ['SAFETY_6HR'],
    isActive: true,
  },
  {
    id: 'emp-3',
    name: '陳志成',
    phone: '0934567890',
    employeeNo: 'E003',
    position: 'STAFF',
    groupId: 'group-a',
    groupName: 'A組',
    area: '台北',
    shift: '早班',
    groupColor: '#1890ff',
    designatedLeaves: ['2024-12-25', '2024-12-31'],
    licenses: ['NONE'],
    isActive: true,
  },
];

vi.mock('@/queries/useEmployeeQueries', () => ({
  useEmployeeList: () => ({
    data: { list: mockEmployees, total: 3, page: 1, pageSize: 500 },
    isLoading: false,
  }),
}));

const createTestQueryClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });

const renderWithProvider = (ui: React.ReactElement) => {
  const queryClient = createTestQueryClient();
  return render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
};

describe('EmployeeSelect', () => {
  let onChange: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    onChange = vi.fn();
  });

  it('renders the filter controls (轄區 & 證照) and a toggle button per employee', () => {
    renderWithProvider(<EmployeeSelect value={[]} onChange={onChange} />);

    expect(screen.getByText('轄區')).toBeInTheDocument();
    expect(screen.queryByText('班別')).not.toBeInTheDocument();
    expect(screen.getByText('證照')).toBeInTheDocument();

    expect(screen.getByRole('group', { name: '指派員工' })).toBeInTheDocument();
    expect(screen.getByTestId('employee-tag-emp-1')).toBeInTheDocument();
    expect(screen.getByTestId('employee-tag-emp-2')).toBeInTheDocument();
    expect(screen.getByTestId('employee-tag-emp-3')).toBeInTheDocument();
  });

  it('marks employees on leave with a tag when date is provided', () => {
    renderWithProvider(<EmployeeSelect value={[]} onChange={onChange} date="2024-12-25" />);

    // 王大明 and 陳志成 are on leave on 2024-12-25
    expect(screen.getAllByText('休假')).toHaveLength(2);
  });

  it('highlights employees matching required licenses with a qualified icon', () => {
    renderWithProvider(
      <EmployeeSelect value={[]} onChange={onChange} requiredLicenses={['PROFESSIONAL']} />,
    );

    // 王大明 has PROFESSIONAL license - should show star
    expect(screen.getByLabelText('符合客戶要求證照')).toBeInTheDocument();
  });

  it('shows a warning icon for employees missing required licenses', () => {
    renderWithProvider(
      <EmployeeSelect value={[]} onChange={onChange} requiredLicenses={['PROFESSIONAL']} />,
    );

    // 李小華 and 陳志成 don't have PROFESSIONAL license
    expect(screen.getAllByLabelText('不符合客戶要求證照')).toHaveLength(2);
  });

  it('calls onChange with the employee added when a toggle button is clicked', async () => {
    const user = userEvent.setup();
    renderWithProvider(<EmployeeSelect value={[]} onChange={onChange} />);

    await user.click(screen.getByTestId('employee-tag-emp-2'));
    expect(onChange).toHaveBeenCalledWith(['emp-2']);
  });

  it('calls onChange with the employee removed when an already-selected button is clicked', async () => {
    const user = userEvent.setup();
    renderWithProvider(<EmployeeSelect value={['emp-1', 'emp-2']} onChange={onChange} />);

    await user.click(screen.getByTestId('employee-tag-emp-2'));
    expect(onChange).toHaveBeenCalledWith(['emp-1']);
  });

  it('allows clicking an employee on leave so alarm can be triggered upon submit', async () => {
    const user = userEvent.setup();
    renderWithProvider(<EmployeeSelect value={[]} onChange={onChange} date="2024-12-25" />);

    await user.click(screen.getByTestId('employee-tag-emp-1'));
    expect(onChange).toHaveBeenCalledWith(['emp-1']);
  });

  it('符合客戶要求證照的排前面，同類維持原順序；已選的人仍在最前面；沒有要求時不變', () => {
    const ids = () =>
      screen.getAllByTestId(/^employee-tag-/).map((el) => el.dataset.testid!.slice(-5));
    const first = renderWithProvider(
      <EmployeeSelect value={[]} onChange={onChange} requiredLicenses={['SAFETY_6HR']} />,
    );
    expect(ids()).toEqual(['emp-2', 'emp-1', 'emp-3']);
    first.unmount();

    const second = renderWithProvider(
      <EmployeeSelect value={['emp-3']} onChange={onChange} requiredLicenses={['SAFETY_6HR']} />,
    );
    expect(ids()).toEqual(['emp-3', 'emp-2', 'emp-1']);
    second.unmount();

    renderWithProvider(<EmployeeSelect value={[]} onChange={onChange} />);
    expect(ids()).toEqual(['emp-1', 'emp-2', 'emp-3']);
  });

  it('模擬資料模式：依舊的地區名稱篩選', async () => {
    const user = userEvent.setup();
    renderWithProvider(<EmployeeSelect value={[]} onChange={onChange} />);

    await user.click(screen.getByRole('combobox', { name: '篩選轄區' }));
    await user.click(await screen.findByTitle('台北'));

    expect(screen.getByTestId('employee-tag-emp-1')).toBeInTheDocument();
    expect(screen.getByTestId('employee-tag-emp-3')).toBeInTheDocument();
    expect(screen.queryByTestId('employee-tag-emp-2')).not.toBeInTheDocument();
  });
});
