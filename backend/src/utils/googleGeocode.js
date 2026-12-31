// Google Geocoding 的純函式（不碰資料庫，方便單獨測試）。金鑰與完整網址不要寫進 log。

const toHalfWidth = (s) => s.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));

/**
 * 組出要送給 Google 的地址：
 *  - 去掉「號」之後的樓層、室、棟（4樓、B1、7F、後棟…），避免查不到或重複查詢
 *  - 地址沒有縣市開頭時，用客戶的縣市＋行政區補上
 * 例：台北市士林區中山北路六段77號7F → 台北市士林區中山北路六段77號
 */
export const buildQueryAddress = ({ address, city, district }) => {
  const raw = toHalfWidth(String(address ?? '')).replace(/\s+/g, '');
  if (!raw) return '';
  const idx = raw.indexOf('號');
  let base = idx >= 0 ? raw.slice(0, idx + 1) : raw.replace(/(地下)?B?\d+[樓Ff](之\d+)?.*$/, '');
  if (!/^.{2,3}[縣市]/.test(base)) base = `${city ?? ''}${district ?? ''}${base}`;
  return base;
};

// 這些精度才算「準確」；其餘（GEOMETRIC_CENTER、APPROXIMATE）或部分比對，標成低精度請人確認
const ACCURATE_TYPES = new Set(['ROOFTOP', 'RANGE_INTERPOLATED']);

/** 把 Google 回傳的 JSON 整理成 { ok, lat, lng, accuracy, lowAccuracy } 或 { ok:false, error } */
export const parseGoogleResponse = (json) => {
  const status = json?.status;
  if (status !== 'OK') return { ok: false, error: status || 'UNKNOWN_RESPONSE' };
  const hit = json.results?.[0];
  const loc = hit?.geometry?.location;
  if (!loc || !Number.isFinite(loc.lat) || !Number.isFinite(loc.lng)) return { ok: false, error: 'NO_LOCATION' };
  const accuracy = hit.geometry.location_type || null;
  const partial = Boolean(hit.partial_match);
  return {
    ok: true,
    lat: Math.round(loc.lat * 1e6) / 1e6,
    lng: Math.round(loc.lng * 1e6) / 1e6,
    accuracy,
    lowAccuracy: partial || !ACCURATE_TYPES.has(accuracy),
  };
};

const ENDPOINT = 'https://maps.googleapis.com/maps/api/geocode/json';

/** 呼叫 Google Geocoding。網路錯誤、逾時、非 200 都回 { ok:false, error }，不丟例外。 */
export const requestGeocode = async (queryAddress, { apiKey, fetchImpl = fetch, timeoutMs = 8000 } = {}) => {
  const params = new URLSearchParams({ address: queryAddress, region: 'tw', language: 'zh-TW', components: 'country:TW', key: apiKey });
  try {
    const res = await fetchImpl(`${ENDPOINT}?${params}`, { signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return { ok: false, error: `HTTP_${res.status}` };
    return parseGoogleResponse(await res.json());
  } catch (err) {
    return { ok: false, error: err?.name === 'TimeoutError' ? 'TIMEOUT' : 'NETWORK_ERROR' };
  }
};
