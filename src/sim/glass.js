// 搶劫模式（0.70）：窗戶會被子彈、爆炸打破，打破的窗戶翻得過去（玩家、警察都會翻；翻的速度在 player.js、tiles.js）。
// 打破玻璃的聲音和打破珠寶櫃一樣大（聽到的人會過來看）；地圖的格子改了會自己同步給加入的人
import { B, BULLETPROOF } from './tiles.js';
import { emitNoise } from './noise.js';
import { lineClear } from './visibility.js';
import { STEALTH, CLIMB } from '../data/heist.js';

export function breakGlass(world, x, y, by) {
  if (!world.hs || world.map.getBlock(x, y) !== B.WINDOW) return false;
  world.map.setBlock(x, y, B.WINDOW_BROKEN);
  emitNoise(world, x + 0.5, y + 0.5, STEALTH.smash, 'impact', by);
  world.events.push({ type: 'hsGlass', x: x + 0.5, y: y + 0.5 });
  return true;
}

// 子彈這一步飛過的窗戶（窗戶不擋子彈：飛過去的時候打破）
export function glassAlong(world, x0, y0, dx, dy, dist, by) {
  if (!world.hs) return;
  let lx = -1;
  let ly = -1;
  for (let t = 0; t <= dist; t += 0.2) {
    const x = Math.floor(x0 + dx * t);
    const y = Math.floor(y0 + dy * t);
    if (x === lx && y === ly) continue;
    lx = x;
    ly = y;
    if (world.map.getBlock(x, y) === B.WINDOW) breakGlass(world, x, y, by);
  }
}

// 爆炸：範圍（× CLIMB.blast）內、中間沒有牆擋住的窗戶
export function glassNear(world, cx, cy, radius, by) {
  if (!world.hs) return;
  const r = radius * CLIMB.blast;
  const R = Math.ceil(r);
  for (let y = Math.floor(cy) - R; y <= Math.floor(cy) + R; y++) {
    for (let x = Math.floor(cx) - R; x <= Math.floor(cx) + R; x++) {
      if (world.map.getBlock(x, y) !== B.WINDOW || Math.hypot(x + 0.5 - cx, y + 0.5 - cy) > r) continue;
      if (lineClear(world.map, BULLETPROOF, cx, cy, x + 0.5, y + 0.5)) breakGlass(world, x, y, by);
    }
  }
}
