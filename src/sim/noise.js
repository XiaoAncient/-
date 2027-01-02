import { NOISE } from '../config.js';
import { SOUNDPROOF, B } from './tiles.js';
import { lineClear } from './visibility.js';
import { zoneOf } from './zones.js';

// 聲音事件：腳步、槍聲、開門…都在這裡產生。
// NPC 的聽覺和玩家畫面上的聲音提示都讀同一份資料。

export function emitNoise(world, x, y, radius, kind, sourceId, echo = false) {
  const n = { id: ++world.noiseSeq, x, y, radius, kind, sourceId, time: world.time, zone: zoneOf(world, x, y) };
  if (echo) n.echo = true;
  world.noises.push(n);
  world.events.push({ type: 'noise', noise: n });
  if (!echo && world.zones?.length) (world.echo ?? echoNoise)(world, n); // echo：第一人稱的大樓自己算（demo/fps/fstack.js）
  return n;
}

// 大樓（市區）：裡面的聲音從大門傳到外面、傳到其他樓層；外面的聲音從大門傳進 1 樓。傳過去的聲音小一半（不會再傳）
// 城市下水道（0.57）：很大一片，有好幾個出口：聲音照距離從附近的人孔傳上去、街上的聲音照距離從人孔傳下來；人孔蓋鎖著就傳不過去
export const ECHO = 0.5;
function closedManhole(world, p) {
  const q = world.portals[p.link];
  return p.kind === 'manhole' && (world.map.getBlock(p.x, p.y) === B.MANHOLE_LOCKED || (q !== undefined && world.map.getBlock(q.x, q.y) === B.MANHOLE_LOCKED));
}
export function echoNoise(world, n) {
  if (n.zone && world.zones[n.zone - 1]?.building === 'sewer') {
    for (const p of world.portals) {
      if (p.zone !== n.zone || closedManhole(world, p)) continue;
      const r = (n.radius - Math.hypot(p.ax - n.x, p.ay - n.y)) * ECHO;
      if (r < 3) continue;
      const q = world.portals[p.link];
      emitNoise(world, q.ax, q.ay, r, n.kind, n.sourceId, true);
    }
    return;
  }
  if (n.zone) {
    const z = world.zones[n.zone - 1];
    const r = n.radius * ECHO;
    if (r < 3) return;
    emitNoise(world, z.anchor.x, z.anchor.y, r, n.kind, n.sourceId, true);
    world.zones.forEach((o, i) => {
      if (i + 1 !== n.zone && o.building === z.building) emitNoise(world, o.x + o.w / 2, o.y + o.h / 2, r, n.kind, n.sourceId, true);
    });
    return;
  }
  for (const p of world.portals) {
    if (p.zone !== 0 || closedManhole(world, p)) continue;
    const r = (n.radius - Math.hypot(p.ax - n.x, p.ay - n.y)) * ECHO;
    if (r < 3) continue;
    const q = world.portals[p.link];
    emitNoise(world, q.ax, q.ay, r, n.kind, n.sourceId, true);
  }
}

// 隔著牆、門、窗，聲音只傳一半遠。mul / max：聽的人的聽力倍率與上限（拾荒者用）
export function canHear(world, n, x, y, mul = 1, max = Infinity) {
  if ((n.zone ?? 0) !== zoneOf(world, x, y)) return false; // 大樓裡外、不同樓層：只聽得到傳過來的
  const r = Math.min(n.radius * mul, max);
  const d = Math.hypot(x - n.x, y - n.y);
  if (d > r) return false;
  if (d <= r * 0.5) return true;
  return lineClear(world.map, SOUNDPROOF, n.x, n.y, x, y);
}

// 玩家（畫面上的聲音、漣漪）聽得比 NPC 遠：腳步聲 2 倍，開門、換彈、搜東西、揮刀、野獸叫聲 1.5 倍（狗叫 1.6 倍），子彈打牆 1.3 倍。NPC 的聽力不變
// 連線時房主也照這個距離轉送聲音
export const PLAYER_HEARING = { step: 2, door: 1.5, reload: 1.5, search: 1.5, swing: 1.5, meleeHit: 1.5, impact: 1.3, bark: 1.6, groan: 1.5, roar: 1.5, shriek: 1.5 };
export function playerHearMul(kind) {
  return PLAYER_HEARING[kind] ?? 1;
}

// 很小聲的槍（消音槍、弩，槍聲 6 格以下）：沒有槍口火光；被打的人沒看到你時，只知道大概從哪個方向來
export const QUIET_SHOT = 6;
// 大概的方向：真正的方向左右偏最多 35 度，距離只知道 5～10 成
export const QUIET_FUZZ = { angle: (35 * Math.PI) / 180, dist: [0.5, 1] };
// 敵人倒地的聲音：拾荒者、傭兵 4 格內聽得到（他們的聽力是一半），旁邊的同伴會過來看
export const DEATH_THUD = 8;

// 只保留最近 0.5 秒的聲音，給這段時間內更新到的 NPC 處理
export function pruneNoises(world) {
  const cutoff = world.time - 0.5;
  let k = 0;
  for (const n of world.noises) if (n.time >= cutoff) world.noises[k++] = n;
  world.noises.length = k;
}

// 每走一段距離發出一次腳步聲
export function stepNoise(world, e, moved, radius) {
  if (radius <= 0 || moved <= 0) return;
  e.stepAcc = (e.stepAcc || 0) + moved;
  if (e.stepAcc >= NOISE.stride) {
    e.stepAcc -= NOISE.stride;
    const n = emitNoise(world, e.x, e.y, radius, 'step', e.id);
    if (e.crouching) n.crouch = true; // 蹲著走：NPC 不理會（別的玩家還是聽得到一點）
  }
}
