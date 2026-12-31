// 按「登出」：先通知後端記下登出時間，失敗或太久也照樣登出
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { authApi } from '@/api/auth';
import { useUserStore } from './useUserStore';

describe('useUserStore.signOut', () => {
  const logout = vi.fn();
  beforeEach(() => {
    useUserStore.setState({ token: 'tok-1', user: null, loginFailCount: 0, logout });
    logout.mockClear();
  });
  afterEach(() => vi.restoreAllMocks());

  it('帶著目前的 token 呼叫登出 API，再清除狀態', async () => {
    const spy = vi.spyOn(authApi, 'logout').mockResolvedValue({} as never);
    await useUserStore.getState().signOut();
    expect(spy).toHaveBeenCalledWith('tok-1');
    expect(logout).toHaveBeenCalledTimes(1);
  });

  it('登出 API 失敗也照樣登出', async () => {
    vi.spyOn(authApi, 'logout').mockRejectedValue(new Error('network'));
    await useUserStore.getState().signOut();
    expect(logout).toHaveBeenCalledTimes(1);
  });

  it('沒有 token 時不呼叫 API', async () => {
    useUserStore.setState({ token: null });
    const spy = vi.spyOn(authApi, 'logout');
    await useUserStore.getState().signOut();
    expect(spy).not.toHaveBeenCalled();
    expect(logout).toHaveBeenCalledTimes(1);
  });
});
