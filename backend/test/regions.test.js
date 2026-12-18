import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAreaTree, parseAddressArea } from '../src/services/regions.js';
import { restrictionsFrom } from '../src/services/customerWrite.js';
import { WHOLE_CITY_DISTRICTS } from '../src/data/districts.js';

test('縣市行政區：部分行政區的縣市只列出規則內的區，並合併多個群組', () => {
  const tree = buildAreaTree([
    { city: '台北市', district: '士林區', region: '北一晚' },
    { city: '台北市', district: '士林區', region: '北早' },
    { city: '台北市', district: '大安區', region: '北二晚' },
  ]);
  assert.deepEqual(tree, [{ city: '台北市', districts: [
    { district: '士林區', regions: ['北一晚', '北早'] },
    { district: '大安區', regions: ['北二晚'] },
  ] }]);
});

test('縣市行政區：整個縣市的規則展開成該縣市所有行政區', () => {
  const tree = buildAreaTree([{ city: '嘉義市', district: null, region: '嘉義早' }]);
  assert.deepEqual(tree[0].districts.map((d) => d.district), ['東區', '西區']);
  assert.deepEqual(tree[0].districts[0].regions, ['嘉義早']);
});

test('縣市行政區：縣市由北到南排序，行政區清單數量正確', () => {
  const tree = buildAreaTree([
    { city: '台南市', district: null, region: '南區早' },
    { city: '台北市', district: '士林區', region: '北早' },
    { city: '基隆市', district: null, region: '北早' },
  ]);
  assert.deepEqual(tree.map((c) => c.city), ['台北市', '基隆市', '台南市']);
  const n = Object.fromEntries(Object.entries(WHOLE_CITY_DISTRICTS).map(([k, v]) => [k, v.length]));
  assert.deepEqual(n, { 基隆市: 7, 台中市: 29, 彰化縣: 26, 南投縣: 13, 雲林縣: 20, 嘉義市: 2, 嘉義縣: 18, 台南市: 37, 高雄市: 38, 屏東縣: 33, 台東縣: 16, 澎湖縣: 6 });
  for (const list of Object.values(WHOLE_CITY_DISTRICTS)) assert.equal(new Set(list).size, list.length);
});

test('證照限制（可複選）：前端傳證照清單時整理成限制清單，空清單＝無', () => {
  assert.deepEqual(restrictionsFrom({ requiredLicenses: ['NONE'] }), []);
  assert.deepEqual(restrictionsFrom({ requiredLicenses: ['SAFETY_6HR'] }), ['SAFETY_6HR']);
  assert.deepEqual(restrictionsFrom({ requiredLicenses: ['SAFETY_6HR', 'PROFESSIONAL'] }), ['PROFESSIONAL', 'SAFETY_6HR']);
  assert.deepEqual(restrictionsFrom({ licenseRestrictions: ['CUSTOM', 'PROFESSIONAL', 'CUSTOM'] }), ['PROFESSIONAL', 'CUSTOM']);
  assert.deepEqual(restrictionsFrom({ licenseRestrictions: ['NONE'] }), []);
  assert.deepEqual(restrictionsFrom({ licenseRestriction: 'CUSTOM', requiredLicenses: [] }), ['CUSTOM']);
  assert.equal(restrictionsFrom({}), undefined);
});

test('證照限制：只填「其他」說明時視為自訂（CUSTOM），可和證照並存', () => {
  assert.deepEqual(restrictionsFrom({ requiredLicenses: [], licenseRestrictionNote: '需要消防證照' }), ['CUSTOM']);
  assert.deepEqual(restrictionsFrom({ requiredLicenses: ['PROFESSIONAL'], licenseRestrictionNote: '需要消防證照' }), ['PROFESSIONAL', 'CUSTOM']);
});

test('地址解析縣市行政區：臺／台通用、可有郵遞區號與空白、長的行政區名稱優先', () => {
  const tree = buildAreaTree([
    { city: '台北市', district: '內湖區', region: '北早' },
    { city: '台北市', district: '信義區', region: '北早' },
    { city: '新北市', district: '新店區', region: '北早' },
    { city: '新北市', district: '新區', region: '北早' },
    { city: '嘉義市', district: null, region: '嘉義' },
  ]);
  assert.deepEqual(parseAddressArea('台北市內湖區瑞光路588號', tree), { city: '台北市', district: '內湖區' });
  assert.deepEqual(parseAddressArea('106 臺北市 信義區 市府路45號', tree), { city: '台北市', district: '信義區' });
  assert.deepEqual(parseAddressArea('新北市新店區中興路三段70號', tree), { city: '新北市', district: '新店區' });
  assert.deepEqual(parseAddressArea('嘉義市西區中山路550號', tree), { city: '嘉義市', district: '西區' });
});

test('地址解析縣市行政區：不在服務轄區、縣市不在開頭、空白都回傳 null', () => {
  const tree = buildAreaTree([{ city: '台北市', district: '內湖區', region: '北早' }]);
  assert.equal(parseAddressArea('台北市大安區信義路二段194號', tree), null); // 行政區不在規則內
  assert.equal(parseAddressArea('高雄市前鎮區成功路1號', tree), null);
  assert.equal(parseAddressArea('瑞光路588號 台北市內湖區', tree), null);
  assert.equal(parseAddressArea('', tree), null);
  assert.equal(parseAddressArea(undefined, tree), null);
});
