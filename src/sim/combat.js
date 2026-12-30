import { WEAPONS, MELEE, AMMO, ITEMS, headshotChance, headshotMult } from '../data/items.js';
import { carAlarmHit } from './trainmapfx.js';
import { NOISE, MAX_THROWABLES } from '../config.js';
import { BULLETPROOF, REACH_BLOCK, B, BLOCK_INFO } from './tiles.js';
import { TMELEE_FX, BOLT_BACK, TM_MELEE } from '../data/trainmelee.js';
import { hordeHp } from './zombies.js';
import { unaware } from './trainblind.js';
import { glassAlong } from './glass.js';
import { sentryInPath, damageSentry } from './sentry.js';
import { castRayMask, rayCircle, lineClear, angleDiff } from './visibility.js';
import { emitNoise, QUIET_SHOT, QUIET_FUZZ, DEATH_THUD } from './noise.js';
import { bulletRay, damageBarrier } from './cover.js';
import { makeItem, addItem, pickAmmoType, takeAmmo, roomCount, bagRoom } from './inventory.js';
import { dropToGround, makeCorpseContainer, putInStash } from './containers.js';
import { BLEED_RATE } from './medical.js';
import { moveCircle } from './collision.js';
import { weaponStats, meleeStats, wearMul, bleedMul } from './stats.js';
import { ENEMIES } from '../data/enemies.js';
import { say, SAY } from './voice.js';
import { otDamage } from './overtime.js';
import { stimMul, hasStim } from './stims.js';
import { sameTeam } from './entity.js';
import { heistAbsorb, heistDowned, heistOut, heistPen, heistRevived } from './heist.js';
import { heistWallHit } from './stealth.js';
import { shieldBlocks } from './copspecial.js';
import { HEIST, TASER } from '../data/heist.js';
import { TM, TGUN, THUMAN, TBOLT } from '../data/train.js';

// 射擊與傷害（純邏輯）。子彈會飛：每把槍的子彈速度不同，飛行途中先碰到牆就停、先碰到人就命中。
// 目標在子彈飛行期間移動就可能閃掉，所以打遠處移動中的目標要提前量。

const DEG = Math.PI / 180;
const wallRay = { dist: 0, tx: 0, ty: 0, hit: false };

// 手上的槍（拿著近戰武器時是 null）。def 是套上詞條之後的數值
export function currentWeapon(e) {
  const inst = e.slot === 0 || e.slot === 1 ? e.weapons[e.slot] : null;
  return inst ? { inst, def: weaponStats(inst) } : null;
}

// 手上的近戰武器（slot 2）
export function currentMelee(e) {
  return e.slot === 2 && e.melee ? { inst: e.melee, def: meleeStats(e.melee) } : null;
}

export function updateWeaponTimers(world, e, dt) {
  if (e.fireCd > 0) e.fireCd -= dt;
  if (e.swing) updateSwing(world, e, dt);
  e.bloom = Math.max(0, e.bloom - dt * 14);
  if (e.reloadT > 0) {
    e.reloadT -= dt;
    if (e.reloadT <= 0) finishReload(world, e);
  }
}

// 換彈：用背包裡的子彈（NPC 子彈無限）。forceType：指定換成哪種子彈（切換子彈用）
export function startReload(world, e, forceType) {
  const cw = currentWeapon(e);
  if (!cw || e.reloadT > 0 || e.using) return false;
  const { inst, def } = cw;
  let type = forceType;
  if (!type) {
    type = pickAmmoType(e, def.caliber, inst.ammoId);
    // 同種子彈用完了、彈匣裡還有子彈：不要自動換種類（按 T 才換），不然補彈反而變少
    if (type && type !== inst.ammoId && inst.mag > 0) {
      world.events.push({ type: 'notice', id: e.id, text: '沒有同種子彈了，按 T 換子彈' });
      return false;
    }
  }
  if (!type || !AMMO[type] || AMMO[type].caliber !== def.caliber) return false;
  // 安全屋：換下來的子彈要有地方放（地上的東西不會存檔）
  if (world.safehouse && !e.infiniteAmmo && type !== inst.ammoId && inst.mag > 0 && magRoom(world, e, inst) < inst.mag) {
    world.events.push({ type: 'notice', id: e.id, text: '背包和倉庫都滿了，換不了子彈' });
    return false;
  }
  if (!e.infiniteAmmo && !e.inv.some((s) => s.id === type)) return false;
  if (inst.mag >= def.mag && type === inst.ammoId) return false;
  e.reloadT = def.reload * (e.reloadMul ?? 1) * stimMul(e, 'reload'); // reloadMul：殭屍模式的能力飲料「換彈快」；專注針
  e.reloadSlot = e.slot;
  e.reloadAmmo = type;
  emitNoise(world, e.x, e.y, NOISE.reload, 'reload', e.id);
  return true;
}

function finishReload(world, e) {
  e.reloadT = 0;
  const inst = e.weapons[e.reloadSlot];
  if (!inst) return;
  if (e.kind === 'player') world.events.push({ type: 'reloaded', id: e.id });
  const def = weaponStats(inst);
  const type = e.reloadAmmo;
  if (e.infiniteAmmo) {
    inst.mag = def.mag;
    inst.ammoId = type;
    return;
  }
  if (type !== inst.ammoId) {
    // 換成不同的子彈：先裝新的，再把舊的退回背包（放不下才掉在地上）
    const oldType = inst.ammoId;
    const oldCount = inst.mag;
    inst.ammoId = type;
    inst.mag = takeAmmo(e, type, def.mag);
    if (oldCount > 0) {
      const back = makeItem(world, oldType, oldCount);
      back.n = oldCount;
      if (addItem(world, e, back) > 0) {
        if (world.safehouse && world.stash && putInStash(world.stash, back)) return;
        if (world.safehouse) world.events.push({ type: 'notice', id: e.id, text: '背包和倉庫都滿了，退下來的子彈放在地上' });
        dropToGround(world, e.x, e.y, back);
      }
    }
    return;
  }
  inst.mag += takeAmmo(e, type, def.mag - inst.mag);
}

// 背包＋倉庫（安全屋）還放得下幾發這把槍彈匣裡的子彈
function magRoom(world, e, inst) {
  let room = bagRoom(e, inst.ammoId); // 1.16.0 搬運工：子彈不佔格
  if (world.stash) room += roomCount(world.stash.items, world.stash.capacity, inst.ammoId);
  return room;
}

// slot：0 主武器、1 副武器、2 近戰武器
export function switchWeapon(e, slot) {
  const has = slot === 2 ? e.melee : e.weapons[slot];
  if (slot === e.slot || !has) return false;
  e.reloadT = 0; // 切槍會中斷換彈
  e.swing = null; // 也會中斷還沒砍下去的揮砍
  tmCancel(e);
  e.slot = slot;
  e.fireCd = Math.max(e.fireCd, slot === 2 ? 0.2 : 0.35);
  return true;
}

// 殭屍模式的能力飲料「多帶一把槍」：第三把槍背在背上（weapons[2]），按 4 和手上那把交換（拿著刀的時候換到主武器的位置）
export function swapHolster(e) {
  const back = e.weapons[2];
  if (!back) return false;
  const i = e.slot === 1 ? 1 : 0;
  e.weapons[2] = e.weapons[i] ?? null;
  e.weapons[i] = back;
  e.slot = i;
  e.reloadT = 0;
  e.swing = null;
  tmCancel(e);
  e.fireCd = Math.max(e.fireCd, 0.35);
  return true;
}

// 0.93 火車模式的近戰（trainmelee.js）：取消正在揮的、按著的、往前踏（換武器、倒地、被抓住、做東西）
export function tmCancel(e) {
  const T = e.tm;
  if (!T) return;
  // 0.93.2 揮到一半換武器、倒地：剩下的收招照樣要等完（不然切槍再切回來就能連續揮）
  const a = T.act;
  if (a && a.kind === 'attack' && !a.pending) T.lock = Math.max(T.lock ?? 0, a.windup + a.strike + a.recover - a.t);
  T.act = null;
  T.hold = null;
  T.queued = null;
  T.lunge = null;
  T.hs = 0;
}

// 近戰：按下去先有一小段準備動作（看得到、躲得掉），準備完才判定砍中誰
export function startSwing(world, e) {
  const cm = currentMelee(e);
  if (!cm || e.swing || e.fireCd > 0) return false;
  e.swing = { weapon: cm.inst.id, t: 0, struck: false, def: cm.def };
  e.fireCd = cm.def.windup + cm.def.recover;
  const n = emitNoise(world, e.x, e.y, cm.def.noise, 'swing', e.id);
  if (e.crouching) n.crouch = true; // 蹲著揮刀：跟蹲著走一樣，NPC 不理會（不然還沒砍下去他就轉頭了）
  world.events.push({ type: 'swing', id: e.id, weapon: cm.inst.id, x: e.x, y: e.y, angle: e.angle });
  return true;
}

function updateSwing(world, e, dt) {
  const s = e.swing;
  const def = s.def ?? MELEE[s.weapon];
  s.t += dt;
  if (!s.struck && s.t >= def.windup) {
    s.struck = true;
    strike(world, e, def);
  }
  if (s.t >= def.windup + def.recover) e.swing = null;
}

// 窗戶的木板（0.89：火車模式隔著窗戶砍得到窗外的殭屍）
const BOARD_MASK = Uint8Array.from(BLOCK_INFO, (_, i) => (i >= B.BOARDS_0 && i <= B.BOARDS_6 ? 1 : 0));
export function throughBoards(map, e, o) {
  const dx = o.x - e.x;
  const dy = o.y - e.y;
  const d = Math.hypot(dx, dy);
  return d > 1e-6 && castRayMask(map, BOARD_MASK, e.x, e.y, dx / d, dy / d, d).hit;
}

// 砍下去的那一刻：面前揮砍範圍內最近的一個人（0.89：cleave 是一下最多打幾個，照遠近）。牆、窗、關著的門、樹、石頭後面的砍不到
//   殭屍模式：不會砍到隊友（只挑殭屍）；火車模式：隔著窗戶的木板也砍得到窗外的殭屍（窗戶的厚度不算距離）
function strike(world, e, def) {
  const reach = e.radius + def.reach;
  const half = ((def.arc / 2) * Math.PI) / 180;
  const train = Boolean(world.zm?.train);
  const hits = [];
  for (const o of world.entities) {
    if (o === e || o.dead || o.hp === undefined) continue;
    if ((world.zm || world.pve) && o.kind === 'player') continue; // pve：第一人稱的連線，玩家打不到玩家（原版不會打開）
    const dx = o.x - e.x;
    const dy = o.y - e.y;
    const d = Math.hypot(dx, dy);
    const dd = train && o.horde && d - o.radius > reach && throughBoards(world.map, e, o) ? d - TMELEE_FX.window : d;
    if (dd - o.radius > reach) continue;
    // 貼在身上的人，揮砍角度放寬一點（但背後的還是砍不到）
    const limit = d < e.radius + o.radius + 0.3 ? Math.max(half, (75 * Math.PI) / 180) : half;
    if (Math.abs(angleDiff(Math.atan2(dy, dx), e.angle)) > limit) continue;
    if (!lineClear(world.map, REACH_BLOCK, e.x, e.y, o.x, o.y)) continue;
    hits.push({ o, d: dd });
  }
  hits.sort((a, b) => a.d - b.d);
  const targets = hits.slice(0, Math.max(1, def.cleave ?? 1)).map((h) => h.o);
  world.events.push({ type: 'slash', id: e.id, weapon: e.swing.weapon, x: e.x, y: e.y, angle: e.angle, reach, hit: targets.length > 0 });
  if (!targets.length) return;
  emitNoise(world, targets[0].x, targets[0].y, NOISE.meleeHit, 'meleeHit', e.id);
  for (const target of targets) {
    if (target.dead) continue;
    // 背刺：從背後砍沒發現你的敵人，爆擊（Boss 少一點；0.89 暗殺詞條 ×4）。只有近戰有，槍沒有
    const crit = isBackstab(world, e, target);
    const mult = crit ? (ENEMIES[target.type]?.boss ? BACKSTAB.boss : def.sneak ?? BACKSTAB.mult) : 1;
    dealDamage(world, target, def.damage * mult, e, def, { melee: true, bleed: def.bleed, crit });
    meleeFx(world, e, target, def);
  }
}

// 0.89 火車模式的近戰武器打中殭屍的特殊效果（data/items.js 的 knock、stun、burn，詞條的配重、浸油、倒鉤）
//   打退：往外推（正在爬窗的推回窗外），打斷拆窗、咬人，愣住一下　打暈：停住幾秒　著火：燒幾秒　變慢：幾秒
//   Boss 不會被打退、打暈（會著火、變慢）
function meleeFx(world, e, t, def) {
  if (!world.zm || !t.horde || t.dead) return;
  const F = TMELEE_FX;
  const boss = Boolean(t.zboss || t.ot || ENEMIES[t.type]?.boss);
  const now = world.time;
  if (def.knock > 0 && !boss) {
    const dx = t.x - e.x;
    const dy = t.y - e.y;
    const d = Math.hypot(dx, dy) || 1;
    const w = t.zstate === 'climb' ? world.zm.windows[t.win] : null;
    if (w) {
      t.zstate = 'out';
      t.x = w.ax;
      t.y = w.ay;
    }
    moveCircle(world.map, t, (dx / d) * def.knock, (dy / d) * def.knock, t.radius);
    t.bite = null;
    t.zstunUntil = Math.max(t.zstunUntil ?? 0, now + F.knockStun + (def.weight ? F.weightStun : 0));
  }
  if (def.stun > 0 && !boss) {
    t.zstunUntil = Math.max(t.zstunUntil ?? 0, now + def.stun);
    t.bite = null;
  }
  if (def.burn > 0 && !t.fireImmune && world.rng.float() < def.burn) {
    t.burn = { t: F.burn.t, tick: t.burn?.tick ?? 0, item: null, src: { id: e.id, kind: e.kind, name: e.name, x: e.x, y: e.y }, dps: Math.max(F.burn.min, hordeHp(world) * F.burn.dps) * (boss ? F.burn.boss : 1), def };
  }
  if (def.slow > 0) {
    t.zslowUntil = now + def.slow;
    t.zslowMul = boss ? F.slow.boss : F.slow.mul;
  }
}

// 背刺：敵人（NPC）還沒發現你（不在交戰、追擊中，最近 12 秒也沒發現過人、沒被打），而且你在他背後（面向的後半邊）
export const BACKSTAB = { mult: 3, boss: 2, calm: 12 };
const AWARE_STATES = new Set(['combat', 'chase', 'hunt', 'lurk', 'hold']); // hold：搶劫模式架槍的警察（0.71）
export function isBackstab(world, e, t) {
  if (t && !t.dead && e.kind === 'player' && t.horde && unaware(t)) return true; // 0.91 火車模式：看不到的殭屍還沒發現你（從哪邊砍都算）
  if (!t || t.kind !== 'npc' || t.dead || e.kind !== 'player') return false;
  if (AWARE_STATES.has(t.state) || (t.awareness ?? 0) >= 1) return false;
  if ((t.lastHitTime ?? -1) >= 0 && world.time - t.lastHitTime < 2) return false; // 剛被打（還沒被打過是 -1）
  if (t.alertAt !== undefined && world.time - t.alertAt < BACKSTAB.calm) return false; // 剛交過手，還在找你
  return Math.abs(angleDiff(Math.atan2(e.y - t.y, e.x - t.x), t.angle)) > Math.PI / 2;
}

// 近似常態分布（平均 0、標準差 1）
function gauss(rng) {
  return (rng.float() + rng.float() + rng.float() - 1.5) / 0.5;
}

// 蹲下：散佈小 25%、後座力小 20%、蹲著移動時散佈懲罰減半（不疊太多，免得蹲著狙擊變成唯一解）
export const CROUCH = { spread: 0.75, recoil: 0.8, move: 0.5 };

const RIFLE_TYPES = new Set(['rifle', 'lmg', 'sniper']);
// 目前的散佈（度），畫面上的準星大小也用這個
export function currentSpread(e, def, aiming, moving) {
  const c = e.crouching ? CROUCH : null;
  const move = moving ? (aiming ? 1 : 2.5) * (c ? c.move : 1) : 0;
  const arm = e.fracture?.arm && !hasStim(e, 'bone') ? FRACTURE.armSpread : 1; // 手骨折：開槍不準（鎮痛針：沒影響）
  return ((aiming ? def.aimSpread : def.spread) * (c ? c.spread : 1) + e.bloom + move + (e.aimError || 0)) * arm * stimMul(e, 'spread') * (e.hsSpread && RIFLE_TYPES.has(def.type) ? e.hsSpread : 1) * (e.hsTased ? TASER.spread : 1); // 專注針（準）、鎮痛針的副作用（手抖）；搶劫模式的步槍專家（步槍類才有）、被電擊（手一直抖）
}

// 開火，回傳是否真的射出
export function fire(world, e, angle, aiming, moving) {
  const cw = currentWeapon(e);
  if (!cw || e.fireCd > 0 || e.reloadT > 0) return false;
  const { inst, def } = cw;
  if (inst.mag <= 0) {
    e.fireCd = 0.25;
    world.events.push({ type: 'dryfire', id: e.id });
    startReload(world, e);
    return false;
  }
  // 榴彈發射器：安全屋裡不能開（靶場會炸到自己）；地上的投擲物太多就先不發（不會白扣一發）
  if (def.launcher) {
    if (world.safehouse) {
      e.fireCd = 0.5;
      world.events.push({ type: 'notice', id: e.id, text: '安全屋裡不能開榴彈發射器' });
      return false;
    }
    if (world.throwables.length >= MAX_THROWABLES) return false;
  }
  if (!world.safehouse) inst.mag--; // 安全屋的靶場：不耗子彈
  e.lastGun = inst.id; // 最後開槍的那把（0.77.1 火車模式：兩把槍都丟了，獎勵的子彈照這把的口徑）
  e.fireCd = (60 / def.rpm) * (e.fireMul ?? 1); // fireMul：殭屍模式的能力飲料「射速快」
  const spread = currentSpread(e, def, aiming, moving) * (AMMO[inst.ammoId].spreadMul ?? 1);
  e.bloom = Math.min(12, e.bloom + def.recoil * (e.crouching ? CROUCH.recoil : 1));
  const ammo = AMMO[inst.ammoId];
  const pellets = ammo.pellets ?? def.pellets;
  const hs = headshotChance(def, aiming, pellets) + (e.hsMods?.headshot ?? 0); // 搶劫模式的技能：致命
  const shot = pellets > 1 ? (world.shotSeq = (world.shotSeq ?? 0) + 1) : 0; // 霰彈：同一槍的彈丸流血只算一次
  const quiet = Boolean(def.sup) || def.noise <= QUIET_SHOT; // 消音槍、弩、裝了滅音器的槍
  if (def.launcher) launchShell(world, e, angle + gauss(world.rng) * spread * 0.5 * DEG, inst, def, ammo);
  else if (def.cone) coneBlast(world, e, angle, def, ammo);
  else if (def.chain) chainZap(world, e, angle, def, ammo);
  else for (let i = 0; i < pellets; i++) {
    const a = angle + gauss(world.rng) * spread * 0.5 * DEG;
    world.bullets.push({
      x: e.x, y: e.y, px: e.x, py: e.y,
      dx: Math.cos(a), dy: Math.sin(a),
      speed: def.speed, left: def.range, traveled: 0,
      shooter: e.id, shooterName: e.name, shooterKind: e.kind, weapon: inst.id, pen: ammo.pen + (def.penBonus ?? 0) + (e.hsMods ? heistPen(e, def) : 0), dmgMul: ammo.dmgMul, hs, pellets, dmg: def.damage, shot, quiet, // penBonus：殭屍模式強化過的槍、反器材狙擊槍
      tier: ammo.tier ?? 0, cal: ammo.caliber, ammoId: inst.ammoId, // 曳光（0.61）：顏色照子彈的階級、拖尾照口徑（data/tracers.js）；ammoId：0.90 火車模式撿回弩箭
      pierce: def.pierce ?? 0, // 殭屍模式的幾把槍：打穿殭屍繼續飛
      ox: e.x, oy: e.y, // 從哪裡開的槍（自己身邊的沙袋，子彈從上面飛過去）
      aim: e.kind === 'player' && e.aimPt ? e.aimPt : null, // 玩家的準心（瞄在沙袋後面的人身上，子彈越過他的沙袋）
      aimed: Boolean(aiming), // 1.13.0 火車模式的秒殺：按住右鍵瞄準的機率比較高
    });
  }
  emitNoise(world, e.x, e.y, def.noise, 'gun', e.id);
  // sx/sy：開槍的人的位置（音效從這裡算，才和 NPC 聽到的槍聲一致）；x/y：槍口火光的位置
  world.events.push({
    type: 'muzzle', id: e.id, weapon: inst.id, angle, sx: e.x, sy: e.y, bow: def.type === 'bow', noise: def.noise, sup: Boolean(def.sup), // sup：裝了滅音器（沒有火光）
    x: e.x + Math.cos(angle) * 0.6, y: e.y + Math.sin(angle) * 0.6,
  });
  return true;
}

// 榴彈：飛向準心（玩家；最遠射程），撞到人、牆或飛到準心就爆，飛不到 arm 格的是啞彈（throwables.js）。
// 這裡只推資料（不 import throwables.js，免得互相 import）
function launchShell(world, e, a, inst, def, ammo) {
  const aim = e.kind === 'player' ? e.aimPt : null;
  const want = aim && Number.isFinite(aim.x) && Number.isFinite(aim.y) ? Math.hypot(aim.x - e.x, aim.y - e.y) : def.range;
  world.throwables.push({
    id: world.nextThrowId++, shell: true, kind: 'shell', item: inst.ammoId, weapon: inst.id,
    owner: e.id, ownerName: e.name, ownerKind: e.kind,
    x: e.x, y: e.y, px: e.x, py: e.y, dx: Math.cos(a), dy: Math.sin(a),
    left: Math.min(def.range, Math.max(1, want)), traveled: 0, speed: def.speed, arm: def.arm, direct: def.direct * ammo.dmgMul,
    t: 0, fuse: 10, landed: false, ox: e.x, oy: e.y,
    blast: { radius: def.blastRadius, damage: def.damage * ammo.dmgMul, pen: ammo.pen + (def.penBonus ?? 0), noise: def.blastNoise },
  });
  // 霧光槍：發光的能量彈（畫面、爆開的樣子不一樣，不會炸到自己）
  if (def.energy) Object.assign(world.throwables[world.throwables.length - 1], { kind: 'ray', energy: true });
}

// 氣爆炮（殭屍模式）：前方扇形裡的（牆、沙包後面的不算）全部受傷、被震飛，越遠越輕
function coneBlast(world, e, angle, def, ammo) {
  const C = def.cone;
  const half = (C.half * Math.PI) / 180;
  for (const o of world.entities.slice()) {
    if (o === e || o.dead || o.hp === undefined || o.kind !== 'npc') continue;
    const dx = o.x - e.x;
    const dy = o.y - e.y;
    const d = Math.hypot(dx, dy);
    if (d < 1e-3 || d > C.range + (o.radius ?? 0.3)) continue;
    if (Math.abs(angleDiff(Math.atan2(dy, dx), angle)) > half) continue;
    if (!lineClear(world.map, BULLETPROOF, e.x, e.y, o.x, o.y)) continue;
    const k = 1 - 0.4 * Math.min(1, d / C.range);
    applyDamage(world, o, def.damage * ammo.dmgMul * k, ammo.pen + (def.penBonus ?? 0), false, 1, e, def);
    if (!o.dead && !o.zboss) moveCircle(world.map, o, (dx / d) * C.push * k, (dy / d) * C.push * k, o.radius ?? 0.3); // Boss 震不動
  }
  world.events.push({ type: 'zblast', id: e.id, x: e.x, y: e.y, angle });
}

// 雷電槍（殭屍模式）：瞄的方向第一個打中的，電流再跳到附近（jump 格內、中間沒有牆）還沒被電到的，最多 max 隻，每跳一次 × falloff
function chainZap(world, e, angle, def, ammo) {
  const C = def.chain;
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const wall = castRayMask(world.map, BULLETPROOF, e.x, e.y, dx, dy, C.range, wallRay);
  let cur = null;
  let best = wall.dist;
  for (const o of world.entities) {
    if (o === e || o.dead || o.hp === undefined || o.kind !== 'npc') continue;
    const t = rayCircle(e.x, e.y, dx, dy, o.x, o.y, (o.radius ?? 0.3) + 0.25);
    if (t >= 0 && t < best) {
      best = t;
      cur = o;
    }
  }
  const pts = [[e.x + dx * 0.6, e.y + dy * 0.6]];
  if (!cur) pts.push([e.x + dx * best, e.y + dy * best]);
  const hit = new Set();
  let dmg = def.damage * ammo.dmgMul;
  while (cur && hit.size < C.max) {
    hit.add(cur);
    pts.push([cur.x, cur.y]);
    applyDamage(world, cur, dmg, ammo.pen + (def.penBonus ?? 0), false, 1, e, def);
    dmg *= C.falloff;
    let next = null;
    let nd = C.jump;
    for (const o of world.entities) {
      if (hit.has(o) || o === e || o.dead || o.hp === undefined || o.kind !== 'npc') continue;
      const d = Math.hypot(o.x - cur.x, o.y - cur.y);
      if (d < nd && lineClear(world.map, BULLETPROOF, cur.x, cur.y, o.x, o.y)) {
        nd = d;
        next = o;
      }
    }
    cur = next;
  }
  world.events.push({ type: 'zchain', id: e.id, pts, x: e.x, y: e.y }); // 1.48.2 全面審查：位置（附近的隊友收得到）
}

// 追蹤一發子彈會打到哪裡（NPC 開槍前也用它確認不會打到自己人）
export function traceShot(world, shooter, angle, maxDist) {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const wall = castRayMask(world.map, BULLETPROOF, shooter.x, shooter.y, dx, dy, maxDist, wallRay);
  let dist = wall.dist;
  let target = null;
  for (const o of world.entities) {
    if (o === shooter || o.dead || o.hp === undefined) continue;
    const t = rayCircle(shooter.x, shooter.y, dx, dy, o.x, o.y, o.radius);
    if (t >= 0 && t < dist) {
      dist = t;
      target = o;
    }
  }
  return { dx, dy, dist, target, hitWall: !target && wall.hit };
}

// 每個遊戲步移動所有子彈：這一步要飛的距離內，先碰到牆就停、先碰到人就命中
export function updateBullets(world, dt) {
  let k = 0;
  for (const b of world.bullets) {
    b.px = b.x;
    b.py = b.y;
    if (stepBullet(world, b, dt)) world.bullets[k++] = b;
    else if (b.cal === 'bolt' && world.zm?.train && ITEMS[b.ammoId] && world.rng.float() < BOLT_BACK) dropBolt(world, b);
    else if (b.tbolt && world.zm?.train && world.rng.float() < BOLT_BACK) ballistaBolt(world, b); // 1.45.0 弩砲的箭：一樣七成撿得回來
  }
  world.bullets.length = k;
}

// 0.90 火車模式：射出去的弩箭掉在停下來的地方（插在牆上的往回退一點），大約七成撿得回來
function dropBolt(world, b) {
  let x = b.x;
  let y = b.y;
  for (let i = 0; i < 4 && world.map.getBlock(Math.floor(x), Math.floor(y)) !== 0; i++) {
    x -= b.dx * 0.35;
    y -= b.dy * 0.35;
  }
  if (world.map.getBlock(Math.floor(x), Math.floor(y)) !== 0) return;
  dropToGround(world, x, y, makeItem(world, b.ammoId, 1));
}

// 1.45.0 弩砲的箭停下來的地方（卡在牆裡：往回退一點）掉一支（zombies.js 的掉落：走過去撿，放回弩砲）；地上最多 TBOLT.max 支
function ballistaBolt(world, b) {
  let x = b.x;
  let y = b.y;
  for (let i = 0; i < 4 && world.map.isSolid(Math.floor(x), Math.floor(y)); i++) {
    x -= b.dx * 0.35;
    y -= b.dy * 0.35;
  }
  const drops = world.zm.drops;
  if (world.map.isSolid(Math.floor(x), Math.floor(y))) return;
  if (drops.filter((d) => d.kind === 'tbolt').length >= TBOLT.max) drops.splice(drops.findIndex((d) => d.kind === 'tbolt'), 1); // 1.46.1 審查：滿了：最舊的那一支不見（新的照樣掉）
  drops.push({ kind: 'tbolt', x, y, t: TBOLT.life, n: 1 });
  world.events.push({ type: 'zdrop', kind: 'tbolt', x, y, quiet: true });
}

function stepBullet(world, b, dt) {
  return flyBullet(world, b, Math.min(b.speed * dt, b.left));
}

// 穿透（殭屍模式的幾把槍，pierce）：打穿殭屍之後用這一步剩下的距離繼續飛，每穿一隻傷害 × falloff
export const PIERCE = { falloff: 0.8 };

function flyBullet(world, b, step) {
  const wall = bulletRay(world, b, step); // 沙袋：自己的、瞄準越過的飛過去
  let dist = wall.hit ? wall.dist : step;
  let target = null;
  for (const o of world.entities) {
    if (o.id === b.shooter || o.dead || o.hp === undefined || o.tpass || o.tally || b.through?.includes(o.id)) continue; // 0.94 子彈穿過乘客（1.39.0 盟友也是）
    if ((world.zm || world.hs) && o.kind === 'player' && b.shooterKind === 'player' && (!(world.zm?.ot?.ff > 0) || (b.turret && world.zm?.train))) continue; // 1.24.1 審查：火車模式的砲塔（大家的）在公司和諧的時候也不打人
    if (world.hs && o.kind === 'npc' && b.shooterKind === 'npc') continue;
    if (world.zm?.train && o.traid && b.shooterKind === 'npc') continue; // 1.20.1 審查：火車模式的人類敵人：子彈穿過其他人類敵人（兩邊隔著車廂對著同一個人開槍，不會打到對面的同伴） // 搶劫模式：警察、保全的子彈穿過其他警察和平民（不會互打、不會打死平民） // 殭屍模式、搶劫模式：子彈穿過隊友（打不到隊友，也不會被隊友擋住；加班回合「公司和諧是不好的」的時候例外）
    // 目標剛好走進子彈所在位置也算命中
    const t = Math.hypot(o.x - b.x, o.y - b.y) < o.radius ? 0 : rayCircle(b.x, b.y, b.dx, b.dy, o.x, o.y, o.radius);
    if (t >= 0 && t < dist) {
      dist = t;
      target = o;
    }
  }
  const sentry = world.hs ? sentryInPath(world, b, dist, target) : null; // 0.72：警察的子彈打到砲塔
  if (sentry) {
    dist = sentry.t;
    target = null;
  }
  if (world.hs) glassAlong(world, b.x, b.y, b.dx, b.dy, dist, b.shooter); // 0.70 搶劫模式：飛過的窗戶打破
  b.x += b.dx * dist;
  b.y += b.dy * dist;
  b.traveled += dist;
  if (sentry) {
    damageSentry(world, sentry.k, (b.dmg ?? WEAPONS[b.weapon]?.damage ?? 10) * (b.dmgMul ?? 1));
    emitNoise(world, b.x, b.y, NOISE.impact, 'impact', b.shooter);
    world.events.push({ type: 'bulletEnd', x: b.x, y: b.y, hit: 'wall' });
    return false;
  }
  if (target) {
    if (target.hsSpec === 'shield' && shieldBlocks(target, b)) { // 0.67 盾牌特警：正面打來的子彈擋掉
      world.events.push({ type: 'hsShield', x: b.x, y: b.y });
      emitNoise(world, b.x, b.y, NOISE.impact, 'impact', b.shooter);
      return false;
    }
    hitWithBullet(world, b, target);
    world.events.push({ type: 'bulletEnd', x: b.x, y: b.y, hit: 'body' });
    if (!(b.pierce > 0) || target.kind !== 'npc') return false;
    b.pierce--;
    (b.through ??= []).push(target.id);
    b.dmgMul *= PIERCE.falloff;
    b.left -= dist;
    return b.left > 1e-6 && flyBullet(world, b, Math.min(step - dist, b.left));
  }
  if (wall.hit) {
    if (world.hs) heistWallHit(world, wall.tx, wall.ty, b.dx, b.dy); // 搶劫模式：打到監視器（牆上那一格；從背面打不到）
    if (wall.barrier) damageBarrier(world, wall.tx, wall.ty, (b.dmg ?? 10) * (b.dmgMul ?? 1)); // 打在沙袋上：扣耐久
    if (world.zm?.train) carAlarmHit(world, wall.tx, wall.ty); // 1.42.0 打到路邊停的車：汽車警報
    emitNoise(world, b.x, b.y, NOISE.impact, 'impact', b.shooter);
    world.events.push({ type: 'bulletEnd', x: b.x, y: b.y, hit: 'wall' });
    return false;
  }
  b.left -= step;
  return b.left > 1e-6;
}

// 1.35.0 防暴屍的盾牌：正面（shield.arc 度）打來、不是霰彈（一槍好幾顆）、穿甲不夠（pen）的子彈：回傳盾牌的資料；不然 null
export function riotShield(target, b) {
  const S = target.type === 'zriot' && !target.dead ? ENEMIES.zriot.shield : null;
  if (!S || (b.pellets ?? 1) > 1 || (b.pen ?? 0) >= S.pen) return null;
  return Math.abs(angleDiff(Math.atan2(-b.dy, -b.dx), target.angle)) <= (S.arc * Math.PI) / 360 ? S : null;
}

function hitWithBullet(world, b, target) {
  const def = WEAPONS[b.weapon];
  let dmg = (b.dmg ?? def.damage) * b.dmgMul; // b.dmg：開槍那一刻的傷害（有重擊詞條會比較高）
  // 霰彈超過一半射程後傷害遞減，射程盡頭剩一半
  if (b.pellets > 1 && b.traveled > def.range * 0.5) dmg *= 1 - 0.5 * ((b.traveled - def.range * 0.5) / (def.range * 0.5));
  // 霧屍的頭是弱點：比較容易爆頭（headWeak）
  let headshot = !target.noHead && world.rng.float() < b.hs + (target.headWeak || 0); // 靶場的靶只算身體
  // 開槍的人可能已經死了、甚至已經離開這一局（撤離、斷線），但子彈還在飛
  const live = world.byId.get(b.shooter);
  const from = { x: b.ox ?? b.x - b.dx, y: b.oy ?? b.y - b.dy }; // 開槍的位置
  const source = live ? { ...live, ...from } : { id: b.shooter, kind: b.shooterKind ?? 'player', name: b.shooterName || '玩家', ...from };
  if (b.turret) source.turret = true; // 殭屍模式的機槍塔打的（算放的人的，但不會有命中提示）
  if (b.bossMul && (target.zboss || target.ot)) dmg *= b.bossMul; // 機槍塔打 Boss：傷害一半
  // 1.35.0 防暴屍：正面打來的子彈打在盾牌上（霰彈、穿甲彈照常；不會爆頭、不會一發秒殺）
  const riot = riotShield(target, b);
  if (riot) {
    dmg *= riot.front;
    headshot = false;
    world.events.push({ type: 'hsShield', x: target.x + Math.cos(target.angle) * 0.4, y: target.y + Math.sin(target.angle) * 0.4 });
  }
  let mult = headshot ? headshotMult(def) : 1;
  // 1.13.0 火車模式：玩家的槍有機率一發秒殺一般殭屍（盔甲屍、重屍 × 3；Boss 不會）
  if (world.zm?.train && target.horde && !riot && !b.turret && (b.shooterKind ?? 'player') === 'player' && trainOneShot(world, b, target, def)) {
    headshot = true;
    if (TGUN.tough.includes(target.type)) mult = TGUN.toughMul;
    else {
      dmg = Math.max(target.hp + 1, target.maxHp * 1.2); // 頭打爛
      mult = 1;
    }
  }
  // 霰彈的每顆彈丸只分攤一份基本磨損，不然一發鹿彈會比其他子彈多磨好幾倍
  applyDamage(world, target, dmg, b.pen, headshot, mult, source, def, 1 / (b.pellets || 1), b.shot || 0, b.quiet === true);
  // 1.33.0 砲塔的燃燒彈：打到的殭屍著火（防火屍不會；Boss 燒得少）
  if (b.ignite && target.horde && !target.dead && !target.fireImmune) {
    const I = b.ignite;
    target.burn = { t: I.t, tick: target.burn?.tick ?? 0, item: null, src: source, dps: I.dps * (target.zboss || target.ot ? I.boss : 1), def: IGNITE_DEF };
  }
}
const IGNITE_DEF = { name: '燃燒彈', rarity: 'common' };

// 1.13.0 火車模式：這一發有沒有秒殺（Boss 不會；霰彈槍同一槍打同一隻只擲一次，照距離）
export function trainOneShot(world, b, target, def) {
  if (target.zboss || target.ot || target.dead || !def) return false;
  let c;
  if ((b.pellets ?? 1) > 1) {
    if (b.shot && target.tOneShot === b.shot) return false; // 這一槍擲過了
    target.tOneShot = b.shot;
    const d = Math.hypot((b.ox ?? b.x) - target.x, (b.oy ?? b.y) - target.y);
    c = TGUN.shotgun.chance[d <= TGUN.shotgun.near ? 0 : 1];
  } else c = (TGUN.oneShot[b.weapon] ?? TGUN.other)[b.aimed ? 1 : 0];
  return world.rng.float() < c;
}

// 穿甲等級 − 護甲等級 → 傷害（固定規則，不擲骰）
//   +1 以上 ×0.9　0 ×0.6　−1 ×0.25　−2 只剩 1 點（擦傷）　−3 以下彈開（0 傷害）
// 護甲磨損 = 被擋掉的傷害 × wear + base。沒打穿也會磨損，只是很少：
// 用普通子彈一直掃射，最後還是磨得穿高級甲，但要花很多發（實際發數見 README）
const ARMOR_TABLE = [
  { min: 1, factor: 0.9, wear: 0.6, base: 0.3 },
  { min: 0, factor: 0.6, wear: 0.6, base: 0.3 },
  { min: -1, factor: 0.25, wear: 0.4, base: 0.3 },
  { min: -2, factor: 0, flat: 1, wear: 0.06, base: 0.25 },
  { min: -Infinity, factor: 0, bounce: true, wear: 0.03, base: 0.25 },
];

// 玩家身上的護甲磨得比較慢（大約撐得過 2～3 場戰鬥）；敵人的照表
export const PLAYER_WEAR = 0.4;

export function armorResult(pen, cls) {
  if (!cls || cls <= 0) return { factor: 1, wear: 0, base: 0 };
  const d = pen - cls;
  return ARMOR_TABLE.find((r) => d >= r.min);
}

// 給介面、測試用：只看傷害倍率
export function armorFactor(pen, cls) {
  return armorResult(pen, cls).factor;
}

// 命中的結果（0.61，音效用）：0 打在肉上（沒有護甲）、1 打穿、2 勉強打穿、3 大部分擋住、4 擦傷、5 彈開（ARMOR_TABLE 的順序）
export function armorOutcome(r) {
  return ARMOR_TABLE.indexOf(r) + 1;
}

// 爆頭由頭盔減傷，一般命中由防彈衣減傷；護甲被打會磨損，磨光就沒效果
// 天生的硬皮（hide，霧中人、巨熊）：和防彈衣一樣算穿甲，但不會磨損；頭部沒有保護（巨熊的頭也有：headHide）
// share：基本磨損要算幾份（霰彈每顆彈丸 1/彈丸數）；shot：霰彈那一槍的編號（流血用）；quiet：很小聲的槍射的
// blast：爆炸（骨折比較容易打到腳）
// 第一人稱的連線只打電腦敵人（world.pve，只有 demo/fps/fhost.js 會打開）：玩家打不到別的玩家，自己的手榴彈照樣炸得到自己
const pveMate = (world, target, source) => Boolean(world.pve) && target.kind === 'player' && source?.kind === 'player' && source.id !== target.id;
export function applyDamage(world, target, dmg, pen, headshot, mult, source, def, share = 1, shot = 0, quiet = false, blast = false) {
  if (pveMate(world, target, source)) return; // 第一人稱的連線：隊友的護甲也不會被磨損
  let d = dmg * mult;
  let bounced = false;
  let ar = 0;
  const gear = headshot ? target.helmet : target.armor;
  if (gear && gear.dur > 0) {
    const r = armorResult(pen, gear.cls);
    const after = r.flat !== undefined ? Math.min(d, r.flat) : d * r.factor;
    const who = target.kind === 'player' ? PLAYER_WEAR : 1;
    gear.dur = Math.max(0, gear.dur - ((d - after) * r.wear + r.base * share) * wearMul(gear) * who);
    bounced = Boolean(r.bounce);
    ar = armorOutcome(r);
    d = after;
    // 護甲被打壞了（0.61）：碎裂的聲音、自己的跳提示
    if (gear.dur <= 0 && target.kind !== 'target') world.events.push({ type: 'armorBreak', id: target.id, head: Boolean(headshot), x: target.x, y: target.y });
  } else if (headshot ? target.headHide : target.hide) {
    const r = armorResult(pen, headshot ? target.headHide : target.hide);
    bounced = Boolean(r.bounce);
    ar = armorOutcome(r);
    d = r.flat !== undefined ? Math.min(d, r.flat) : d * r.factor;
  }
  dealDamage(world, target, d, source, def, { headshot, bounced, shot, quiet, blast, ar: blast ? -1 : ar }); // 爆炸：不播子彈打在護甲上的聲音
}

// 槍、手榴彈的流血機率：護甲擋完還有 3 點以上才會流血，機率「傷害 ÷ 65」，最高 40%
export const BLEED = { min: 3, div: 65, max: 0.4 };
export function bleedChance(d) {
  return d >= BLEED.min ? Math.min(BLEED.max, d / BLEED.div) : 0;
}

// 骨折（只有玩家）：護甲擋完還有 min 點以上、不是爆頭、不是火燒，機率「傷害 ÷ div」，最高 max；爆炸 ×blast。
// 打到腳的機率 leg（爆炸 legBlast），不然是手。腳：不能跑、走路 ×legSpeed；手：散佈 ×armSpread。用夾板治好
export const FRACTURE = { min: 10, div: 160, max: 0.2, blast: 1.5, leg: 0.6, legBlast: 0.8, legSpeed: 0.75, armSpread: 1.4 };
export function fractureChance(d, blast = false) {
  return d >= FRACTURE.min ? Math.min(FRACTURE.max * (blast ? FRACTURE.blast : 1), (d / FRACTURE.div) * (blast ? FRACTURE.blast : 1)) : 0;
}

// 扣血、流血、受擊事件、死亡。近戰直接呼叫這個（無視護甲，也不會磨損護甲；砍在天生的硬皮上只有一半傷害）
// info：{ headshot, bounced, melee, bleed（流血機率，沒給就依傷害計算）, shot（霰彈那一槍的編號）, fire（汽油彈的火：不流血、不骨折）, chip（不怕火的也扣：火焰塔打焚化爐屍）, blast（爆炸）,
//         ar（命中的結果，見 armorOutcome；近戰、火這些沒有算護甲的是 -1） }
export function dealDamage(world, target, d, source, def, info = {}) {
  if (pveMate(world, target, source)) return;
  if (target.tpass || target.tally) return; // 0.94 火車模式的乘客：只會被殭屍咬（trainpass.js 自己扣）；1.39.0 幫忙的盟友打不到
  if (world.test?.god && target.kind === 'player') d = 0; // 測試房間的「無敵」：照樣算打中（看得到、聽得到），只是不扣血、不流血、不骨折
  // 搶劫模式（0.64）：倒地的人、隊友打不到；幽靈有機會閃過；護甲條先吃掉（heist.js）
  if (world.hs && target.kind === 'player') {
    const left = heistAbsorb(world, target, d, source, info);
    if (left === null) return;
    d = left;
  }
  // 搶劫模式的技能：玩家打警察、保全的傷害（砲塔另外算）
  if (world.hs && target.kind === 'npc' && source?.kind === 'player' && !source.turret && !info.raw) d *= heistOut(world, source, target, def, info);
  if (info.fire && target.fireImmune && !info.chip) return; // 殭屍模式的焚化爐屍：不怕火（火焰塔的「一下 1 點」除外）
  // 殭屍模式：打不到隊友（自己的手榴彈還是會炸到自己）；刀砍殭屍很痛
  if (world.zm && target.kind === 'player' && source && source.kind === 'player' && source.id !== target.id && !(world.zm.ot?.ff > 0)) return;
  // 0.89 火車模式：殭屍（Boss、爆屍爆炸、酸液、火彈也算）打玩家只有五分之一（自己的手榴彈、汽油彈照舊）
  const zmul = world.zm?.train && target.kind === 'player' && source?.kind !== 'player' ? (source?.traid ? THUMAN.dmg : TM.zombieDmg) : 1; // 1.19.0 人類敵人：打五折（殭屍兩折）
  d *= zmul;
  // 殭屍模式的能力飲料「不怕爆炸」：自己的爆炸炸不到自己，別的爆炸只扣一半
  if (world.zm && info.blast && target.kind === 'player' && target.perks?.includes('phd')) {
    if (source && source.id === target.id) return;
    d *= 0.5;
  }
  if (world.zm && info.melee && target.horde) d *= ZOMBIE_MELEE;
  // 合作模式：打到隊友（別的玩家）傷害減半（子彈、近戰、手榴彈都一樣）
  if (target.kind === 'player' && source && source.kind === 'player' && source.id !== target.id && sameTeam(world, target, world.byId.get(source.id) ?? source)) d *= FRIENDLY_FIRE; // 組隊（0.52）：同一隊的才算
  const headshot = Boolean(info.headshot);
  const bounced = Boolean(info.bounced);
  if (info.melee && target.hide) d *= 0.5;
  // 殭屍模式的 Boss：撞牆暈倒的時候受到的傷害加倍
  if (world.zm && target.zboss && target.charge?.phase === 'stun') d *= 2;
  // 殭屍模式的盔甲屍：身體的傷害先打在防彈衣上，吃滿跟牠的生命一樣多就壞掉（之後子彈不再被擋）；爆頭、火燒直接扣生命
  if (target.vest > 0 && !headshot && !info.fire) {
    const a = Math.min(target.vest, d);
    target.vest -= a;
    d -= a;
    if (target.vest <= 0) {
      target.vest = 0;
      target.hide = 0;
      world.events.push({ type: 'zvest', x: target.x, y: target.y });
    }
  }
  // 殭屍模式的一擊必殺：最後才算（硬皮、刀砍減半之後），一下就死（Boss 不會）
  if (world.zm && target.horde && !target.zboss && !target.ot && world.zm.insta > 0 && source && source.kind === 'player') d = Math.max(d, target.hp);
  // 加班回合（彩蛋）：AI wang 第一次血打光停在 1（轉正）、CTO 甩鍋給旁邊的同事、下班了打不動
  if (world.zm?.ot && target.ot) d = otDamage(world, target, d, source, def, info);
  // 針劑：受到的傷害倍率（護體針、鎮痛針）；續命針：生命不會掉到 1 以下
  if (target.stims?.length || target.sides?.length) {
    d *= stimMul(target, 'dmg');
    if (hasStim(target, 'undying')) d = Math.min(d, Math.max(0, target.hp - 1));
  }
  target.hp -= d;
  // 短時間內累積的傷害：近距離霰彈、狙擊爆頭這種一瞬間的重擊會把人打成肉塊。
  // 從第一發開始算 0.15 秒（recentT 是這段時間的起點），全自動連射不會一直累積下去
  if (world.time - target.recentT > 0.15) {
    target.recentDmg = 0;
    target.recentT = world.time;
  }
  target.recentDmg += d;
  // 會流血的角色（玩家）：傷害越重越容易流血；刀砍的流血機率看武器
  const pad = target.canBleed ? bleedMul(headshot ? target.helmet : target.armor) : 1; // 緩衝詞條：比較不會流血
  if (target.canBleed && !info.fire && !target.bleeding && !hasStim(target, 'noBleed') && d >= BLEED.min && world.rng.float() < bleedRoll(target, d, info) * pad) {
    target.bleeding = true;
    if (world.zm?.train && target.kind === 'player') Object.assign(target, { bleedUntil: world.time + TM.bleed.secs, bleedLeft: TM.bleed.secs }); // 1.12.0 火車模式：流 5 秒就自己停
    world.events.push({ type: 'bleedStart', id: target.id });
  }
  // 骨折：只有玩家；霰彈同一槍的彈丸合起來算一次（和流血一樣）
  // 霰彈的彈丸一顆傷害很小：合起來夠了才算（boneRoll 照合計傷害）
  if (target.kind === 'player' && !world.zm && !world.hs && !info.fire && !headshot && (info.shot || d / zmul >= FRACTURE.min)) { // 1.12.0 使用者：火車模式拿掉骨折、夾板（0.76～1.11 火車模式也會骨折）
    const chance = boneRoll(target, d / zmul, info);
    if (chance > 0 && world.rng.float() < chance) {
      const leg = world.rng.float() < (info.blast ? FRACTURE.legBlast : FRACTURE.leg);
      target.fracture = { leg: Boolean(target.fracture?.leg) || leg, arm: Boolean(target.fracture?.arm) || !leg };
      world.events.push({ type: 'fracture', id: target.id, limb: leg ? 'leg' : 'arm' });
    }
  }
  // 0.93 火車模式的近戰：被殭屍打到，蓄到一半的力散掉（重新蓄）
  if (world.zm?.train && target.kind === 'player' && source?.horde && d > 0 && target.tm?.hold?.charging) {
    const h = target.tm.hold;
    h.t = TM_MELEE.tap;
    h.c = 0;
    h.full = false;
    world.events.push({ type: 'tmlost', id: target.id });
  }
  target.lastHitBy = source.turret && world.hs ? -1 : source.id; // 0.72 搶劫模式的砲塔打的：警察不會去找放砲塔的人（看得到砲塔就打砲塔）
  target.lastHitTime = world.time;
  target.lastHitFrom = info.quiet ? roughFrom(world, target, source) : { x: source.x, y: source.y };
  target.lastHitArea = Boolean(info.blast || info.fire); // 爆炸、火：lastHitFrom 是爆炸點、火（不是丟的人在哪裡）
  world.events.push({
    type: 'hit', id: target.id, by: source.id, damage: d, headshot, bounced, melee: Boolean(info.melee), crit: info.crit === true, fire: info.fire === true, ar: info.ar ?? -1, tm: info.tm === true,
    x: target.x, y: target.y, fromX: target.lastHitFrom.x, fromY: target.lastHitFrom.y, tur: source.turret === true,
  });
  if (world.test?.god && target.kind === 'player') return; // 測試房間的無敵：倒地的時候再被打也不會死
  // 靶場的靶：打不死、護甲打不壞
  if (target.kind === 'target') {
    target.hp = target.maxHp;
    if (target.armor) target.armor.dur = target.armor.max;
    return;
  }
  if (target.hp <= 0) {
    if (target.downed) kill(world, target, source, def, info); // 倒地時再受傷：直接死
    else if (canDown(world, target)) down(world, target, source, def);
    else kill(world, target, source, def, info);
  } else if (target.kind === 'npc' && d > 0 && !source?.tpass) say(world, target, 'hurt', SAY.hurtChance); // 敵人被打痛了叫一聲
}

// 敵人打倒了玩家：說一句（解決了！）
function gloat(world, target, source) {
  const k = source && target.kind === 'player' ? world.byId.get(source.id) : null;
  if (k && k.kind === 'npc' && !k.dead && !k.tpass) say(world, k, 'kill', 0.8);
}

// 很小聲的槍：中彈的人只知道大概從哪裡打來的（方向偏一點、距離不準）
export function roughFrom(world, target, source) {
  const d = Math.hypot(source.x - target.x, source.y - target.y);
  const a = Math.atan2(source.y - target.y, source.x - target.x) + world.rng.range(-QUIET_FUZZ.angle, QUIET_FUZZ.angle);
  const r = d * world.rng.range(QUIET_FUZZ.dist[0], QUIET_FUZZ.dist[1]);
  return { x: target.x + Math.cos(a) * r, y: target.y + Math.sin(a) * r };
}

// 這一下要擲的流血機率。霰彈同一槍的彈丸：用合計傷害算一次機率（前面幾顆擲過的部分扣掉），
// 所以一槍全中的機率和「一發合計傷害的子彈」一樣，不會因為彈丸多就幾乎一定流血
function bleedRoll(target, d, info) {
  if (info.bleed !== undefined) return info.bleed;
  if (!info.shot) return bleedChance(d);
  if (target.bleedShot?.id !== info.shot) target.bleedShot = { id: info.shot, d: 0 };
  const acc = target.bleedShot;
  const before = bleedChance(acc.d);
  acc.d += d;
  return before >= 1 ? 0 : (bleedChance(acc.d) - before) / (1 - before);
}

// 骨折這一下的機率（霰彈同一槍合起來算一次）
function boneRoll(target, d, info) {
  if (!info.shot) return fractureChance(d, info.blast);
  if (target.boneShot?.id !== info.shot) target.boneShot = { id: info.shot, d: 0 };
  const acc = target.boneShot;
  const before = fractureChance(acc.d);
  acc.d += d;
  return before >= 1 ? 0 : (fractureChance(acc.d) - before) / (1 - before);
}

// 火車模式（0.76）的骨折機率倍率（殭屍咬一口 40：大約 10%）
export const TRAIN_BONE = 0.5;

// 合作模式：打到隊友的傷害倍率
export const FRIENDLY_FIRE = 0.5;
// 殭屍模式：刀砍殭屍的傷害倍率（和 zombies.js 的 ZM.meleeMul 一樣）
export const ZOMBIE_MELEE = 2.5;

// 合作模式的倒地：time 倒地多久沒人扶就死、revive 隊友按住 E 幾秒扶起來、hp 扶起來剩多少血、range 要站多近、crawl 爬的速度（走路的幾倍）
export const DOWNED = { time: 30, revive: 3, hp: 30, range: 1.4, crawl: 0.3 };

// 還有隊友能來扶（活著、沒倒地、還在這一局）才會倒地，不然就直接死
function canDown(world, t) {
  // 搶劫模式：倒地 HEIST.downs 次之後再倒就直接被捕（單人也會倒地：用急救包自己爬起來）
  if (world.hs) return t.kind === 'player' && !t.downed && (t.hsDowns ?? 0) < (t.hsDownMax ?? HEIST.downs);
  // 殭屍模式單人：喝了「自救」就先倒地，幾秒後自己站起來
  if (world.zm && !world.coop && t.kind === 'player' && !t.downed && t.perks?.includes('revive')) return true;
  return t.kind === 'player' && !t.downed && world.players.some((q) => q !== t && sameTeam(world, q, t) && !q.dead && !q.result && !q.downed); // 合作、組隊：有隊友還站著才會倒地
}

// 扶起一個人要幾秒（殭屍模式：喝了「自救」的人扶隊友快一倍）
export function reviveTime(p) {
  if (p && p.hsClass) return DOWNED.revive * (p.hsClass === 'mastermind' ? HEIST.revive : 1) * (1 - (p.hsMods?.reviveFast ?? 0)); // 搶劫模式：指揮官、鼓舞
  return DOWNED.revive * (p && p.perks?.includes('revive') ? 0.5 : 1);
}
export const SELF_REVIVE = 4; // 殭屍模式單人「自救」：倒地幾秒後自己站起來

// 倒地：不能開槍、用東西、搜刮、撤離，只能慢慢爬；敵人不會再打倒地的人；再受傷就直接死
function down(world, t, source, def) {
  t.hp = 0;
  // 記下是誰打倒的（沒人扶、流血到死的時候，死亡畫面照樣寫是誰）
  const src = source ? { id: source.id, kind: source.kind, name: source.name, type: source.type, x: source.x, y: source.y } : null;
  t.downed = { t: DOWNED.time, src, def: def ?? null, revive: 0 };
  if (world.zm && !world.coop) Object.assign(t.downed, { t: SELF_REVIVE, self: true }); // 自救
  t.bleeding = false;
  t.using = null;
  t.swing = null;
  tmCancel(t);
  t.pinned = null; // 殭屍模式：倒地了，纏人屍放開
  t.hooked = null; // 勾人屍也放開
  t.reloadT = 0;
  t.aiming = false;
  if ((world.zm || world.hs) && t.kind === 'player') lastStandGun(world, t); // 搶劫模式也可以用手槍還擊
  if (world.hs && t.kind === 'player') heistDowned(world, t);
  t.sprinting = false;
  t.looting = null;
  t.extractT = 0;
  t.deathAngle = source ? Math.atan2(t.y - source.y, t.x - source.x) : t.angle + Math.PI;
  world.events.push({ type: 'downed', id: t.id, by: source ? source.id : -1, x: t.x, y: t.y });
  gloat(world, t, source);
}

// 殭屍模式的最後一搏：倒地的時候拿出手槍（身上有手槍就換成那一把；沒有就先借一把老舊手槍和兩個彈匣，站起來還你原本的槍）
function lastStandGun(world, t) {
  const pistol = [0, 1].find((k) => t.weapons[k] && WEAPONS[t.weapons[k].id]?.type === 'pistol');
  if (pistol !== undefined) t.slot = pistol;
  else {
    const ammo = makeItem(world, 'ammo_9mm', 16);
    ammo.n = 16;
    t.inv.push(ammo);
    t.lastStand = { item: t.weapons[1] ?? null, ammo: ammo.uid };
    t.weapons[1] = makeItem(world, 'pistol_old');
    t.slot = 1;
  }
  t.fireCd = Math.max(t.fireCd ?? 0, 0.3);
}

// 站起來：借的手槍、沒打完的子彈還回去
function endLastStand(t) {
  if (!t.lastStand) return;
  const i = t.inv.findIndex((s) => s.uid === t.lastStand.ammo);
  if (i >= 0) t.inv.splice(i, 1);
  t.weapons[1] = t.lastStand.item;
  t.lastStand = null;
  t.reloadT = 0;
  if (t.slot === 1 && !t.weapons[1]) t.slot = t.weapons[0] ? 0 : 2;
}

// 倒地太久（或沒有隊友能來扶了）：死
export function finishDowned(world, t) {
  if (!t.downed || t.dead) return;
  const d = t.downed;
  const src = d.src ? (world.byId.get(d.src.id) ?? d.src) : null;
  t.downed = null;
  kill(world, t, src, d.def);
}

// 扶起來：回一點血、止血
export function revive(world, t, by) {
  if (!t.downed || t.dead) return;
  t.downed = null;
  endLastStand(t);
  t.hp = Math.min(t.maxHp, world.zm?.train ? Math.max(1, Math.round(t.maxHp * TM.reviveHp)) : DOWNED.hp); // 0.76 火車模式：扶起來只剩兩成
  t.bleeding = false;
  if (world.hs && t.kind === 'player') heistRevived(world, t, by); // 搶劫模式的技能：搶救
  world.events.push({ type: 'revived', id: t.id, by: by.id, x: t.x, y: t.y });
}

// 流血：每秒掉血，血流光就死（0.76.1 火車模式的玩家：流不死，最少剩 TM.bleedFloor）
export function bleedTick(world, e, dt) {
  if (!e.bleeding || e.dead) return;
  if (world.test?.god && e.kind === 'player') return; // 測試房間的「無敵」：流血不扣血
  if (world.zm?.train && e.kind === 'player') {
    // 1.12.0 使用者：流血 5 秒、每秒扣 1（時間到自己停；繃帶照樣止血）。一樣流不死（最少剩 TM.bleedFloor）
    if (!Number.isFinite(e.bleedUntil)) e.bleedUntil = world.time + TM.bleed.secs; // 換站帶過來的、舊的流血
    if (e.hp > TM.bleedFloor) e.hp = Math.max(TM.bleedFloor, e.hp - TM.bleed.rate * dt);
    e.bleedLeft = Math.max(0, e.bleedUntil - world.time); // 1.13.2 還剩幾秒（斷線重連、換站帶過去：trainrun.js 的 personOf）
    if (world.time >= e.bleedUntil) {
      e.bleeding = false;
      e.bleedUntil = null;
      e.bleedLeft = null;
      world.events.push({ type: 'bleedStop', id: e.id, self: true });
    }
    return;
  }
  e.hp -= BLEED_RATE * dt;
  if (e.hp <= 0) {
    if (canDown(world, e)) down(world, e, null, null);
    else kill(world, e, null, null);
  }
}

// source、def 是 null 表示失血而死
function kill(world, target, source, def, info = {}) {
  target.hp = 0;
  target.dead = true;
  target.bleeding = false;
  target.stims = []; // 針劑、副作用都沒了
  target.sides = [];
  target.fracture = null;
  target.blind = null;
  target.burn = null;
  target.using = null;
  target.swing = null;
  tmCancel(target);
  target.deathTime = world.time;
  // 往中彈的方向倒下（失血而死就往面向的反方向倒）
  target.deathAngle = source ? Math.atan2(target.y - source.y, target.x - source.x) : target.angle + Math.PI;
  // 0.15 秒內吃到超過最大血量 1.1 倍才變肉塊：近距離霰彈全中、狙擊爆頭；一般步槍爆頭只會倒地
  target.gibbed = typeof info.gib === 'boolean' ? info.gib : Boolean(source) && target.recentDmg >= target.maxHp * 1.1;
  if (target.kind === 'npc') emitNoise(world, target.x, target.y, DEATH_THUD, 'thud', target.id);
  target.pinned = null; // 殭屍模式：被纏人屍抓著
  target.hooked = null; // 被勾人屍勾著
  world.events.push({
    type: 'death', id: target.id, by: source ? source.id : -1, x: target.x, y: target.y,
    angle: target.deathAngle, gibbed: target.gibbed, tur: source?.turret === true,
  });
  if (target.kind === 'npc') say(world, target, 'die');
  gloat(world, target, source);
  // 殭屍模式：沒有屍體可以搜，玩家死了等下一回合重來（結局由 zombies.js 決定）；搶劫模式也是（被捕的人下一次喘息回來，heist.js）
  if (world.zm?.train && target.traid) target.corpse = makeCorpseContainer(world, target).id; // 1.19.0 火車模式的人類敵人：屍體搜得到（他的槍、子彈、身上的東西）
  if (world.zm || world.hs) return;
  // 倒下的人（拾荒者、玩家、野獸）都變成可以搜的屍體：身上的東西誰都能拿
  target.corpse = makeCorpseContainer(world, target).id;
  if (target.kind === 'player' && source && source.id === target.id) {
    const burn = def && def.kind === 'molotov';
    target.result = { killer: '', weapon: '', rarity: 'common', title: burn ? '你被自己燒死了' : '你被自己炸死了', reason: `被自己的${def ? def.name : '東西'}${burn ? '燒死' : '炸死'}，身上的東西都沒了。` };
  } else if (target.kind === 'player' && source?.overdose) {
    target.result = { killer: '', weapon: '', rarity: 'common', title: '打太多針', reason: '同時打了太多針，身體撐不住了，身上的東西都沒了。' };
  } else if (target.kind === 'player') {
    target.result = source
      ? { killer: source.name || (source.kind === 'npc' ? '拾荒者' : '玩家'), weapon: def.name, rarity: def.rarity ?? 'common' }
      : { killer: '失血過多', weapon: '', rarity: 'common' };
  }
}
