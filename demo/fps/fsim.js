// 第一人稱原型：遊戲邏輯（固定每秒 60 步，不碰畫面、聲音）。地圖、碰撞、尋路、槍的數值都用遊戲本體的
import { generateMap } from '../../src/sim/mapgen.js';
import { B, FLOOR_INFO, BLOCK_INFO, SOUNDPROOF } from '../../src/sim/tiles.js';
import { moveCircle, circleOverlapsTile } from '../../src/sim/collision.js';
import { findPath, walkableLine } from '../../src/sim/pathfind.js';
import { lineClear } from '../../src/sim/visibility.js';
import { Rng, hash2 } from '../../src/sim/rng.js';
import { WEAPONS, headshotMult } from '../../src/data/items.js';
import { PLAYER, NOISE, NPC, NPC_SKILL } from '../../src/config.js';
import { AWARE, DT, BODY, GORE, GUNPLAY, IMPULSE, LOADOUT, MOVES, LINES, PLAYER_FP, RECOIL, RELOAD, SAY, SCAV, SPAWN_FIGHT, TUNE, WHIZ } from './fdata.js';
import { findRoofs, rayWorld, rayBody, canSee, headOf, poseOf } from './fray.js';

const RAD = Math.PI / 180;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
export const PITCH_MAX = 88 * RAD;

export function gauss(rng) {
  return Math.sqrt(-2 * Math.log(1 - rng.float())) * Math.cos(2 * Math.PI * rng.float());
}

// 看的方向（yaw：0 往東、順時針；pitch：往上是正的）
export function dirOf(yaw, pitch) {
  const c = Math.cos(pitch);
  return { x: Math.cos(yaw) * c, y: Math.sin(yaw) * c, z: Math.sin(pitch) };
}

export const emptyCmd = () => ({ fwd: 0, side: 0, sprint: false, aiming: false, fire: false, firePressed: false, crouch: false, prone: false, lean: 0, use: false, reload: false, slot: -1, yaw: null, pitch: null });
const newGun = (id) => ({ id, mag: WEAPONS[id].mag });

export function createWorld(seed, spawn = SPAWN_FIGHT, tune = TUNE) {
  const gen = generateMap(seed);
  const w = {
    seed, tune, map: gen.map, roof: findRoofs(gen.map), rng: new Rng(seed ^ 0x51f0),
    landmarks: [...gen.landmarks, ...gen.buildings.map((b) => ({ name: b.name, x: b.x + b.w / 2, y: b.y + b.h / 2, raw: true }))],
    time: 0, pathBudget: 2, bullets: [], events: [], enemies: [], kills: 0, heads: 0, shots: 0, hits: 0,
    dirty: [], // 改過的格子（開關門），畫面照這個重畫
  };
  const s = openSpot(gen.map, spawn.x, spawn.y);
  w.player = {
    id: 0, x: s.x, y: s.y, px: s.x, py: s.y, yaw: -Math.PI / 2, pitch: 0, vx: 0, vy: 0, radius: PLAYER.radius,
    hp: PLAYER.hp, maxHp: PLAYER.hp, crouching: false, prone: false, stanceT: 0, lean: 0, leanOff: 0, pleanOff: 0, leanDrop: 0, eye: BODY.stand.eye, peye: BODY.stand.eye, stamina: PLAYER.staminaMax, tired: false, staminaT: 0,
    guns: LOADOUT.map(newGun), slot: 1, fireCd: 0, reloadT: 0, reloadDur: 1, reloadEmpty: false, shellFirst: false, cycle: 0, switchT: 0, bloom: 0, aim: 0,
    kick: 0, kickV: 0, kickYaw: 0, kickYawV: 0, push: 0, pushV: 0, kickW: 15, climb: [0, 0], turn: [0, 0], // 後座力：會彈回來的（kick）、不會回來的（climb → turn，由畫面加到看的方向）
    eyeV: 0, was: null, // was：上一步的樣子（畫面在兩步之間補動作用）
    hurtT: 99, step: 0, moving: false, sprinting: false, dead: false,
  };
  let id = 1;
  for (const n of gen.npcSpawns) {
    if (n.type) continue; // 原型只有拾荒者（傭兵、Boss、野狗、霧屍之後再做）
    if (Math.hypot(n.x - s.x, n.y - s.y) < 12) continue;
    w.enemies.push(makeScav(w, id++, n));
  }
  return w;
}

function openSpot(map, x, y) {
  for (let r = 0; r < 12; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) === r && !map.isSolid(x + dx, y + dy) && map.getBlock(x + dx, y + dy) === B.NONE) return { x: x + dx + 0.5, y: y + dy + 0.5 };
      }
    }
  }
  return { x: x + 0.5, y: y + 0.5 };
}

export function makeScav(w, id, n) {
  let k = w.rng.float() * SCAV.guns.reduce((a, g) => a + g[1], 0);
  const gun = SCAV.guns.find((g) => (k -= g[1]) < 0) ?? SCAV.guns[0];
  return {
    id, x: n.x, y: n.y, px: n.x, py: n.y, yaw: n.angle ?? 0, pyaw: n.angle ?? 0, radius: NPC.radius, hp: NPC.hp, maxHp: NPC.hp, crouching: false,
    home: { x: n.x, y: n.y }, guard: Boolean(n.guard), gun: newGun(gun[0]), look: n.look ?? n.angle ?? 0,
    state: 'idle', path: null, pathT: 0, waitT: w.rng.range(0, 4), reactT: 0, burst: 0, fireCd: 0, reloadT: 0, reloadDur: 1, seen: null, lostT: 0, thereT: 0,
    strafe: 1, strafeT: 0, walk: 0, pwalk: 0, step: 0, speed: 0, flinch: 0, hitN: 0, hitDir: 0, hitPow: 0, shotN: 0, dead: false, deadT: 0, ai: w.rng.int(0, 5), aware: 0, sayAt: -99, hurtSayAt: -99,
  };
}

export function eyeOf(e) {
  const h = headOf(e);
  return { x: h.x, y: h.y, z: (e.eye ?? BODY.stand.eye) - (e.leanDrop ?? 0) };
}
const stanceOf = (p) => (p.prone ? 2 : p.crouching ? 1 : 0);

export function step(w, cmd) {
  w.time += DT;
  updatePlayer(w, w.player, cmd);
  w.pathBudget = 2;
  for (const e of w.enemies) updateScav(w, e);
  updateBullets(w);
}

// ---------- 玩家 ----------

export function spreadOf(w, p) {
  const def = WEAPONS[p.guns[p.slot].id];
  const G = GUNPLAY;
  const base = def.spread * G.hip * (1 - p.aim) + def.aimSpread * G.aim * p.aim;
  const move = p.moving ? (p.sprinting ? 5 : 2.5) * G.move * (1 - 0.7 * p.aim) : 0;
  // 霰彈：腰射、瞄準都照彈丸的散佈
  const deg = def.pellets > 1 ? (def.spread * (1 - p.aim) + def.aimSpread * p.aim) * G.pellet + move : base + move;
  return deg * G.stanceSpread[stanceOf(p)] + p.bloom * G.bloom * (1 - 0.6 * p.aim);
}

function updatePlayer(w, p, c) {
  p.px = p.x;
  p.py = p.y;
  p.peye = p.eye;
  p.pleanOff = p.leanOff;
  p.was = { aim: p.aim, kick: p.kick, kickYaw: p.kickYaw, push: p.push };
  p.hurtT += DT;
  if (p.dead) {
    p.eye += (0.25 - p.eye) * 0.08;
    return;
  }
  if (Number.isFinite(c.yaw)) p.yaw = c.yaw;
  if (Number.isFinite(c.pitch)) p.pitch = clamp(c.pitch, -PITCH_MAX, PITCH_MAX);
  updateStance(w, p, c);
  if (p.hurtT > PLAYER_FP.regenDelay) p.hp = Math.min(p.maxHp, p.hp + PLAYER_FP.regen * DT);

  // 移動：前後左右照看的方向
  let f = Math.sign(c.fwd);
  let s = Math.sign(c.side);
  const len = Math.hypot(f, s) || 1;
  f /= len;
  s /= len;
  const want = f !== 0 || s !== 0;
  const run = c.sprint && f > 0 && !c.aiming && !p.tired && want && !p.prone && p.stanceT <= 0;
  if (run) p.crouching = false;
  p.sprinting = run;
  if (run) {
    p.stamina -= DT;
    p.staminaT = 0;
    if (p.stamina <= 0) p.tired = true;
  } else {
    p.staminaT += DT;
    if (p.staminaT > PLAYER.staminaRegenDelay) p.stamina = Math.min(PLAYER.staminaMax, p.stamina + PLAYER.staminaRegen * DT);
    if (p.stamina >= PLAYER.staminaMinToSprint) p.tired = false;
  }
  const def = WEAPONS[p.guns[p.slot].id];
  const tile = ground(w.map, p);
  const speed = (run ? PLAYER.speedSprint : p.prone ? MOVES.proneSpeed : p.crouching ? PLAYER.speedCrouch : PLAYER.speedWalk) * (c.aiming ? PLAYER.aimSpeedMul : 1) * (def.moveMul ?? 1) * tile.speed * (p.stanceT > 0 ? 0.3 : 1) * (1 - 0.35 * Math.abs(p.lean));
  const cy = Math.cos(p.yaw);
  const sy = Math.sin(p.yaw);
  const k = 1 - Math.exp(-PLAYER.accel * DT);
  p.vx += ((cy * f - sy * s) * speed - p.vx) * k;
  p.vy += ((sy * f + cy * s) * speed - p.vy) * k;
  moveCircle(w.map, p, p.vx * DT, p.vy * DT, p.radius);
  const moved = Math.hypot(p.x - p.px, p.y - p.py);
  p.moving = moved > 0.3 * DT;
  p.step += moved;
  if (p.step > NOISE.stride) {
    p.step = 0;
    const r = (p.prone ? MOVES.proneNoise : p.crouching ? NOISE.crouch : run ? NOISE.sprint : NOISE.walk) * tile.noise;
    noise(w, p.x, p.y, r);
    w.events.push({ type: 'step', x: p.x, y: p.y, me: true, floor: w.map.getFloor(Math.floor(p.x), Math.floor(p.y)), vol: p.prone ? 0.12 : p.crouching ? 0.25 : run ? 1 : 0.6 });
  }
  // 蹲、趴、站起來：慢慢加速、慢慢停（剛好不會晃過頭的彈簧）
  {
    const k = p.stanceT > 0 || p.prone ? 8.5 : 17;
    const to = poseOf(p).eye;
    const x = p.eye - to;
    const u = p.eyeV + k * x;
    const e = Math.exp(-k * DT);
    p.eye = to + (x + u * DT) * e;
    p.eyeV = (p.eyeV - u * k * DT) * e;
  }
  updateLean(w, p, c, run);

  // 槍
  p.fireCd = Math.max(0, p.fireCd - DT);
  p.switchT = Math.max(0, p.switchT - DT);
  p.bloom = Math.max(0, p.bloom - GUNPLAY.bloomDecay * DT);
  updateKick(p);
  const aimTo = c.aiming && !run && p.reloadT <= 0 && p.switchT <= 0 && p.stanceT <= 0 ? 1 : 0;
  p.aim = clamp(p.aim + (aimTo ? DT : -DT) / GUNPLAY.aimTime, 0, 1);
  if (c.slot >= 0 && c.slot < p.guns.length && c.slot !== p.slot) {
    p.slot = c.slot;
    p.reloadT = 0;
    p.switchT = GUNPLAY.switchTime;
    p.fireCd = 0;
    p.bloom = 0;
    w.events.push({ type: 'switch' });
  }
  const g = p.guns[p.slot];
  const gd = WEAPONS[g.id];
  const busy = p.fireCd <= 0 && p.switchT <= 0 && p.stanceT <= 0 && !run;
  if (p.cycle > 0 && p.fireCd < p.cycle) {
    p.cycle = 0;
    w.events.push({ type: 'cycle', gun: g.id });
  }
  if (p.reloadT > 0) {
    p.reloadT -= DT;
    if (shellFed(g.id)) {
      if (c.firePressed && g.mag > 0) p.reloadT = 0; // 塞到一半要開槍：不塞了
      else if (p.reloadT <= 0) {
        g.mag++;
        if (g.mag < gd.mag) shellIn(w, p, g, p.reloadT); // 多出來的零頭帶到下一發，動作才接得起來
      }
    } else if (p.reloadT <= 0) g.mag = gd.mag;
  } else if (c.reload && g.mag < gd.mag && !run) startReload(w, p, g);
  if ((gd.auto ? c.fire || c.firePressed : c.firePressed) && p.reloadT <= 0 && busy) {
    if (g.mag <= 0) startReload(w, p, g);
    else playerFire(w, p, g, gd);
  }
  if (c.use) useDoor(w, p);
}

// C 蹲、Z 趴。趴下和爬起來要一點時間，這段時間不能開槍
function updateStance(w, p, c) {
  p.stanceT = Math.max(0, p.stanceT - DT);
  if (p.stanceT > 0) return;
  const was = stanceOf(p);
  let to = was;
  if (c.prone) to = was === 2 ? 0 : 2;
  else if (c.crouch) to = was === 1 ? 0 : 1;
  else if (c.sprint && c.fwd > 0 && was === 2) to = 0; // 趴著按跑步：爬起來
  if (to === was) return;
  p.prone = to === 2;
  p.crouching = to === 1;
  if (to === 2 || was === 2) {
    p.stanceT = MOVES.proneTime;
    w.events.push({ type: 'body', x: p.x, y: p.y });
  }
}

// Q／E 探頭：頭往旁邊伸出去，身體留在原地。旁邊有牆就只能伸到牆前面
function updateLean(w, p, c, run) {
  const want = run || p.stanceT > 0 ? 0 : Math.sign(c.lean) || 0;
  const k = DT / MOVES.leanTime;
  p.lean += clamp(want - p.lean, -k, k);
  const a = Math.abs(p.lean);
  let off = a * a * (3 - 2 * a) * MOVES.lean * (p.prone ? MOVES.leanProne : 1);
  const s = Math.sign(p.lean);
  if (off > 0) {
    const hit = rayWorld(w, { x: p.x, y: p.y, z: p.eye }, { x: -Math.sin(p.yaw) * s, y: Math.cos(p.yaw) * s, z: 0 }, off + 0.2, 'sight');
    if (hit) off = Math.max(0, hit.t - 0.2);
  }
  p.leanOff = off * s;
  p.leanDrop = (off / MOVES.lean) * MOVES.leanDrop * (p.prone ? 0.3 : 1);
}

// 後座力像彈簧：開槍的時候往上撞一下，再彈回來
function updateKick(p) {
  const { kickW: k } = p;
  const e = Math.exp(-k * DT);
  const spring = (x, v) => {
    const u = v + k * x; // 剛好不會晃過頭的彈簧，直接算下一步在哪裡（一步一步加會少跳一截）
    return [(x + u * DT) * e, (v - u * k * DT) * e];
  };
  [p.kick, p.kickV] = spring(p.kick, p.kickV);
  [p.kickYaw, p.kickYawV] = spring(p.kickYaw, p.kickYawV);
  [p.push, p.pushV] = spring(p.push, p.pushV);
  for (const i of [0, 1]) {
    const d = p.climb[i] * 0.22;
    p.climb[i] -= d;
    p.turn[i] += d;
  }
}

// 這把槍一發往上跳幾度（站著、抵肩、後座力調整是 1 的時候）
export function kickDeg(id) {
  const def = WEAPONS[id];
  const R = RECOIL[def.type] ?? RECOIL.rifle;
  return ((IMPULSE[def.caliber] ?? 6) / R.kg) * R.flip * GUNPLAY.rarityKick[def.rarity];
}

function addKick(w, p, def, id) {
  const R = RECOIL[def.type] ?? RECOIL.rifle;
  const deg = kickDeg(id) * w.tune.recoil * RECOIL.stance[stanceOf(p)] * (1 + (RECOIL.hip - 1) * (1 - p.aim)) * w.rng.range(0.88, 1.12);
  const side = deg * (R.drift + R.side * (w.rng.float() * 2 - 1));
  p.kickW = R.w;
  const hit = Math.E * R.w; // 彈簧最高剛好跳到那個角度
  p.kickV += deg * (1 - R.stay) * RAD * hit;
  p.kickYawV += side * (1 - R.stay) * RAD * hit;
  p.pushV += R.push * hit;
  p.climb[0] += deg * R.stay * RAD;
  p.climb[1] += side * R.stay * RAD;
}

function ground(map, e) {
  const x = Math.floor(e.x);
  const y = Math.floor(e.y);
  const f = FLOOR_INFO[map.getFloor(x, y)];
  const b = BLOCK_INFO[map.getBlock(x, y)];
  return { speed: f.speedMul * (b.speedMul ?? 1), noise: f.noiseMul };
}

export const shellFed = (id) => RELOAD.shell.includes(id);

function startReload(w, e, g) {
  const def = WEAPONS[g.id];
  if (e.id === 0 && shellFed(g.id)) return shellIn(w, e, g, RELOAD.first);
  e.reloadEmpty = g.mag <= 0;
  e.reloadDur = def.reload * (e.id === 0 && e.reloadEmpty ? RELOAD.empty : 1);
  e.reloadT = e.reloadDur;
  w.events.push({ type: 'reload', id: e.id, gun: g.id, x: e.x, y: e.y });
}

// 塞一發（全部塞滿剛好是原版的換彈時間）
function shellIn(w, p, g, wait) {
  const def = WEAPONS[g.id];
  p.reloadDur = def.reload / def.mag;
  p.reloadT = p.reloadDur + wait;
  p.shellFirst = wait > 0;
  w.events.push({ type: 'shell', id: p.id, gun: g.id });
}

function playerFire(w, p, g, def) {
  g.mag--;
  p.fireCd = 60 / def.rpm;
  p.cycle = !def.auto && def.rpm < 100 ? p.fireCd * 0.72 : 0; // 泵動、栓動：打完要拉一次
  w.shots++;
  const sp = spreadOf(w, p) * 0.5 * RAD;
  shoot(w, p, g.id, eyeOf(p), p.yaw + p.kickYaw, p.pitch + p.kick, sp);
  p.bloom = Math.min(12, p.bloom + def.recoil);
  addKick(w, p, def, g.id);
}

// 一發子彈（霰彈是好幾顆）：從眼睛的位置往看的方向飛，準星指哪裡就打哪裡
export function shoot(w, e, gunId, from, yaw, pitch, sigma) {
  const def = WEAPONS[gunId];
  const shot = (w.shotSeq = (w.shotSeq ?? 0) + 1);
  for (let i = 0; i < def.pellets; i++) {
    const a = yaw + (gauss(w.rng) * sigma) / Math.max(0.2, Math.cos(pitch));
    const d = dirOf(a, pitch + gauss(w.rng) * sigma);
    w.bullets.push({ ...from, px: from.x, py: from.y, pz: from.z, d, speed: def.speed * GUNPLAY.speedMul, left: def.range * GUNPLAY.rangeMul, gone: 0, by: e.id, gun: gunId, shot, fresh: true });
  }
  noise(w, e.x, e.y, def.noise, e);
  w.events.push({ type: 'shot', id: e.id, gun: gunId, x: e.x, y: e.y, z: from.z, yaw });
}

function useDoor(w, p) {
  const d = dirOf(p.yaw, 0);
  for (let t = 0.2; t <= PLAYER_FP.reach; t += 0.1) {
    const x = Math.floor(p.x + d.x * t);
    const y = Math.floor(p.y + d.y * t);
    const b = w.map.getBlock(x, y);
    if (b === B.DOOR || b === B.DOOR_OPEN) return setDoor(w, x, y, b === B.DOOR, true);
    if (b === B.LOCKED) {
      w.events.push({ type: 'notice', text: '鎖住了（原型還沒有鑰匙）' });
      return false;
    }
    if (w.map.isSolid(x, y)) return false;
  }
  return false;
}

// 準星前面有沒有門（畫面上的提示）
export function doorAhead(w) {
  const p = w.player;
  const d = dirOf(p.yaw, 0);
  for (let t = 0.2; t <= PLAYER_FP.reach; t += 0.1) {
    const x = Math.floor(p.x + d.x * t);
    const y = Math.floor(p.y + d.y * t);
    const b = w.map.getBlock(x, y);
    if (b === B.DOOR) return '開門';
    if (b === B.DOOR_OPEN) return '關門';
    if (b === B.LOCKED) return '鎖住的門';
    if (w.map.isSolid(x, y)) return '';
  }
  return '';
}

export function setDoor(w, x, y, open, byPlayer = false) {
  if (!open) for (const e of [w.player, ...w.enemies]) if (!e.dead && circleOverlapsTile(e.x, e.y, e.radius, x, y)) return false; // 有人站在門口關不起來
  w.map.setBlock(x, y, open ? B.DOOR_OPEN : B.DOOR);
  w.dirty.push([x, y]);
  if (byPlayer) noise(w, x + 0.5, y + 0.5, NOISE.door);
  w.events.push({ type: 'door', x: x + 0.5, y: y + 0.5, open });
  return true;
}

// ---------- 子彈 ----------

function updateBullets(w) {
  let n = 0;
  for (const b of w.bullets) if (flyBullet(w, b)) w.bullets[n++] = b;
  w.bullets.length = n;
}

function flyBullet(w, b) {
  b.px = b.x;
  b.py = b.y;
  b.pz = b.z;
  const len = Math.min(b.speed * DT, b.left);
  const wall = rayWorld(w, b, b.d, len, 'bullet');
  let best = wall ? wall.t : len;
  let who = null;
  for (const e of b.by === 0 ? w.enemies : [w.player]) {
    if (e.dead || Math.abs(e.x - b.x) > len + 1 || Math.abs(e.y - b.y) > len + 1) continue;
    const h = rayBody(e, b, b.d, best);
    if (h) {
      best = h.t;
      who = { e, head: h.head };
    }
  }
  if (b.by !== 0 && !who && !b.near) passBy(w, b, best);
  b.x += b.d.x * best;
  b.y += b.d.y * best;
  b.z += b.d.z * best;
  b.gone += best;
  b.left -= best;
  if (who) {
    hitBody(w, b, who.e, who.head);
    return false;
  }
  if (wall) {
    w.events.push({ type: 'impact', x: b.x, y: b.y, z: b.z, d: b.d, b: wall.b });
    return false;
  }
  return b.left > 0.01;
}

// 敵人的子彈從耳朵旁邊飛過去（只是聲音）
function passBy(w, b, len) {
  const h = headOf(w.player);
  const t = (h.x - b.x) * b.d.x + (h.y - b.y) * b.d.y + (h.z - b.z) * b.d.z;
  if (w.player.dead || t < 0 || t > len || b.gone + t < 3) return;
  const at = { x: b.x + b.d.x * t, y: b.y + b.d.y * t, z: b.z + b.d.z * t };
  if (Math.hypot(at.x - h.x, at.y - h.y, at.z - h.z) > WHIZ) return;
  b.near = true;
  w.events.push({ type: 'whiz', gun: b.gun, ...at });
}

export function hitBody(w, b, e, head) {
  const def = WEAPONS[b.gun];
  let dmg = def.damage;
  const range = def.range * GUNPLAY.rangeMul;
  if (def.pellets > 1 && b.gone > range * 0.5) dmg *= 1 - 0.5 * ((b.gone - range * 0.5) / (range * 0.5)); // 霰彈遠了變弱（和原版一樣）
  const mine = b.by === 0;
  if (!mine) head = w.rng.float() < SCAV.headChance; // 敵人打你：爆頭還是看機率
  if (head) dmg *= headshotMult(def) * (mine ? w.tune.headMul : 1);
  if (!mine) dmg *= SCAV.dmg;
  e.hp -= dmg;
  if (mine) w.hits++;
  w.events.push({ type: 'hit', id: e.id, by: b.by, head, dmg, gun: b.gun, x: b.x, y: b.y, z: b.z, d: b.d, dead: e.hp <= 0 });
  if (!mine) {
    e.hurtT = 0;
    const s = w.enemies.find((q) => q.id === b.by);
    if (s) w.events.push({ type: 'hurt', from: Math.atan2(s.y - e.y, s.x - e.x) });
    if (e.hp <= 0) {
      e.hp = 0;
      e.dead = true;
      w.events.push({ type: 'lose' });
      if (s) say(w, s, 'kill', 0.8);
    }
    return;
  }
  e.flinch = 0.25;
  e.hitN++;
  e.hitDir = Math.atan2(b.d.y, b.d.x);
  e.hitPow = Math.min(1.6, dmg / 40);
  if (e.hp <= 0) {
    e.dead = true;
    e.death = deathOf(w, e, b, head);
    w.kills++;
    if (head) w.heads++;
    w.events.push({ type: 'kill', id: e.id, x: e.x, y: e.y, death: e.death.type, gone: e.death.gone, dir: { ...b.d }, head, gun: b.gun, dist: Math.hypot(e.x - w.player.x, e.y - w.player.y) });
    if (!head) say(w, e, 'die'); // 打中頭：來不及叫
    noise(w, e.x, e.y, 6);
  } else {
    alert(w, e, { x: w.player.x, y: w.player.y }, true);
    say(w, e, 'hurt', 0.6);
  }
}

// 怎麼倒下去：看打到哪裡、從哪一邊打、用什麼槍、他是不是在跑。動作在 fbody.js 的 DEATHS
// yaw：倒下去的時候面向哪裡（往後倒是往 yaw 的反方向）
export function deathOf(w, e, b, head) {
  const dir = Math.atan2(b.d.y, b.d.x);
  const front = Math.abs(wrap(dir + Math.PI - e.yaw)) < Math.PI / 2; // 從前面打到的
  const run = e.speed > 2.6;
  const part = head ? 'head' : partOf(e, b);
  const gone = goneOf(w, b, part);
  const leg = gone.some((g) => /shin|thigh/.test(g));
  const arm = gone.find((g) => /upper|lower/.test(g));
  let type;
  if (WEAPONS[b.gun].pellets > 1 && b.gone < 9) type = front ? 'thrown' : 'front';
  else if (head) type = w.rng.chance(0.6) ? 'crumple' : 'sitback';
  else if (run) type = 'stumble';
  else if (leg) type = w.rng.pick(['crumple', 'spin']); // 腳沒了：當場垮下去
  else if (!front) type = 'front';
  else if (arm) type = 'spin'; // 手被打斷：被扯得轉過去
  else type = w.rng.pick(['back', 'spin', 'slow']);
  let yaw = type === 'back' || type === 'thrown' || type === 'spin' ? dir + Math.PI : type === 'front' ? dir : e.yaw;
  // 倒下去的那一邊有牆：換一邊倒，兩邊都有就坐倒在原地
  const back = (t) => t === 'back' || t === 'thrown' || t === 'spin' || t === 'sitback';
  const open = (a) => [0.5, 0.9, 1.3].every((k) => !w.map.isSolid(Math.floor(e.x + Math.cos(a) * k), Math.floor(e.y + Math.sin(a) * k)));
  if (!open(back(type) ? yaw + Math.PI : yaw)) {
    if (open(back(type) ? yaw : yaw + Math.PI)) type = back(type) ? 'crumple' : 'sitback';
    else type = 'slump';
  }
  const side = type === 'spin' && arm ? (arm.endsWith('R') === front ? 1 : -1) : w.rng.chance(0.5) ? 1 : -1;
  return { type, yaw: wrap(yaw), from: e.yaw, side, part, gone };
}

// 子彈打到身體的哪一節：torso、upperL／lowerL（左手上臂、前臂）、thighL／shinL（左腳大腿、小腿），右邊是 R
export function partOf(e, b) {
  const right = (b.x - e.x) * -Math.sin(e.yaw) + (b.y - e.y) * Math.cos(e.yaw);
  const s = right > 0 ? 'R' : 'L';
  if (b.z < GORE.hip) return (b.z < GORE.knee ? 'shin' : 'thigh') + s;
  if (Math.abs(right) > GORE.arm) return (b.z < GORE.elbow ? 'lower' : 'upper') + s;
  return 'torso';
}

// 打死的這一發打斷了哪裡（從那一節開始往外都沒了；頭是整個炸開）
export function goneOf(w, b, part) {
  const def = WEAPONS[b.gun];
  const cut = GORE.cut[def.type];
  if (!cut || (def.pellets > 1 && b.gone > GORE.near)) return [];
  const [limb, body, head] = cut;
  const chance = part === 'head' ? head : part === 'torso' ? body : limb;
  if (!chance || !w.rng.chance(chance)) return [];
  const out = [part === 'torso' ? w.rng.pick(['upperL', 'upperR', 'lowerL', 'lowerR']) : part];
  if (def.pellets > 1 && w.rng.chance(GORE.second)) {
    const other = w.rng.pick(['lowerL', 'lowerR', 'shinL', 'shinR']);
    if (other.at(-1) !== out[0].at(-1)) out.push(other); // 同一邊的不重複
  }
  return out;
}

// ---------- 敵人 ----------

// 說話（和原版 src/sim/voice.js 一樣）：哪一種話、第幾句；不用遊戲的亂數。發現你、死掉一定會叫
export function say(w, e, line, chance = 1) {
  if (e.dead && line !== 'die') return false;
  const tick = Math.round(w.time / DT);
  if (chance < 1 && hash2(e.id, tick, line.length * 131 + line.charCodeAt(0)) >= chance) return false;
  if (line === 'hurt') {
    if (w.time - e.hurtSayAt < SAY.hurtCd) return false;
    e.hurtSayAt = w.time;
  } else if (line !== 'die' && line !== 'spot' && (w.time - e.sayAt < SAY.cd || w.time - (w.sayAt ?? -99) < SAY.gap)) return false;
  e.sayAt = w.sayAt = w.time;
  w.events.push({ type: 'say', id: e.id, line, v: Math.floor(hash2(tick, e.id, 77) * LINES[line].length), x: e.x, y: e.y });
  return true;
}

// 聲音：聽得到的拾荒者過去看看。隔著牆、關著的門剩一半
function noise(w, x, y, r, from = null) {
  if (from && from.id !== 0) return; // 敵人自己的槍聲不會互相吵醒（不然全村一次衝過來）
  for (const e of w.enemies) {
    if (e.dead || e.state === 'fight') continue;
    const d = Math.hypot(e.x - x, e.y - y);
    let hear = Math.min(r * NPC.hearing, NPC.hearingMax);
    if (d > hear) continue;
    if (!lineClear(w.map, SOUNDPROOF, x, y, e.x, e.y)) hear *= 0.5;
    if (d > hear) continue;
    e.aware = Math.max(e.aware, Math.min(AWARE.max, e.aware + (r < NOISE.shout ? AWARE.quiet : AWARE.loud)));
    if (e.state === 'idle') say(w, e, 'hear', 0.6);
    investigate(w, e, x + (w.rng.float() - 0.5) * d * 0.3, y + (w.rng.float() - 0.5) * d * 0.3);
  }
}

function investigate(w, e, x, y) {
  e.state = 'search';
  e.seen = { x, y };
  e.lostT = 0;
  e.thereT = 0;
  e.path = null;
  e.pathT = 0;
}

function alert(w, e, at, hit = false) {
  if (e.state === 'fight') return;
  e.state = 'fight';
  e.aware = 1;
  w.events.push({ type: 'spot', id: e.id, gun: e.gun.id, x: e.x, y: e.y, hit });
  e.seen = { ...at };
  e.lostT = 0;
  e.path = null;
  e.pathT = 0;
  e.reactT = w.rng.range(...SCAV.react) * NPC_SKILL.normal.react;
  e.burst = 0;
}

// 看不看得到玩家：0 看不到、1 只看得到頭、2 看得到身體
export function seesPlayer(w, e) {
  const p = w.player;
  if (p.dead) return 0;
  const dx = p.x - e.x;
  const dy = p.y - e.y;
  const d = Math.hypot(dx, dy);
  if (d > SCAV.sight * (e.state === 'fight' ? 1 : MOVES.hide[stanceOf(p)])) return 0;
  const cone = e.state === 'fight' ? 200 : SCAV.coneDeg;
  if (d > SCAV.near && Math.abs(wrap(Math.atan2(dy, dx) - e.yaw)) > (cone * RAD) / 2) return 0;
  const eye = eyeOf(e);
  if (canSee(w, eye, { x: p.x, y: p.y, z: poseOf(p).top * 0.7 })) return 2;
  return canSee(w, eye, headOf(p)) ? 1 : 0;
}

// 被發現到幾成（畫面上的弧線、聲音都看 e.aware）
function notice(w, e, d) {
  const p = w.player;
  if (!e.sees) {
    e.aware = Math.max(0, e.aware - AWARE.decay * DT);
    return;
  }
  let rate = d <= AWARE.near ? AWARE.nearRate : AWARE.rate * (1 - (AWARE.far * d) / SCAV.sight);
  rate *= AWARE.stance[stanceOf(p)];
  if (p.sprinting) rate *= AWARE.run;
  else if (!p.moving) rate *= AWARE.still;
  if (e.sees === 1) rate *= AWARE.head;
  if (e.state === 'search') rate *= AWARE.search;
  e.aware = Math.min(1, e.aware + rate * DT);
  if (e.aware < AWARE.look) return;
  if (e.state === 'idle') {
    investigate(w, e, p.x, p.y);
    say(w, e, 'hear', 0.7);
  } else if (e.state === 'search') e.seen = { x: p.x, y: p.y };
}

function turnTo(e, a, rate = NPC.turnRate) {
  const d = wrap(a - e.yaw);
  e.yaw = wrap(e.yaw + clamp(d, -rate * DT, rate * DT));
  return Math.abs(d);
}

function walk(w, e, dx, dy, speed) {
  const l = Math.hypot(dx, dy) || 1;
  const x = e.x;
  const y = e.y;
  const g = ground(w.map, e);
  // 門關著就打開
  const fx = Math.floor(e.x + (dx / l) * 0.8);
  const fy = Math.floor(e.y + (dy / l) * 0.8);
  if (w.map.getBlock(fx, fy) === B.DOOR) setDoor(w, fx, fy, true);
  const s = speed * g.speed * DT;
  moveCircle(w.map, e, (dx / l) * s, (dy / l) * s, e.radius);
  const m = Math.hypot(e.x - x, e.y - y);
  e.speed = m / DT;
  e.walk += m;
  e.step += m;
  if (e.step > NOISE.stride) {
    e.step = 0;
    w.events.push({ type: 'step', x: e.x, y: e.y, floor: w.map.getFloor(Math.floor(e.x), Math.floor(e.y)), vol: 0.6 });
  }
  return m;
}

// 照尋路走過去，到了回傳 true
function goTo(w, e, x, y, speed) {
  e.pathT -= DT;
  if (!e.path || e.pathT <= 0) {
    if (w.pathBudget <= 0) return false; // 一步最多幾個人重新找路
    w.pathBudget--;
    e.path = findPath(w.map, Math.floor(e.x), Math.floor(e.y), Math.floor(x), Math.floor(y), 6000) ?? [];
    e.pathT = 2 + w.rng.float();
  }
  while (e.path.length > 1 && walkableLine(w.map, e.x, e.y, e.path[1][0], e.path[1][1], e.radius)) e.path.shift();
  if (e.path.length === 0) return true;
  const [tx, ty] = e.path[0];
  const dx = tx - e.x;
  const dy = ty - e.y;
  if (Math.hypot(dx, dy) < 0.3) {
    e.path.shift();
    return e.path.length === 0;
  }
  if (e.state !== 'fight') turnTo(e, Math.atan2(dy, dx));
  if (walk(w, e, dx, dy, speed) < speed * DT * 0.1) e.pathT = Math.min(e.pathT, 0.3); // 卡住就早點重找
  return false;
}

function updateScav(w, e) {
  e.px = e.x;
  e.py = e.y;
  e.pyaw = e.yaw;
  e.pwalk = e.walk;
  e.speed = 0;
  if (e.dead) {
    e.deadT += DT;
    return;
  }
  e.flinch = Math.max(0, e.flinch - DT);
  e.fireCd = Math.max(0, e.fireCd - DT);
  if (e.reloadT > 0) {
    e.reloadT -= DT;
    if (e.reloadT <= 0) e.gun.mag = WEAPONS[e.gun.id].mag;
  }
  const p = w.player;
  const d = Math.hypot(p.x - e.x, p.y - e.y);
  if (e.state === 'idle' && d > SCAV.sleep) return;
  e.ai = (e.ai + 1) % 6; // 看人比較花時間：每 0.1 秒看一次
  if (e.ai === 0) e.sees = seesPlayer(w, e);
  if (p.dead && e.state === 'fight') {
    e.state = 'idle';
    e.sees = 0;
    e.aware = 0;
  }
  if (e.state !== 'fight') notice(w, e, d);
  if (e.aware >= 1 && e.state !== 'fight') {
    alert(w, e, p);
    say(w, e, 'spot');
    // 大喊：附近的同伴一起過來
    for (const q of w.enemies) if (q !== e && !q.dead && q.state === 'idle' && Math.hypot(q.x - e.x, q.y - e.y) < NOISE.shout) investigate(w, q, p.x, p.y);
  }
  if (e.state === 'fight') fight(w, e, d);
  else if (e.state === 'search') search(w, e);
  else idle(w, e);
}

function idle(w, e) {
  e.waitT -= DT;
  if (e.guard) {
    if (Math.hypot(e.x - e.home.x, e.y - e.home.y) > 1) goTo(w, e, e.home.x, e.home.y, NPC.speedWalk);
    else turnTo(e, e.look + Math.sin(w.time * 0.5 + e.id) * 0.7, 1);
    return;
  }
  if (e.waitT > 0) {
    turnTo(e, e.look + Math.sin(w.time * 0.7 + e.id) * 0.6, 1.2);
    return;
  }
  if (!e.goal) {
    const a = w.rng.range(0, Math.PI * 2);
    const r = w.rng.range(2, NPC.homeRadius);
    const x = e.home.x + Math.cos(a) * r;
    const y = e.home.y + Math.sin(a) * r;
    if (w.map.isSolid(Math.floor(x), Math.floor(y))) return;
    e.goal = { x, y, t: 8 };
    e.path = null;
  }
  e.goal.t -= DT;
  if (goTo(w, e, e.goal.x, e.goal.y, NPC.speedWalk) || e.goal.t <= 0) {
    e.goal = null;
    e.look = e.yaw;
    e.waitT = w.rng.range(2, 6);
  }
}

function search(w, e) {
  e.lostT += DT;
  const there = Math.hypot(e.seen.x - e.x, e.seen.y - e.y) < 1.5 || goTo(w, e, e.seen.x, e.seen.y, NPC.speedJog);
  if (there) {
    if (e.thereT === 0) say(w, e, 'search', 0.8);
    turnTo(e, e.yaw + 1.2, 1.6); // 到了：轉一圈看看
    e.thereT += DT;
  }
  if (e.thereT < SCAV.forget * 0.6 && e.lostT < 30) return;
  say(w, e, 'calm', 0.5);
  e.state = 'idle';
  e.path = null;
  e.goal = null;
  e.look = e.yaw;
  e.waitT = 1;
  if (!e.guard) e.home = { x: e.x, y: e.y };
}

function fight(w, e, d) {
  const p = w.player;
  const def = WEAPONS[e.gun.id];
  if (e.sees) {
    e.seen = { x: p.x, y: p.y };
    e.lostT = 0;
  } else {
    e.lostT += DT;
    if (e.lostT > 1.2) {
      e.aware = AWARE.lost;
      say(w, e, 'lost', 0.7);
      return investigate(w, e, e.seen.x, e.seen.y);
    }
  }
  const off = turnTo(e, Math.atan2(e.seen.y - e.y, e.seen.x - e.x), NPC.turnRate * 1.3);
  // 走位：左右閃；太遠（霰彈、手槍）就靠近
  const want = def.pellets > 1 ? 8 : 18;
  e.strafeT -= DT;
  if (e.strafeT <= 0) {
    e.strafe = w.rng.pick([-1, 0, 1]);
    e.strafeT = w.rng.range(0.5, 1.4);
  }
  if (d > want || !e.sees) goTo(w, e, e.seen.x, e.seen.y, NPC.speedWalk);
  else if (e.strafe && !e.guard) walk(w, e, -Math.sin(e.yaw) * e.strafe, Math.cos(e.yaw) * e.strafe, NPC.speedWalk * 0.8);
  if (e.reactT > 0) {
    e.reactT -= DT;
    return;
  }
  if (!e.sees || off > 0.25 || e.reloadT > 0 || e.fireCd > 0 || e.flinch > 0) return;
  if (e.gun.mag <= 0) {
    say(w, e, 'reload', 0.6);
    return startReload(w, e, e.gun);
  }
  // 瞄準點慢慢跟上：你橫著跑，子彈會落在你身後
  const S = NPC_SKILL.normal;
  const at = e.sees === 1 ? headOf(p) : { x: p.x, y: p.y, z: poseOf(p).top * 0.75 }; // 只看得到頭就打頭（探頭、躲在沙包後面）
  const lag = clamp(d / (S.track * 10), 0, 0.4);
  const ax = at.x - p.vx * lag;
  const ay = at.y - p.vy * lag;
  const eye = eyeOf(e);
  const yaw = Math.atan2(ay - e.y, ax - e.x);
  const pitch = Math.atan2(at.z - eye.z, Math.hypot(ax - e.x, ay - e.y));
  const err = (S.aimError + def.aimSpread) * 0.5 * RAD * SCAV.aimMul * w.tune.enemyAim;
  shoot(w, e, e.gun.id, eye, yaw, pitch, err);
  e.gun.mag--;
  e.shotN++;
  if (e.burst <= 0) e.burst = w.rng.int(...SCAV.burst);
  e.burst--;
  e.fireCd = e.burst > 0 ? Math.max(60 / def.rpm, def.auto ? 0 : 0.28) : w.rng.range(...SCAV.pause);
}

// 附近的地名（畫面上方）
const NAMES = { house: '民宅', cabin: '小屋', shed: '工具間', ruin: '廢墟', visitor: '遊客中心', station: '林場車站', busstop: '巴士站', freightcar: '貨車廂' };
export function placeName(w) {
  let best = 22;
  let name = '';
  for (const l of w.landmarks) {
    const n = l.raw ? NAMES[l.name] : l.name;
    const d = Math.hypot(l.x - w.player.x, l.y - w.player.y);
    if (n && d < best) {
      best = d;
      name = n;
    }
  }
  return name;
}
