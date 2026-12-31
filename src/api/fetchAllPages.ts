import type { AxiosResponse } from 'axios';
import type { ApiResponse, PaginatedResponse } from '@/types/common';

/** 後端一頁最多回傳的筆數（backend/src/utils/pagination.js），超過的部分不會回傳，也不會報錯 */
export const MAX_PAGE_SIZE = 100;
/** 同時最多送幾個分頁請求，避免一次打太多 */
const CONCURRENCY = 5;

type ListResponse<T> = AxiosResponse<ApiResponse<PaginatedResponse<T>>>;

/**
 * 列表 API 共用：要求的 pageSize 超過後端上限時，自動分頁抓完再合併成一份，
 * 呼叫端（匯出、地圖、下拉選單…）照樣傳 pageSize: 500／10000 就好。
 *
 * - pageSize 在上限內，或不是第 1 頁：照原本的方式只送一次請求
 * - 最多抓到呼叫端要求的筆數；total 維持後端的總數
 * - 抓取途中資料若有增減，同一筆可能出現在相鄰兩頁，所以依 id 去重
 * - 任何一頁失敗就整個失敗，不會回傳缺漏的資料
 */
export async function fetchAllPages<
  T extends { id: string },
  P extends { page?: number; pageSize?: number },
>(fetchPage: (params: P) => Promise<ListResponse<T>>, params: P): Promise<ListResponse<T>> {
  const wanted = params.pageSize ?? 0;
  if (wanted <= MAX_PAGE_SIZE || (params.page ?? 1) !== 1) return fetchPage(params);

  const getPage = (page: number) => fetchPage({ ...params, page, pageSize: MAX_PAGE_SIZE });
  const first = await getPage(1);
  const { total, list } = first.data.data;
  const lastPage = Math.ceil(Math.min(total, wanted) / MAX_PAGE_SIZE);

  const merged = new Map(list.map((item) => [item.id, item]));
  for (let start = 2; start <= lastPage; start += CONCURRENCY) {
    const pages = Array.from({ length: Math.min(CONCURRENCY, lastPage - start + 1) }, (_, i) =>
      getPage(start + i),
    );
    const responses = await Promise.all(pages);
    responses.forEach((r) => r.data.data.list.forEach((item) => merged.set(item.id, item)));
  }

  return {
    ...first,
    data: {
      ...first.data,
      data: { list: [...merged.values()].slice(0, wanted), total, page: 1, pageSize: wanted },
    },
  };
}
