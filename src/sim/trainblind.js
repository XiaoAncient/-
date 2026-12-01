// 火車模式（0.91，B 批）：看不到、聽聲音找人的殭屍（搜刮站；0.92 起車站也是）
//   聽得到：玩家走路、跑步、開門、開槍（最遠 BLIND.gunCap 格）、換彈、爆炸、子彈打在牆上
//   聽不到：蹲著走、揮刀、砍中、翻箱子（user：蹲著走不管多近都聽不到，除非碰到；揮刀也不會引來）
//   碰到（身體貼著）、很近的聲音（BLIND.close 格內）、被打了沒死：撲過去追（交給原本的殭屍 AI 追 BLIND.chase 秒，一直聽到就一直追）
//   遠一點的聲音：走過去看看（到了站著聽幾秒，沒聲音就在附近閒晃）
//   沒發現你的殭屍：近戰偷襲 ×3（暗殺詞條 ×4；combat.js 的 isBackstab）
//   警報屍：聽到附近的聲音、被打了沒死、聽到槍聲，就張嘴尖叫 BLIND.scream 秒：叫完屍潮 BLIND.alarmLeft 秒後就來
//   屍潮來了（時間到、警報響了）：全部恢復成知道人在哪的殭屍（trainloot.js 的 lootZombie：追車外的人、拆窗戶）
import { BLIND } from '../data/train.js';
import { ENEMIES } from '../data/enemies.js';
import { walkTo } from './zombies.js';
import { emitNoise } from './noise.js';

const IGNORE = new Set(['swing', 'meleeHit', 'search']); // 揮刀、砍中、翻箱子：聽不到
const standing = (q) => q && !q.dead && !q.result && !q.downed;

// 大地圖（搜刮站、大站）還是小站：槍聲聽得到的距離不一樣
//   0.99.1 照這一站是哪一種（搜刮站都是大的、車站看 big），不照地圖多寬：掛了車廂的小站會加寬
export function bigMap(world) {
  const L = world.zm?.train?.lootMap;
  if (L) return L.station ? Boolean(L.big) : true;
  return world.map.w >= 100;
}

// 變成看不到、聽聲音的殭屍。mode：idle 站著、look 站著聽、wander 閒晃、go 走去聽到聲音的地方、chase 追人、scream 警報屍在叫
export function makeBlind(world, e, mode = 'idle', gx = e.x, gy = e.y) {
  e.blind = { mode, t: world.time + world.zm.rng.range(BLIND.wander[0], BLIND.wander[1]), gx, gy, until: 0, scream: 0, hitSeen: e.lastHitTime ?? -1, groan: world.zm.rng.range(2, 9) };
  Object.assign(e, { zstate: 'in', hunt: false, bite: null, goal: null, path: null, prog: { x: e.x, y: e.y, t: world.time } });
  return e;
}

// 沒發現人（偷襲算爆擊）
export function unaware(e) {
  return Boolean(e?.blind) && e.blind.mode !== 'chase' && e.blind.mode !== 'scream';
}

// 聽到的聲音（最近的一個）：玩家發出的、聽得到的種類、在範圍內
function heard(world, e) {
  let best = null;
  let bd = Infinity;
  let gun = false; // 有沒有聽到槍聲（警報屍：不管多遠都叫）
  const cap = BLIND.gunCap[bigMap(world) ? 'big' : 'small'];
  for (const n of world.noises) {
    if (IGNORE.has(n.kind) || n.crouch || n.echo) continue;
    const src = world.byId.get(n.sourceId);
    if (n.kind !== 'alarm' && (!src || (src.kind !== 'player' && !(src.tpass && !src.dead)))) continue; // 0.94 乘客的腳步、開門聲也聽得到；1.42.1 汽車警報（沒有人發的）也聽得到
    const r = n.kind === 'gun' ? Math.min(n.radius, cap) : n.radius;
    const d = Math.hypot(n.x - e.x, n.y - e.y);
    if (d > r) continue;
    if (n.kind === 'gun') gun = true;
    if (d < bd) {
      bd = d;
      best = n;
    }
  }
  return best ? { n: best, d: bd, gun } : null;
}

// 貼在身上的人
function touching(world, e) {
  for (const p of world.players) if (standing(p) && Math.hypot(p.x - e.x, p.y - e.y) < e.radius + p.radius + BLIND.touch) return p;
  // 0.94 乘客（躲著的除外）：碰到也會醒
  for (const q of world.entities) if (q.tpass && !q.dead && q.tpass.s !== 'hide' && Math.hypot(q.x - e.x, q.y - e.y) < e.radius + q.radius + BLIND.touch) return q;
  return null;
}

function chase(world, e, x, y) {
  const B = e.blind;
  B.mode = 'chase';
  B.until = world.time + BLIND.chase;
  B.gx = x;
  B.gy = y;
  Object.assign(e, { zstate: 'in', hunt: true, state: 'idle', goal: null, path: null, prog: { x: e.x, y: e.y, t: world.time } });
}

// 警報屍：開始叫（叫完之前打倒就不會響）
function startScream(world, e) {
  e.blind.mode = 'scream';
  e.blind.scream = world.time + BLIND.scream;
  e.bite = null;
  world.events.push({ type: 'zscream', id: e.id, x: e.x, y: e.y });
  world.events.push({ type: 'talarm', go: false, x: e.x, y: e.y });
}

// 警報響了：屍潮提早來（搜刮站：剩 alarmLeft 秒；已經比較少就不變）
function triggerAlarm(world, e) {
  const L = world.zm.train?.loot;
  if (!L || L.horde) return;
  L.started = true;
  L.left = Math.min(L.left, BLIND.alarmLeft);
  if (L.alarm) return; // 已經響過了（第二隻警報屍）：不用再提示一次
  L.alarm = true;
  world.events.push({ type: 'talarm', go: true, x: e.x, y: e.y });
}

// 每一步（zombies.js 的 updateZombie）：看不到的殭屍自己走（回傳 true）；追人的時候交給原本的殭屍 AI（回傳 false）
export function blindZombie(world, e, dt) {
  const B = e.blind;
  if (!B) return false;
  const L = world.zm.train?.loot;
  const now = world.time;
  if (L?.horde) {
    e.blind = null; // 屍潮：大家都知道人在哪
    e.hunt = true;
    e.prog = { x: e.x, y: e.y, t: now }; // 0.91 審查：不然卡住檢查以為卡很久了，馬上拿掉
    return false;
  }
  e.prog = { x: e.x, y: e.y, t: now }; // 看不到、自己在晃的：不算卡住
  const alarm = Boolean(ENEMIES[e.type]?.alarm);
  if (B.mode === 'scream') {
    e.moveSpeed = 0;
    if (now >= B.scream) {
      triggerAlarm(world, e);
      chase(world, e, e.x, e.y);
      B.until = now + BLIND.chase;
      return false;
    }
    return true;
  }
  const hit = (e.lastHitTime ?? -1) > B.hitSeen;
  if (hit) B.hitSeen = e.lastHitTime;
  const toucher = touching(world, e);
  const h = heard(world, e);
  const close = h && (h.d <= BLIND.close || (alarm && (h.d <= BLIND.alarmHear || h.gun)));
  if (hit || toucher || close) {
    if (alarm) {
      startScream(world, e);
      return true;
    }
    const s = toucher ?? h?.n ?? world.byId.get(e.lastHitBy) ?? e;
    chase(world, e, s.x, s.y);
  } else if (h) {
    if (B.mode === 'chase') {
      B.until = now + BLIND.chase; // 一直聽到：一直追
      B.gx = h.n.x;
      B.gy = h.n.y;
    } else {
      B.mode = 'go';
      B.gx = h.n.x;
      B.gy = h.n.y;
      B.since = now;
    }
  }
  if (B.mode === 'chase') {
    if (e.grab || e.hook || e.grabW || e.leapS) B.until = Math.max(B.until, now + 0.5); // 0.91 審查：抓著、勾著人、正要撲的：先不放（交給原本的 AI 放開）
    if (now < B.until) return false; // 原本的殭屍 AI 追（只追車外的人）
    // 跟丟了：走去最後聽到的地方看看
    Object.assign(e, { hunt: false, bite: null, goal: null, path: null });
    B.mode = 'go';
    B.since = now;
  }
  e.zstate = 'in';
  e.hunt = false;
  const bx = e.x;
  const by = e.y;
  B.groan -= dt;
  if (B.groan <= 0) {
    B.groan = world.zm.rng.range(5, 11);
    emitNoise(world, e.x, e.y, 10, 'groan', e.id); // 平常的低吼：聽得到就知道附近有
  }
  if (B.mode === 'go' || B.mode === 'wander') {
    if (Math.hypot(B.gx - e.x, B.gy - e.y) > 0.6 && !stuck(world, e)) {
      if (B.mode === 'wander') e.speed *= BLIND.wanderSpeed;
      walkTo(world, e, B.gx, B.gy, dt);
    } else {
      B.mode = B.mode === 'go' ? 'look' : 'idle';
      B.t = now + (B.mode === 'look' ? world.zm.rng.range(BLIND.look[0], BLIND.look[1]) : world.zm.rng.range(BLIND.wander[0], BLIND.wander[1]));
    }
  } else if (now >= B.t) {
    // 站夠了：在附近閒晃一小段
    const a = world.zm.rng.range(0, Math.PI * 2);
    const r = world.zm.rng.range(BLIND.wanderDist[0], BLIND.wanderDist[1]);
    const x = e.x + Math.cos(a) * r;
    const y = e.y + Math.sin(a) * r;
    if (world.map.getBlock(Math.floor(x), Math.floor(y)) === 0) {
      B.mode = 'wander';
      B.gx = x;
      B.gy = y;
      B.since = now;
    } else B.t = now + 1;
  }
  e.moveSpeed = Math.hypot(e.x - bx, e.y - by) / dt;
  return true;
}

// 走不到（卡住超過幾秒）：放棄，就地站著
function stuck(world, e) {
  const B = e.blind;
  B.since ??= world.time;
  if (world.time - B.since > BLIND.giveUp) {
    B.since = world.time;
    return true;
  }
  return false;
}
