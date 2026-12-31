import { query } from '../db.js';
import { WHOLE_CITY_DISTRICTS } from '../data/districts.js';

// 下拉選單的縣市排序（北到南）。沒列到的縣市排最後。
const CITY_ORDER = ['台北市', '新北市', '基隆市', '桃園市', '新竹市', '新竹縣', '苗栗縣', '台中市', '彰化縣', '南投縣', '雲林縣', '嘉義市', '嘉義縣', '台南市', '高雄市', '屏東縣', '台東縣', '澎湖縣'];
const cityRank = (c) => (CITY_ORDER.includes(c) ? CITY_ORDER.indexOf(c) : CITY_ORDER.length);

// 把 region_areas 的資料列整理成「縣市 → 行政區 → 所屬群組」。純函式，方便測試。
// areaRows: [{ city, district|null, region }]；整個縣市的列（district 為 null）用 WHOLE_CITY_DISTRICTS 展開成各行政區。
export const buildAreaTree = (areaRows) => {
  const cities = new Map(); // city -> Map(district -> Set(region))
  const add = (city, district, region) => {
    if (!cities.has(city)) cities.set(city, new Map());
    const m = cities.get(city);
    if (!m.has(district)) m.set(district, new Set());
    m.get(district).add(region);
  };
  for (const r of areaRows) {
    if (r.district) add(r.city, r.district, r.region);
    else for (const d of WHOLE_CITY_DISTRICTS[r.city] || []) add(r.city, d, r.region);
  }
  return [...cities.entries()]
    .sort((a, b) => cityRank(a[0]) - cityRank(b[0]) || a[0].localeCompare(b[0], 'zh-Hant'))
    .map(([city, ds]) => ({
      city,
      districts: [...ds.entries()].map(([district, regions]) => ({ district, regions: [...regions].sort() })),
    }));
};

const AREA_SQL = `SELECT ra.city, ra.district, r.name AS region
  FROM region_areas ra JOIN regions r ON r.id = ra.region_id AND r.is_active ORDER BY r.id, ra.city, ra.district NULLS FIRST`;

// GET /regions/areas：12 個群組（含顏色）與客戶可選的縣市、行政區
export const getRegionAreas = async (q = query) => {
  const [regions, areas, zones] = await Promise.all([
    q('SELECT id, name, color, zone_id, shift FROM regions WHERE is_active ORDER BY id'),
    q(AREA_SQL),
    q(`SELECT z.id, z.name, COALESCE((SELECT array_agg(zp.peer_zone_id ORDER BY zp.peer_zone_id) FROM zone_peers zp
        JOIN zones pz ON pz.id = zp.peer_zone_id AND pz.is_active WHERE zp.zone_id = z.id), '{}') AS peers
      FROM zones z WHERE z.is_active ORDER BY z.sort_order, z.id`),
  ]);
  return {
    zones: zones.rows.map((z) => ({ id: String(z.id), name: z.name, peerZoneIds: z.peers.map(String) })),
    regions: regions.rows.map((r) => ({ id: String(r.id), name: r.name, color: r.color, zoneId: String(r.zone_id), shift: r.shift })),
    cities: buildAreaTree(areas.rows),
  };
};

// 某個縣市＋行政區屬於哪些群組（名稱）。不在任何規則內（含行政區不屬於該縣市）回傳空陣列。
export const regionsOfArea = async (q, city, district) => {
  const areas = await q(AREA_SQL);
  const tree = buildAreaTree(areas.rows);
  const d = tree.find((c) => c.city === city)?.districts.find((x) => x.district === district);
  return d ? d.regions : [];
};

// 從地址文字找出縣市與行政區（只認 region_areas 規則內的縣市、行政區）。純函式，方便測試。
// 縣市要在地址開頭（可有郵遞區號、「臺」「台」通用、可有空白）；行政區緊接在縣市後面。找不到回傳 null。
const normalizeAddress = (s) => String(s ?? '').replace(/臺/g, '台').replace(/[\s\u3000]/g, '').replace(/^\d{3,6}/, '');
export const parseAddressArea = (address, tree) => {
  const text = normalizeAddress(address);
  if (!text) return null;
  for (const c of tree) {
    const cityName = normalizeAddress(c.city);
    if (!cityName || !text.startsWith(cityName)) continue;
    const rest = text.slice(cityName.length);
    // 行政區名稱較長的優先，避免短名稱先被吃掉
    const hit = [...c.districts]
      .sort((a, b) => b.district.length - a.district.length)
      .find((d) => rest.startsWith(normalizeAddress(d.district)));
    if (hit) return { city: c.city, district: hit.district };
  }
  return null;
};

export const getAreaTree = async (q) => buildAreaTree((await q(AREA_SQL)).rows);
