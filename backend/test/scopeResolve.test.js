import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveScope } from '../src/services/scopeResolve.js';

// 大區 1 北區、2 桃竹區（互看）、3 中區、4 嘉義區（中區與嘉義各自管理）
const zones = [
  { id: 1, leaderScope: 'ZONE', peerZoneIds: [2] },
  { id: 2, leaderScope: 'ZONE', peerZoneIds: [1] },
  { id: 3, leaderScope: 'ZONE', peerZoneIds: [] },
  { id: 4, leaderScope: 'ZONE', peerZoneIds: [] },
];
const regions = [
  { id: 11, name: '北早', zoneId: 1 }, { id: 12, name: '北中', zoneId: 1 }, { id: 13, name: '北晚', zoneId: 1 },
  { id: 21, name: '桃一早', zoneId: 2 }, { id: 22, name: '桃竹晚', zoneId: 2 },
  { id: 31, name: '中早', zoneId: 3 }, { id: 32, name: '中晚', zoneId: 3 },
  { id: 41, name: '嘉義', zoneId: 4 },
];
const base = { zones, regions };

test('範圍：管理員看全部', () => {
  assert.deepEqual(resolveScope({ ...base, role: 'ADMIN' }), { all: true });
});

test('範圍：副理只看自己管的大區（中區＋嘉義），不再是全部', () => {
  const s = resolveScope({ ...base, role: 'MANAGER', managedZoneIds: [3, 4] });
  assert.deepEqual(s.regionNames, ['中早', '中晚', '嘉義']);
  assert.deepEqual(s.dataRegionNames, ['中早', '中晚', '嘉義']);
});

test('範圍：副理管北區時，也能看並代排班桃竹區，但主檔資料只能改北區', () => {
  const s = resolveScope({ ...base, role: 'MANAGER', managedZoneIds: [1] });
  assert.deepEqual(s.regionNames, ['北中', '北早', '北晚', '桃一早', '桃竹晚']);
  assert.deepEqual(s.dataRegionNames, ['北中', '北早', '北晚']);
    assert.deepEqual(s.writeRegionNames, ['北中', '北早', '北晚', '桃一早', '桃竹晚']); // 副理可代排班互看大區
});

test('範圍：沒有管任何大區的副理什麼都看不到', () => {
    assert.deepEqual(resolveScope({ ...base, role: 'MANAGER', managedZoneIds: [] }),
    { regionNames: [], writeRegionNames: [], dataRegionNames: [] });
});

test('範圍：主任負責一個群組，可看同大區所有群組，但只能改自己負責的群組', () => {
  const s = resolveScope({ ...base, role: 'LEADER', ownRegionIds: [31] });
  assert.deepEqual(s.regionNames, ['中早', '中晚']);
  assert.deepEqual(s.writeRegionNames, ['中早']);
  assert.deepEqual(s.dataRegionNames, ['中早']);
});

test('範圍：北區主任也能看桃竹區（互看），但排班與主檔資料都只能改自己負責的群組', () => {
  const s = resolveScope({ ...base, role: 'LEADER', ownRegionIds: [13] });
  assert.deepEqual(s.regionNames, ['北中', '北早', '北晚', '桃一早', '桃竹晚']);
  assert.deepEqual(s.writeRegionNames, ['北晚']);
  assert.deepEqual(s.dataRegionNames, ['北晚']);
});

test('範圍：中區、嘉義各自查看，不互相看', () => {
  assert.deepEqual(resolveScope({ ...base, role: 'LEADER', ownRegionIds: [41] }).regionNames, ['嘉義']);
  assert.ok(!resolveScope({ ...base, role: 'LEADER', ownRegionIds: [31] }).regionNames.includes('嘉義'));
});

test('範圍：大區設成只看自己的群組後，主任看不到同大區其他群組，互看大區仍可看', () => {
  const tight = zones.map((z) => (z.id === 1 ? { ...z, leaderScope: 'GROUP' } : z));
  const s = resolveScope({ ...base, zones: tight, role: 'LEADER', ownRegionIds: [11] });
  assert.deepEqual(s.regionNames, ['北早', '桃一早', '桃竹晚']);
  assert.deepEqual(s.dataRegionNames, ['北早']);
});

test('範圍：同時負責兩個大區的群組時，範圍是兩個大區的聯集', () => {
  const s = resolveScope({ ...base, role: 'LEADER', ownRegionIds: [31, 41] });
  assert.deepEqual(s.regionNames, ['中早', '中晚', '嘉義']);
});

test('範圍：一般員工只看自己的群組（沒有互看大區時）；沒有群組什麼都看不到', () => {
    assert.deepEqual(resolveScope({ ...base, role: 'STAFF', ownRegionIds: [32] }),
    { regionNames: ['中晚'], writeRegionNames: ['中晚'], dataRegionNames: ['中晚'] });
  assert.deepEqual(resolveScope({ ...base, role: 'STAFF', ownRegionIds: [] }),
    { regionNames: [], writeRegionNames: [], dataRegionNames: [] });});

test('範圍：一般員工也能看（但不能代排班、不能改）互看大區的客戶與班表總覽；不會像主任一樣拿到整個大區', () => {
  const s = resolveScope({ ...base, role: 'STAFF', ownRegionIds: [13] });
  assert.deepEqual(s.regionNames, ['北晚', '桃一早', '桃竹晚']);
  assert.deepEqual(s.dataRegionNames, ['北晚']);
});

test('範圍：已停用的群組（不在 regions 清單）不會出現', () => {
  const s = resolveScope({ ...base, regions: regions.filter((r) => r.id !== 32), role: 'LEADER', ownRegionIds: [31, 32] });
  assert.deepEqual(s.regionNames, ['中早']);
});
