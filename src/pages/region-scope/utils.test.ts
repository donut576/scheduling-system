import { describe, it, expect } from 'vitest';
import { createMockRegionScope } from './mockData';
import {
  areaKey,
  coverageLabel,
  coveredCities,
  diffAreas,
  saveGroupInto,
  unassignedDistricts,
  validateGroup,
} from './utils';

const byName = (name: string) => createMockRegionScope().groups.find((g) => g.name === name)!;

describe('region-scope utils', () => {
  it('coverageLabel：全部涵蓋顯示「全」，否則顯示區數', () => {
    expect(coverageLabel(3, 3)).toBe('全');
    expect(coverageLabel(5, 13)).toBe('5 區');
  });

  it('coveredCities：只列出有行政區的縣市，並帶出總數', () => {
    const cities = coveredCities(byName('桃竹晚').areas);
    expect(cities.map((c) => c.city)).toEqual(['桃園市', '新竹市', '新竹縣', '苗栗縣']);
    const taoyuan = cities.find((c) => c.city === '桃園市')!;
    expect(taoyuan).toMatchObject({ count: 5, total: 13 });
  });

  it('unassignedDistricts：只列出有客戶、又沒被群組涵蓋的行政區', () => {
    const data = createMockRegionScope();
    const list = unassignedDistricts(data.groups, data.customerCounts);
    const cities = list.map((x) => x.city);
    expect(cities).toEqual(['新北市', '基隆市', '桃園市', '宜蘭縣', '花蓮縣', '金門縣']);
    // 台北市中正區、台中市北屯區有客戶但已被群組涵蓋，不列出
    expect(cities).not.toContain('台北市');
    expect(cities).not.toContain('台中市');
    // 沒有客戶的行政區不列出
    expect(list.find((x) => x.city === '宜蘭縣')?.items.map((i) => i.district)).toEqual([
      '宜蘭市',
      '羅東鎮',
    ]);
    expect(list.find((x) => x.city === '宜蘭縣')?.customers).toBe(5);
  });

  it('unassignedDistricts：行政區被群組涵蓋後就不再列出', () => {
    const data = createMockRegionScope();
    const g = { ...byName('北早'), areas: { ...byName('北早').areas, 新北市: ['烏來區'] } };
    const { groups } = saveGroupInto(data.groups, g);
    const list = unassignedDistricts(groups, data.customerCounts);
    expect(list.map((x) => x.city)).not.toContain('新北市');
  });

  it('diffAreas：找出新增與移除的行政區', () => {
    const d = diffAreas({ 台北市: ['中正區', '大同區'] }, { 台北市: ['大同區', '松山區'] });
    expect(d.added).toEqual([areaKey('台北市', '松山區')]);
    expect(d.removed).toEqual([areaKey('台北市', '中正區')]);
  });

  it('saveGroupInto：同大區的群組可共用行政區，不會被移除', () => {
    const { groups } = createMockRegionScope();
    const g = { ...byName('北晚'), areas: { ...byName('北晚').areas, 台北市: ['中正區'] } };
    const res = saveGroupInto(groups, g);
    expect(res.overridden).toEqual([]);
    expect(res.groups.find((x) => x.name === '北中')?.areas['台北市']).toEqual([
      '中正區',
      '萬華區',
    ]);
  });

  it('saveGroupInto：跨大區覆蓋時，從原群組移除並回報被覆蓋的行政區', () => {
    const { groups } = createMockRegionScope();
    // 北早的淡水區改放桃竹晚
    const g = { ...byName('桃竹晚'), areas: { ...byName('桃竹晚').areas, 新北市: ['淡水區'] } };
    const res = saveGroupInto(groups, g);
    expect(res.overridden).toEqual([areaKey('新北市', '淡水區')]);
    expect(res.groups.find((x) => x.name === '北早')?.areas['新北市']).not.toContain('淡水區');
    expect(res.groups.find((x) => x.name === '桃竹晚')?.areas['新北市']).toEqual(['淡水區']);
  });

  it('validateGroup：名稱、主任必填，名稱不可重複', () => {
    const { groups } = createMockRegionScope();
    const base = byName('北早');
    expect(validateGroup(groups, { ...base, name: ' ' }, false)).toBe('請輸入群組名稱');
    expect(validateGroup(groups, { ...base, name: '北晚' }, false)).toBe('已有相同名稱的群組');
    expect(validateGroup(groups, { ...base, leaderIds: [] }, false)).toBeNull(); // 主任可以先不選
    expect(validateGroup(groups, base, false)).toBeNull();
  });

  it('validateGroup：換大區時，不能和原大區其他群組共用行政區', () => {
    const { groups } = createMockRegionScope();
    const north = byName('北晚');
    // 北晚和北早/北中都在北區；先讓北晚共用北中的中正區，再嘗試移到中區
    const draft = { ...north, areas: { ...north.areas, 台北市: ['中正區'] }, zoneId: 'z3' };
    expect(validateGroup(groups, draft, false)).toContain('原大區');
  });
});
