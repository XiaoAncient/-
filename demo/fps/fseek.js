// 用槍的敵人跟丟你之後會繼續找（原版只在最後看到你的地方看幾秒就忘了；這是第一人稱版自己加的，數字在 fdata.js 的 SEEK）
// 看、聽、走、發現你都還是原版的 AI，這裡只在他要放棄的時候給他下一個地方去找。純邏輯，不碰畫面
//   他只知道你大概在哪裡（差幾公尺），而且是跟丟的那一刻：之後你換了位置他不會知道，除非又看到、聽到
//   拾荒者、傭兵、頭目：在那附近一個一個找能躲的地方　站哨的：不離開崗位，一直往那邊看
//   狙擊手：用狙擊鏡在那附近來回找，找一陣子沒有就換一個看得到那裡的位置
import { ENEMIES } from '../../src/data/enemies.js';
import { findNearest } from '../../src/sim/pathfind.js';
import { F, B, OPAQUE } from '../../src/sim/tiles.js';
import { lineClear } from '../../src/sim/visibility.js';
import { say } from '../../src/sim/voice.js';
import { zoneOf } from '../../src/sim/zones.js';
import { DT, SEEK } from './fdata.js';

const ON = new Set(['combat', 'chase', 'relocate']); // 知道你在哪、正在對付你
const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const stands = (map, x, y) => !map.isSolid(x, y) && map.getFloor(x, y) !== F.WATER && map.getBlock(x, y) !== B.BUSH;
const guards = (w, e) => e.guard && !(e.huntUntil > w.time);

function go(e, x, y, state, jog) {
  Object.assign(e, { state, goal: { x, y }, path: null, repathT: 0, jogging: jog, stuckT: 0, stuckCount: 0, pathFailT: 0, holdT: 0 });
}

// 你大概在哪裡：跟丟的時候的位置，差幾公尺；跑太遠了就只知道往哪個方向跑
function hunch(w, e, p) {
  const at = e.lastSeen ?? e.threat ?? p;
  const same = !w.zoneGrid || zoneOf(w, p.x, p.y) === zoneOf(w, e.x, e.y);
  if (!same) return { x: at.x, y: at.y }; // 進了別的樓：只知道在門口不見的
  const d = gap(p, at);
  const k = Math.min(1, SEEK.reach / Math.max(d, 0.01));
  const a = w.fx.range(0, Math.PI * 2);
  const r = w.fx.range(...SEEK.miss);
  return { x: at.x + (p.x - at.x) * k + Math.cos(a) * r, y: at.y + (p.y - at.y) * k + Math.sin(a) * r };
}

// 附近下一個能躲的地方（貼著牆、樹、箱子，走得到、還沒找過）
function nextSpot(w, e, s) {
  const { map } = w;
  const near = (tx, ty) => {
    const q = { x: tx + 0.5, y: ty + 0.5 };
    if (gap(q, s.at) > SEEK.range || gap(q, e) < 2 || s.been.some((b) => gap(b, q) < SEEK.apart) || !stands(map, tx, ty)) return false;
    return [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => map.isSolid(tx + dx, ty + dy) || map.getBlock(tx + dx, ty + dy) === B.BUSH);
  };
  const path = findNearest(map, Math.floor(e.x), Math.floor(e.y), near, SEEK.nodes);
  const end = path?.at(-1);
  if (end && (!w.zoneGrid || zoneOf(w, end[0], end[1]) === zoneOf(w, e.x, e.y))) return { x: end[0], y: end[1] };
  if (s.been.length || gap(e, s.at) < 3) return null;
  return stands(map, Math.floor(s.at.x), Math.floor(s.at.y)) ? { ...s.at } : null; // 離得很遠：先走過去
}

// 狙擊手：看得到那裡的另一個位置。先挑原本的狙擊點，沒有就在附近找
function nextView(w, e, s) {
  const S = ENEMIES[e.type].sniper;
  const good = (q) => gap(q, s.at) >= S.close && gap(q, s.at) <= S.scope && gap(q, e) > 3 && !s.been.some((b) => gap(b, q) < SEEK.apart) && lineClear(w.map, OPAQUE, q.x, q.y, s.at.x, s.at.y);
  const i = e.perches.findIndex((q) => gap(q, e) < SEEK.hike && good(q));
  if (i >= 0) {
    e.perchI = i;
    return e.perches[i];
  }
  const end = findNearest(w.map, Math.floor(e.x), Math.floor(e.y), (tx, ty) => stands(w.map, tx, ty) && good({ x: tx + 0.5, y: ty + 0.5 }), SEEK.nodes)?.at(-1);
  return end ? { x: end[0], y: end[1] } : null;
}

function begin(w, e, p) {
  const at = hunch(w, e, p);
  e.seek = { at, id: p.id, until: w.time + w.fx.range(...(SEEK.time[e.type] ?? SEEK.other)), been: [{ x: e.x, y: e.y }], goal: null, glass: w.fx.range(...SEEK.glass), side: 1 };
}

// 每一步，原版的 AI 做完之後。before：做之前的狀態；p：他在對付的人
export function seekOn(w, e, before, p) {
  if (e.dead || e.state === 'escort') return void (e.seek = null);
  if (ON.has(e.state)) return void (e.seek = null);
  if (!e.seek) {
    if (!ON.has(before) || !p || p.kind !== 'player' || p.dead || p.downed || p.result) return;
    begin(w, e, p);
  }
  const s = e.seek;
  const t = w.byId.get(s.id);
  if (w.time > s.until || !t || t.dead || t.result) {
    e.seek = null;
    if (e.state === 'perch') e.stateT = Math.min(e.stateT, 2);
    return;
  }
  e.awareness = Math.max(e.awareness, SEEK.heed); // 還在找：畫面上一直是黃色的弧線
  if (e.sniper) scope(w, e, s);
  else if (guards(w, e)) post(w, e, s);
  else walk(w, e, s, before);
}

function scope(w, e, s) {
  if (e.state !== 'perch') return;
  e.stateT = Math.max(e.stateT, 3); // 不要去下一個狙擊點
  const a = Math.atan2(s.at.y - e.y, s.at.x - e.x);
  e.focus = { a, until: w.time + 1 };
  if ((s.look = (s.look ?? 0) - DT) <= 0) {
    // 左右來回掃過去
    s.look = w.fx.range(...SEEK.sweep);
    s.side = -s.side;
    const wide = Math.min(0.5, Math.max(0.1, Math.atan2(SEEK.range * 0.7, gap(e, s.at))));
    e.look = a + s.side * w.fx.range(0.3, 1) * wide;
  }
  e.lookT = 1;
  if ((s.glass -= DT) > 0) return;
  s.glass = w.fx.range(...SEEK.glass);
  s.been.push({ x: e.x, y: e.y });
  const q = nextView(w, e, s);
  if (q) {
    go(e, q.x, q.y, 'patrol', true);
    say(w, e, 'search', 0.6);
  }
}

function post(w, e, s) {
  if (e.state !== 'search') return;
  e.stateT = Math.max(e.stateT, 1);
  if ((s.look = (s.look ?? 0) - DT) > 0) return;
  s.look = w.fx.range(...SEEK.stay);
  s.side = -s.side;
  e.look = Math.atan2(s.at.y - e.y, s.at.x - e.x) + s.side * w.fx.range(0, 0.6);
}

function walk(w, e, s, before) {
  if (e.state === 'investigate') {
    if (e.goal && e.goal !== s.goal) {
      // 聽到聲音，改去那邊：從那裡重新找
      s.goal = e.goal;
      s.at = { x: e.goal.x, y: e.goal.y };
    }
    return;
  }
  if (e.state !== 'search') Object.assign(e, { state: 'search', stateT: 0, goal: null, path: null, jogging: false });
  else if (before !== 'search') {
    s.been.push({ x: e.x, y: e.y });
    e.stateT = w.fx.range(...SEEK.stay);
  }
  if (e.stateT > DT * 1.5) return;
  const q = nextSpot(w, e, s);
  if (!q) {
    s.been = [{ x: e.x, y: e.y }]; // 都找過了：再繞一圈
    e.stateT = w.fx.range(...SEEK.stay);
    return;
  }
  go(e, q.x, q.y, 'investigate', false);
  s.goal = e.goal;
  say(w, e, 'search', 0.35);
}
