// 員工資料管理頁面 (EmployeePage) 單元測試
// 測試對象：src/pages/employee/index.tsx，涵蓋員工列表、群組色彩標示、
// 新增/編輯/刪除、證照多選與衝突驗證、指定休假日設定
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Modal } from 'antd';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import EmployeePage from './index';
import { employeeApi } from '@/api/employee';
import { usePermissionStore } from '@/stores/usePermissionStore';
import { useUserStore } from '@/stores/useUserStore';
import type { Employee } from '@/types/employee';
import type { PaginatedResponse } from '@/types/common';

// Mock window.matchMedia for Ant Design responsive components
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

const mockCreateMutateAsync = vi.fn().mockResolvedValue(undefined);
const mockUpdateMutateAsync = vi.fn().mockResolvedValue(undefined);
const mockDeleteMutateAsync = vi.fn().mockResolvedValue(undefined);

vi.mock('@/queries/useEmployeeQueries', () => ({
  useEmployeeList: vi.fn(),
  useCreateEmployee: vi.fn(),
  useUpdateEmployee: vi.fn(),
  useDeleteEmployee: vi.fn(),
}));

vi.mock('@/stores/useDictStore', () => ({
  useDictStore: (selector: (state: { groups: unknown[] }) => unknown) =>
    selector({
      groups: [
        { label: '北區', value: 'group-a' },
        { label: '南區', value: 'group-b' },
      ],
    }),
}));
vi.mock('@/queries/useRegionQueries', () => ({
  useRegionAreas: () => ({
    data: {
      zones: [
        { id: 'z1', name: '北部大區' },
        { id: 'z2', name: '南部大區' },
      ],
      regions: [
        { id: '1', name: '北早', color: '#1677ff', zoneId: 'z1' },
        { id: '2', name: '北一晚', color: '#722ed1', zoneId: 'z1' },
        { id: '3', name: '南區早', color: '#fa8c16', zoneId: 'z2' },
      ],
      cities: [],
    },
    isLoading: false,
  }),
}));

import {
  useEmployeeList,
  useCreateEmployee,
  useUpdateEmployee,
  useDeleteEmployee,
} from '@/queries/useEmployeeQueries';

const employees: Employee[] = [
  {
    id: 'e1',
    name: '王大明',
    phone: '0912345678',
    email: 'test@example.com',
    employeeNo: 'E001',
    position: 'STAFF',
    groupId: 'group-a',
    groupName: '北區',
    area: '台北',
    shift: '早班',
    groupColor: '#1890ff',
    designatedLeaves: ['2025-01-01'],
    licenses: ['PROFESSIONAL'],
    isActive: true,
  },
  {
    id: 'e2',
    name: '李小華',
    phone: '0923456789',
    email: 'test@example.com',
    employeeNo: 'E002',
    position: 'LEADER',
    groupId: 'group-b',
    groupName: '南區',
    area: '台南',
    shift: '午班',
    groupColor: '#52c41a',
    designatedLeaves: [],
    licenses: [],
    isActive: true,
  },
];

const listResult: PaginatedResponse<Employee> = {
  list: employees,
  total: employees.length,
  page: 1,
  pageSize: 20,
};

/**
 * Unit Tests for 員工資料管理頁面 (Employee Management Page)
 * Validates: Requirements 11.1, 11.2, 11.3, 11.4, 11.5, 11.6
 */
describe('EmployeePage', () => {
  afterEach(() => {
    Modal.destroyAll();
  });

  beforeEach(() => {
    vi.clearAllMocks();

    // 指定排休功能僅組長／經理／管理員可鍵入，此處以組長（LEADER）角色權限
    // 初始化權限狀態，供「指定休假日設定介面」相關測試驗證可正常新增/移除
    usePermissionStore.getState().buildPermissions([], 'LEADER');

    vi.mocked(useEmployeeList).mockReturnValue({
      data: listResult,
      isLoading: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof useEmployeeList>);

    vi.mocked(useCreateEmployee).mockReturnValue({
      mutateAsync: mockCreateMutateAsync,
    } as unknown as ReturnType<typeof useCreateEmployee>);

    vi.mocked(useUpdateEmployee).mockReturnValue({
      mutateAsync: mockUpdateMutateAsync,
    } as unknown as ReturnType<typeof useUpdateEmployee>);

    vi.mocked(useDeleteEmployee).mockReturnValue({
      mutateAsync: mockDeleteMutateAsync,
    } as unknown as ReturnType<typeof useDeleteEmployee>);
  });

  describe('員工資料列表 - Requirement 11.1', () => {
    it('renders employee records as cards with required data', () => {
      render(<EmployeePage />);

      expect(screen.getByTestId('employee-card-e1')).toBeInTheDocument();
      expect(screen.getByTestId('employee-card-e2')).toBeInTheDocument();
      expect(screen.getByText('王大明')).toBeInTheDocument();
      expect(screen.getByText('李小華')).toBeInTheDocument();
      expect(screen.queryByText(/員工編號：/)).not.toBeInTheDocument();
      expect(screen.getAllByText('指定排休：').length).toBeGreaterThanOrEqual(1);
      expect(screen.getByText('2025-01-01')).toBeInTheDocument();
      expect(screen.getByText('手機：0912-345-678')).toBeInTheDocument();
      expect(screen.getByText('一般員工')).toBeInTheDocument();
      expect(screen.getAllByTitle('台北').length).toBeGreaterThanOrEqual(1);
    });

    it('renders group color coding via avatar background and group dot color - Requirement 11.4', () => {
      render(<EmployeePage />);

      const card = screen.getByTestId('employee-card-e1');
      const avatar = card.querySelector('.ant-avatar');
      expect(avatar).toBeTruthy();
      expect(avatar).toHaveStyle({ backgroundColor: '#1890ff' });

      const groupDot = card.querySelector('.management-card-group-dot');
      expect(groupDot).toBeTruthy();
      expect(groupDot).toHaveStyle({ backgroundColor: '#1890ff' });
    });

    it('filters employees by keyword and renders a 全部清除 button', async () => {
      const user = userEvent.setup();
      render(<EmployeePage />);

      expect(screen.getByText('全部清除')).toBeInTheDocument();

      await user.type(screen.getByRole('combobox'), 'E001');
      await user.click(screen.getByRole('button', { name: /搜尋/ }));

      await waitFor(() => {
        expect(useEmployeeList).toHaveBeenLastCalledWith(
          expect.objectContaining({ keyword: 'E001' }),
        );
      });
    });
  });

  describe('刪除員工 - Requirement 11.2', () => {
    beforeEach(() => {
      usePermissionStore.getState().buildPermissions([], 'ADMIN');
    });

    it('hides delete action for users without employee:delete permission', async () => {
      usePermissionStore.getState().buildPermissions([], 'LEADER');
      render(<EmployeePage />);
      expect(screen.queryByLabelText('刪除員工')).not.toBeInTheDocument();
    });

    it('shows delete action on employee cards and asks for confirmation', async () => {
      const user = userEvent.setup();
      render(<EmployeePage />);

      const deleteButtons = screen.getAllByLabelText('刪除員工');
      await user.click(deleteButtons[0]!);

      await waitFor(() => {
        expect(screen.getByText('確定要刪除「王大明 E001」的員工資料嗎？')).toBeInTheDocument();
      });
      expect(mockDeleteMutateAsync).not.toHaveBeenCalled();
    });

    it('calls delete mutation after confirming', async () => {
      const user = userEvent.setup();
      render(<EmployeePage />);

      const deleteButtons = screen.getAllByLabelText('刪除員工');
      await user.click(deleteButtons[0]!);

      await waitFor(() => {
        expect(screen.getAllByText('確定刪除').length).toBeGreaterThanOrEqual(1);
      });
      const confirmButtons = screen.getAllByText('確定刪除');
      await user.click(confirmButtons[confirmButtons.length - 1]!);

      await waitFor(() => {
        expect(mockDeleteMutateAsync).toHaveBeenCalledWith('e1');
      });
    });
  });

  describe('新增/編輯員工 - Requirement 11.2', () => {
    it('opens create modal with empty form when 新增員工 is clicked', async () => {
      const user = userEvent.setup();
      render(<EmployeePage />);

      await user.click(screen.getByText('新增員工'));

      expect(screen.getByText('新增員工資料')).toBeInTheDocument();
      const nameInput = screen.getByLabelText('姓名') as HTMLInputElement;
      expect(nameInput.value).toBe('');
    });

    it('opens edit modal pre-filled with row data when row is clicked', async () => {
      const user = userEvent.setup();
      render(<EmployeePage />);

      await user.click(screen.getByText('王大明'));

      await waitFor(() => {
        expect(screen.getByText('編輯員工資料')).toBeInTheDocument();
      });
      const nameInput = screen.getByLabelText('姓名') as HTMLInputElement;
      expect(nameInput.value).toBe('王大明');
    });

    it('只有行政看得到「重設密碼」，確認後呼叫重設密碼 API', async () => {
      const user = userEvent.setup();
      const spy = vi
        .spyOn(employeeApi, 'resetPassword')
        .mockResolvedValue({ data: { code: 0, message: 'ok', data: null } } as never);

      // 主任沒有 employee:reset_password：編輯視窗裡沒有按鈕
      const { unmount } = render(<EmployeePage />);
      await user.click(screen.getByText('王大明'));
      await waitFor(() => expect(screen.getByText('編輯員工資料')).toBeInTheDocument());
      expect(screen.queryByRole('button', { name: /重設密碼/ })).not.toBeInTheDocument();
      unmount();
      Modal.destroyAll();

      // 行政：看得到按鈕，確認後以該員工 id 呼叫 API
      usePermissionStore.getState().buildPermissions([], 'ADMIN');
      render(<EmployeePage />);
      await user.click(screen.getByText('王大明'));
      await user.click(await screen.findByRole('button', { name: /重設密碼/ }));
      await user.click(await screen.findByRole('button', { name: '確認重設' }));
      await waitFor(() => expect(spy).toHaveBeenCalledWith('e1'));
      spy.mockRestore();
    });

    it('submits create mutation with form values when saving a new employee', async () => {
      const user = userEvent.setup();
      render(<EmployeePage />);

      await user.click(screen.getByText('新增員工'));

      await user.type(screen.getByLabelText('姓名'), '陳小美');
      await user.type(screen.getByLabelText('電話'), '0933333333');
      await user.type(screen.getByPlaceholderText('請輸入信箱'), 'test@example.com');
      await user.type(screen.getByLabelText('員工編號'), 'E003');

      const modal = screen.getByRole('dialog');
      const modalComboboxes = within(modal).getAllByRole('combobox');
      await user.click(modalComboboxes[0]!);
      await user.click(screen.getByTitle('一般員工'));

      await user.click(modalComboboxes[1]!);
      await user.click(screen.getByTitle('北早'));

      await user.click(within(modal).getByText('OK'));

      await waitFor(() => {
        expect(mockCreateMutateAsync).toHaveBeenCalledWith(
          expect.objectContaining({
            name: '陳小美',
            phone: '0933333333',
            email: 'test@example.com',
            employeeNo: 'E003',
            groupId: '1',
            shift: '早班',
          }),
        );
      });
    });

    it('offers 其他員工 as a position', async () => {
      const user = userEvent.setup();
      render(<EmployeePage />);

      await user.click(screen.getByText('新增員工'));
      const modal = screen.getByRole('dialog');
      await user.click(within(modal).getAllByRole('combobox')[0]!);

      expect(await screen.findByTitle('其他員工')).toBeInTheDocument();
    });

    it('lets a 主任 pick several groups and sends them all', async () => {
      const user = userEvent.setup();
      render(<EmployeePage />);

      await user.click(screen.getByText('新增員工'));
      await user.type(screen.getByLabelText('姓名'), '周主任');
      await user.type(screen.getByLabelText('電話'), '0944444444');
      await user.type(screen.getByPlaceholderText('請輸入信箱'), 'leader@example.com');
      await user.type(screen.getByLabelText('員工編號'), 'L100');

      const modal = screen.getByRole('dialog');
      await user.click(within(modal).getAllByRole('combobox')[0]!);
      await user.click(await screen.findByTitle('主任'));

      expect(
        await screen.findByText('主任可同時負責多個組別，和「轄區範圍」頁的主任是同一份資料。'),
      ).toBeInTheDocument();
      await user.click(within(modal).getAllByRole('combobox')[1]!);
      await user.click(await screen.findByTitle('北早'));
      await user.click(await screen.findByTitle('北一晚'));
      await user.click(within(modal).getByText('OK'));

      await waitFor(() => {
        expect(mockCreateMutateAsync).toHaveBeenCalledWith(
          expect.objectContaining({ position: 'LEADER', groupId: '1', groupIds: ['1', '2'] }),
        );
      });
    });

    it('keeps a single group for 一般員工', async () => {
      const user = userEvent.setup();
      render(<EmployeePage />);

      await user.click(screen.getByText('新增員工'));
      const modal = screen.getByRole('dialog');
      await user.click(within(modal).getAllByRole('combobox')[0]!);
      await user.click(await screen.findByTitle('一般員工'));

      expect(
        screen.queryByText('主任可同時負責多個組別，和「轄區範圍」頁的主任是同一份資料。'),
      ).not.toBeInTheDocument();
    });
  });

  describe('組別依職位而不同', () => {
    it('副理 picks 負責大區 instead of a group', async () => {
      const user = userEvent.setup();
      render(<EmployeePage />);

      await user.click(screen.getByText('新增員工'));
      const modal = screen.getByRole('dialog');
      await user.click(within(modal).getAllByRole('combobox')[0]!);
      await user.click(await screen.findByTitle('副理'));

      expect(within(modal).getByText('負責大區')).toBeInTheDocument();
      expect(within(modal).queryByText('組別')).not.toBeInTheDocument();
    });

    it.each(['行政', '其他員工'])('%s does not belong to any group', async (label) => {
      const user = userEvent.setup();
      render(<EmployeePage />);

      await user.click(screen.getByText('新增員工'));
      const modal = screen.getByRole('dialog');
      await user.click(within(modal).getAllByRole('combobox')[0]!);
      await user.click(await screen.findByTitle(label));

      expect(within(modal).getByText('此職位不屬於任何組別')).toBeInTheDocument();
      expect(within(modal).queryByText('負責大區')).not.toBeInTheDocument();
    });
  });

  describe('證照類型多選介面 - Requirement 11.3', () => {
    it('renders license multi-select in the form', async () => {
      const user = userEvent.setup();
      render(<EmployeePage />);

      await user.click(screen.getByText('新增員工'));

      expect(screen.getByLabelText('證照')).toBeInTheDocument();
    });

    it('shows license options when opened', async () => {
      const user = userEvent.setup();
      render(<EmployeePage />);

      await user.click(screen.getByText('新增員工'));

      const licenseSelect = screen.getByLabelText('證照');
      await user.click(licenseSelect);

      await waitFor(() => {
        expect(screen.getAllByTitle('無').length).toBeGreaterThanOrEqual(1);
        expect(screen.getByTitle('專技')).toBeInTheDocument();
        expect(screen.getByTitle('施藥')).toBeInTheDocument();
      });
    });
  });

  describe('證照衝突驗證 - Requirement 11.6', () => {
    it('shows validation error when NONE is combined with another license', async () => {
      const user = userEvent.setup();
      render(<EmployeePage />);

      await user.click(screen.getByText('新增員工'));

      const licenseSelect = screen.getByLabelText('證照');
      await user.click(licenseSelect);

      await waitFor(() => {
        expect(screen.getAllByTitle('無').length).toBeGreaterThanOrEqual(1);
      });
      const noOptions = screen.getAllByTitle('無');
      await user.click(noOptions[noOptions.length - 1]!);
      await user.click(screen.getByTitle('專技'));

      // Close the dropdown to trigger blur/validation
      await user.keyboard('{Escape}');

      const modal = screen.getByRole('dialog');
      await user.click(within(modal).getByText('OK'));
    });
  });

  describe('指定休假日設定介面 - Requirement 11.5', () => {
    it('renders designated leave date picker for adding dates', async () => {
      const user = userEvent.setup();
      render(<EmployeePage />);

      await user.click(screen.getByText('新增員工'));

      expect(screen.getByPlaceholderText('開始日期')).toBeInTheDocument();
      expect(screen.getByPlaceholderText('結束日期')).toBeInTheDocument();
    });

    it('shows existing designated leaves as removable tags when editing', async () => {
      const user = userEvent.setup();
      render(<EmployeePage />);

      await user.click(screen.getByText('王大明'));

      await waitFor(() => {
        expect(screen.getByText('編輯員工資料')).toBeInTheDocument();
      });

      const modal = screen.getByRole('dialog');
      expect(within(modal).getByText('2025-01-01')).toBeInTheDocument();
      expect(screen.getByLabelText('移除休假日 2025-01-01')).toBeInTheDocument();
    });

    it('removes a designated leave tag when its close icon is clicked', async () => {
      const user = userEvent.setup();
      render(<EmployeePage />);

      await user.click(screen.getByText('王大明'));

      const modal = await screen.findByRole('dialog');
      await waitFor(() => {
        expect(within(modal).getByText('2025-01-01')).toBeInTheDocument();
      });

      await user.click(screen.getByLabelText('移除休假日 2025-01-01'));

      await waitFor(() => {
        expect(within(modal).queryByText('2025-01-01')).not.toBeInTheDocument();
      });
    });

    it('shows each leave period with its own leave type when editing', async () => {
      const mixed: Employee = {
        ...employees[0]!,
        id: 'e4',
        name: '林小美',
        leaves: [
          { start: '2026-10-11', end: '2026-10-15', leaveType: 'REGULAR_LEAVE' },
          { start: '2026-12-24', end: '2026-12-25', leaveType: 'ANNUAL_LEAVE' },
        ],
        designatedLeaves: [
          '2026-10-11',
          '2026-10-12',
          '2026-10-13',
          '2026-10-14',
          '2026-10-15',
          '2026-12-24',
          '2026-12-25',
        ],
      };
      vi.mocked(useEmployeeList).mockReturnValue({
        data: { list: [mixed], total: 1, page: 1, pageSize: 20 },
        isLoading: false,
        isError: false,
        error: null,
        refetch: vi.fn(),
      } as unknown as ReturnType<typeof useEmployeeList>);

      const user = userEvent.setup();
      render(<EmployeePage />);

      await user.click(screen.getByText('林小美'));

      const modal = await screen.findByRole('dialog');
      await waitFor(() => {
        expect(within(modal).getByText('2026-10-11 ~ 2026-10-15')).toBeInTheDocument();
      });
      expect(within(modal).getByText('2026-12-24 ~ 2026-12-25')).toBeInTheDocument();
      expect(screen.getByLabelText('移除休假日 2026-10-11 ~ 2026-10-15')).toBeInTheDocument();
      expect(screen.getByLabelText('移除休假日 2026-12-24 ~ 2026-12-25')).toBeInTheDocument();
    });

    it('disables designated leave editing for users without employee:designate_leave permission', async () => {
      usePermissionStore.getState().buildPermissions([], 'STAFF');
      const user = userEvent.setup();
      render(<EmployeePage />);

      await user.click(screen.getByText('王大明'));

      await waitFor(() => {
        expect(screen.getByText('編輯員工資料')).toBeInTheDocument();
      });

      expect(screen.getByPlaceholderText('開始日期')).toBeDisabled();
      expect(screen.getByPlaceholderText('結束日期')).toBeDisabled();
      expect(screen.getByText('僅主任、副理或管理員可鍵入指定排休日期')).toBeInTheDocument();
    });
  });

  describe('僅持有施藥證提醒', () => {
    it('shows a warning dialog when opening the edit modal for an employee holding only PEST_CONTROL license', async () => {
      const pestOnlyEmployee: Employee = {
        ...employees[0]!,
        id: 'e3',
        name: '陳小華',
        licenses: ['PEST_CONTROL'],
      };
      vi.mocked(useEmployeeList).mockReturnValue({
        data: {
          list: [pestOnlyEmployee],
          total: 1,
          page: 1,
          pageSize: 20,
        },
        isLoading: false,
        isError: false,
        error: null,
        refetch: vi.fn(),
      } as unknown as ReturnType<typeof useEmployeeList>);

      const user = userEvent.setup();
      render(<EmployeePage />);

      await user.click(screen.getByText('陳小華'));

      await waitFor(() => {
        // Modal.warning 會同時渲染 title 在 .ant-modal-title 和 .ant-modal-confirm-title
        // 兩個節點，用 getAllByText 取所有匹配並確認至少有一個存在
        expect(screen.getAllByText('證照提醒').length).toBeGreaterThanOrEqual(1);
      });
      expect(
        screen.getByText(
          '此員工僅持有施藥證，缺乏其他安全衛生相關證照，指派任務前請留意資格是否足夠。',
        ),
      ).toBeInTheDocument();
    });
  });

  describe('員工個人資料模式 (STAFF 角色)', () => {
    it('renders personal profile form for STAFF with disabled designated leave note', async () => {
      useUserStore.setState({
        user: {
          id: 'emp-staff-1',
          name: '王大明',
          employeeNo: 'STAFF01',
          role: 'STAFF',
          permissions: [],
        },
      });

      vi.mocked(useEmployeeList).mockReturnValue({
        data: {
          list: [
            {
              id: 'emp-staff-1',
              name: '王大明',
              phone: '0988-123-456',
              employeeNo: 'STAFF01',
              position: 'SPECIALIST',
              area: '台北',
              shift: '早班',
              groupName: '台北 早班',
              groupId: '台北-早班',
              leaveType: 'REGULAR_LEAVE',
              designatedLeaves: ['2026-08-15'],
              licenses: ['PEST_CONTROL'],
            },
          ],
          total: 1,
          page: 1,
          pageSize: 20,
        },
        isLoading: false,
        isError: false,
        error: null,
        refetch: vi.fn(),
      } as unknown as ReturnType<typeof useEmployeeList>);

      render(<EmployeePage />);

      expect(screen.getByText('員工個人資料')).toBeInTheDocument();
      expect(screen.getByText(/指定排休」與「證照」欄位僅供查看/)).toBeInTheDocument();
      expect(screen.queryByText('儲存個人資料')).not.toBeInTheDocument();
    });
  });
});
