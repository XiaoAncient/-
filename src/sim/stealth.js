import { STEALTH, SMASH, HEIST_LAYOUTS, HOSTAGE } from '../data/heist.js';
import { NPC } from '../config.js';
import { B, OPAQUE } from './tiles.js';
import { Rng } from './rng.js';
import { lineClear, angleDiff } from './visibility.js';
import { canHear, emitNoise, QUIET_SHOT } from './noise.js';
import { combatant, addEntity } from './entity.js';
import { followPath, setGoal, turnToward } from './ai.js';
import { soundAlarm, addBag, tradeHostage, diffOf, DRILL_KINDS } from './heist.js';

// 搶劫模式的潛入（0.66，像 Payday 的 stealth；數值在 data/heist.js 的 STEALTH）。只有開房的那一邊（和單人）跑這裡
//   面具：一開始沒戴（M 戴上）。沒戴面具不能開槍、丟東西、放部署物、碰搶劫的東西；員工區以外沒人會懷疑你
//   可疑的人：戴了面具、背著袋子、在員工區裡。保全（ai.js 的 pickTarget 只看可疑的人）、平民、監視器看到可疑的人會慢慢發現（頭上的 ？）
//   平民：發現了就尖叫、跑去報警（call 秒後、或跑出去警報就響）；聽到槍聲、爆炸、打破玻璃、鑽頭也會跑。按住 E 綁起來就不會報警（殺了要扣錢）
//   保全：被殺了呼叫器會響，pager 秒內要有人按住 E 回（一局最多回 pagers 次）；保全、平民看到屍體警報就響
//   監視器：左右轉，看到可疑的人一陣子警報就響。打壞 broken 台保全室就會發現；保全室的電腦按住 E 讓監視器重播畫面（這一局都看不到）
//   干擾器（幽靈）：放著的時候監視器看不到、呼叫器的時間不會走、平民打不了電話
//   沒響警報就撤離：多 bonus 成、多 xp 經驗；殺了平民每個扣 civPenalty 成

// 警報為什麼響（hsAlarm 事件的 why、畫面的提示）
export const ALARM_WHY = ['', 'gun', 'guard', 'camera', 'call', 'body', 'pager', 'cams', 'boom'];
const CIV = { walk: 1.3, run: 4.2, half: (60 * Math.PI) / 180, wander: 3 };
const BODY = { range: 9, half: (60 * Math.PI) / 180, every: 0.3 };

// ---------- 開局 ----------

export function setupStealth(world, h) {
  const hs = world.hs;
  Object.assign(hs, {
    cams: (h.cams ?? []).map((c, i) => ({ i, tx: c.tx, ty: c.ty, x: c.x, y: c.y, base: c.base, angle: c.base, t: i * 1.7, dead: false, detect: 0, target: -1 })),
    restricted: h.restricted ?? [],
    pagers: [],
    pagersUsed: 0,
    looped: false, // 保全室的電腦：監視器重播畫面
    camsBroken: 0,
    code: false, // 問出金庫密碼了（銀行經理）
    civKilled: 0,
    bodyT: 0,
    why: '',
    noiseSeen: world.noiseSeq ?? 0, // 聽過的聲音到第幾個（scanNoises）
  });
  const rng = new Rng((world.seed + 9393) >>> 0); // 平民用自己的亂數（其他東西的順序不會變）
  for (const c of h.civs ?? []) addCivilian(world, c, rng);
}

function addCivilian(world, c, rng) {
  return addEntity(world, combatant({
    kind: 'npc', type: 'civilian', name: c.manager ? '銀行經理' : '平民', civ: true, manager: Boolean(c.manager), noLoot: true,
    x: c.x, y: c.y, angle: rng.range(-Math.PI, Math.PI), radius: 0.3, hp: 60, maxHp: 60, weapons: [null, null],
    home: { x: c.x, y: c.y }, civState: 'idle', state: 'idle', stateT: rng.range(1, 6), aware: 0, awareness: 0, callT: 0,
    goal: null, path: null, repathT: 0, stuckT: 0, stuckCount: 0, pathFailT: 0, lastNoise: 0, targetId: null, moveSpeed: 0,
  }));
}

// ---------- 誰可疑 ----------

export function inRestricted(hs, x, y) {
  return (hs.restricted ?? []).some((r) => x >= r.x0 && x < r.x1 && y >= r.y0 && y < r.y1);
}

// 可疑的人（保全、平民、監視器會注意的）：戴了面具、背著袋子、在員工區裡
export function suspect(world, p) {
  return Boolean(p.hsMasked) || (p.hsBag !== null && p.hsBag !== undefined) || inRestricted(world.hs, p.x, p.y);
}

// 保全要不要把這個人當目標（ai.js）：警報響了、不是搶劫模式就照平常；不然只看可疑的人
export function targetable(world, p) {
  return !world.hs || world.hs.alarm || suspect(world, p);
}

// 干擾器開著（監視器看不到、呼叫器不會走、平民打不了電話）
export function jammed(world) {
  return world.hs.deps.some((k) => k.kind === 'ecm' && k.t > 0);
}

// 從 from 往 angle 看（半角 half、最遠 range），看不看得到 (x, y)。貼身（1.2 格內）背後也察覺得到
function sees(world, from, angle, half, range, x, y) {
  const d = Math.hypot(x - from.x, y - from.y);
  if (d > range) return false;
  if (d > 1.2 && Math.abs(angleDiff(Math.atan2(y - from.y, x - from.x), angle)) > half) return false;
  return lineClear(world.map, OPAQUE, from.x, from.y, x, y);
}

// 看得到的可疑的人裡最近的
function spot(world, from, angle, half, range) {
  let best = null;
  for (const p of world.players) {
    if (p.dead || p.result || p.downed || !suspect(world, p)) continue;
    if (!sees(world, from, angle, half, range, p.x, p.y)) continue;
    const d = Math.hypot(p.x - from.x, p.y - from.y);
    if (!best || d < best.d) best = { p, d };
  }
  return best;
}

// ---------- 每一步（updateHeistMode 呼叫） ----------

export function stealthTick(world, dt, ev0) {
  const hs = world.hs;
  for (const p of world.players) {
    if (p.hsMaskT > 0 && (p.hsMaskT -= dt) <= 0) {
      p.hsMaskT = 0;
      p.hsMasked = true;
      world.events.push({ type: 'hsMask', id: p.id });
    }
  }
  countCivDeaths(world, ev0); // 警報響了也算
  if (hs.alarm) {
    for (const p of world.players) p.hsSeen = 0;
    return;
  }
  scanEvents(world, ev0);
  if (!hs.alarm) scanNoises(world);
  if (hs.alarm) return;
  updateCams(world, dt);
  updatePagers(world, dt);
  hs.bodyT -= dt;
  if (hs.bodyT <= 0) {
    hs.bodyT = BODY.every;
    watchBodies(world);
  }
  if (!hs.alarm && world.entities.some((e) => e.type === 'guard' && !e.dead && (e.state === 'combat' || e.state === 'chase'))) soundAlarm(world, 'guard');
  seenMeter(world);
}

// 這一步死掉的平民：玩家殺的才扣錢（砲塔的子彈也算放的人）
function countCivDeaths(world, ev0) {
  for (let i = Math.max(0, ev0); i < world.events.length; i++) {
    const ev = world.events[i];
    if (ev.type !== 'death') continue;
    const e = world.byId.get(ev.id);
    if (e?.civ && world.byId.get(ev.by)?.kind === 'player') world.hs.civKilled++;
  }
}

// 這一步的事件：爆炸、保全死了（呼叫器）
function scanEvents(world, ev0) {
  const hs = world.hs;
  for (let i = Math.max(0, ev0); i < world.events.length; i++) {
    const ev = world.events[i];
    if (ev.type === 'explode') return soundAlarm(world, 'boom');
    if (ev.type === 'death') {
      const e = world.byId.get(ev.id);
      if (!e || e.kind !== 'npc') continue;
      if (e.type === 'guard') {
        if (hs.pagersUsed >= maxPagers(world)) return soundAlarm(world, 'pager');
        hs.pagers.push({ id: e.id, x: e.x, y: e.y, t: STEALTH.pager });
        world.events.push({ type: 'hsPager', x: e.x, y: e.y });
      }
    }
  }
}

// 還沒聽過的聲音：沒消音的槍聲（玩家、砲塔）、爆炸（手榴彈、閃光彈、汽油彈），有人聽到就響。
// 看聲音不看事件：砲塔在 stealthTick 之後才開槍，聲音留 0.5 秒，下一步還聽得到
function scanNoises(world) {
  const hs = world.hs;
  for (const n of world.noises) {
    if (n.id <= hs.noiseSeen) continue;
    hs.noiseSeen = n.id;
    const loud = (n.kind === 'gun' && n.radius > QUIET_SHOT) || n.kind === 'explosion';
    if (!loud || world.byId.get(n.sourceId)?.kind === 'npc') continue; // 保全開槍：已經在交戰了
    if (heardBy(world, n)) return soundAlarm(world, n.kind === 'gun' ? 'gun' : 'boom');
  }
}

// 有沒有還能報警的人（活著的保全、沒被綁的平民）聽得到這個聲音
function heardBy(world, n) {
  for (const e of world.entities) {
    if (e.dead || e.kind !== 'npc' || !(e.type === 'guard' || (e.civ && e.civState !== 'tied'))) continue;
    if (canHear(world, n, e.x, e.y, NPC.hearing, NPC.hearingMax)) return true;
  }
  return false;
}

export function maxPagers(world) {
  return STEALTH.pagers + Math.max(0, ...world.players.map((p) => p.hsMods?.pagers ?? 0));
}

// 監視器：左右轉；看到可疑的人一陣子就響（越近越快；蹲著、躲藏的技能比較慢）。重播畫面、干擾器、打壞了就看不到
function updateCams(world, dt) {
  const hs = world.hs;
  const C = STEALTH.cam;
  const off = hs.looped || jammed(world);
  for (const c of hs.cams) {
    if (c.dead) continue;
    c.t += dt;
    c.angle = c.base + Math.sin(c.t * C.speed) * ((C.sweep * Math.PI) / 180);
    const s = off ? null : spot(world, c, c.angle, (C.cone * Math.PI) / 360, C.range);
    if (!s) {
      c.detect = Math.max(0, c.detect - 0.5 * dt);
      if (c.detect <= 0) c.target = -1;
      continue;
    }
    c.target = s.p.id;
    const rate = (s.d <= 3 ? 1 : 1 - (0.6 * (s.d - 3)) / (C.range - 3)) / C.fill;
    c.detect = Math.min(1, c.detect + rate * (s.p.detectMul ?? 1) * (s.p.crouching ? 0.7 : 1) * diffOf(hs).detect * dt); // 難度（0.67）：被發現得快一點
    if (c.detect >= 1) return soundAlarm(world, 'camera');
  }
}

// 監視器被子彈打到（combat.js：子彈打到牆，那一格是監視器）。(dx, dy)：子彈飛的方向，從牆的另一邊（背面）打不到
export function heistWallHit(world, tx, ty, dx = 0, dy = 0) {
  const hs = world.hs;
  const c = hs?.cams?.find((q) => q.tx === tx && q.ty === ty && !q.dead);
  if (!c || Math.cos(c.base) * dx + Math.sin(c.base) * dy > 0.05) return;
  c.dead = true;
  c.detect = 0;
  world.events.push({ type: 'hsCamDead', x: c.x, y: c.y });
  if (hs.alarm || hs.looped) return;
  if (++hs.camsBroken >= STEALTH.broken) soundAlarm(world, 'cams'); // 保全室發現好幾台監視器壞了
}

function updatePagers(world, dt) {
  const hs = world.hs;
  if (jammed(world)) return;
  for (const g of hs.pagers) {
    g.t -= dt;
    if (g.t <= 0) return soundAlarm(world, 'pager');
  }
}

// 保全、平民（還沒被綁、還沒趴下）看到屍體：警報響
function watchBodies(world) {
  const bodies = world.entities.filter((e) => e.kind === 'npc' && e.dead && (e.type === 'guard' || e.civ));
  if (!bodies.length) return;
  for (const w of world.entities) {
    if (w.dead || w.kind !== 'npc' || !(w.type === 'guard' || (w.civ && (w.civState === 'idle' || w.civState === 'alert')))) continue;
    for (const b of bodies) {
      if (sees(world, w, w.angle, BODY.half, BODY.range, b.x, b.y)) return soundAlarm(world, 'body');
    }
  }
}

// 每個人被發現到幾成（畫面上的「被發現」）：保全的警覺、平民、監視器，看最高的
function seenMeter(world) {
  const hs = world.hs;
  for (const p of world.players) {
    let v = 0;
    for (const c of hs.cams) if (!c.dead && c.target === p.id) v = Math.max(v, c.detect);
    for (const e of world.entities) {
      if (e.dead || e.kind !== 'npc' || e.targetId !== p.id) continue;
      if (e.civ && e.civState === 'alert') v = Math.max(v, e.aware);
      else if (e.type === 'guard' && e.state !== 'combat') v = Math.max(v, Math.min(1, e.awareness ?? 0));
    }
    p.hsSeen = v;
  }
}

// ---------- 平民 ----------

export function updateCivilian(world, e, dt) {
  if (e.dead) return;
  const hs = world.hs;
  e.moveSpeed = 0;
  if (!hs) return;
  if (e.civState === 'tied' || e.civState === 'down') {
    e.state = 'idle';
    e.awareness = 0;
    return;
  }
  if (hs.alarm) {
    e.civState = 'down'; // 警報響了：趴下
    e.goal = null;
    e.path = null;
    e.state = 'idle';
    e.awareness = 0;
    return;
  }
  const bx = e.x;
  const by = e.y;
  if (e.civState !== 'flee') {
    const heard = heardLoud(world, e);
    const s = spot(world, e, e.angle, CIV.half, STEALTH.civSee);
    if (s) {
      e.targetId = s.p.id;
      const rate = (s.d <= 2 ? 3 : 1.4 * (1 - (0.6 * s.d) / STEALTH.civSee)) * (s.p.detectMul ?? 1) * (s.p.crouching ? 0.6 : 1) * diffOf(hs).detect;
      e.aware = Math.min(1, e.aware + rate * dt);
      e.civState = 'alert';
      e.goal = null;
      turnToward(e, Math.atan2(s.p.y - e.y, s.p.x - e.x), 4 * dt);
    } else {
      e.aware = Math.max(0, e.aware - 0.3 * dt);
      if (e.aware <= 0 && e.civState === 'alert') e.civState = 'idle';
    }
    const hit = (e.lastHitTime ?? -1) > (e.hitSeen ?? -1); // 被打到（沒死）：嚇跑
    if (hit) e.hitSeen = e.lastHitTime;
    if (e.aware >= 1 || heard || hit) flee(world, e);
  }
  if (e.civState === 'flee') {
    if (!jammed(world)) e.callT -= dt;
    if (!e.goal) runOut(world, e);
    const r = followPath(world, e, CIV.run, dt, true);
    if (e.callT <= 0 || r === 'arrived') return soundAlarm(world, 'call');
    if (r === 'failed') e.goal = null;
  } else if (e.civState === 'idle') wander(world, e, dt);
  e.moveSpeed = Math.hypot(e.x - bx, e.y - by) / dt;
  e.state = e.civState === 'flee' ? 'chase' : e.civState === 'alert' ? 'investigate' : 'idle';
  e.awareness = e.aware;
}

// 嚇到了：尖叫（附近的保全聽得到），跑去報警
function flee(world, e) {
  e.civState = 'flee';
  e.aware = 1;
  e.callT = STEALTH.call;
  runOut(world, e);
  emitNoise(world, e.x, e.y, 14, 'shout', e.id);
  world.events.push({ type: 'hsScream', id: e.id, x: e.x, y: e.y });
}

// 往最近的地圖邊上跑（警察進來的地方）
function runOut(world, e) {
  const L = HEIST_LAYOUTS[world.mapId];
  let best = null;
  for (const [x, y] of L.police) if (!best || Math.hypot(x - e.x, y - e.y) < Math.hypot(best[0] - e.x, best[1] - e.y)) best = [x, y];
  if (best) setGoal(e, best[0], best[1], 'chase', true);
}

// 平常：在自己的位置附近走一走
function wander(world, e, dt) {
  if (e.goal) {
    if (followPath(world, e, CIV.walk, dt, true) !== 'moving') {
      e.goal = null;
      e.stateT = world.hs.rng.range(3, 8);
    }
    return;
  }
  e.stateT -= dt;
  if (e.stateT > 0) return;
  const r = world.hs.rng;
  const a = r.range(-Math.PI, Math.PI);
  const d = r.range(0.5, CIV.wander);
  const x = e.home.x + Math.cos(a) * d;
  const y = e.home.y + Math.sin(a) * d;
  if (world.map.isSolid(Math.floor(x), Math.floor(y))) {
    e.stateT = 1;
    return;
  }
  setGoal(e, Math.floor(x) + 0.5, Math.floor(y) + 0.5, 'patrol', false);
}

// 聽到大聲的聲音（槍聲、爆炸、打破玻璃、鑽頭）：嚇跑
function heardLoud(world, e) {
  let loud = false;
  for (const n of world.noises) {
    if (n.id <= e.lastNoise) continue;
    e.lastNoise = n.id;
    const big = (n.kind === 'gun' && n.radius > QUIET_SHOT) || n.kind === 'explosion' || n.kind === 'generator' || (n.kind === 'impact' && n.radius >= 12);
    if (big && !loud && canHear(world, n, e.x, e.y, NPC.hearing, NPC.hearingMax)) loud = true;
  }
  return loud;
}

// ---------- 互動（E） ----------

// 戴面具（M）：stealthTick 數完就戴好
export function maskUp(world, p) {
  if (!world.hs || p.hsMasked || p.hsMaskT > 0) return;
  p.hsMaskT = STEALTH.mask;
}

// 面前可以互動的潛入的東西：綁平民（警報響了以後是人質）、問密碼、交換人質、回呼叫器、保全室的電腦、架子、金庫（伺服器）密碼
export function stealthTargets(world, p, out) {
  const hs = world.hs;
  for (const e of world.entities) {
    if (!e.civ || e.dead || Math.hypot(e.x - p.x, e.y - p.y) > 1.6) continue;
    const at = { id: e.id, x: e.x - 0.5, y: e.y - 0.5, cx: e.x, cy: e.y, tx: -9999, ty: -9999, range: 1.5 };
    if (e.civState !== 'tied') out.push({ kind: 'hstie', ...at });
    else if (e.manager && !hs.code && !hs.alarm) out.push({ kind: 'hscode', ...at }); // 警報響了問不到密碼（要鑽、要駭）
    else if (hs.alarm && hs.custody > 0) out.push({ kind: 'hstrade', ...at }); // 0.67：有隊友被抓，用人質換回來
  }
  for (const g of hs.pagers ?? []) out.push({ kind: 'hspager', id: g.id, t: g.t, x: g.x - 0.5, y: g.y - 0.5, cx: g.x, cy: g.y, tx: -9999, ty: -9999, range: 1.6, bias: -0.5 });
  const cx = Math.floor(p.x);
  const cy = Math.floor(p.y);
  for (let y = cy - 2; y <= cy + 2; y++) {
    for (let x = cx - 2; x <= cx + 2; x++) {
      const blk = world.map.getBlock(x, y);
      if (blk === B.CONSOLE && !hs.looped) out.push({ kind: 'hsconsole', x, y, cx: x + 0.5, cy: y + 0.5, tx: x, ty: y, range: 1.5 });
      if (blk === B.SHELF) out.push({ kind: 'hsshelf', x, y, cx: x + 0.5, cy: y + 0.5, tx: x, ty: y, range: 1.5 });
    }
  }
  for (const d of hs.drills) if ((d.kind === 'vault' || d.kind === 'hack') && hs.code && !d.done && !d.placed) out.push({ kind: 'hsvault', i: d.i, x: d.x - 0.5, y: d.y - 0.5, cx: d.x, cy: d.y, tx: -9999, ty: -9999, range: 1.6, bias: -0.2 });
}

export const STEALTH_HOLDS = { hstie: true, hscode: true, hspager: true, hsconsole: true, hsshelf: true, hsvault: true, hstrade: true };

// 按住 E 要幾秒（呼叫器的技能：回呼叫器、綁平民快一半）
export function stealthNeed(p, t) {
  const fast = 1 - (p.hsMods?.pagerFast ?? 0);
  if (t.kind === 'hstie') return STEALTH.tie * fast;
  if (t.kind === 'hspager') return STEALTH.pagerHold * fast;
  if (t.kind === 'hscode') return STEALTH.code;
  if (t.kind === 'hsconsole') return STEALTH.console;
  if (t.kind === 'hsvault') return STEALTH.vault;
  if (t.kind === 'hstrade') return HOSTAGE.trade;
  return SMASH;
}

// 按完了
export function stealthDo(world, p, t) {
  const hs = world.hs;
  if (t.kind === 'hstie') {
    const e = world.byId.get(t.id);
    if (!e || !e.civ || e.dead || e.civState === 'tied') return;
    Object.assign(e, { civState: 'tied', goal: null, path: null, aware: 0, awareness: 0, state: 'idle' });
    world.events.push({ type: 'hsTie', id: p.id, x: e.x, y: e.y });
  } else if (t.kind === 'hstrade') {
    tradeHostage(world, p, world.byId.get(t.id));
  } else if (t.kind === 'hscode') {
    if (hs.code || hs.alarm) return;
    hs.code = true;
    world.events.push({ type: 'hsCode', id: p.id });
  } else if (t.kind === 'hspager') {
    const i = hs.pagers.findIndex((g) => g.id === t.id);
    if (i < 0) return;
    hs.pagers.splice(i, 1);
    hs.pagersUsed++;
    world.events.push({ type: 'hsPagerOk', id: p.id, n: hs.pagersUsed, max: maxPagers(world) });
  } else if (t.kind === 'hsconsole') {
    if (hs.looped || world.map.getBlock(t.x, t.y) !== B.CONSOLE) return;
    hs.looped = true;
    world.events.push({ type: 'hsLoop', id: p.id });
  } else if (t.kind === 'hsshelf') {
    if (world.map.getBlock(t.x, t.y) !== B.SHELF) return;
    world.map.setBlock(t.x, t.y, B.SHELF_EMPTY);
    emitNoise(world, t.x + 0.5, t.y + 0.5, 5, 'search', p.id);
    const b = addBag(world, 'goods', p.x, p.y);
    if (p.hsBag === null) {
      b.carrier = p.id;
      p.hsBag = b.id;
    }
    world.events.push({ type: 'hsBag', id: p.id, kind: 'goods' });
  } else if (t.kind === 'hsvault') {
    const d = hs.drills[t.i];
    if (!d || d.done) return;
    d.done = true;
    d.placed = true;
    for (const tl of d.tiles) world.map.setBlock(tl.x, tl.y, B.NONE);
    world.events.push({ type: 'hsOpen', x: d.x, y: d.y, kind: DRILL_KINDS.indexOf(d.kind) });
  }
}

// 搬上車的錢：沒響警報多幾成、殺了平民扣幾成
export function stealthPayMul(hs) {
  return (hs.alarm ? 1 : 1 + STEALTH.bonus) * (1 - Math.min(STEALTH.civMax, (hs.civKilled ?? 0) * STEALTH.civPenalty));
}
