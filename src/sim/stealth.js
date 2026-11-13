import { STEALTH, SMASH, HEIST_LAYOUTS, HOSTAGE } from '../data/heist.js';
import { NPC } from '../config.js';
import { B, OPAQUE } from './tiles.js';
import { Rng } from './rng.js';
import { lineClear, angleDiff } from './visibility.js';
import { canHear, emitNoise, QUIET_SHOT } from './noise.js';
import { combatant, addEntity } from './entity.js';
import { followPath, setGoal, turnToward, enterCombat, canSee } from './ai.js';
import { say } from './voice.js';
import { soundAlarm, giveBag, tradeHostage, diffOf, DRILL_KINDS, addBag } from './heist.js';

// 搶劫模式的潛入（0.66，像 Payday 的 stealth；數值在 data/heist.js 的 STEALTH）。只有開房的那一邊（和單人）跑這裡
//   面具：一開始沒戴（M 戴上）。沒戴面具不能開槍、丟東西、放部署物、碰搶劫的東西；員工區以外沒人會懷疑你
//   可疑的人：戴了面具、背著袋子、在員工區裡。保全（ai.js 的 pickTarget 只看可疑的人）、平民、監視器看到可疑的人會慢慢發現（頭上的 ？）
//   平民：發現了就尖叫、跑去報警（call 秒後、或跑出去警報就響）；聽到槍聲、爆炸、打破玻璃、鑽頭也會跑。按住 E 綁起來就不會報警（殺了要扣錢）
//   保全：被殺了呼叫器會響，pager 秒內要有人按住 E 回（一局最多回 pagers 次）；保全、平民看到屍體警報就響
//   監視器：左右轉，看到可疑的人一陣子警報就響。打壞 broken 台保全室就會發現；保全室的電腦按住 E 讓監視器重播畫面（這一局都看不到）
//   干擾器（幽靈）：放著的時候監視器看不到、呼叫器的時間不會走、平民打不了電話
//   沒響警報就撤離：多 bonus 成、多 xp 經驗；殺了平民每個扣 civPenalty 成
// 0.74：
//   暗處（地圖的 dark）：保全、平民、監視器看不到你，除非貼身、或被保全的手電筒照到。亮的地方越近越快發現（STEALTH.see）
//   保全照路線巡邏（ai.js 的 routeIdle）；看監視器的保全（op）倒了監視器就沒人看
//   沒戴面具走進員工區：保全發現了走過來，抓到請你出去（escort）；被請出去過一次，第二次就算可疑。監視器拍到：叫保全過來看
//   員工區的後門（B.LOCKED）：戴面具按住 E 撬開（不會發出聲音）
// 0.75：屍袋（屍體裝進去背著走，丟進垃圾子母車、逃亡車就藏好了；放在地上被看到一樣會響）、從背後制伏保全（綁起來，不會有呼叫器；被看到會響）

// 警報為什麼響（hsAlarm 事件的 why、畫面的提示）
export const ALARM_WHY = ['', 'gun', 'guard', 'camera', 'call', 'body', 'pager', 'cams', 'boom', 'tied']; // tied（0.75）：有人看到被綁起來的保全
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
    dark: h.dark ?? [], // 0.74 暗處
    opDown: false, // 0.74 看監視器的保全倒了（監視器沒人看）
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

// 可疑的人（保全、平民、監視器會注意的）：戴了面具、背著袋子；0.74：在員工區裡、而且被請出去過（正在被請出去的不算）
export function suspect(world, p) {
  if (p.hsMasked || (p.hsBag !== null && p.hsBag !== undefined)) return true;
  return Boolean(p.hsWarned) && !(p.hsEscortT > 0) && inRestricted(world.hs, p.x, p.y);
}

// 0.74 擅自走進員工區的客人：沒戴面具、沒背袋子、還沒被請出去過。保全發現了會走過來請他出去（不會響警報）
export function trespasser(world, p) {
  return !p.hsMasked && (p.hsBag === null || p.hsBag === undefined) && !p.hsWarned && inRestricted(world.hs, p.x, p.y);
}

// 保全要不要把這個人當目標（ai.js）：警報響了、不是搶劫模式就照平常；不然只看可疑的人、擅自走進員工區的人
export function targetable(world, p) {
  return !world.hs || world.hs.alarm || suspect(world, p) || trespasser(world, p);
}

// ---------- 0.74 暗處、手電筒 ----------

export function inDark(hs, x, y) {
  for (const d of hs?.dark ?? []) if (x >= d.x0 && x < d.x1 && y >= d.y0 && y < d.y1) return true;
  return false;
}

// 保全的手電筒照得到 (x, y)（面前 torch.range 格、torch.cone 度，會被牆擋住）
export function torchLit(world, x, y) {
  const T = STEALTH.torch;
  const half = (T.cone * Math.PI) / 360;
  for (const e of world.entities) {
    if (e.dead || e.tied || e.type !== 'guard' || e.kind !== 'npc') continue;
    const d = Math.hypot(x - e.x, y - e.y);
    if (d > T.range) continue;
    if (d > 0.3 && Math.abs(angleDiff(Math.atan2(y - e.y, x - e.x), e.angle)) > half) continue;
    if (lineClear(world.map, OPAQUE, e.x, e.y, x, y)) return true;
  }
  return false;
}

// 這個地方亮不亮：警報響了全亮；暗處被手電筒照到也算亮
export function litAt(world, x, y) {
  const hs = world.hs;
  if (!hs || hs.alarm || !inDark(hs, x, y)) return true;
  return torchLit(world, x, y);
}

// 保全、平民看不看得清楚這個人（ai.js 的 pickTarget 也用）：亮的地方、或貼身
export function visibleIn(world, from, p) {
  return !world.hs || world.hs.alarm || Math.hypot(p.x - from.x, p.y - from.y) <= STEALTH.dark || litAt(world, p.x, p.y);
}

// 保全、平民看到可疑的人：多快發現（每秒；亮的地方、在視野裡）。STEALTH.see：貼身 1 秒、5 格 2 秒、10 格 3.5 秒
export function seeRate(d) {
  const S = STEALTH.see;
  return 1 / (S.near + S.per * Math.max(0, d - S.from));
}

// 看監視器的保全（0.74）：還在看嗎（死了就沒人看）
function opWatching(world) {
  const hs = world.hs;
  if (hs.opId === undefined) hs.opId = world.entities.find((e) => e.op)?.id ?? -1;
  if (hs.opId < 0) return true; // 這張地圖沒有（測試）：照以前
  const e = world.byId.get(hs.opId);
  return Boolean(e) && !e.dead && !e.tied; // 0.75 綁起來也算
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

// 看得到的可疑的人裡最近的（0.74：暗處看不到，除非貼身、被手電筒照到；cam：監視器，貼身也一樣要亮；who：要看哪些人）
function spot(world, from, angle, half, range, cam = false, who = suspect) {
  let best = null;
  for (const p of world.players) {
    if (p.dead || p.result || p.downed || !who(world, p)) continue;
    if (!sees(world, from, angle, half, range, p.x, p.y)) continue;
    if (cam ? !litAt(world, p.x, p.y) : !visibleIn(world, from, p)) continue;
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
  // 0.74 被請出去：離開員工區就沒事；時間到了還在裡面，看著的保全就發現（escortTick）
  for (const p of world.players) {
    if (!(p.hsEscortT > 0)) continue;
    if (!inRestricted(hs, p.x, p.y)) p.hsEscortT = 0;
    else p.hsEscortT = Math.max(0, p.hsEscortT - dt);
  }
  if (!hs.opDown && !opWatching(world)) {
    hs.opDown = true;
    world.events.push({ type: 'hsOpDown' });
  }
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
    if (e.dead || e.tied || e.kind !== 'npc' || !(e.type === 'guard' || (e.civ && e.civState !== 'tied'))) continue; // 0.75 綁起來的保全聽到也報不了警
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
  const off = hs.looped || jammed(world) || hs.opDown; // 0.74：看監視器的保全倒了就沒人看
  for (const c of hs.cams) {
    if (c.dead) continue;
    c.t += dt;
    c.angle = c.base + Math.sin(c.t * C.speed) * ((C.sweep * Math.PI) / 180);
    if (c.cool > 0) c.cool -= dt;
    const half = (C.cone * Math.PI) / 360;
    const s = off ? null : spot(world, c, c.angle, half, C.range, true) ?? (c.cool > 0 ? null : spot(world, c, c.angle, half, C.range, true, trespasser)); // 先看可疑的人
    if (!s) {
      c.detect = Math.max(0, c.detect - 0.5 * dt);
      if (c.detect <= 0) c.target = -1;
      continue;
    }
    c.target = s.p.id;
    const rate = (s.d <= 3 ? 1 : 1 - (0.6 * (s.d - 3)) / (C.range - 3)) / C.fill;
    c.detect = Math.min(1, c.detect + rate * (s.p.detectMul ?? 1) * (s.p.crouching ? 0.7 : 1) * diffOf(hs).detect * dt); // 難度（0.67）：被發現得快一點
    if (c.detect < 1) continue;
    if (!trespasser(world, s.p)) return soundAlarm(world, 'camera');
    // 0.74 拍到沒戴面具的人在員工區：保全室叫最近的保全過來看（不會響警報）
    c.detect = 0;
    c.target = -1;
    c.cool = STEALTH.escort.camCool;
    callGuard(world, s.p);
  }
}

// 0.74：叫最近（還沒在忙）的巡邏保全走過去看 p 在的地方
function callGuard(world, p) {
  let best = null;
  for (const e of world.entities) {
    if (e.dead || e.tied || e.type !== 'guard' || e.op || e.guard || !['idle', 'patrol', 'search'].includes(e.state)) continue;
    const d = Math.hypot(e.x - p.x, e.y - p.y);
    if (!best || d < best.d) best = { e, d };
  }
  world.events.push({ type: 'hsCamCall', id: p.id, ok: best ? 1 : 0 });
  if (!best) return;
  setGoal(best.e, p.x, p.y, 'investigate', false);
  best.e.awareness = Math.max(best.e.awareness ?? 0, 0.4);
  say(world, best.e, 'radio');
}

// 監視器被子彈打到（combat.js：子彈打到牆，那一格是監視器）。(dx, dy)：子彈飛的方向，從牆的另一邊（背面）打不到
export function heistWallHit(world, tx, ty, dx = 0, dy = 0) {
  const hs = world.hs;
  const c = hs?.cams?.find((q) => q.tx === tx && q.ty === ty && !q.dead);
  if (!c || Math.cos(c.base) * dx + Math.sin(c.base) * dy > 0.05) return;
  c.dead = true;
  c.detect = 0;
  world.events.push({ type: 'hsCamDead', x: c.x, y: c.y });
  if (hs.alarm || hs.looped || hs.opDown) return; // 0.74：看監視器的保全倒了，沒人發現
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

// 保全、平民（還沒被綁、還沒趴下）看到屍體、地上的屍袋（0.75）、被綁起來的保全（0.75）：警報響。暗處看不到（0.74：除非貼身、被手電筒照到）
function watchBodies(world) {
  const bodies = [];
  for (const e of world.entities) {
    if (e.kind !== 'npc' || !(e.type === 'guard' || e.civ)) continue;
    if (e.dead ? !e.bagged : e.tied) bodies.push(e);
  }
  for (const b of world.hs.bags) if (b.kind === 'body' && b.carrier === null) bodies.push(b);
  if (!bodies.length) return;
  for (const w of world.entities) {
    if (w.dead || w.tied || w.kind !== 'npc' || !(w.type === 'guard' || (w.civ && (w.civState === 'idle' || w.civState === 'alert')))) continue;
    for (const b of bodies) {
      if (b === w || !sees(world, w, w.angle, BODY.half, BODY.range, b.x, b.y) || !visibleIn(world, w, b)) continue;
      return soundAlarm(world, b.tied && !b.dead ? 'tied' : 'body');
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
      else if (e.type === 'guard' && e.state !== 'combat' && e.state !== 'escort' && !(e.op && trespasser(world, p))) v = Math.max(v, Math.min(1, e.awareness ?? 0)); // 看監視器的保全看到沒戴面具的人：只會叫人，不算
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
      const rate = seeRate(s.d) * (s.p.detectMul ?? 1) * (s.p.crouching ? 0.6 : 1) * diffOf(hs).detect; // 0.74：和保全一樣（5 格 2 秒、10 格 3.5 秒）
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
  // 0.75：屍體裝進屍袋（手上沒袋子；警報響之前）、從背後制伏保全
  if (!hs.alarm) {
    for (const e of world.entities) {
      if (e.kind !== 'npc' || !(e.type === 'guard' || e.civ)) continue;
      const d = Math.hypot(e.x - p.x, e.y - p.y);
      const at = { id: e.id, x: e.x - 0.5, y: e.y - 0.5, cx: e.x, cy: e.y, tx: -9999, ty: -9999 };
      if (e.dead && !e.bagged && p.hsBag === null && d <= 1.6) out.push({ kind: 'hsbody', left: p.hsBodyBags ?? 0, range: 1.5, bias: p.hsBodyBags > 0 ? 0.2 : 1.2, ...at }); // 屍袋用完了：旁邊有別的東西讓給它
      else if (!e.dead && e.type === 'guard' && !e.tied && d <= 1.4 && canSubdue(e, p)) out.push({ kind: 'hssubdue', range: 1.3, bias: -0.3, ...at });
    }
  }
  for (const g of hs.pagers ?? []) out.push({ kind: 'hspager', id: g.id, t: g.t, x: g.x - 0.5, y: g.y - 0.5, cx: g.x, cy: g.y, tx: -9999, ty: -9999, range: 1.6, bias: -0.5 });
  const cx = Math.floor(p.x);
  const cy = Math.floor(p.y);
  for (let y = cy - 2; y <= cy + 2; y++) {
    for (let x = cx - 2; x <= cx + 2; x++) {
      const blk = world.map.getBlock(x, y);
      if (blk === B.CONSOLE && !hs.looped) out.push({ kind: 'hsconsole', x, y, cx: x + 0.5, cy: y + 0.5, tx: x, ty: y, range: 1.5 });
      if (blk === B.SHELF) out.push({ kind: 'hsshelf', x, y, cx: x + 0.5, cy: y + 0.5, tx: x, ty: y, range: 1.5 });
      if (blk === B.LOCKED) out.push({ kind: 'hspick', x, y, cx: x + 0.5, cy: y + 0.5, tx: x, ty: y, range: 1.5 }); // 0.74 員工區的後門
      if (blk === B.DUMPSTER && carryingBody(world, p)) out.push({ kind: 'hsdump', x, y, cx: x + 0.5, cy: y + 0.5, tx: x, ty: y, range: 1.5 }); // 0.75 垃圾子母車
    }
  }
  for (const d of hs.drills) if ((d.kind === 'vault' || d.kind === 'hack') && hs.code && !d.done && !d.placed) out.push({ kind: 'hsvault', i: d.i, x: d.x - 0.5, y: d.y - 0.5, cx: d.x, cy: d.y, tx: -9999, ty: -9999, range: 1.6, bias: -0.2 });
}

export const STEALTH_HOLDS = { hstie: true, hscode: true, hspager: true, hsconsole: true, hsshelf: true, hsvault: true, hstrade: true, hspick: true, hsbody: true, hsdump: true, hssubdue: true };

// 0.75 制伏：從背後（他面向的 behind 度以外）、他沒在交火、找人、請人出去；正在被這個人抓著的照樣算
export function canSubdue(e, p) {
  if (e.grab?.id === p.id) return true;
  if (['combat', 'chase', 'hold', 'escort'].includes(e.state)) return false;
  return Math.abs(angleDiff(Math.atan2(p.y - e.y, p.x - e.x), e.angle)) > (STEALTH.behind * Math.PI) / 180;
}

// 0.75：背著屍袋
function carryingBody(world, p) {
  return p.hsBag !== null && p.hsBag !== undefined && world.hs.bags.some((b) => b.id === p.hsBag && b.kind === 'body');
}

// 0.75 屍袋藏好了（垃圾子母車、逃亡車）：袋子拿掉
export function hideBody(world, b, p) {
  const hs = world.hs;
  const i = hs.bags.indexOf(b);
  if (i >= 0) hs.bags.splice(i, 1);
  if (p && p.hsBag === b.id) p.hsBag = null;
  world.events.push({ type: 'hsDump', id: p ? p.id : -1, x: b.x, y: b.y });
}

// 按住 E 要幾秒（呼叫器的技能：回呼叫器、綁平民快一半）
export function stealthNeed(p, t) {
  const fast = 1 - (p.hsMods?.pagerFast ?? 0);
  if (t.kind === 'hstie') return STEALTH.tie * fast;
  if (t.kind === 'hspager') return STEALTH.pagerHold * fast;
  if (t.kind === 'hscode') return STEALTH.code;
  if (t.kind === 'hsconsole') return STEALTH.console;
  if (t.kind === 'hsvault') return STEALTH.vault;
  if (t.kind === 'hstrade') return HOSTAGE.trade;
  if (t.kind === 'hspick') return STEALTH.pick;
  if (t.kind === 'hsbody') return STEALTH.bag;
  if (t.kind === 'hsdump') return STEALTH.dump;
  if (t.kind === 'hssubdue') return STEALTH.subdue;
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
  } else if (t.kind === 'hsbody') { // 0.75 屍體裝進屍袋：背在身上（屍體不見了）
    const e = world.byId.get(t.id);
    if (!e || !e.dead || e.bagged || hs.alarm || p.hsBag !== null || !(p.hsBodyBags > 0)) return;
    e.bagged = true;
    p.hsBodyBags--;
    const b = addBag(world, 'body', e.x, e.y, p.id);
    p.hsBag = b.id;
    world.events.push({ type: 'hsBody', id: p.id, x: e.x, y: e.y, n: p.hsBodyBags });
  } else if (t.kind === 'hsdump') { // 0.75 屍袋丟進垃圾子母車
    const b = carryingBody(world, p) ? hs.bags.find((q) => q.id === p.hsBag) : null;
    if (b && world.map.getBlock(t.x, t.y) === B.DUMPSTER) hideBody(world, b, p);
  } else if (t.kind === 'hssubdue') { // 0.75 從背後制伏保全：綁起來（不會有呼叫器）
    const e = world.byId.get(t.id);
    if (!e || e.dead || e.tied || hs.alarm) return;
    Object.assign(e, { tied: true, grab: null, state: 'idle', route: null, escort: null, goal: null, path: null, awareness: 0, targetId: null, moveSpeed: 0 });
    world.events.push({ type: 'hsSubdue', id: p.id, x: e.x, y: e.y });
  } else if (t.kind === 'hspick') { // 0.74 撬開員工區的後門：輕輕推開（不會發出聲音）
    if (world.map.getBlock(t.x, t.y) !== B.LOCKED) return;
    world.map.setBlock(t.x, t.y, B.DOOR_OPEN);
    world.events.push({ type: 'hsPick', id: p.id, x: t.x + 0.5, y: t.y + 0.5 });
  } else if (t.kind === 'hsshelf') {
    if (world.map.getBlock(t.x, t.y) !== B.SHELF) return;
    world.map.setBlock(t.x, t.y, B.SHELF_EMPTY);
    emitNoise(world, t.x + 0.5, t.y + 0.5, 5, 'search', p.id);
    giveBag(world, p, 'goods');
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

// ---------- 0.74 沒戴面具走進員工區：請出去 ----------
// 保全發現了（ai.js 的 notice 滿了）：走過去，reach 格內抓到就請他出去（grace 秒內要離開）；已經被請出去過的：直接發現（警報）
export function startEscort(world, e, p) {
  if (e.op) { // 看監視器的：不離開位置，叫別人過來（叫過了 camCool 秒內不再叫）
    e.awareness = 0.6;
    if (world.time < (e.callAt ?? -1e9) + STEALTH.escort.camCool) return;
    e.callAt = world.time;
    callGuard(world, p);
    return;
  }
  e.state = 'escort';
  e.escort = { id: p.id, phase: 'go', t: 0, lost: 0 };
  e.targetId = p.id;
  e.awareness = 1;
  e.goal = null;
  e.path = null;
  e.jogging = false;
  say(world, e, 'escort');
  world.events.push({ type: 'hsEscort', id: p.id, by: e.id });
}

function endEscort(world, e, line) {
  e.escort = null;
  e.awareness = 0.3;
  if (line) say(world, e, line);
  setGoal(e, e.home.x, e.home.y, 'patrol', false); // 回到巡邏的路線（home：正要去的那個點）
}

export function escortTick(world, e, dt) {
  const hs = world.hs;
  const s = e.escort;
  const p = s ? world.byId.get(s.id) : null;
  if (!hs || hs.alarm || !p || p.dead || p.result || p.downed) return endEscort(world, e, null);
  const sees = canSee(world, e, p) && visibleIn(world, e, p);
  if (p.hsMasked || (p.hsBag !== null && p.hsBag !== undefined)) { // 戴上面具、背起袋子：看得到就發現
    if (sees) enterCombat(world, e, p);
    else endEscort(world, e, null);
    return;
  }
  const inside = inRestricted(hs, p.x, p.y);
  const d = Math.hypot(p.x - e.x, p.y - e.y);
  s.lost = sees ? 0 : s.lost + dt;
  if (s.phase === 'go') {
    if (!inside) return endEscort(world, e, 'calm'); // 還沒被抓到就出去了：算了
    if (s.lost > 6) return endEscort(world, e, 'calm'); // 跟丟了
    if (sees && d <= STEALTH.escort.reach) {
      if (p.hsEscortT > 0) { // 別的保全已經在請他出去了：一起看著
        s.phase = 'watch';
        return;
      }
      if (p.hsWarned) return enterCombat(world, e, p); // 第二次：可疑（警報）
      p.hsWarned = 1;
      p.hsEscortT = STEALTH.escort.grace;
      s.phase = 'watch';
      say(world, e, 'getout');
      world.events.push({ type: 'hsWarn', id: p.id, by: e.id, t: STEALTH.escort.grace });
      return;
    }
    s.t -= dt;
    if (s.t <= 0 || !e.goal) {
      s.t = 0.4;
      e.goal = { x: p.x, y: p.y };
      e.path = null;
    }
    followPath(world, e, NPC.speedWalk * 1.3, dt, true);
    return;
  }
  // 看著他出去
  if (!inside) {
    p.hsEscortT = 0;
    return endEscort(world, e, 'okay');
  }
  if (!(p.hsEscortT > 0) && sees) return enterCombat(world, e, p); // 時間到了還不出去
  if (s.lost > 6) return endEscort(world, e, null);
  turnToward(e, Math.atan2(p.y - e.y, p.x - e.x), 4 * dt);
  if (d > 3) {
    s.t -= dt;
    if (s.t <= 0 || !e.goal) {
      s.t = 0.4;
      e.goal = { x: p.x, y: p.y };
      e.path = null;
    }
    followPath(world, e, NPC.speedWalk, dt, false);
  }
}
