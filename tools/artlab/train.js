// 火車模式的美術實驗：畫面入口。?view=scene|zoom|drive|map  ?time=day|dusk
import { buildSprites } from '/src/render/sprites.js';
import { STATION_LIGHTS, stationBase,  W, H, OUT, cache, rgb, mix, COOL, WARM, ramp, BAYER, bayer, clamp, LX, LY, LZ, vnoise, fbm, Buf, GRASS, DIRT, BALLAST, WOOD, PLANK, OX, STEEL, GREEN, BLACK, BRASS, BURLAP, OLIVE, CONC, ROOF, GLASS, COAL, SMOKE, BLOOD, grass, ballast, track, roof, platform, crate, barrel, bush, lampPost, bench, sign, waterTower, sideWall, windowAt, endWall, diamondPlate, woodFloor, aoBelow, aoRight, bed, workbench, stove, rug, sandbagRow, steelShields, turret, searchlight, coalPile, buffer, CY, TY, trainShadow, wagonLiving, gangway, flatcar, tender, cylinderBand, locomotive, smoke, blood, fence, deadTree, puddle, lighting, refinedSoldier, refinedZombie } from './art.js';

const q = new URLSearchParams(location.search);
const VIEW = q.get('view') ?? 'scene';
const TIME = q.get('time') ?? 'day';

// ---------- 組起來 ----------
function drawScene(sprites) {
  const b = new Buf(W, H);
  stationBase(b);

  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const g = cv.getContext('2d');
  g.imageSmoothingEnabled = false;
  const img = g.createImageData(W, H);
  img.data.set(b.d);
  g.putImageData(img, 0, 0);
  // 站牌的字
  g.font = '11px Cubic';
  g.fillStyle = '#e8e4d8';
  g.textBaseline = 'top';
  g.fillText('林場站', 233, 50);

  const put = (spr, x, y, a) => {
    g.drawImage(sprites.charShadow, Math.round(x - 7 + 2), Math.round(y - 5 + 3));
    g.save();
    g.translate(Math.round(x), Math.round(y));
    g.rotate(a);
    g.drawImage(spr, -10, -10);
    g.restore();
  };
  g.drawImage(sprites.corpse.zombie, 290, 246);
  put(sprites.soldier.pc0.rifle, 74, CY + 2, 0.15);
  put(sprites.soldier.pc1.rifle, 272, CY + 16, 0.75);
  put(sprites.soldier.pc2.shotgun, 258, 82, 1.45);
  put(sprites.soldier.pc3.pistol, 506, CY - 2, 0);
  put(sprites.beast.zombie[0], 92, 268, -1.5);
  put(sprites.beast.runner[1], 166, 290, -1.3);
  put(sprites.beast.zombie[1], 236, 318, -1.7);
  put(sprites.beast.bloater[0], 336, 330, -1.6);
  put(sprites.beast.zombie[0], 420, 262, -2.0);
  put(sprites.beast.spitter[1], 546, 300, -2.3);
  put(sprites.beast.crawler[0], 452, 236, -2.4);

  const after = new Buf(W, H, g.getImageData(0, 0, W, H).data);
  smoke(after, 604, CY);
  lighting(after, TIME);
  const img2 = g.createImageData(W, H);
  img2.data.set(after.d);
  g.putImageData(img2, 0, 0);
  return cv;
}

function show(cv, w, h) {
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  document.body.appendChild(out);
  const g = out.getContext('2d');
  g.imageSmoothingEnabled = false;
  return g;
}

async function main() {
  try {
    await document.fonts.load('11px Cubic');
  } catch {}
  const sprites = buildSprites();
  // 其他畫面：各自的檔案，畫出 640×360，放大 2 倍
  const other = { drive: './drive.js', map: './routemap.js', night: './night.js', build: './build.js', tunnel: './tunnel.js', boss: './boss.js', loot: './loot.js', depot: './depot.js' }[VIEW];
  if (other) {
    const mod = await import(other);
    const cv = mod.render(sprites, TIME);
    const g = show(cv, W * 2, H * 2);
    g.drawImage(cv, 0, 0, W * 2, H * 2);
    return;
  }
  const scene = drawScene(sprites);
  if (VIEW === 'scene') {
    const g = show(scene, W * 2, H * 2);
    g.drawImage(scene, 0, 0, W * 2, H * 2);
    return;
  }
  // 放大看細節＋角色比較
  const g = show(scene, 1280, 900);
  g.fillStyle = '#121316';
  g.fillRect(0, 0, 1280, 900);
  g.drawImage(scene, 168, 112, 320, 130, 0, 0, 1280, 520);
  g.font = '22px Cubic';
  g.fillStyle = '#c8c4b8';
  g.textBaseline = 'top';
  g.fillText('現在的畫法', 40, 560);
  g.fillText('精細版', 40, 730);
  const now = [sprites.soldier.pc0.rifle, sprites.beast.zombie[0], sprites.beast.runner[0]];
  const fine = [
    refinedSoldier('#5d6541'),
    refinedZombie('#4a4f44', '#7f8f6c', '#26261e'),
    refinedZombie('#5c3430', '#8f8a6a', '#1a1410'),
  ];
  const cell = (spr, x, y) => {
    g.fillStyle = '#2d3826';
    g.fillRect(x - 10, y - 10, 25 * 6 + 20, 20 * 6 + 20);
    g.drawImage(spr, x, y, 25 * 6, 20 * 6);
  };
  now.forEach((s, i) => cell(s, 220 + i * 190, 560));
  fine.forEach((s, i) => cell(s, 220 + i * 190, 730));
  g.font = '18px Cubic';
  g.fillStyle = '#8a877e';
  g.fillText('（遊戲裡的大小：放大 2 倍）', 860, 560);
  now.forEach((s, i) => g.drawImage(s, 860 + i * 60, 600, 50, 40));
  fine.forEach((s, i) => g.drawImage(s, 860 + i * 60, 770, 50, 40));
}
main();
