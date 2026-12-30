import { damageBarrier, SANDBAG } from './cover.js';
import { carAlarmBlast } from './trainmapfx.js';
import { THROWABLES, ITEMS, WEAPONS } from '../data/items.js';
import { MAX_THROWABLES } from '../config.js';
import { BLOCK_INFO, B, BULLETPROOF, OPAQUE, F } from './tiles.js';
import { castRayMask, lineClear, angleDiff, rayCircle } from './visibility.js';
import { emitNoise } from './noise.js';
import { applyDamage, dealDamage } from './combat.js';
import { consumeOne } from './inventory.js';
import { say } from './voice.js';
import { glassNear } from './glass.js';
import { ammoCarBlast } from './trainammo.js';
import { trapBlast } from './traintraps.js';

// 投擲物（純邏輯）：破片手榴彈、煙霧彈、閃光彈、汽油彈。
//   丟出去會飛向滑鼠的位置（最遠 THROW_RANGE 格），碰到牆、樹、關著的門就停下來；
//   可以丟過圍籬、沙包、木箱、灌木。引信從丟出去開始算，時間到就爆炸／冒煙。
// 破片：範圍內的人都會受傷（越近越痛），牆、樹、沙包後面的不會；會被防彈衣擋（算穿甲等級）。
// 煙霧：一團擋住所有人視線的煙（玩家、敵人都看不穿），子彈還是打得過去。
// 閃光：看得到它的人（範圍內、中間沒有牆、沒有煙）好幾秒看不到東西；越近越久，背對著比較輕。
// 汽油彈：落地就燒起來（掉進水裡就熄了），火裡的人每秒受傷（護甲擋不住），敵人會跑出來。

export const THROW_RANGE = 14; // 最遠丟幾格
export const THROW_SPEED = 13; // 飛行速度（格/秒）
export const THROW_COOLDOWN = 0.8; // 丟完多久才能再丟
const MAX_SMOKES = 12;
const MAX_FIRES = 10;
// 著火：被汽油彈燒到之後，離開火還會再燒 time 秒、每秒 dmg（護甲擋不住）。走進水裡、倒地就熄了
export const BURN = { time: 3, dmg: 5 };

// 投擲物的種類（輸入只認這幾個）；沒有這種東西時的提示
export const THROW_KINDS = ['frag', 'smoke', 'flash', 'molotov', 'decoy'];
const NONE_LEFT = { frag: '沒有手榴彈', smoke: '沒有煙霧彈', flash: '沒有閃光彈', molotov: '沒有汽油彈', decoy: '沒有誘餌娃娃、噪音罐' };

// 會擋住投擲物的：牆、窗、門、樹、岩石、廢車…（圍籬、沙包、木箱、灌木丟得過去）
const THROW_BLOCK = Uint8Array.from(BLOCK_INFO, (b, i) => (
  i === B.WALL || i === B.WINDOW || i === B.DOOR || i === B.TREE || i === B.ROCK || i === B.WRECK || i === B.LOCKED ||
  i === B.EXIT || i === B.GENERATOR || i === B.COUNTER || i === B.CAVE || i === B.ROOF || i === B.VOID || i === B.ENTRANCE || i === B.STAIRS || i === B.BUYDOOR || i === B.WALLBUY || i === B.PERK || i === B.AMMOBOX || i === B.PAP || i === B.TURRETBOX || i === B.FLAMEBOX || i === B.TRAP ? 1 : 0
)); // 殭屍模式窗戶的木板丟得過去
const ray = { dist: 0, tx: 0, ty: 0, hit: false };

// 身上某一種投擲物（kind：frag / smoke）的第一疊
export function throwableOf(p, kind) {
  return p.inv.find((it) => ITEMS[it.id] && ITEMS[it.id].cat === 'throw' && THROWABLES[it.id].kind === kind) ?? null;
}

// 從 (x, y) 往 (tx, ty) 丟，會落在哪裡（最遠 THROW_RANGE 格，碰到牆、窗、門就停在前面）
export function throwLanding(world, x, y, tx, ty) {
  let dx = tx - x;
  let dy = ty - y;
  const d = Math.hypot(dx, dy);
  if (d < 1e-3) return { x, y };
  dx /= d;
  dy /= d;
  const dist = Math.min(THROW_RANGE, Math.max(1, d));
  const r = castRayMask(world.map, THROW_BLOCK, x, y, dx, dy, dist, ray);
  const go = r.hit && r.dist < dist ? Math.max(0, r.dist - 0.2) : dist;
  return { x: x + dx * go, y: y + dy * go };
}

export function throwItem(world, p, kind, aimX, aimY) {
  if (world.safehouse || p.dead || p.result || (p.throwCd ?? 0) > 0 || p.swing) return false;
  if (world.throwables.length >= MAX_THROWABLES) return false;
  const it = throwableOf(p, kind);
  if (!it) {
    world.events.push({ type: 'notice', id: p.id, text: NONE_LEFT[kind] ?? '沒有這種東西' });
    return false;
  }
  const def = THROWABLES[it.id];
  consumeOne(p, it.uid);
  p.throwCd = THROW_COOLDOWN;
  p.using = null; // 丟東西會中斷治療、換彈
  p.reloadT = 0;
  // 目標點：滑鼠的位置，太遠就丟到最遠的地方
  let dx = Number.isFinite(aimX) ? aimX - p.x : Math.cos(p.angle);
  let dy = Number.isFinite(aimY) ? aimY - p.y : Math.sin(p.angle);
  let d = Math.hypot(dx, dy);
  if (d < 1e-3) {
    dx = Math.cos(p.angle);
    dy = Math.sin(p.angle);
    d = 1;
  }
  const dist = Math.min(THROW_RANGE, Math.max(1, d));
  world.throwables.push({
    id: world.nextThrowId++, item: it.id, kind: def.kind, owner: p.id, ownerName: p.name,
    x: p.x, y: p.y, px: p.x, py: p.y, dx: dx / d, dy: dy / d, left: dist, t: 0, fuse: def.fuse, landed: false,
    ox: p.x, oy: p.y, // 從哪裡丟的（被火燒到的人知道東西從哪個方向丟過來）
  });
  emitNoise(world, p.x, p.y, 3, 'swing', p.id);
  world.events.push({ type: 'throw', id: p.id, x: p.x, y: p.y, kind: def.kind });
  return true;
}

export function updateThrowables(world, dt) {
  for (const g of world.throwables) {
    g.px = g.x;
    g.py = g.y;
    g.t += dt;
    if (!g.landed) {
      const step = Math.min((g.speed ?? THROW_SPEED) * dt, g.left);
      const r = castRayMask(world.map, THROW_BLOCK, g.x, g.y, g.dx, g.dy, step + 0.15, ray);
      const wall = r.hit && r.dist < step + 0.15 ? r.dist : Infinity;
      const body = g.shell ? shellBody(world, g, Math.min(step, wall)) : null; // 榴彈：飛的時候撞到人
      if (body) {
        g.x += g.dx * body.dist;
        g.y += g.dy * body.dist;
        g.traveled += body.dist;
        g.landed = true;
        g.hitId = body.e.id;
      } else if (wall < Infinity) {
        // 撞到東西：停在前面一點點
        const stop = Math.max(0, wall - 0.2);
        g.x += g.dx * stop;
        g.y += g.dy * stop;
        if (g.shell) g.traveled += stop;
        g.landed = true;
        if (!g.shell) world.events.push({ type: 'land', x: g.x, y: g.y, kind: g.kind });
      } else {
        g.x += g.dx * step;
        g.y += g.dy * step;
        g.left -= step;
        if (g.shell) g.traveled += step;
        if (g.left <= 1e-6) {
          g.landed = true;
          if (!g.shell) world.events.push({ type: 'land', x: g.x, y: g.y, kind: g.kind });
        }
      }
    }
    // 1.32.1 噪音罐：落地之後每秒響一次（看不到人、靠聽的殭屍也會過來）
    if (g.landed && !g.done && THROWABLES[g.item]?.lure && world.time >= (g.lureT ?? 0)) {
      g.lureT = world.time + 1;
      emitNoise(world, g.x, g.y, THROWABLES[g.item].noise, 'decoy', g.owner);
    }
    if (g.shell) {
      if (g.landed || g.t >= g.fuse) shellHit(world, g);
    } else if (g.t >= g.fuse || (g.landed && THROWABLES[g.item].impact)) detonate(world, g);
  }
  world.throwables = world.throwables.filter((g) => !g.done);
  for (const s of world.smokes) s.t += dt;
  world.smokes = world.smokes.filter((s) => s.t < s.dur);
  updateFires(world, dt);
  updateBurning(world, dt);
}

function detonate(world, g) {
  g.done = true;
  const def = THROWABLES[g.item];
  if (def.lure) return; // 1.32.1 噪音罐：響完就停了（不會爆）
  if (def.kind === 'flash') return flashBang(world, g, def);
  if (def.kind === 'molotov') return ignite(world, g, def);
  if (def.kind === 'smoke') {
    if (world.smokes.length >= MAX_SMOKES) world.smokes.shift();
    world.smokes.push({ x: g.x, y: g.y, t: 0, dur: def.duration, radius: def.radius });
    emitNoise(world, g.x, g.y, 10, 'smoke', g.owner);
    world.events.push({ type: 'smoke', x: g.x, y: g.y });
    return;
  }
  explode(world, g, def, def);
}

// 爆炸（破片手榴彈、榴彈）：b 是範圍、中心傷害、穿甲、聲音；def 是算在誰頭上的武器（死亡畫面寫的名字）
// 霧光槍的能量彈（g.energy）：綠色的小爆開、不會傷到自己、不會打壞沙袋。
// 殭屍模式：爆炸打殭屍跟著回合變強（world.zm.blastMul；霧光槍不算）
// 1.44.0 火車模式的榴彈塔、迫擊砲（大家的）在 (x, y) 爆炸：b = { radius, damage, pen, noise, boss }，name：死亡畫面寫的名字
export function turretBlast(world, x, y, b, name) {
  explode(world, { x, y, owner: -1, ownerName: name, ownerKind: 'player', turret: true }, b, { name, rarity: 'common' });
}

function explode(world, g, b, def) {
  if (world.zm?.train && !g.energy) carAlarmBlast(world, g.x, g.y, b.radius ?? 4); // 1.42.0 炸到路邊停的車：汽車警報（1.42.1 審查：照這一顆的爆炸範圍；霧光槍不算）
  emitNoise(world, g.x, g.y, b.noise, g.energy ? 'impact' : 'explosion', g.owner);
  world.events.push({ type: g.energy ? 'zap' : 'explode', x: g.x, y: g.y, radius: b.radius });
  if (world.zm?.train && !g.energy) trapBlast(world, g.x, g.y, b.radius ?? 3); // 1.48.0 炸到詭雷（跟著爆）、油桶（破掉）
  if (world.zm?.train && !g.energy && !g.turret) ammoCarBlast(world, g.x, g.y); // 1.32.0 炸到彈藥車廂：連環爆（1.44.0 自己的榴彈塔、迫擊砲不會）
  // 丟的人可能已經死了、離開了：一樣算他的
  const source = world.byId.get(g.owner) ?? { id: g.owner, kind: g.ownerKind ?? 'player', name: g.ownerName || '玩家', x: g.x, y: g.y };
  const blast = { ...source, x: g.x, y: g.y, ...(g.turret ? { turret: true } : {}) }; // 受傷的方向是從爆炸點過來；1.44.0 砲塔打死的（掉東西）
  // 附近的沙袋扣耐久（越近扣越多）
  if (world.hs && !g.energy) glassNear(world, g.x, g.y, b.radius, g.owner); // 0.70 搶劫模式：附近的窗戶震破
  const r = Math.ceil(b.radius);
  for (let ty = Math.floor(g.y) - r; ty <= Math.floor(g.y) + r; ty++) {
    for (let tx = Math.floor(g.x) - r; tx <= Math.floor(g.x) + r; tx++) {
      const d = Math.hypot(tx + 0.5 - g.x, ty + 0.5 - g.y);
      if (d <= b.radius && !g.energy && !g.turret) damageBarrier(world, tx, ty, SANDBAG.blast * (1 - d / (b.radius + 1)));
    }
  }
  for (const e of world.entities.slice()) {
    if (e.dead || e.hp === undefined) continue;
    if (g.energy && e.id === g.owner) continue;
    if (g.turret && e.kind === 'player') continue; // 1.44.0 自己的砲塔不炸人（公司和諧的時候也是）
    const d = Math.hypot(e.x - g.x, e.y - g.y);
    if (d > b.radius) continue;
    // 牆、樹、沙包、木箱後面的不會被炸到
    if (!lineClear(world.map, BULLETPROOF, g.x, g.y, e.x, e.y)) continue;
    const k = d < 1.2 ? 1 : 1 - (d - 1.2) / (b.radius - 1.2);
    const boss = b.boss !== undefined && (e.zboss || e.ot) ? b.boss : 1; // 1.44.0 砲塔的爆炸打 Boss 的倍率
    applyDamage(world, e, b.damage * k * zombieBlast(world, g, e) * boss, b.pen, false, 1, { ...blast, id: source.id, kind: source.kind, name: source.name, hsMods: source.hsMods }, def, 2, 0, false, true);
  }
}

// 殭屍模式：手榴彈、榴彈、誘餌娃娃打殭屍的倍率（跟著回合變強，第 1 回合 ×1；zombies.js 開回合時算好）
function zombieBlast(world, g, e) {
  return world.zm && e.horde && !g.energy ? world.zm.blastMul ?? 1 : 1;
}

// 榴彈這一步會不會撞到人（發射的人自己不算）：回傳最近的 { e, dist }
function shellBody(world, g, maxD) {
  let best = null;
  for (const o of world.entities) {
    if (o.id === g.owner || o.dead || o.hp === undefined) continue;
    if (world.pve && o.kind === 'player' && world.byId.get(g.owner)?.kind !== 'npc') continue; // 第一人稱的連線：榴彈穿過隊友（原版不會打開 pve）
    if (g.turret && (o.kind === 'player' || o.tpass || o.tally)) continue; // 1.44.0 榴彈塔的榴彈穿過自己人（不會在隊友身上爆）
    const r = o.radius ?? 0.3;
    const t = Math.hypot(o.x - g.x, o.y - g.y) < r ? 0 : rayCircle(g.x, g.y, g.dx, g.dy, o.x, o.y, r);
    if (t >= 0 && t <= maxD && (!best || t < best.dist)) best = { e: o, dist: t };
  }
  return best;
}

// 榴彈停下來了（撞到人、牆，或飛到準心）：飛不到 arm 格的是啞彈（不會爆，打到人還是會痛），
// 不然打到的人先吃一下直接命中，再爆炸。都算發射的人的（死亡畫面寫榴彈發射器）
function shellHit(world, g) {
  g.done = true;
  const def = WEAPONS[g.weapon];
  const live = world.byId.get(g.owner);
  const source = live ? { ...live, x: g.ox, y: g.oy } : { id: g.owner, kind: g.ownerKind ?? 'player', name: g.ownerName || '玩家', x: g.ox, y: g.oy, ...(g.turret ? { turret: true } : {}) }; // 直接打中：方向從發射的位置來（1.44.0 榴彈塔：算砲塔打死的）
  const hit = g.hitId !== undefined ? world.byId.get(g.hitId) : null;
  const armed = g.traveled >= g.arm;
  if (hit && !hit.dead) applyDamage(world, hit, g.direct * (armed ? 1 : 0.5) * zombieBlast(world, g, hit) * (g.blast.boss !== undefined && (hit.zboss || hit.ot) ? g.blast.boss : 1), g.blast.pen, false, 1, source, g.turret ? { name: g.ownerName, rarity: 'common' } : def);
  if (!armed) {
    world.events.push({ type: 'land', x: g.x, y: g.y, kind: 'shell' });
    return;
  }
  explode(world, g, g.blast, g.turret ? { name: g.ownerName, rarity: 'common' } : def);
}

// 閃光彈：看得到它的人（範圍內、中間沒有擋視線的東西和煙）看不到東西。
// 強度：2 格內全額，越遠越小（範圍邊緣 30%）；背對著的 ×0.45、側面 ×0.75。不用亂數（同樣的位置結果一樣）
function flashBang(world, g, def) {
  emitNoise(world, g.x, g.y, def.noise, 'explosion', g.owner);
  world.events.push({ type: 'flash', x: g.x, y: g.y, radius: def.radius });
  for (const e of world.entities) {
    if (e.dead || (e.kind !== 'player' && e.kind !== 'npc') || e.tpass || e.tally) continue; // 0.94 火車模式的乘客：閃不到（1.39.0 盟友也是）
    const d = Math.hypot(e.x - g.x, e.y - g.y);
    if (d > def.radius) continue;
    if (d > 0.8 && (!lineClear(world.map, OPAQUE, g.x, g.y, e.x, e.y) || smokeBlocks(world, g.x, g.y, e.x, e.y))) continue;
    const near = d <= 2 ? 1 : 1 - 0.7 * ((d - 2) / (def.radius - 2));
    const off = d <= 0.8 ? 0 : Math.abs(angleDiff(Math.atan2(g.y - e.y, g.x - e.x), e.angle));
    const facing = off < Math.PI / 3 ? 1 : off < (Math.PI * 2) / 3 ? 0.75 : 0.45;
    const t = Math.round(def.blind * near * facing * 100) / 100;
    if (t < 0.3) continue;
    if (e.kind === 'player') {
      if (!e.blind || e.blind.t < t) e.blind = { t, max: t };
      world.events.push({ type: 'blinded', id: e.id, k: Math.min(1, t / def.blind) });
    } else {
      if (!((e.blindT ?? 0) > 0.3)) say(world, e, 'blind');
      e.blindT = Math.max(e.blindT ?? 0, t);
    }
  }
}

// 汽油彈：落地的地方燒起來（水裡就熄了）
function ignite(world, g, def) {
  const floor = world.map.getFloor(Math.floor(g.x), Math.floor(g.y));
  if (floor === F.WATER) return; // 掉進水裡就熄了（落地的聲音、玻璃碎片已經有了）
  if (world.fires.length >= MAX_FIRES) world.fires.shift();
  world.fires.push({
    x: g.x, y: g.y, t: 0, dur: def.duration, radius: def.radius, tick: 0, item: g.item,
    owner: g.owner, ownerName: g.ownerName, ox: g.ox ?? g.x, oy: g.oy ?? g.y,
  });
  emitNoise(world, g.x, g.y, def.noise, 'explosion', g.owner);
  world.events.push({ type: 'ignite', x: g.x, y: g.y, radius: def.radius });
}

// 殭屍模式（焚化爐屍）：直接在地上點一團火（和汽油彈的火一樣燒人）。loud：有「轟」的一聲（火彈落地）
// 1.48.1 trap：火車模式的陷阱（油桶）點的火：燒不到人、燒死的算砲塔打死的（掉東西）
export function spawnFire(world, x, y, { radius, dur, owner, ownerName = '', loud = false, trap = false }) {
  if (world.map.getFloor(Math.floor(x), Math.floor(y)) === F.WATER) return;
  if (world.fires.length >= MAX_FIRES) world.fires.shift();
  world.fires.push({ x, y, t: 0, dur, radius, tick: 0, item: 'throw_molotov', owner, ownerName, ox: x, oy: y, ...(trap ? { trap: true } : {}) });
  if (loud) world.events.push({ type: 'ignite', x, y, radius });
}

// 火：每秒燒一次火裡的人（護甲擋不住、不會流血、不會骨折；倒地的人不燒，讓他爬出來）
function updateFires(world, dt) {
  if (!world.fires.length) return;
  for (const f of world.fires) {
    f.t += dt;
    f.tick += dt;
    if (f.tick < 1) continue;
    f.tick -= 1;
    const def = THROWABLES[f.item];
    const owner = world.byId.get(f.owner);
    // 受傷的方向：從丟的地方過來（不會一直洩漏丟的人現在在哪裡）
    const source = { id: f.owner, kind: owner ? owner.kind : 'player', name: owner ? owner.name : f.ownerName || '玩家', x: f.ox, y: f.oy, hsMods: owner?.hsMods, ...(f.trap ? { turret: true } : {}) }; // 1.48.1 陷阱的火：算砲塔打死的 // hsMods：搶劫模式的技能
    for (const e of world.entities.slice()) {
      if (e.dead || e.downed || e.result || e.hp === undefined || e.kind === 'target') continue;
      if (world.pve && e.kind === 'player' && source.kind === 'player' && e.id !== f.owner) continue; // 第一人稱的連線：隊友的火燒不到人
      if (f.trap && e.kind === 'player') continue; // 1.48.1 審查：陷阱的火燒不到人（也不會著火）
      if (Math.hypot(e.x - f.x, e.y - f.y) > f.radius + (e.radius ?? 0.3) * 0.5) continue;
      if (!lineClear(world.map, BULLETPROOF, f.x, f.y, e.x, e.y)) continue;
      dealDamage(world, e, def.damage, source, def, { fire: true, bleed: 0 });
      if (!e.dead && !e.downed && !e.fireImmune && !e.tpass && !e.tally) setBurn(world, e, f.item, source); // 0.94 乘客：點不著 // 這一下被燒倒的不會再著火；不怕火的（焚化爐屍、防火屍）點不著
    }
  }
  world.fires = world.fires.filter((f) => f.t < f.dur);
}

// 身上著火（重新點著：時間重算）
function setBurn(world, e, item, source) {
  if (!e.burn) {
    world.events.push({ type: 'burnStart', id: e.id });
    say(world, e, 'burn');
  }
  e.burn = { t: BURN.time, tick: 0, item, src: { ...source } };
}

// 著火的人：離開火之後每秒燒一次，燒完就熄；站在水裡、倒地、死了就熄（還站在火裡的由火來燒，不會燒兩次）
function updateBurning(world, dt) {
  for (const e of world.entities.slice()) {
    const b = e.burn;
    if (!b) continue;
    if (e.dead || e.downed || e.result) {
      e.burn = null;
      continue;
    }
    if (world.map.getFloor(Math.floor(e.x), Math.floor(e.y)) === F.WATER) {
      e.burn = null;
      world.events.push({ type: 'extinguish', id: e.id });
      continue;
    }
    if (inFire(world, e.x, e.y, (e.radius ?? 0.3) * 0.5)) continue;
    b.t -= dt;
    b.tick += dt;
    if (b.tick >= 1) {
      b.tick -= 1;
      dealDamage(world, e, b.dps ?? BURN.dmg, b.src, b.def ?? THROWABLES[b.item], { fire: true, bleed: 0 }); // dps、def：殭屍模式的火焰塔
    }
    if (b.t <= 0 && e.burn === b) e.burn = null;
  }
}

// 這個點在不在火裡（敵人用來躲火）。pad：多留一點距離
export function inFire(world, x, y, pad = 0) {
  for (const f of world.fires ?? []) if (Math.hypot(x - f.x, y - f.y) <= f.radius + pad) return f;
  return null;
}

// 目前的煙有多大（冒出來 2 秒內變大，最後 4 秒慢慢散掉）
export function smokeRadius(s) {
  const grow = Math.max(0, Math.min(1, s.t / 2));
  const fade = Math.max(0, Math.min(1, (s.dur - s.t) / 4));
  return s.radius * (0.4 + 0.6 * grow) * (0.6 + 0.4 * fade);
}

// 視線有沒有被煙擋住：兩點之間的線段穿過煙（或其中一點在煙裡面）
export function smokeBlocks(world, x0, y0, x1, y1) {
  const list = world.smokes;
  if (!list || !list.length) return false;
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len2 = dx * dx + dy * dy;
  for (const s of list) {
    const r = smokeRadius(s) * 0.85;
    if (s.t > s.dur - 1.5) continue; // 快散光了
    const t = len2 > 0 ? Math.max(0, Math.min(1, ((s.x - x0) * dx + (s.y - y0) * dy) / len2)) : 0;
    const cx = x0 + dx * t;
    const cy = y0 + dy * t;
    if (Math.hypot(s.x - cx, s.y - cy) < r) return true;
  }
  return false;
}
