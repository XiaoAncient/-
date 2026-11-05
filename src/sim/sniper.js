import { ENEMIES } from '../data/enemies.js';
import { NPC, NPC_SKILL } from '../config.js';
import { OPAQUE, F, B } from './tiles.js';
import { castRayMask, rayCircle, lineClear, angleDiff } from './visibility.js';
import { currentWeapon, fire, startReload, roughFrom } from './combat.js';
import { canHear } from './noise.js';
import { zoneOf } from './zones.js';
import { findNearest } from './pathfind.js';
import { say } from './voice.js';
import { canSee, sightRange, followPath, turnToward, throwNade, carriesThrow, pickThrow, allyInLine } from './ai.js';

// 狙擊手（0.56）：普通的狙擊手每張地圖都有，在出生點附近幾個視野好的地方（狙擊點）輪流站著，用狙擊鏡掃視；
// 王牌狙擊手（市區的 Boss）沿著地圖給的路線（大街的路口）巡邏整張地圖。數值在 data/enemies.js 的 sniper。
//   看：面向的窄角度（狙擊鏡）裡很遠就看得到（樹、灌木、煙一樣擋得住），其他方向和一般敵人一樣（ai.js 的 canSee）
//   瞄：覺得可疑、發現你就打開紅外線指著你（看得到你身上有一條紅線）；瞄滿 aim 秒才開槍，開過槍再瞄 reaim 秒。
//       瞄的是你跑的方向前面一點（提前量）：聽到槍聲就換方向或停下來，子彈要一下子才飛到（重型狙擊槍的子彈很慢）
//   你躲起來：紅外線盯著你消失的地方 watch 秒，再回去掃視。不會追過來
//   被打到、看不到人：轉過去找，1.5 秒還找不到就丟煙霧彈、換一個狙擊點
//   太近（close 格內）：丟煙霧彈、換到離你最遠的狙擊點；11～14 格看得到你、你又在靠近：丟閃光彈
// 狀態：perch 在狙擊點掃視　patrol 走去下一個狙擊點　combat 瞄著你（或你消失的地方）　relocate 換位置（跑）

const DIRS = 16; // 看狙擊點往幾個方向看得多遠
const ray = { dist: 0, tx: 0, ty: 0, hit: false };
// 找狙擊點：出生點附近 radius 格內走得到的地方，看得最遠的；彼此隔 spacing 格以上，最多 max 個。
// 看得到玩家出生點的地方（spawnSafe 格內，或狙擊鏡看得到）不要（不然一開局就被狙）
const PERCH = { radius: 14, spacing: 6, max: 3, spawnSafe: 40, minView: 18 };
const AIM_ON = 0.035; // 紅外線離瞄準點多近（弧度）才算瞄著
const FLASH = [11, 14]; // 這個距離看得到你、你又在靠近：丟閃光彈
const SMOKE_CD = 15; // 丟過煙霧彈多久才能再丟
const SEEK = 1.5; // 被看不到的人打到：轉過去找幾秒，找不到就換位置
const SUSPECT = 0.35; // 覺得可疑（紅外線先指過去看）的警覺程度
// 換位置：最遠換到 near 格內的狙擊點（Boss 只換到相鄰的路口，路口之間大約 50 格；不要一次跑過大半張地圖）；跑了 look 秒之後看到你（不在 close 格內）就停下來瞄；
// 最多跑 max 秒；沒有煙霧彈的話，被看不到的人打到 gap 秒內只換一次（不然一直被打就一直跑）
const RELOC = { near: 60, look: 1.5, max: 15, gap: 20 };

export function sniperDef(e) {
  return ENEMIES[e.type]?.sniper ?? null;
}

function skillOf(e) {
  return NPC_SKILL[e.skill] ?? NPC_SKILL.normal;
}

// 從 (x, y) 往 16 個方向看得多遠（牆、樹、灌木擋住），由遠到近
function sightLines(map, x, y, range) {
  const out = [];
  for (let i = 0; i < DIRS; i++) {
    const a = (i / DIRS) * Math.PI * 2 - Math.PI;
    const r = castRayMask(map, OPAQUE, x, y, Math.cos(a), Math.sin(a), range, ray);
    out.push({ a, len: r.hit ? r.dist : range });
  }
  return out.sort((p, q) => q.len - p.len);
}

// 狙擊點：位置和要掃視的方向（看得遠的方向；都很近就用最遠的三個）
function makePerch(map, x, y, range) {
  const lines = sightLines(map, x, y, range);
  const far = lines.filter((l) => l.len >= PERCH.minView);
  return { x, y, views: (far.length ? far : lines.slice(0, 3)).map((l) => l.a) };
}

function standable(map, x, y) {
  return !map.isSolid(x, y) && map.getFloor(x, y) !== F.WATER && map.getBlock(x, y) !== B.BUSH;
}

// 看不看得到某個玩家出生點（太近、或狙擊鏡看得到）
function watchesSpawn(world, x, y, range) {
  for (const s of world.mapDef?.spawns ?? []) {
    const d = Math.hypot(s.x - x, s.y - y);
    if (d < PERCH.spawnSafe) return true;
    if (d < range + 5 && lineClear(world.map, OPAQUE, x, y, s.x, s.y)) return true;
  }
  return false;
}

// 出生點附近找幾個狙擊點（走得到、同一個 zone、看得最遠：最遠的四個方向加起來）
function pickPerches(world, hx, hy, S) {
  const map = world.map;
  const sx = Math.floor(hx);
  const sy = Math.floor(hy);
  const zone = world.zoneGrid ? zoneOf(world, hx, hy) : 0;
  const R = PERCH.radius;
  const seen = new Set([sy * map.w + sx]);
  const queue = [[sx, sy]];
  const cands = [];
  for (let i = 0; i < queue.length; i++) {
    const [x, y] = queue[i];
    if (x % 2 === 0 && y % 2 === 0 && standable(map, x, y)) {
      const cx = x + 0.5;
      const cy = y + 0.5;
      if (!watchesSpawn(world, cx, cy, S.scope)) {
        const lines = sightLines(map, cx, cy, S.scope);
        cands.push({ x: cx, y: cy, score: lines[0].len + lines[1].len + lines[2].len + lines[3].len });
      }
    }
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx;
      const ny = y + dy;
      const k = ny * map.w + nx;
      if (seen.has(k) || !map.inBounds(nx, ny) || map.isSolid(nx, ny) || Math.hypot(nx - sx, ny - sy) > R) continue;
      if (world.zoneGrid && zoneOf(world, nx + 0.5, ny + 0.5) !== zone) continue;
      seen.add(k);
      queue.push([nx, ny]);
    }
  }
  cands.sort((p, q) => q.score - p.score || p.y - q.y || p.x - q.x);
  const out = [];
  for (const c of cands) {
    if (out.length >= PERCH.max) break;
    if (out.some((o) => Math.hypot(o.x - c.x, o.y - c.y) < PERCH.spacing)) continue;
    out.push(c);
  }
  return out;
}

// 生成時：狙擊鏡、狙擊點（Boss 是地圖給的巡邏路線 sp.route：[[x, y], …]）
export function setupSniper(world, e, sp) {
  const S = sniperDef(e);
  if (!S) return;
  e.sniper = true;
  e.scope = { range: S.scope, half: (S.cone * Math.PI) / 360 };
  const map = world.map;
  let pts;
  if (S.roam && Array.isArray(sp.route) && sp.route.length) {
    pts = sp.route.map(([x, y]) => openNear(map, x, y)).filter((pt) => pt && !watchesSpawn(world, pt.x, pt.y, S.scope)); // 離出生點太近、看得到出生點的路口不停
  } else {
    pts = pickPerches(world, e.x, e.y, S);
    // 從離出生點最近的狙擊點開始
    pts.sort((p, q) => Math.hypot(p.x - e.x, p.y - e.y) - Math.hypot(q.x - e.x, q.y - e.y));
  }
  if (!pts.length) pts = [{ x: e.x, y: e.y }];
  e.perches = pts.map((p) => makePerch(map, p.x, p.y, S.scope));
  e.perchI = 0;
  e.x = e.home.x = e.perches[0].x;
  e.y = e.home.y = e.perches[0].y;
  e.angle = e.look = e.perches[0].views[0];
  e.state = 'perch';
  e.stateT = S.scan[0];
  e.holdT = 0;
  e.needT = S.aim;
  e.laser = null;
}

// (x, y) 附近站得住的一格（路線上的點剛好是廢車、路障）
function openNear(map, x, y) {
  for (let r = 0; r <= 6; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const tx = Math.floor(x) + dx;
        const ty = Math.floor(y) + dy;
        if (map.inBounds(tx, ty) && standable(map, tx, ty)) return { x: tx + 0.5, y: ty + 0.5 };
      }
    }
  }
  return null;
}

// 聽到聲音：不離開狙擊點，轉過去用狙擊鏡看（一陣子都往那邊掃）
export function sniperHear(world, e) {
  for (const n of world.noises) {
    if (n.id <= e.lastNoise) continue;
    e.lastNoise = n.id;
    if (n.sourceId === e.id || e.state === 'combat' || e.state === 'relocate' || n.crouch) continue;
    const src = world.byId.get(n.sourceId);
    const ally = src && src.kind === 'npc';
    const quiet = n.kind === 'step' || n.kind === 'reload' || n.kind === 'door' || n.kind === 'search' || n.kind === 'swing';
    if (ally && (quiet || src.beast || n.kind === 'meleeHit')) continue;
    if (!canHear(world, n, e.x, e.y, NPC.hearing, NPC.hearingMax)) continue;
    const a = Math.atan2(n.y - e.y, n.x - e.x);
    e.focus = { a, until: world.time + (quiet ? 5 : 10) };
    e.look = a;
    e.lookT = world.rng.range(2.5, 4);
    e.awareness = Math.min(0.9, e.awareness + (quiet ? 0.15 : 0.3));
    if (e.state === 'perch') e.stateT = Math.max(e.stateT, 8); // 多看一下
  }
}

export function updateSniper(world, e, p, sees, dt) {
  const S = sniperDef(e);
  if (e.smokeCd > 0) e.smokeCd -= dt;
  const hitter = sniperHit(world, e, S);
  if (hitter && hitter !== p) {
    p = hitter;
    sees = canSee(world, e, hitter);
  }
  if (e.state === 'perch' || e.state === 'patrol') {
    if (sniperNotice(world, e, p, sees, dt)) return;
  }
  switch (e.state) {
    case 'perch':
      scan(world, e, dt);
      e.stateT -= dt;
      if (e.stateT <= 0) nextPerch(world, e, S);
      break;
    case 'patrol': {
      const r = followPath(world, e, NPC.speedWalk, dt, true);
      if (r === 'arrived') toPerch(world, e, S);
      else if (r === 'failed') nextPerch(world, e, S); // 走不到：換下一個
      break;
    }
    case 'relocate': {
      // 跑了一下子、看得到你（不在太近的地方）：停下來瞄；跑太久也停下來
      const ran = world.time - (e.relocAt ?? 0);
      if (sees && p && ran > RELOC.look && Math.hypot(p.x - e.x, p.y - e.y) >= S.close) {
        toCombat(world, e, p, S);
        break;
      }
      const r = ran > RELOC.max ? 'arrived' : followPath(world, e, NPC.speedJog, dt, true);
      if (r !== 'moving') {
        toPerch(world, e, S);
        // 到了：往剛剛的威脅那邊看，很快就會再發現
        if (e.threat) {
          e.focus = { a: Math.atan2(e.threat.y - e.y, e.threat.x - e.x), until: world.time + 12 };
          e.look = e.focus.a;
          e.awareness = Math.max(e.awareness, 0.8);
        }
      }
      break;
    }
    case 'combat':
      combat(world, e, p, sees, dt, S);
      break;
    default:
      toPerch(world, e, S);
  }
}

// 被打到：看得到就瞄他；看不到就轉過去找（紅外線指著打過來的地方），找不到就換位置。回傳打他的人（沒有就 null）
function sniperHit(world, e, S) {
  if (!(e.lastHitTime > e.handledHit)) return null;
  e.handledHit = e.lastHitTime;
  const hitter = world.byId.get(e.lastHitBy);
  if (!hitter || hitter.kind !== 'player' || hitter.dead || hitter.downed) return null;
  const from = e.lastHitArea ? roughFrom(world, e, hitter) : e.lastHitFrom;
  e.threat = { x: from.x, y: from.y };
  e.targetId = hitter.id;
  const sees = canSee(world, e, hitter);
  if (e.state === 'relocate' && !sees) return hitter; // 正在換位置、看不到打他的人：繼續跑
  if (sees) {
    if (e.state !== 'combat') toCombat(world, e, hitter, S);
    return hitter;
  }
  if (e.state !== 'combat') toCombat(world, e, from, S);
  e.lastSeen = { x: from.x, y: from.y };
  e.lostT = 0;
  if (!e.seekUntil) e.seekUntil = world.time + SEEK; // 從第一次被打到開始算（一直被打也不會一直找下去）
  return hitter;
}

// 看到可疑的東西：越近、你動得越多，越快發現（和一般敵人一樣，只是狙擊鏡看得遠）。
// 覺得可疑就先把紅外線指過去看；回傳 true：這一步在看你（不掃視）
function sniperNotice(world, e, p, sees, dt) {
  if (!sees) {
    e.awareness = Math.max(0, e.awareness - 0.3 * dt);
    return false;
  }
  const d = Math.hypot(p.x - e.x, p.y - e.y);
  const range = Math.max(sightRange(p), e.scope.range);
  let rate = d <= NPC.nearRadius ? 8 : 2.4 * (1 - (0.65 * d) / range);
  if (p.crouching) rate *= 0.55;
  if (p.sprinting) rate *= 1.3;
  else if (Math.hypot(p.vx, p.vy) < 0.3) rate *= 0.75;
  e.awareness += rate * dt;
  e.targetId = p.id;
  if (e.awareness >= 1) {
    toCombat(world, e, p, sniperDef(e));
    return true;
  }
  if (e.awareness <= SUSPECT) return false;
  if (e.state === 'patrol') e.path = null; // 停下來看
  e.aimAt = { x: p.x, y: p.y };
  turnToward(e, Math.atan2(p.y - e.y, p.x - e.x), NPC.turnRate * dt);
  aimLaser(world, e);
  if (e.state === 'perch') e.stateT = Math.max(e.stateT, 4);
  return true;
}

function toCombat(world, e, pos, S) {
  const wasCalm = e.state !== 'combat';
  e.state = 'combat';
  e.alertAt = world.time;
  e.lastSeen = { x: pos.x, y: pos.y };
  if (wasCalm || !e.aimAt) e.aimAt = { x: pos.x, y: pos.y };
  e.holdId = pos.kind === 'player' ? pos.id : null; // 紅外線瞄著誰（換人要重新瞄）
  e.lostT = 0;
  e.awareness = 1;
  e.goal = null;
  e.path = null;
  e.jogging = false;
  e.holdT = 0;
  e.needT = S.aim;
  e.flashTried = false;
  e.seekUntil = 0;
  if (wasCalm && pos.kind === 'player') say(world, e, 'spot', 0.8);
}

function toPerch(world, e, S) {
  e.state = 'perch';
  e.stateT = world.rng.range(S.scan[0], S.scan[1]);
  e.goal = null;
  e.path = null;
  e.jogging = false;
  e.holdT = 0;
  e.lookT = 0;
}

// 掃視：輪流看狙擊點看得遠的方向（聽到聲音的方向優先），慢慢左右移
function scan(world, e, dt) {
  const P = e.perches[e.perchI];
  e.lookT -= dt;
  if (e.lookT <= 0) {
    e.lookT = world.rng.range(3, 5.5);
    const focus = e.focus && e.focus.until > world.time ? e.focus.a : null;
    const views = P?.views ?? [e.angle];
    e.look = (focus ?? views[Math.floor(world.rng.float() * views.length)]) + world.rng.range(-0.25, 0.25);
  }
  turnToward(e, e.look, 0.9 * dt);
}

// 下一個狙擊點（Boss 照路線走；只有一個就原地再掃一輪）
function nextPerch(world, e, S) {
  if (e.perches.length <= 1) {
    const P = e.perches[0];
    if (Math.hypot(P.x - e.x, P.y - e.y) > 1.5) goTo(e, P, 'patrol', false); // 換過位置：走回去
    else toPerch(world, e, S);
    return;
  }
  e.perchI = (e.perchI + 1) % e.perches.length;
  goTo(e, e.perches[e.perchI], 'patrol', false);
}

function goTo(e, pt, state, jog) {
  e.state = state;
  e.goal = { x: pt.x, y: pt.y };
  e.path = null;
  e.repathT = 0;
  e.jogging = jog;
  e.stuckT = 0;
  e.stuckCount = 0;
  e.pathFailT = 0;
  e.holdT = 0;
}

// 換位置：煙霧彈丟在自己和威脅中間，跑到離威脅最遠（最好看不到威脅）的狙擊點；只有一個狙擊點就往反方向退
function relocate(world, e, threat, S) {
  e.threat = { x: threat.x, y: threat.y };
  let best = null;
  let bs = -Infinity;
  e.perches.forEach((P, i) => {
    if (i === e.perchI || Math.hypot(P.x - e.x, P.y - e.y) > RELOC.near) return;
    const s = Math.hypot(P.x - threat.x, P.y - threat.y) + (lineClear(world.map, OPAQUE, P.x, P.y, threat.x, threat.y) ? 0 : 15);
    if (s > bs) {
      bs = s;
      best = i;
    }
  });
  let dest = null;
  if (best !== null) dest = e.perches[best];
  else {
    // 只有一個狙擊點：往威脅的反方向找一個走得到、看不到威脅的地方
    const path = findNearest(world.map, Math.floor(e.x), Math.floor(e.y), (tx, ty) => {
      const x = tx + 0.5;
      const y = ty + 0.5;
      return Math.hypot(x - e.x, y - e.y) > 5 && Math.hypot(x - threat.x, y - threat.y) > Math.hypot(e.x - threat.x, e.y - threat.y) && !lineClear(world.map, OPAQUE, x, y, threat.x, threat.y);
    }, 600, false);
    const end = path && path.length ? path[path.length - 1] : null;
    if (!end) return false;
    dest = { x: end[0], y: end[1] };
  }
  // 煙霧彈丟在自己和威脅中間。丟煙是為了跑，不算手榴彈的冷卻（不會因此不能丟閃光彈，也不會擋到別人丟手榴彈）
  if (carriesThrow(e, 'smoke') && !(e.smokeCd > 0)) {
    const a = Math.atan2(threat.y - e.y, threat.x - e.x);
    const keep = [e.nadeCd, world.npcNadeAt];
    if (throwNade(world, e, e.x + Math.cos(a) * 3, e.y + Math.sin(a) * 3, 'smoke')) e.smokeCd = SMOKE_CD;
    [e.nadeCd, world.npcNadeAt] = keep;
  }
  if (best !== null) e.perchI = best;
  goTo(e, dest, 'relocate', true);
  e.relocAt = world.time;
  say(world, e, 'lost', 0.5);
  return true;
}

function combat(world, e, p, sees, dt, S) {
  if (!p || p.dead || p.result) {
    e.targetId = null;
    toPerch(world, e, S);
    return;
  }
  const d = Math.hypot(p.x - e.x, p.y - e.y);
  if (sees) {
    e.lastSeen = { x: p.x, y: p.y };
    e.lostT = 0;
    e.seekUntil = 0;
    if (e.holdId !== p.id) {
      e.holdId = p.id;
      e.holdT = 0;
      e.needT = S.aim;
    }
    // 太近：丟煙霧彈換位置（沒有煙霧彈就照打）
    if (d < S.close && carriesThrow(e, 'smoke') && !(e.smokeCd > 0) && relocate(world, e, p, S)) return;
    // 你在靠近：丟閃光彈（一次交戰只考慮一次）
    if (!e.flashTried && d >= FLASH[0] && d <= FLASH[1] && (p.vx * (e.x - p.x) + p.vy * (e.y - p.y)) / d > 1.5) {
      e.flashTried = true;
      if (pickThrow(world, e, p.x, p.y, ['flash']) && throwNade(world, e, p.x, p.y, 'flash')) return;
    }
    // 瞄準點：你現在的位置＋你跑的方向 × 子彈飛過去的時間（提前量）
    const cw = currentWeapon(e);
    const t = cw ? d / cw.def.speed : 0;
    const lx = p.x + (p.vx || 0) * t * S.lead;
    const ly = p.y + (p.vy || 0) * t * S.lead;
    if (!e.aimAt) e.aimAt = { x: lx, y: ly };
    const k = Math.min(1, skillOf(e).track * dt);
    e.aimAt.x += (lx - e.aimAt.x) * k;
    e.aimAt.y += (ly - e.aimAt.y) * k;
  } else {
    e.lostT += dt;
    // 被看不到的人打到、轉過去找不到：換位置
    if (e.seekUntil && world.time >= e.seekUntil) {
      e.seekUntil = 0;
      const smoke = carriesThrow(e, 'smoke') && !(e.smokeCd > 0);
      if ((smoke || world.time - (e.relocAt ?? -99) > RELOC.gap) && relocate(world, e, e.threat ?? e.lastSeen, S)) return;
    }
    // 你躲起來了：紅外線盯著你消失的地方，你再出來就很快開槍
    if (e.lostT > S.watch) {
      e.focus = { a: Math.atan2(e.lastSeen.y - e.y, e.lastSeen.x - e.x), until: world.time + 15 };
      e.awareness = 0.6;
      toPerch(world, e, S);
      say(world, e, 'calm', 0.5);
      return;
    }
    e.aimAt = { x: e.lastSeen.x, y: e.lastSeen.y };
    e.needT = Math.min(e.needT, S.reaim);
  }
  const want = Math.atan2(e.aimAt.y - e.y, e.aimAt.x - e.x);
  turnToward(e, want, NPC.turnRate * dt);
  if (e.laserTick !== world.tick - 1) e.holdT = 0; // 上一步紅外線沒開（被閃到、打針、躲火）：重新瞄
  aimLaser(world, e);
  const on = Math.abs(angleDiff(want, e.angle)) < AIM_ON;
  e.holdT = sees && on ? e.holdT + dt : Math.max(0, e.holdT - dt);
  if (sees) snipe(world, e, p, S);
}

// 紅外線瞄滿了就開槍（用狙擊鏡瞄：瞄準的散佈）
function snipe(world, e, p, S) {
  const cw = currentWeapon(e);
  if (!cw || e.reloadT > 0) return;
  if (cw.inst.mag <= 0) {
    startReload(world, e);
    say(world, e, 'reload', 0.4);
    return;
  }
  if (e.holdT < e.needT || e.fireCd > 0) return;
  const dist = Math.hypot(p.x - e.x, p.y - e.y);
  if (dist > cw.def.range || allyInLine(world, e, dist)) return;
  e.aimError = skillOf(e).aimError;
  if (!fire(world, e, e.angle, true, false)) return;
  e.holdT = 0;
  e.needT = S.reaim;
}

// 紅外線：從槍口沿著面向打到牆、樹、灌木或第一個人身上（畫面、連線用，見 sniperLasers）
function aimLaser(world, e) {
  const dx = Math.cos(e.angle);
  const dy = Math.sin(e.angle);
  const max = e.scope.range + 12;
  const r = castRayMask(world.map, OPAQUE, e.x, e.y, dx, dy, max, ray);
  const wall = r.hit ? r.dist : max;
  let end = wall;
  let on = -1;
  for (const o of world.entities) {
    if (o === e || o.dead || o.hp === undefined || (o.kind !== 'player' && o.kind !== 'npc')) continue;
    const t = rayCircle(e.x, e.y, dx, dy, o.x, o.y, o.radius ?? 0.3);
    if (t > 0.5 && t < end) {
      end = t;
      on = o.id;
    }
  }
  e.laser = { x: e.x + dx * end, y: e.y + dy * end, on, wx: e.x + dx * wall, wy: e.y + dy * wall };
  e.laserTick = world.tick;
}

// 這一步所有的紅外線：{ x0, y0, x1, y1, on（指著誰，沒有是 -1）, wx, wy（不算人、打到牆的地方：指著看不到的人時畫到這裡，不然等於告訴別人他在哪） }
export function sniperLasers(world) {
  const out = [];
  for (const e of world.entities) {
    if (e.laser && !e.dead && !e.frozen) out.push({ x0: e.x, y0: e.y, x1: e.laser.x, y1: e.laser.y, on: e.laser.on, wx: e.laser.wx, wy: e.laser.wy }); // frozen：測試房間站著不動的（紅外線不會更新）
  }
  return out;
}
