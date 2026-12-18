import { describe, it, expect, vi } from 'vitest';
import { fetchAllPages } from './fetchAllPages';

type Params = { page?: number; pageSize?: number; status?: string };

/** 模擬後端：pageSize 最多 100 */
const backend = (total: number) =>
  vi.fn(async ({ page = 1, pageSize = 20 }: Params) => {
    const size = Math.min(100, pageSize);
    const all = Array.from({ length: total }, (_, i) => ({ id: String(i + 1) }));
    const list = all.slice((page - 1) * size, page * size);
    return { data: { code: 0, message: '', data: { list, total, page, pageSize: size } } } as never;
  });
const run = async (fetchPage: ReturnType<typeof backend>, params: Params) =>
  (await fetchAllPages<{ id: string }, Params>(fetchPage, params)).data.data;

describe('fetchAllPages', () => {
  it('超過 100 筆時抓完所有頁，順序不變，並保留篩選條件', async () => {
    const api = backend(730);
    const res = await run(api, { page: 1, pageSize: 10000, status: 'SCHEDULED' });
    expect(res.list.map((x) => x.id)).toEqual(Array.from({ length: 730 }, (_, i) => String(i + 1)));
    expect(res.total).toBe(730);
    expect(api).toHaveBeenCalledTimes(8);
    expect(api).toHaveBeenLastCalledWith({ page: 8, pageSize: 100, status: 'SCHEDULED' });
  });

  it('最多只抓到要求的筆數，total 仍是後端總數', async () => {
    const res = await run(backend(730), { page: 1, pageSize: 250 });
    expect(res.list).toHaveLength(250);
    expect(res.total).toBe(730);
  });

  it('資料不到 100 筆只送一次；一般分頁照原樣送出', async () => {
    const small = backend(40);
    expect((await run(small, { page: 1, pageSize: 500 })).list).toHaveLength(40);
    expect(small).toHaveBeenCalledTimes(1);

    const normal = backend(730);
    await run(normal, { page: 3, pageSize: 20 });
    expect(normal).toHaveBeenCalledTimes(1);
    expect(normal).toHaveBeenCalledWith({ page: 3, pageSize: 20 });
  });

  it('途中資料變動造成重複的那筆只留一次；任何一頁失敗就整個失敗', async () => {
    const page = (ids: string[]) =>
      ({ data: { data: { list: ids.map((id) => ({ id })), total: 150 } } }) as never;
    const dup = vi
      .fn()
      .mockResolvedValueOnce(page(['a', 'b']))
      .mockResolvedValueOnce(page(['b', 'c']));
    expect((await run(dup, { pageSize: 500 })).list.map((x) => x.id)).toEqual(['a', 'b', 'c']);

    const fail = vi
      .fn()
      .mockResolvedValueOnce(page(['a']))
      .mockRejectedValueOnce(new Error('x'));
    await expect(run(fail, { pageSize: 500 })).rejects.toThrow('x');
  });
});
