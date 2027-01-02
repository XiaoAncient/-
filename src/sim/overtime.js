import { ENEMIES } from '../data/enemies.js';
import { OT, OT_STAFF, STAFF_HP, MARAN_HOP, LCD, STUTTER, OT_TRAIN } from '../data/overtime.js';
import { TM } from '../data/train.js';
import { ITEMS } from '../data/items.js';
import { hash2 } from './rng.js';
import { combatant, addEntity } from './entity.js';
import { makeBeast } from './beasts.js';
import { dealDamage } from './combat.js';
import { moveCircle } from './collision.js';
import { walkableLine } from './pathfind.js';
import { turnToward } from './ai.js';
import { makeItem } from './inventory.js';
import { emitNoise } from './noise.js';
import { say } from './voice.js';
import { ZM, BOSS, roundHp, openSpot, addPoints, aliveCount, walkTo, trainBossHp } from './zombies.js';
import { giveItem } from './trainrun.js';

// 加班回合（殭屍模式的彩蛋，0.41）。數值在 data/overtime.js。zombies.js 在這些地方呼叫：
//   startRound → otRoll／startOvertime　tick → updateOvertime　updateZombie → otBoss／otStaff　leap → otLeap／otLanded
//   scoreEvents → otEvent（同事咬到人、倒地、同事倒下）　bossDown → otEnd　combat.js 的 dealDamage → otDamage
// 只有開房的那一邊（和單人）跑這裡；加入的人看房主送來的 zm.ot（net/host.js）
// 1.24.0 火車模式的「加班列車」事件也用這裡（數字在 data/overtime.js 的 OT_TRAIN）：AI wang 爬進車廂才開始出招、叫同事；沒有燈；
//   招式的傷害、生命照火車模式算；市值崩盤扣全隊零件；打倒他的加班費在 sim/trainevent.js 的 eventFightWon 發

const TAU = Math.PI * 2;
const standing = (q) => q && q.kind === 'player' && !q.dead && !q.result && !q.downed;
const liveOf = (world) => world.players.filter(standing);
const rangeOf = (rng, [a, b]) => rng.range(a, b);
// 招式打到人的傷害：火車模式照 OT_TRAIN.skill（combat.js 打玩家會再乘 TM.zombieDmg，先除掉）
const skillDmg = (world, d) => (world.zm.train ? (d * OT_TRAIN.skill) / TM.zombieDmg : d);

// 招式的名字（被打倒時的「被誰用什麼」）
const PIE_DEF = { name: '大餅', rarity: 'legendary' };
const TRAIN_DEF = { name: '高鐵', rarity: 'legendary' };
const CRASH_DEF = { name: '市值崩盤', rarity: 'legendary' };

// 這一回合要不要變成加班回合（boss：這一回合本來的 Boss；野狗回合也不要）。不用遊戲的亂數（原本的東西不會變）
export function otRoll(world, r, boss) {
  const zm = world.zm;
  if (zm.otForce) return true;
  if (zm.otDone || r < OT.from || boss || r === zm.dogRound) return false;
  return hash2(world.seed, r, 4242) < OT.chance;
}

// 開始加班：沒有一般殭屍，AI wang 等一下出場；同事出場的順序（每場不一樣）
export function startOvertime(world) {
  const zm = world.zm;
  zm.otDone = true;
  zm.otForce = false;
  const order = [...OT_STAFF];
  for (let i = order.length - 1; i > 0; i--) {
    const j = zm.rng.int(0, i);
    [order[i], order[j]] = [order[j], order[i]];
  }
  zm.ot = { t: 0, phase: 1, marks: [], pies: [], lamp: null, glare: 0, ff: 0, down: false, order, called: 0, callT: OT.staff.first, end: null, endT: 0 };
}

// 照 AI wang 的血，現在應該叫出幾個同事了：一開始 1 個，血每掉 1/6 多一個（轉正之後全部）
export function staffDue(ot, b) {
  const n = OT_STAFF.length;
  const frac = ot.phase === 1 ? Math.max(0, Math.min(1, b.hp / b.maxHp)) : 0;
  return Math.min(n, Math.floor((1 - frac) * n + 1e-9) + 1);
}

// AI wang 的生命（至少照第 10 回合）
export function otBossHp(r, n = 1) {
  return Math.round(roundHp(Math.max(r, OT.hpRound)) * OT.bossHp * (1 + BOSS.perMate * (Math.max(1, n) - 1)));
}

function boss(world) {
  const zm = world.zm;
  const e = zm.bossId !== null ? world.byId.get(zm.bossId) : null;
  return e && e.type === 'aiwang' && !e.dead && !e.despawn ? e : null;
}

// 每一步（回合進行中）：預警、地上的餅、燈、叫同事、下班
export function updateOvertime(world, dt) {
  const zm = world.zm;
  const ot = zm.ot;
  if (!ot) return;
  if (ot.end) {
    ot.glare = Math.max(0, ot.glare - dt);
    if (ot.endT > 0) {
      ot.endT -= dt;
      if (ot.endT <= 0) clearStaff(world, true);
    }
    return;
  }
  ot.t += dt;
  ot.ff = Math.max(0, ot.ff - dt);
  updateMarks(world, dt);
  updatePies(world, dt);
  updateLamp(ot, dt);
  const b = boss(world);
  if (b && (!zm.train || b.zstate === 'in')) {
    // 叫同事：一次一個，每個人只出場一次（找不到地方站：下一步再試）；1.24.0 火車模式：AI wang 爬進車廂才開始叫
    ot.callT -= dt;
    if (ot.callT <= 0 && ot.called < staffDue(ot, b) && callStaff(world, b, ot.order[ot.called])) {
      ot.called++;
      ot.callT = OT.staff.gap;
    }
  }
  if (ot.t >= OT.dur) otEnd(world, 'leave');
}

// 結束：pay 打倒 AI wang（薪資單）、leave 撐到 00:00 他下班了（什麼都沒有）。過 leaveT 秒大家消失，這一回合就結束
export function otEnd(world, how) {
  const zm = world.zm;
  const ot = zm.ot;
  if (!ot || ot.end) return;
  ot.end = how;
  ot.endT = OT.leaveT;
  ot.marks = [];
  ot.pies = [];
  ot.ff = 0;
  if (ot.lamp) world.events.push({ type: 'zotLamp', x: ot.lamp.x, y: ot.lamp.y, on: false });
  ot.lamp = null;
  const b = boss(world);
  if (how === 'leave' && b) say(world, b, 'leave');
  for (const e of world.entities) {
    if (!e.ot || e.dead || e.despawn) continue;
    e.leapS = null;
    e.bite = null;
    e.otSkill = null;
  }
  if (how === 'pay' && !zm.train) { // 1.24.0 火車模式：加班費是零件、子彈（trainevent.js 的 eventFightWon）
    for (const p of world.players) {
      if (p.result) continue;
      addPoints(world, p, OT.pay, false);
      p.otPies = (p.otPies ?? 0) + 1; // 大餅（沒有任何效果）
    }
  }
  world.events.push({ type: 'zotEnd', how, down: ot.down });
}

// 大家消失（下班、發完薪水）；fx：冒一陣煙
function clearStaff(world, fx) {
  for (const e of world.entities) {
    if (!e.ot || e.dead || e.despawn) continue;
    e.despawn = true;
    if (fx) world.events.push({ type: 'zvanish', id: e.id, x: e.x, y: e.y, on: true });
  }
}

// ---------- 同事 ----------

// 場上的同事（不算 AI wang）
function staffAlive(world) {
  return world.entities.filter((e) => e.ot && !e.zboss && !e.dead && !e.despawn);
}

// AI wang 叫一個同事來加班：從他身邊冒出來（回傳 false：旁邊沒有地方站）
function callStaff(world, b, type) {
  const zm = world.zm;
  if (!type || aliveCount(world) >= ZM.maxAlive) return false;
  for (let k = 0; k < 16; k++) {
    const a = zm.rng.range(0, TAU);
    const r = zm.rng.range(1.4, 2.6);
    const x = b.x + Math.cos(a) * r;
    const y = b.y + Math.sin(a) * r;
    if (world.map.isSolid(Math.floor(x), Math.floor(y)) || !walkableLine(world.map, b.x, b.y, x, y, 0.3)) continue;
    const m = spawnStaff(world, type, x, y, a);
    m.otTalkT = 0.3; // 一出來就先講一句
    emitNoise(world, b.x, b.y, 30, 'shriek', b.id);
    world.events.push({ type: 'zsummon', id: b.id, x: b.x, y: b.y });
    world.events.push({ type: 'zotCall', kind: type, x, y });
    return true;
  }
  return false;
}

export function spawnStaff(world, type, x, y, a = 0, hpMul = 1) {
  const zm = world.zm;
  const def = ENEMIES[type];
  const m = addEntity(world, combatant(makeBeast(type, { x, y, angle: a }, zm.rng)));
  const n = world.players.filter((p) => !p.result).length;
  const hp = zm.train
    ? Math.max(1, Math.round(trainBossHp(world, STAFF_HP[type] * OT_TRAIN.staff) * hpMul)) // 1.24.0 火車模式：照精英 Boss 的算法
    : Math.max(1, Math.round(roundHp(Math.max(zm.round, OT.hpRound)) * STAFF_HP[type] * hpMul * (1 + BOSS.perMate * (Math.max(1, n) - 1))));
  Object.assign(m, {
    horde: true, ot: true, hp, maxHp: hp, lastHp: hp, dmg: def.attack.damage, zstate: 'in', win: -1, groanT: 99,
    prog: { x, y, t: world.time }, otTalkT: rangeOf(zm.rng, OT.talk), lastHitTime: world.time,
  });
  m.speed = m.baseSpeed = def.speed * zm.rng.range(0.95, 1.05);
  if (zm.train) m.noDoors = true; // 1.24.0 火車模式：跟殭屍一樣，關著的車門擋得住
  return m;
}

// 每一隻同事每一步（zombies.js 的 updateZombie 在跳之前呼叫）。回傳 true：這一步自己處理完了（不追、不撲）
export function otStaff(world, e, def, t, dt) {
  const zm = world.zm;
  const ot = zm.ot;
  if (!ot || ot.end) {
    e.moveSpeed = 0;
    return true; // 下班了：站著等消失
  }
  chatter(world, e, dt);
  if (e.type === 'ot_zhu') {
    if (!zm.train) lampTimer(world, e, dt); // 1.24.0 火車模式沒有燈（使用者：拿掉）
    // 同學再見：咬了一口往後跳開
    if (t && e.otFlee > world.time && !e.leapS) {
      const bx = e.x;
      const by = e.y;
      const a = Math.atan2(e.y - t.y, e.x - t.x);
      walkTo(world, e, e.x + Math.cos(a) * 3, e.y + Math.sin(a) * 3, dt);
      e.moveSpeed = Math.hypot(e.x - bx, e.y - by) / dt;
      return true;
    }
  } else if (e.type === 'ot_sch') {
    // 加油拚上市：附近的同事變快一陣子
    e.otCheerT = (e.otCheerT ?? rangeOf(zm.rng, [3, 6])) - dt;
    if (e.otCheerT <= 0 && t && Math.hypot(t.x - e.x, t.y - e.y) < 14) {
      e.otCheerT = rangeOf(zm.rng, OT.cheer.every);
      say(world, e, 'cheer');
      for (const o of staffAlive(world)) if (Math.hypot(o.x - e.x, o.y - e.y) <= OT.cheer.r) o.rushUntil = world.time + OT.cheer.dur;
      world.events.push({ type: 'zscream', id: e.id, x: e.x, y: e.y });
    }
  } else if (e.type === 'ot_boss') {
    // 這個還好吧：一陣子沒被打就把傷全部回滿
    if (e.hp < e.maxHp && world.time - (e.lastHitTime ?? world.time) >= OT.fine) {
      e.hp = e.maxHp;
      e.lastHp = e.hp;
      say(world, e, 'fine');
      world.events.push({ type: 'zotFine', id: e.id, x: e.x, y: e.y });
    }
  }
  return false;
}

// 平常講話（每隔幾秒一句）
function chatter(world, e, dt) {
  e.otTalkT = (e.otTalkT ?? 3) - dt;
  if (e.otTalkT > 0) return;
  e.otTalkT = rangeOf(world.zm.rng, OT.talk);
  say(world, e, 'talk');
}

// 朱老師：每隔一陣子在地圖上開一盞燈叫你去關（同時最多一盞）
function lampTimer(world, e, dt) {
  const zm = world.zm;
  const ot = zm.ot;
  e.otLampT = (e.otLampT ?? rangeOf(zm.rng, OT.lamp.first)) - dt;
  if (e.otLampT > 0) return;
  e.otLampT = rangeOf(zm.rng, OT.lamp.every);
  if (ot.lamp) return;
  const s = openSpot(world, 7);
  if (!s) return;
  ot.lamp = { x: s.x, y: s.y, cx: Math.floor(s.x), cy: Math.floor(s.y), t: 0 };
  say(world, e, 'lamp');
  world.events.push({ type: 'zotLamp', x: s.x, y: s.y, on: true });
}

// 燈開著：過一陣子開始變亮（畫面刺眼），關掉就慢慢暗回來
function updateLamp(ot, dt) {
  if (ot.lamp) {
    ot.lamp.t += dt;
    ot.glare = Math.max(0, Math.min(1, (ot.lamp.t - OT.lamp.grace) / OT.lamp.rise));
  } else ot.glare = Math.max(0, ot.glare - dt * 0.5);
}

// 按 E 關燈（zombies.js 的 zombieUse）
export function lampOff(world, p) {
  const ot = world.zm.ot;
  if (!ot || !ot.lamp) return;
  const { x, y } = ot.lamp;
  ot.lamp = null;
  world.events.push({ type: 'zotLamp', x, y, on: false, by: p.id });
}

// 跳的參數：Maran 照節奏（三小跳、一大撲），其他人照原本的
export function otLeap(e, def) {
  if (e.type === 'ot_maran' && (e.otHop ?? 0) < 3) return MARAN_HOP;
  return def.leap;
}

// 準備跳：Maran 開始一輪節奏時說「嘟嘟嚕…」
export function otLeapStart(world, e) {
  if (e.type === 'ot_maran' && (e.otHop ?? 0) === 0) say(world, e, 'dudu');
}

// 落地：Maran 數拍子，大撲落地留一灘液晶
export function otLanded(world, e) {
  if (e.type !== 'ot_maran') return;
  const hop = e.otHop ?? 0;
  if (hop < 3) {
    e.otHop = hop + 1;
    return;
  }
  e.otHop = 0;
  const zm = world.zm;
  zm.acids.push({ x: e.x, y: e.y, t: 0, dur: LCD.dur, r: LCD.r, dps: 0, owner: e.id, type: e.type, lcd: true });
  say(world, e, 'lcd');
  world.events.push({ type: 'zacid', x: e.x, y: e.y });
}

// ---------- AI wang ----------

// 每一步（zombies.js 的 updateZombie 呼叫）。回傳 true：這一步在出招（站著不動）
export function otBoss(world, e, def, t, dt) {
  const zm = world.zm;
  const ot = zm.ot;
  if (!ot || ot.end) {
    e.moveSpeed = 0;
    return true;
  }
  // 轉正：血打光（停在 1）→ 回一半血，第二階段
  if (e.otGuard && e.hp <= 1) {
    e.otGuard = false;
    ot.phase = 2;
    e.hp = Math.round(e.maxHp * OT.turn);
    e.lastHp = e.hp;
    e.bite = null;
    e.otSkill = { k: 'turn', t: 0, wind: windup('turn', 2), done: true };
    say(world, e, 'turn');
    world.events.push({ type: 'zotCast', id: e.id, k: 'turn', x: e.x, y: e.y });
  }
  const s = e.otSkill;
  if (s) {
    s.t += dt;
    e.moveSpeed = 0;
    if (t && s.t < s.wind) turnToward(e, Math.atan2(t.y - e.y, t.x - e.x), e.turnRate * dt);
    if (!s.done && s.t >= s.wind) {
      s.done = true;
      cast(world, e, s.k, t);
    }
    if (s.t >= s.wind + 0.35) {
      e.otSkill = null;
      e.otNext = world.time + rangeOf(zm.rng, OT.gap[ot.phase - 1]);
    }
    return true;
  }
  e.otNext ??= world.time + 3;
  // 1.24.1 審查：有人貼著他的時候一直在揮（揮完同一步又開始下一下），招式永遠出不來。該出招了：這一下打出去之後（收手的時候）就換出招
  if (t && e.bite?.struck && world.time >= e.otNext) e.bite = null;
  if (t && !e.bite && world.time >= e.otNext) {
    const k = pickSkill(world, e);
    e.otLast = k;
    e.otSkill = { k, t: 0, wind: windup(k, ot.phase), done: false };
    e.path = null;
    e.goal = null;
    say(world, e, k); // 結巴就是預告：結巴越多次招越大
    return true;
  }
  chatter(world, e, dt);
  return false;
}

// 準備時間：結巴越多次越久（轉正之後快一點）
function windup(k, phase) {
  return (0.5 + STUTTER[k] * OT.stutter) * (phase === 2 ? OT.fast : 1);
}

// 下一招（不連續出同一招）
function pickSkill(world, e) {
  const list = ['pie', 'train', 'crash', 'harmony', 'meeting'].filter((k) => k !== e.otLast);
  return list[world.zm.rng.int(0, list.length - 1)];
}

function cast(world, e, k, t) {
  const zm = world.zm;
  const ot = zm.ot;
  const rng = zm.rng;
  const live = liveOf(world);
  let ff = false;
  if (k === 'pie') {
    // 畫大餅：一顆砸每個人，其他的散在旁邊
    const n = rng.int(OT.pie.n[0], OT.pie.n[1]) + (ot.phase === 2 ? 1 : 0);
    for (let i = 0; i < n && live.length; i++) {
      const q = live[i % live.length];
      const at = i < live.length ? { x: q.x, y: q.y } : near(world, q, OT.pie.spread);
      ot.marks.push({ k: 'pie', x: at.x, y: at.y, x2: e.x, y2: e.y, r: OT.pie.r, t: 0, dur: OT.pie.flight, w: OT.pie.flight });
    }
  } else if (k === 'train') {
    // 高鐵：從 AI wang 往你的方向，一條很長的線（以你為中心）
    const q = t ?? live[0];
    if (q) {
      let a = Math.atan2(q.y - e.y, q.x - e.x);
      if (Math.hypot(q.x - e.x, q.y - e.y) < 0.3) a = e.angle;
      const h = OT.train.len / 2;
      const dur = OT.train.warn + OT.train.run;
      ot.marks.push({ k: 'train', x: q.x - Math.cos(a) * h, y: q.y - Math.sin(a) * h, x2: q.x + Math.cos(a) * h, y2: q.y + Math.sin(a) * h, r: OT.train.half, t: 0, dur, w: OT.train.warn, hits: [] });
    }
  } else if (k === 'crash') {
    // 市值崩盤：一根對準每個人，其他的散在大家旁邊（一根一根接著掉）
    const n = rng.int(OT.crash.n[0], OT.crash.n[1]) + (ot.phase === 2 ? 4 : 0);
    for (let i = 0; i < n && live.length; i++) {
      const q = live[i % live.length];
      const at = i < live.length ? { x: q.x, y: q.y } : near(world, q, OT.crash.spread);
      const dur = OT.crash.warn + i * 0.05;
      ot.marks.push({ k: 'crash', x: at.x, y: at.y, x2: at.x, y2: at.y, r: OT.crash.r, t: 0, dur, w: dur });
    }
  } else if (k === 'harmony') {
    // 公司和諧是不好的：合作時隊友的子彈互相打得到；單人：同事們一起撲過來
    if (world.coop && !world.pve && live.length >= 2) { // pve：第一人稱版，隊友打不到彼此（demo/fps/fhost.js）
      ot.ff = OT.harmony.dur;
      ff = true;
    } else {
      for (const o of staffAlive(world)) {
        o.leapReady = 0;
        o.rushUntil = world.time + 4;
      }
    }
  } else if (k === 'meeting') {
    // 開會：腳下一個大圈，等一下圈裡的人被拉向中間
    const dur = OT.meeting.warn + OT.meeting.dur;
    ot.marks.push({ k: 'meeting', x: e.x, y: e.y, x2: e.x, y2: e.y, r: OT.meeting.r, t: 0, dur, w: OT.meeting.warn });
  }
  if (ot.marks.length > 48) ot.marks.splice(0, ot.marks.length - 48);
  world.events.push({ type: 'zotCast', id: e.id, k, x: e.x, y: e.y, ff });
}

// q 旁邊 spread 格內的一個空地（找不到就是 q 的位置）
function near(world, q, spread) {
  const rng = world.zm.rng;
  for (let k = 0; k < 8; k++) {
    const a = rng.range(0, TAU);
    const d = rng.range(0.8, spread);
    const x = q.x + Math.cos(a) * d;
    const y = q.y + Math.sin(a) * d;
    if (world.map.inBounds(Math.floor(x), Math.floor(y)) && !world.map.isSolid(Math.floor(x), Math.floor(y))) return { x, y };
  }
  return { x: q.x, y: q.y };
}

// 招式打到人：算 AI wang 的（他已經不在了也一樣）
function blame(world, m) {
  const b = boss(world);
  return b ?? { id: -4, kind: 'npc', name: 'AI wang', type: 'aiwang', x: m.x, y: m.y };
}

// 地上的預警：時間到就砸下來（大餅、K 棒）、開過去（高鐵）、拉人（開會）
function updateMarks(world, dt) {
  const ot = world.zm.ot;
  for (let i = ot.marks.length - 1; i >= 0; i--) {
    const m = ot.marks[i];
    m.t += dt;
    if (m.k === 'train') trainStep(world, m);
    else if (m.k === 'meeting' && m.t >= m.w) meetingPull(world, m, dt);
    if (m.t < m.dur) continue;
    ot.marks.splice(i, 1);
    if (m.k === 'pie' || m.k === 'crash') impact(world, m);
  }
}

function impact(world, m) {
  const ot = world.zm.ot;
  const src = blame(world, m);
  for (const p of world.players) {
    if (!standing(p) || Math.hypot(p.x - m.x, p.y - m.y) > m.r + p.radius) continue;
    if (m.k === 'pie') dealDamage(world, p, skillDmg(world, OT.pie.dmg), src, PIE_DEF, { bleed: 0 });
    else {
      dealDamage(world, p, skillDmg(world, OT.crash.dmg), src, CRASH_DEF, { bleed: 0 });
      const run = world.zm.train?.run;
      if (run) {
        // 1.24.0 火車模式沒有分數：全隊的零件蒸發
        const lose = Math.min(OT_TRAIN.parts, run.parts ?? 0);
        run.parts = (run.parts ?? 0) - lose;
        if (lose > 0) world.events.push({ type: 'notice', id: p.id, text: `市值蒸發了（全隊零件 -${lose}）` });
        continue;
      }
      const lose = Math.min(OT.crash.pts, p.pts ?? 0);
      if (lose > 0) {
        addPoints(world, p, -lose);
        world.events.push({ type: 'notice', id: p.id, text: `市值蒸發了（-${lose} 分）` });
      }
    }
  }
  world.events.push({ type: 'zotHit', k: m.k, x: m.x, y: m.y });
  // 掉在地上的餅：看起來像補血，其實是畫的
  if (m.k === 'pie') {
    ot.pies.push({ x: m.x, y: m.y, t: OT.pie.life });
    if (ot.pies.length > 16) ot.pies.shift();
  }
}

// 高鐵：預警完了，車頭從線的一頭開到另一頭；碰到的人扣血、被撞到旁邊（每個人只撞一次）
function trainStep(world, m) {
  if (m.t < m.w) return;
  const len = Math.hypot(m.x2 - m.x, m.y2 - m.y);
  const ux = (m.x2 - m.x) / len;
  const uy = (m.y2 - m.y) / len;
  const front = Math.min(1, (m.t - m.w) / OT.train.run) * len;
  for (const p of world.players) {
    if (!standing(p) || m.hits.includes(p.id)) continue;
    const rx = p.x - m.x;
    const ry = p.y - m.y;
    const along = rx * ux + ry * uy;
    const side = -rx * uy + ry * ux;
    if (Math.abs(side) > m.r + p.radius || along < -1 || along > front) continue;
    m.hits.push(p.id);
    dealDamage(world, p, skillDmg(world, OT.train.dmg), blame(world, m), TRAIN_DEF, { bleed: 0 });
    if (!p.dead && !p.downed) {
      const s = side >= 0 ? 1 : -1;
      moveCircle(world.map, p, -uy * s * OT.train.push, ux * s * OT.train.push, p.radius);
    }
    world.events.push({ type: 'zotHit', k: 'train', x: p.x, y: p.y });
  }
}

// 開會：圈裡的人被拉向中間、走得慢
function meetingPull(world, m, dt) {
  for (const p of world.players) {
    if (!standing(p)) continue;
    const d = Math.hypot(p.x - m.x, p.y - m.y);
    if (d > m.r) continue;
    p.zslow = world.time + 0.25;
    if (d < 0.5) continue;
    const step = Math.min(d - 0.4, OT.meeting.pull * dt);
    moveCircle(world.map, p, ((m.x - p.x) / d) * step, ((m.y - p.y) / d) * step, p.radius);
  }
}

// 地上畫的餅：放太久就不見；走過去才發現是畫的（不會補血）
function updatePies(world, dt) {
  const ot = world.zm.ot;
  for (let i = ot.pies.length - 1; i >= 0; i--) {
    const q = ot.pies[i];
    q.t -= dt;
    const by = world.players.find((p) => standing(p) && Math.hypot(p.x - q.x, p.y - q.y) <= OT.pie.near);
    if (by) {
      ot.pies.splice(i, 1);
      world.events.push({ type: 'zotPie', id: by.id, x: q.x, y: q.y });
    } else if (q.t <= 0) ot.pies.splice(i, 1);
  }
}

// ---------- 受傷、咬到人、倒下（zombies.js 的 scoreEvents 每個事件呼叫一次） ----------

export function otEvent(world, ev) {
  const ot = world.zm.ot;
  if (!ot || ot.end) return;
  if (ev.type === 'downed') {
    ot.down = true; // 有人倒地：全勤獎金沒了
    return;
  }
  if (ev.type === 'hit' && !ev.fire) {
    const by = world.byId.get(ev.by);
    const t = world.byId.get(ev.id);
    if (by && by.ot && !by.zboss && t && t.kind === 'player' && !t.dead) bitten(world, by, t);
    return;
  }
  if (ev.type === 'death') {
    const t = world.byId.get(ev.id);
    if (t && t.kind === 'player') ot.down = true;
    if (t && t.type === 'ot_ccw') rehire(world, t);
  }
}

// 同事咬到人
function bitten(world, by, p) {
  if (by.type === 'ot_sch') {
    // 因為你有請假，所以假日要來輪早班：體力歸零，一陣子才開始回
    p.stamina = 0;
    p.exhausted = true;
    p.sprinting = false;
    p.staminaDelay = OT.shift;
    say(world, by, 'shift');
    world.events.push({ type: 'notice', id: p.id, text: '被排了輪早班：體力歸零（跑不動）' });
  } else if (by.type === 'ot_zhu') {
    by.otFlee = world.time + OT.flee; // 同學再見
    by.leapS = null;
    say(world, by, 'bye');
  } else if (by.type === 'ot_boss') {
    // 這個我們之前做過都可以啊：退件重做，手上那把的彈匣清空（子彈退回身上）
    const inst = p.slot === 0 || p.slot === 1 ? p.weapons[p.slot] : null;
    if (!inst || !(inst.mag > 0)) return;
    if (inst.ammoId && ITEMS[inst.ammoId]) (world.zm.train ? giveItem : giveAmmo)(world, p, inst.ammoId, inst.mag); // 1.24.1 審查：火車模式照背包的格數（放不下的掉在腳邊）
    inst.mag = 0;
    say(world, by, 'redo');
    world.events.push({ type: 'notice', id: p.id, text: '退件重做：彈匣清空了（子彈退回身上）' });
  }
}

function giveAmmo(world, p, id, n) {
  const max = ITEMS[id].stack ?? 1;
  for (const it of p.inv) {
    if (n <= 0) break;
    if (it.id !== id || it.n >= max) continue;
    const k = Math.min(max - it.n, n);
    it.n += k;
    n -= k;
  }
  while (n > 0) {
    const k = Math.min(max, n);
    const it = makeItem(world, id, k);
    it.n = k;
    p.inv.push(it);
    n -= k;
  }
}

// CCW 被打倒：有一半機會在別的地方被回聘（血剩一半，只會一次）
function rehire(world, t) {
  if (t.otRehired || hash2(t.id, world.tick, 31) >= OT.rehire) return;
  const s = openSpot(world, 7);
  if (!s) return;
  const m = spawnStaff(world, 'ot_ccw', s.x, s.y, 0, 0.5);
  m.otRehired = true;
  say(world, m, 'retire');
  world.events.push({ type: 'zotRehire', id: m.id, x: s.x, y: s.y });
}

// ---------- 傷害（combat.js 的 dealDamage 呼叫） ----------

// 回傳打到這一隻的傷害：下班了打不動；AI wang 第一次血打光停在 1（轉正）；CTO 甩鍋給附近的同事（或 AI wang）
export function otDamage(world, target, d, source, def, info) {
  const ot = world.zm.ot;
  if (!ot) return d;
  if (ot.end) return 0;
  if (target.otGuard && d >= target.hp) return Math.max(0, target.hp - 1);
  if (target.type === 'ot_cto' && !info.blamed && d > 0) {
    let best = null;
    let bd = OT.blameR;
    for (const o of world.entities) {
      if (o === target || !o.ot || o.type === 'ot_cto' || o.dead || o.despawn) continue; // 甩給旁邊的同事，或 AI wang
      const k = Math.hypot(o.x - target.x, o.y - target.y);
      if (k < bd) {
        bd = k;
        best = o;
      }
    }
    if (best) {
      dealDamage(world, best, d * OT.blame, source, def, { ...info, blamed: true, headshot: false });
      if (world.time - (target.otBlameAt ?? -99) > 2.5) {
        target.otBlameAt = world.time;
        say(world, target, 'blame');
      }
      return d * (1 - OT.blame);
    }
  }
  return d;
}

// 做白工：打同事、AI wang 只拿一半分數
export function otPoints(t, n) {
  return t && t.ot ? Math.round(n / 2) : n;
}
