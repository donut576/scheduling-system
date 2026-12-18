import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useDictStore } from './useDictStore';
import { dictApi } from '@/api/dict';

vi.mock('@/utils/dataSource', () => ({ isRealApi: true, LEGACY_DEFAULT_AREA: undefined }));
vi.mock('@/api/dict', () => ({ dictApi: { get: vi.fn() } }));

const initial = useDictStore.getState();
const respond = (data: object) =>
  vi.mocked(dictApi.get).mockResolvedValue({ data: { data } } as never);

beforeEach(() => useDictStore.setState(initial, true));

describe('loadDict（接真後端）', () => {
  it('用資料庫的班別取代寫死的預設值', async () => {
    const shifts = [
      { label: '早班', value: '早班' },
      { label: '假日班', value: '假日班' },
    ];
    respond({ shifts, contents: [] });
    await useDictStore.getState().loadDict();
    expect(useDictStore.getState().shifts).toEqual(shifts);
    expect(useDictStore.getState().contents).toBe(initial.contents); // 空的不覆寫
  });

  it('內容相同時保留原本的陣列，避免表單被重設；失敗時沿用目前的選項', async () => {
    respond({ shifts: [...initial.shifts], contents: [...initial.contents] });
    await useDictStore.getState().loadDict();
    expect(useDictStore.getState().shifts).toBe(initial.shifts);

    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(dictApi.get).mockRejectedValue(new Error('x'));
    await useDictStore.getState().loadDict();
    expect(useDictStore.getState().shifts).toBe(initial.shifts);
  });
});
