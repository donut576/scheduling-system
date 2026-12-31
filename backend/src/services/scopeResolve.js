// 登入者可以「看」與「改」哪些群組。純函式，不碰資料庫，方便測試。
//
// 規則（PE 確認）：
//   管理員：全部。
//   副理：自己管的大區底下所有群組；也可以看（並代排班）互看大區的群組。
//   主任：可以「看」自己負責的群組所在的大區（大區 leaderScope 設為 GROUP 時收緊成只有自己的群組）與互看大區（例如北區↔桃竹區）；
//         但排班、任務、客戶與員工資料只能新增、修改自己負責的群組。
// //   其他職位（一般員工等）：只能改自己所屬的群組；但可以「看」互看大區的客戶、班表總覽（不能代排班、不能改對方主檔）。
//
// 回傳：
//   { all: true }
//   或 { regionNames, dataRegionNames }
//     regionNames      — 可以「看」的群組（含互看大區）
//     writeRegionNames — 任務與班表可以新增、修改的群組（副理含互看大區：代排班；主任只有自己負責的群組）
//     dataRegionNames  — 可以修改員工、客戶「主檔資料」的群組（不含互看大區；主任只有自己負責的群組）
// //
// 輸入：
//   role              登入者角色（ADMIN / MANAGER / LEADER / 其他）
//   ownRegionIds      登入者所屬或負責的群組 id
//   managedZoneIds    副理管理的大區 id
//   zones             啟用中的大區 [{ id, leaderScope: 'ZONE'|'GROUP', peerZoneIds: [] }]
//   regions           啟用中的群組 [{ id, name, zoneId }]
export const resolveScope = ({ role, ownRegionIds = [], managedZoneIds = [], zones, regions }) => {
  if (role === 'ADMIN') return { all: true };

  const id = (x) => String(x);
  const own = new Set(ownRegionIds.map(id));
  const zoneById = new Map(zones.map((z) => [id(z.id), z]));
  const namesOf = (pred) => [...new Set(regions.filter(pred).map((r) => r.name))].sort();
  const inZones = (zoneIds) => (r) => zoneIds.has(id(r.zoneId));

  if (role === 'MANAGER') {
    const mine = new Set(managedZoneIds.map(id).filter((z) => zoneById.has(z)));
    const peers = new Set([...mine].flatMap((z) => zoneById.get(z).peerZoneIds.map(id)).filter((z) => zoneById.has(z)));
    const viewNames = namesOf(inZones(new Set([...mine, ...peers])));
    return {
      regionNames: viewNames,
      writeRegionNames: viewNames,
      dataRegionNames: namesOf(inZones(mine)),
    };
  }

  const ownRegions = regions.filter((r) => own.has(id(r.id)));
  if (role !== 'LEADER') {
    const names = namesOf((r) => own.has(id(r.id)));
    // 一般員工等其他職位：主檔資料仍只能改自己的群組，但客戶、班表總覽可以「看」互看大區（跟主任一樣，不能代排班）
    const ownZoneIds = [...new Set(ownRegions.map((r) => id(r.zoneId)))];
    const peers = new Set(
      ownZoneIds.flatMap((z) => zoneById.get(z)?.peerZoneIds.map(id) ?? []).filter((z) => zoneById.has(z)),
    );
    const viewNames = namesOf((r) => own.has(id(r.id)) || peers.has(id(r.zoneId)));
        return { regionNames: viewNames, writeRegionNames: names, dataRegionNames: names };
  }

  // 主任：每個自己的群組所在的大區各自決定「看」的範圍；新增、修改一律只有自己負責的群組
  const ownZoneIds = [...new Set(ownRegions.map((r) => id(r.zoneId)))];
  const wholeZones = new Set(ownZoneIds.filter((z) => (zoneById.get(z)?.leaderScope ?? 'ZONE') === 'ZONE'));
  const inView = (r) => wholeZones.has(id(r.zoneId)) || own.has(id(r.id));
  const peers = new Set(ownZoneIds.flatMap((z) => zoneById.get(z)?.peerZoneIds.map(id) ?? []).filter((z) => zoneById.has(z)));
  const ownNames = namesOf((r) => own.has(id(r.id)));
  return {
    regionNames: namesOf((r) => inView(r) || peers.has(id(r.zoneId))),
    writeRegionNames: ownNames,
    // 早班、晚班群組常涵蓋同樣的行政區（例：北早涵蓋北一晚、北二晚的地區），光看客戶地址分不出來，
    // 所以任務另外依「任務所屬的群組」檢查（taskWrite.js requireTaskGroup）
    writeGroupIds: ownRegions.map((r) => id(r.id)).sort(),
    dataRegionNames: ownNames,
  };
};
