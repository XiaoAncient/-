import { F, B } from '../../src/sim/tiles.js';
import { Minimap } from '../../src/render/minimap.js';

// 小地圖：畫法、箭頭、標記都是原版的，只換配色。顏色只留幾種，牆是黑色墨線，像手畫的地圖
const TREES = [58, 74, 46];
const FLOOR = {
  [F.GRASS]: [84, 102, 62],
  [F.DIRT]: [134, 108, 76],
  [F.GRAVEL]: [158, 150, 126],
  [F.WOOD]: [196, 164, 112],
  [F.CONCRETE]: [178, 172, 150],
  [F.WATER]: [84, 128, 146],
  [F.RAIL]: [120, 110, 96],
  [F.PLANK]: [196, 164, 112],
  [F.ASPHALT]: [112, 110, 102],
};
const INK = [21, 20, 15];
const BLOCK = {
  [B.WALL]: INK, [B.CAVE]: INK, [B.FENCE]: INK, [B.ROOF]: INK, [B.VOID]: INK,
  [B.WINDOW]: [132, 172, 184],
  [B.DOOR]: [224, 182, 76], [B.DOOR_OPEN]: [224, 182, 76], [B.LOCKED]: [184, 84, 58],
  [B.TREE]: TREES,
  [B.ROCK]: [140, 138, 126],
  [B.DEEP]: [52, 88, 108],
  [B.BARRIER]: [204, 176, 104], [B.BARRIER_DMG]: [204, 176, 104],
  [B.WRECK]: [160, 92, 62],
};
// 有東西擋著、但清單沒寫的（箱子、家具）照地板畫
export const tileColor = (map, i) => BLOCK[map.block[i]] ?? FLOOR[map.floor[i]] ?? INK;

export class InkMap extends Minimap {
  setWorld(world) {
    super.setWorld(world);
    const { map } = world;
    const img = this.baseCtx.createImageData(map.w, map.h);
    for (let i = 0; i < map.w * map.h; i++) img.data.set([...tileColor(map, i), 255], i * 4);
    this.baseCtx.putImageData(img, 0, 0);
  }

  repaint(map) {
    for (const i of map.miniChanges) {
      this.baseCtx.fillStyle = `rgb(${tileColor(map, i)})`;
      this.baseCtx.fillRect(i % map.w, Math.floor(i / map.w), 1, 1);
    }
    map.miniChanges.length = 0;
  }
}
