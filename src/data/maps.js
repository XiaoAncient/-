import { SPAWNS, EXTRACTS, RAID_TIME } from './raid.js';
import { MINE_SPAWNS, MINE_EXTRACTS } from './raid_mine.js';

// 地圖清單。每張地圖：名字、大小、出生點、撤離點、一局多久、說明。地圖本身的生成在 src/sim/mapgen*.js
// id 會存進存檔和連線訊息，永遠不改

export const MAPS = {
  forest: {
    id: 'forest', name: '霧嵐林場', w: 256, h: 256, spawns: SPAWNS, extracts: EXTRACTS, raidTime: RAID_TIME,
    desc: '山上的林場：溪流把地圖切成兩半，霧神祠的祠主、黑沼的霧中人。',
    notes: ['溪流只有淺灘、吊橋、鐵道橋過得去'],
    scavKeys: ['key_radar', 'key_bunker', 'key_sanatorium'], // 少數拾荒者身上有的鑰匙（這張地圖的）
    gearMax: 2, // 新手、刷素材的地圖：Boss 以外的敵人，防彈衣、頭盔最多 2 級（3 級以上只在後面的地圖）
  },
  mine: {
    id: 'mine', name: '黑石礦場', w: 200, h: 200, spawns: MINE_SPAWNS, extracts: MINE_EXTRACTS, raidTime: RAID_TIME,
    desc: '廢棄的礦場山谷：選礦廠的工頭、山上的巨熊、滿是霧屍的坑道。',
    notes: ['東西兩邊是山壁，只有山谷裡走得通', '坑道很窄、很暗，裡面都是霧屍'],
    scavKeys: ['key_magazine', 'key_tunnel'],
  },
};

export const MAP_IDS = Object.keys(MAPS);

// 不認得的 id 一律當成霧嵐林場（存檔、連線收到的資料可能是亂的）
export function mapDef(id) {
  return typeof id === 'string' && Object.hasOwn(MAPS, id) ? MAPS[id] : MAPS.forest;
}

export function cleanMapId(id) {
  return mapDef(id).id;
}
