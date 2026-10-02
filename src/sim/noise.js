import { NOISE } from '../config.js';
import { SOUNDPROOF } from './tiles.js';
import { lineClear } from './visibility.js';

// 聲音事件：腳步、槍聲、開門…都在這裡產生。
// NPC 的聽覺和玩家畫面上的聲音提示都讀同一份資料。

export function emitNoise(world, x, y, radius, kind, sourceId) {
  const n = { id: ++world.noiseSeq, x, y, radius, kind, sourceId, time: world.time };
  world.noises.push(n);
  world.events.push({ type: 'noise', noise: n });
  return n;
}

// 隔著牆、門、窗，聲音只傳一半遠。mul / max：聽的人的聽力倍率與上限（拾荒者用）
export function canHear(world, n, x, y, mul = 1, max = Infinity) {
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
