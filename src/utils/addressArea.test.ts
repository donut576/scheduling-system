import { describe, it, expect } from 'vitest';
import { parseAddressArea } from './addressArea';

const cities = [
  {
    city: '台北市',
    districts: [
      { district: '內湖區', regions: ['北早'] },
      { district: '信義區', regions: ['北早'] },
    ],
  },
  { city: '新北市', districts: [{ district: '板橋區', regions: ['北早'] }] },
  { city: '嘉義市', districts: [{ district: '東區', regions: ['嘉義'] }] },
];

describe('parseAddressArea', () => {
  it('從地址開頭抓出縣市與行政區', () => {
    expect(parseAddressArea('台北市內湖區瑞光路588號', cities)).toEqual({
      city: '台北市',
      district: '內湖區',
    });
  });

  it('「臺」「台」通用，也可以有空白與郵遞區號', () => {
    expect(parseAddressArea('114 臺北市 內湖區瑞光路588號', cities)).toEqual({
      city: '台北市',
      district: '內湖區',
    });
    expect(parseAddressArea('嘉義市東區中山路550號', cities)).toEqual({
      city: '嘉義市',
      district: '東區',
    });
  });

  it('不在服務轄區、縣市或行政區不完整、沒有地址：回 null', () => {
    expect(parseAddressArea('高雄市前鎮區成功路1號', cities)).toBeNull();
    expect(parseAddressArea('台北市', cities)).toBeNull();
    expect(parseAddressArea('台北市大安區信義路1號', cities)).toBeNull(); // 大安區不在清單
    expect(parseAddressArea('', cities)).toBeNull();
    expect(parseAddressArea(undefined, cities)).toBeNull();
    expect(parseAddressArea('台北市內湖區', undefined)).toBeNull();
  });

  it('縣市不在開頭（例如地址中間才出現）不算', () => {
    expect(parseAddressArea('內湖區台北市瑞光路', cities)).toBeNull();
  });
});
