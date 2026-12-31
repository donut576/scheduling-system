import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import QuickCreateCustomerModal from './QuickCreateCustomerModal';

const mockMutateAsync = vi.fn();

vi.mock('@/queries/useRegionQueries', () => ({
  useRegionAreas: () => ({
    data: {
      regions: [],
      cities: [
        { city: '台北市', districts: [{ district: '士林區', regions: ['北早', '北一晚'] }] },
        { city: '嘉義市', districts: [{ district: '西區', regions: ['嘉義早', '嘉義晚'] }] },
      ],
    },
    isLoading: false,
  }),
}));

vi.mock('@/queries/useCustomerQueries', () => ({
  useCreateCustomer: () => ({
    mutateAsync: mockMutateAsync,
    isPending: false,
  }),
  useCustomerGroups: () => ({
    data: [
      {
        id: 'g1',
        name: '王品集團',
        branches: [{ id: 'b1', name: '台北店' }],
      },
    ],
    isLoading: false,
  }),
}));

describe('QuickCreateCustomerModal', () => {
  const defaultProps = {
    open: true,
    initialGroupName: '王品集團',
    initialBranchName: '',
    isNewGroup: true,
    onClose: vi.fn(),
    onSuccess: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders modal with initial values for new group', () => {
    render(<QuickCreateCustomerModal {...defaultProps} />);

    expect(screen.getByText('快速建立新客戶集團／公司與分店')).toBeInTheDocument();
    const groupInput = screen.getByTestId('quick-create-group-name') as HTMLInputElement;
    expect(groupInput.value).toBe('王品集團');
    expect(groupInput).not.toBeDisabled();

    const branchInput = screen.getByTestId('quick-create-branch-name') as HTMLInputElement;
    expect(branchInput.value).toBe('');

    const addressInput = screen.getByTestId('quick-create-address') as HTMLInputElement;
    expect(addressInput.value).toBe('');
  });

  it('renders disabled group name input when adding a branch to existing group', () => {
    render(
      <QuickCreateCustomerModal
        {...defaultProps}
        isNewGroup={false}
        initialGroupName="鼎泰豐"
        initialBranchName="微風店"
      />,
    );

    expect(screen.getByText('為「鼎泰豐」新增分店')).toBeInTheDocument();
    const groupInput = screen.getByTestId('quick-create-group-name') as HTMLInputElement;
    expect(groupInput.value).toBe('鼎泰豐');
    expect(groupInput).toBeDisabled();

    const branchInput = screen.getByTestId('quick-create-branch-name') as HTMLInputElement;
    expect(branchInput.value).toBe('微風店');
  });

  it('shows the address hint and no longer guesses a group from the address', async () => {
    const user = userEvent.setup();
    render(<QuickCreateCustomerModal {...defaultProps} />);

    expect(screen.getByPlaceholderText('請填完整地址（含縣市、行政區）')).toBeInTheDocument();

    await user.type(screen.getByTestId('quick-create-address'), '新竹市科學園區研新二路1號');
    expect(screen.queryByText(/新竹組/)).not.toBeInTheDocument();
  });

  it('validates fields and calls create mutation and onSuccess when submitted', async () => {
    const user = userEvent.setup();
    const fakeCustomer = {
      id: 'branch-new-1',
      groupId: 'group-new-1',
      groupName: '王品集團',
      branchName: '信義旗艦店',
      address: '台北市信義區松壽路12號',
    };
    mockMutateAsync.mockResolvedValueOnce(fakeCustomer);

    render(<QuickCreateCustomerModal {...defaultProps} />);

    const branchInput = screen.getByTestId('quick-create-branch-name');
    await user.clear(branchInput);
    await user.type(branchInput, '信義旗艦店');

    const addressInput = screen.getByTestId('quick-create-address');
    await user.type(addressInput, '台北市信義區松壽路12號');

    const submitBtn = screen.getByText('確定建立並代入');
    await user.click(submitBtn);

    await waitFor(() => {
      expect(mockMutateAsync).toHaveBeenCalledWith(
        expect.objectContaining({
          groupName: '王品集團',
          branchName: '信義旗艦店',
          address: '台北市信義區松壽路12號',
        }),
      );
      expect(defaultProps.onSuccess).toHaveBeenCalledWith(fakeCustomer);
      expect(defaultProps.onClose).toHaveBeenCalled();
    });
  });

  it('shows similar group inline warning when typing similar group name', async () => {
    render(<QuickCreateCustomerModal {...defaultProps} initialGroupName="王品" />);

    expect(
      await screen.findByText(/系統中已經有類似的集團／公司了（王品集團）/),
    ).toBeInTheDocument();
  });
});
