import type { RegionCity } from '@/types/region';

const normalize = (s: string) =>
  s
    .replace(/臺/g, '台')
    .replace(/[\s\u3000]/g, '')
    // 開頭的郵遞區號（3～6 碼數字）
    .replace(/^\d{3,6}/, '');

/**
 * 從地址文字找出縣市與行政區（只認服務轄區內、也就是 cities 清單裡有的縣市與行政區）。
 * 縣市要在地址開頭（可省略郵遞區號、可把「臺」寫成「台」）；行政區緊接在縣市後面。
 * 找不到就回 null，由使用者自己選。
 */
export function parseAddressArea(
  address: string | undefined,
  cities: RegionCity[] | undefined,
): { city: string; district: string } | null {
  if (!address || !cities?.length) return null;
  const text = normalize(address);
  for (const c of cities) {
    const cityName = normalize(c.city);
    if (!cityName || !text.startsWith(cityName)) continue;
    const rest = text.slice(cityName.length);
    // 行政區名稱較長的優先（例如「新店區」不要被「新區」之類吃掉）
    const sorted = [...c.districts].sort((a, b) => b.district.length - a.district.length);
    const hit = sorted.find((d) => rest.startsWith(normalize(d.district)));
    if (hit) return { city: c.city, district: hit.district };
  }
  return null;
}
