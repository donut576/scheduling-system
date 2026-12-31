import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi } from 'vitest';
import TaskRegionSelect from './index';
import { getTaskRegionChoices } from '@/utils/regionOptions';
import type { RegionAreas } from '@/types/region';

const region = (id: string, name: string, zoneId: string) => ({ id, name, zoneId, color: '#000' });
const areas: RegionAreas = {
  zones: [
    { id: 'n', name: '北區', peerZoneIds: ['t'] },
    { id: 't', name: '桃竹區', peerZoneIds: ['n'] },
    { id: 'c', name: '中區', peerZoneIds: [] },
  ],
  regions: [
    region('1', '北早', 'n'),
    region('2', '北一晚', 'n'),
    region('3', '北二晚', 'n'),
    region('4', '桃一早', 't'),
    region('7', '中區早', 'c'),
    region('13', '北午', 'n'),
  ],
  cities: [],
};
vi.mock('@/queries/useRegionQueries', () => ({
  useRegionAreas: () => ({ data: areas, isLoading: false }),
}));
const names = (list: { name: string }[]) => list.map((r) => r.name);

describe('getTaskRegionChoices', () => {
  it('歸屬的轄區在前，其他只列同大區與可互看的大區', () => {
    const c = getTaskRegionChoices(areas, ['北二晚', '北午', '北早']);
    expect(names(c.own)).toEqual(['北早', '北二晚', '北午']);
    expect(names(c.visible)).toEqual(['北一晚', '桃一早']);
    expect(c.all).toEqual([]);
  });

  it('沒有互看大區時只列自己的大區；分店沒有歸屬時才列全部', () => {
    expect(names(getTaskRegionChoices(areas, ['中區早']).visible)).toEqual([]);
    const none = getTaskRegionChoices(areas, []);
    expect(none.own).toEqual([]);
    expect(none.all).toHaveLength(6);
  });
});

describe('TaskRegionSelect', () => {
  it('還沒選分店時停用；選分店後分組顯示並可選取', async () => {
    const onChange = vi.fn();
    const { rerender } = render(<TaskRegionSelect onChange={onChange} />);
    expect(screen.getByRole('combobox', { name: '轄區' })).toBeDisabled();

    rerender(<TaskRegionSelect onChange={onChange} branch={{ regions: ['北早', '北午'] }} />);
    expect(onChange).not.toHaveBeenCalled(); // 歸屬多個轄區，不替使用者決定
    await userEvent.click(screen.getByRole('combobox', { name: '轄區' }));
    expect(await screen.findByText('分店歸屬')).toBeInTheDocument();
    expect(screen.getByText('可互看的轄區')).toBeInTheDocument();
    expect(screen.queryByTitle('中區早')).not.toBeInTheDocument();
    await userEvent.click(screen.getByTitle('北午'));
    expect(onChange.mock.calls[0]?.[0]).toBe('13');
  });

  it('只歸屬一個轄區時自動帶入；換分店後不適用的轄區會清空', () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <TaskRegionSelect onChange={onChange} branch={{ regions: ['中區早'] }} />,
    );
    expect(onChange).toHaveBeenLastCalledWith('7');
    rerender(
      <TaskRegionSelect value="7" onChange={onChange} branch={{ regions: ['北早', '北午'] }} />,
    );
    expect(onChange).toHaveBeenLastCalledWith(undefined);
  });
});
