// 丟東西：按住準備、放開才丟、右鍵收回來；連線的時候隊友看得到；飛行、落地、敵人甩手的樣子（demo/fps/fthrow.js、fhurl.js）
import test from 'node:test';
import assert from 'node:assert/strict';
import { FpsHost } from '../demo/fps/fhost.js';
import { Mirror } from '../demo/fps/fmirror.js';
import { cleanBody, cleanCmd, cleanFlyer, packBody, packCmd, packFlyer } from '../demo/fps/fproto.js';
import { createWorld, dressPlayer, emptyCmd, step } from '../demo/fps/fsim.js';
import { animate, drawScav, newAnim } from '../demo/fps/fbody.js';
import { Parts } from '../demo/fps/fmodel.js';
import { View, alongPath } from '../demo/fps/fdraw.js';
import { Hurler, HURLS } from '../demo/fps/fhurl.js';
import { DT, HURL, NET, TUNE } from '../demo/fps/fdata.js';
import { applyMapChanges, createMirror } from '../src/net/client.js';
import { GAME_VERSION } from '../src/config.js';
import { ITEMS } from '../src/data/items.js';
import { makeItem } from '../src/sim/inventory.js';
import { THROW_COOLDOWN, THROW_RANGE } from '../src/sim/throwables.js';
import { B, F } from '../src/sim/tiles.js';
import { flyBall, toss } from '../demo/fps/fball.js';

const CODE = '123456';
const hello = (o = {}) => JSON.stringify({ t: 'hello', v: GAME_VERSION, fv: NET.ver, code: CODE, name: '甲', ...o });
// 兩邊之間的網路：單程慢 lag 步
class Friend {
  constructor(host, { lag = 0, name = '甲', ...o } = {}) {
    Object.assign(this, { host, lag, down: [], up: [], out: [], q: 0, sn: 0, log: [] });
    this.sess = host.connect((t) => this.down.push([host.ticks + lag, t]), () => (this.closed = true));
    host.message(this.sess, hello({ name, ...o }));
  }
  get p() {
    return this.host.world.byId.get(this.sess.id);
  }
  // 收信、走一步、送出去
  step(cmd = {}) {
    const { host } = this;
    while (this.down.length && this.down[0][0] <= host.ticks) {
      const msg = JSON.parse(this.down.shift()[1]);
      this.log.push(msg);
      if (msg.t === 'w') {
        const w = createMirror(msg.seed, msg.id, msg.mapId);
        w.coop = msg.coop === true;
        applyMapChanges(w, msg.map, 1 << 16);
        this.m = new Mirror(w, msg.seed, { ...TUNE }, (c) => {
          this.up.push([host.ticks + this.lag, JSON.stringify({ t: 'in', i: c, q: this.q, a: this.sn })]);
          return this.q++;
        });
      } else if (msg.t === 's') {
        this.sn = msg.sn;
        this.m.receive(msg);
      }
    }
    if (this.m) {
      this.m.step({ ...emptyCmd(), yaw: this.yaw ?? 0, pitch: this.pitch ?? 0, ...cmd });
      this.out.push(...this.m.w.out.splice(0));
    }
    while (!this.stuck && this.up.length && this.up[0][0] <= host.ticks) host.message(this.sess, this.up.shift()[1]);
  }
}
const room = (seed = 5) => new FpsHost({ seed, code: CODE });
function run(host, friends, n, cmd = () => ({})) {
  for (let i = 0; i < n; i++) {
    host.tick();
    for (const f of friends) f.step(cmd(f, i) ?? {});
  }
}
// 把敵人都請走，只留一個站著不動的
function calm(w, keep = 0) {
  const npc = w.entities.filter((e) => e.kind === 'npc');
  for (const e of npc.slice(keep)) {
    w.entities.splice(w.entities.indexOf(e), 1);
    w.byId.delete(e.id);
  }
  w.enemies = npc.slice(0, keep);
  w.count = -1;
  for (const e of w.enemies) Object.assign(e, { frozen: true, armor: null, helmet: null });
  return w.enemies;
}


const READY = Math.ceil(HURL.ready / DT) + 1;
const LEAVE = Math.ceil(HURL.leave / DT) + 1;
const count = (p, kind) => p.inv.filter((q) => q.id === `throw_${kind}`).reduce((n, q) => n + (q.n ?? 1), 0);
const base = createWorld(11); // 大家共用一張地圖，每次把人整理好
function alone(kind = 'frag', n = 3) {
  const w = base;
  w.entities = [w.player];
  w.enemies = [];
  w.throwables.length = 0;
  w.out.length = 0;
  const p = w.player;
  Object.assign(p, { windup: null, throwLock: false, aimLock: false, throwCd: 0, swing: null, using: null, reloadT: 0, slot: 0, fireCd: 0, dead: false, hp: 100, downed: null, result: null });
  p.weapons = [makeItem(w, 'rifle_ar'), makeItem(w, 'pistol_old')];
  p.inv = n ? [makeItem(w, `throw_${kind}`, n)] : [];
  go(w, 1);
  return { w, p };
}
function go(w, n, c = {}) {
  const out = [];
  for (let i = 0; i < n; i++) {
    step(w, { ...emptyCmd(), ...(typeof c === 'function' ? c(i) : c) });
    out.push(...w.out.splice(0));
  }
  return out;
}

test('丟東西：點一下就是做完準備直接丟，5 種都一樣；引信從離手才開始算', () => {
  for (const kind of HURLS) {
    const { w, p } = alone(kind);
    const had = count(p, kind);
    go(w, 1, { throw: kind });
    go(w, Math.floor(HURL.ready / DT) - 2);
    assert.equal(w.throwables.length, 0, `${kind} 準備的時候還在手上`);
    assert.equal(count(p, kind), had);
    go(w, LEAVE + 3);
    assert.equal(w.throwables.length, 1, `${kind} 離手`);
    assert.equal(count(p, kind), had - 1);
    assert.ok(w.throwables[0].t < 0.15, '引信剛開始');
    go(w, Math.ceil(HURL.end / DT));
    assert.equal(p.windup, null);
  }
});

test('丟東西：按住就一直舉著，可以走動，放開才丟，而且往放開的時候看的地方丟', () => {
  const { w, p } = alone();
  const [x, y] = [p.x, p.y];
  go(w, 300, { throw: 'frag', side: 1, yaw: 0 });
  assert.ok(Math.hypot(p.x - x, p.y - y) > 0.3, '舉著可以走');
  assert.ok(p.windup && p.windup.out < 0 && w.throwables.length === 0 && count(p, 'frag') === 3);
  go(w, LEAVE + 1, { yaw: Math.PI / 2 });
  const [g] = w.throwables;
  assert.ok(g && g.dy > 0.95, '往看的地方');
});

test('丟東西：右鍵、換武器、打開背包都會收回來，東西不會少；放開再按才會再準備', () => {
  for (const [what, c] of [['右鍵', { aiming: true }], ['收回來', { stow: true }], ['換武器', { slot: 1 }]]) {
    const { w, p } = alone();
    go(w, READY, { throw: 'frag' });
    assert.ok(p.windup, what);
    go(w, 1, { throw: 'frag', ...c });
    assert.equal(p.windup, null, what);
    go(w, 90, { throw: 'frag', aiming: c.aiming ?? false });
    assert.equal(p.windup, null, `${what}：按著不放不會又拿出來`);
    if (c.aiming) assert.ok(!p.aiming, '這一下右鍵是收回來，不是瞄準');
    go(w, 90);
    assert.equal(w.throwables.length, 0, what);
    assert.equal(count(p, 'frag'), 3, what);
    go(w, 2, { throw: 'frag' });
    assert.ok(p.windup, `${what}：再按一次可以再準備`);
    go(w, 80);
  }
});

test('丟東西：本來就按著右鍵瞄準，按投擲鍵不會馬上收回來', () => {
  const { w, p } = alone();
  go(w, 20, { aiming: true });
  go(w, READY, { throw: 'frag', aiming: true });
  assert.ok(p.windup);
  go(w, LEAVE + 1, { aiming: true });
  assert.equal(w.throwables.length, 1);
});

test('丟東西：舉著的時候不能開槍；離手之後很快就能開；冷卻照原版', () => {
  const { w, p } = alone();
  p.weapons[0].mag = 30;
  p.inv.push(makeItem(w, p.weapons[0].ammoId, 60));
  const out = go(w, READY + 20, (i) => ({ throw: 'frag', fire: true, firePressed: i % 10 === 0 }));
  assert.ok(!out.some((e) => e.type === 'shot'), '舉著不能開槍');
  go(w, LEAVE);
  assert.equal(w.throwables.length, 1);
  go(w, 4, { throw: 'frag' });
  go(w, Math.ceil(HURL.end / DT));
  const after = go(w, 30, (i) => ({ fire: true, firePressed: i === 0 }));
  assert.ok(after.some((e) => e.type === 'shot'), '丟完可以開槍');
  assert.ok(THROW_COOLDOWN > 0 && count(p, 'frag') === 2);
});

test('丟東西：身上沒有會說一次，不會一直說；倒地、死掉就收起來', () => {
  const { w, p } = alone('frag', 0);
  const out = go(w, 60, { throw: 'frag' });
  assert.equal(p.windup, null);
  assert.ok(out.filter((e) => e.type === 'deny' || e.type === 'noThrow' || /no/i.test(e.type)).length <= 1, '最多說一次');
  const b = alone();
  go(b.w, READY, { throw: 'frag' });
  b.p.downed = { t: 20, revive: 0 };
  go(b.w, 1, { throw: 'frag' });
  assert.equal(b.p.windup, null);
  b.p.downed = null;
  assert.equal(count(b.p, 'frag'), 3);
});

test('丟東西的連線：延遲再高，自己的手馬上動、只丟一顆、隊友看得到在準備和甩出去', () => {
  const host = room();
  const a = new Friend(host, { lag: 12 });
  const b = new Friend(host, { lag: 12, name: '乙' });
  calm(host.world);
  run(host, [a, b], 60);
  a.p.inv.push(makeItem(host.world, 'throw_frag', 3));
  run(host, [a, b], 60);
  const had = count(a.p, 'frag');
  a.step({ throw: 'frag' });
  assert.ok(a.m.w.player.windup, '按了那一步就拿出來');
  const seen = { ready: 0, out: 0, self: 0 };
  let back = 0;
  run(host, [a, b], 200, (f, i) => {
    const pal = b.m.w.pals.find((e) => e.id === a.sess.id);
    if (f === b && pal?.windup) seen[pal.windup.out < 0 ? 'ready' : 'out']++;
    if (f === a) {
      if (a.m.w.player.windup) {
        seen.self++;
        if (seen.gone) back++;
      } else if (seen.self > 10) seen.gone = true;
    }
    return f === a && i < 70 ? { throw: 'frag' } : {};
  });
  assert.ok(seen.ready > 30 && seen.out > 5, `隊友看到 ${JSON.stringify(seen)}`);
  assert.equal(back, 0, '丟完不會又舉起來');
  assert.equal(count(a.p, 'frag'), had - 1, '只丟一顆');
  assert.equal(count(a.m.w.player, 'frag'), had - 1);
});

test('丟東西的連線：舉著的時候網路卡住一秒，手榴彈不會自己飛出去；放開才丟', () => {
  const host = room();
  const a = new Friend(host, { lag: 6 });
  calm(host.world);
  run(host, [a], 40);
  a.p.inv.push(makeItem(host.world, 'throw_frag', 3));
  run(host, [a], 40);
  const had = count(a.p, 'frag');
  const hold = () => ({ throw: 'frag' });
  run(host, [a], 50, hold);
  a.stuck = true;
  run(host, [a], 70, hold);
  assert.ok(a.p.windup && a.p.windup.out < 0, '房主那邊還舉著');
  a.stuck = false;
  run(host, [a], 30, hold);
  assert.equal(count(a.p, 'frag'), had, '一顆都沒少');
  run(host, [a], 60);
  assert.equal(count(a.p, 'frag'), had - 1);
  assert.equal(count(a.m.w.player, 'frag'), had - 1);
});

test('丟東西的連線：操作和姿勢照表檢查，亂送的不會壞', () => {
  const c = { ...emptyCmd(), throw: 'smoke', stow: true };
  const d = cleanCmd(JSON.parse(JSON.stringify(packCmd(c))));
  assert.ok(d.throw === 'smoke' && d.stow === true);
  assert.equal(cleanCmd(packCmd({ ...emptyCmd() })).stow, false);
  const { w, p } = alone('molotov');
  go(w, READY, { throw: 'molotov' });
  const row = JSON.parse(JSON.stringify(packBody(p)));
  const got = cleanBody(row);
  assert.equal(got.windup.kind, 'molotov');
  assert.ok(Math.abs(got.windup.t - p.windup.t) < 0.02 && got.windup.out === -1);
  const i = row.findIndex((q) => Array.isArray(q) && q.length === 3 && q[2] === -1);
  assert.ok(i > 0);
  for (const bad of [[99, 1, 1], ['x'], 5, 'x', [0, 1e99, 'a'], [-1, 0, 0]]) {
    const r = cleanBody(Object.assign([...row], { [i]: bad }));
    assert.ok(r === null || r.windup === null || (HURLS.includes(r.windup.kind) && Number.isFinite(r.windup.t + r.windup.out)), JSON.stringify(bad));
  }
  go(w, 90);
});

test('丟東西的樣子：隊友手上看得到那一顆，離手就沒有了；甩的時候手舉在頭旁邊', () => {
  for (const kind of HURLS) {
    const e = { id: 7, kind: 'player', name: '乙', weapons: [{ id: 'rifle_ar', uid: 1, mag: 5 }, null], melee: null, slot: 0, inv: [], radius: 0.3, hp: 100, maxHp: 100, color: 1, x: 5, y: 5, px: 5, py: 5, angle: 0, pangle: 0, dead: false, armor: null, helmet: null, reloadT: 0, hot: true };
    dressPlayer(e);
    const A = newAnim(e);
    const shot = (windup, n) => {
      e.windup = windup;
      for (let i = 0; i < n; i++) animate(A, e, DT);
      const out = new Parts();
      const bones = drawScav(out, e, 1, A) ?? {};
      return { names: out.list.map((q) => q[0]), hands: out.list.filter((q) => q[0] === 'hand.palm').map((q) => q[1].o[1]), bones };
    };
    shot(null, 30);
    const up = shot({ kind, t: HURL.ready, out: -1 }, 60);
    assert.ok(up.names.includes(`throw.${kind}`), `${kind} 看得到`);
    assert.ok(Math.max(...up.hands) > 1.28, `${kind} 手舉到 ${Math.max(...up.hands).toFixed(2)} 公尺`);
    const gone = shot({ kind, t: HURL.ready, out: HURL.leave + 0.05 }, 1);
    assert.ok(!gone.names.includes(`throw.${kind}`), `${kind} 離手就沒有了`);
  }
});

test('敵人丟東西的樣子：落地彈兩下就停，不會飄在空中', () => {
  const view = Object.assign(Object.create(View.prototype), { time: 10 });
  const g = { id: 5, kind: 'frag', landed: true, t: 1, left: 0, x: 0, y: 0, ox: -5, oy: 0 };
  const rest = (view.flight(g), (view.time = 20), view.flight(g)[0]);
  view.landed.set(5, 20);
  let top = 0;
  const highs = [];
  for (let t = 0; t < 1; t += DT) {
    view.time = 20 + t;
    highs.push(view.flight(g)[0] - rest);
    top = Math.max(top, highs.at(-1));
  }
  assert.ok(top > 0.1 && top < 0.35, `彈 ${top.toFixed(2)} 公尺`);
  assert.ok(highs.every((h) => h > -1e-6) && highs.slice(-10).every((h) => Math.abs(h) < 1e-6));
  assert.ok(ITEMS.throw_frag);
});

test('準備丟東西的聲音：拔插銷、點打火機各響一次，娃娃沒有；收回來再準備會再響', () => {
  for (const [kind, cue] of [['frag', 'pin'], ['smoke', 'pin'], ['flash', 'pin'], ['molotov', 'light'], ['decoy', null]]) {
    const h = new Hurler();
    const run = () => {
      const heard = [];
      for (let i = 0; i < 60; i++) heard.push(h.step({ kind, t: i / 60, out: -1 }, 1 / 60).cue);
      for (let i = 0; i < 40; i++) heard.push(h.step(null, 1 / 60).cue);
      return heard.filter(Boolean);
    };
    const want = cue ? [cue] : [];
    assert.deepEqual(run(), want, kind);
    assert.deepEqual(run(), want, `${kind} 第二次`);
  }
});

// 空曠的地方：丟、射出去不會碰到東西
function field() {
  const a = alone('frag');
  const { w, p } = a;
  for (let y = 96; y < 126; y++) for (let x = 50; x < 110; x++) {
    w.map.setBlock(x, y, B.NONE);
    w.map.setFloor(x, y, F.GRASS);
    if (w.roof) w.roof[y * w.map.w + x] = 0;
  }
  Object.assign(p, { x: 60.5, y: 110.5, px: 60.5, py: 110.5, lift: 0, plift: 0 });
  w.entities = [p];
  return a;
}

// 往右邊丟一顆，記下每一步在哪裡。make：先在地圖上放東西
function hurl(kind, deg, make, yaw = 0) {
  const { w, p } = field();
  make?.(w);
  p.inv = [makeItem(w, `throw_${kind}`, 1)];
  const c = { yaw, pitch: (deg * Math.PI) / 180 };
  const path = [];
  const evs = [];
  for (let i = 0; i < 420; i++) {
    evs.push(...go(w, 1, { ...c, throw: i < 2 ? kind : null }).map((e) => ({ ...e, t: w.throwables[0]?.t })));
    const g = w.throwables[0];
    if (g) path.push({ x: g.x - 60.5, y: g.y - 110.5, z: g.z, t: g.t, landed: g.landed });
    else if (path.length) break;
  }
  return { path, evs, end: path.at(-1), far: Math.max(...path.map((q) => q.x)), w };
}
const row = (x, b) => (w) => {
  for (let y = 97; y < 125; y++) w.map.setBlock(x, y, b);
};
// 一間有屋頂的屋子
const house = (x0, x1) => (w) => {
  for (let y = 104; y < 118; y++) for (let x = x0; x < x1; x++) {
    w.roof[y * w.map.w + x] = 1;
    if (x === x0 || x === x1 - 1 || y === 104 || y === 117) w.map.setBlock(x, y, B.WALL);
  }
};

test('投擲物：用一樣的力氣丟，抬高才丟得遠；落地會彈會滾，不是看哪裡就落在哪裡', () => {
  const at = (deg) => hurl('frag', deg);
  const [down, flat, up, high] = [-30, 0, 35, 70].map(at);
  assert.ok(down.end.x < flat.end.x && flat.end.x < up.far && high.end.x < up.far, '太低、太高都比較近');
  assert.ok(up.far > 25, `最遠 ${up.far.toFixed(1)} 公尺`);
  const first = flat.path.findIndex((q, i) => i > 3 && flat.path[i + 1]?.z > q.z && flat.path[i - 1].z > q.z);
  assert.ok(first > 0 && flat.end.x > flat.path[first].x + 3, '第一次落地之後還會往前彈、往前滾');
  assert.ok(down.end.x > 1.5 / Math.tan(Math.PI / 6) + 3, '往下看的那一塊地不是停的地方');
  for (const q of [down, flat, up, high]) assert.ok(q.path.every((g) => g.z > -0.01), '不會掉到地底下');
  const bonks = flat.evs.filter((e) => e.type === 'bonk');
  assert.ok(bonks.length >= 2 && bonks.every((e, i) => !i || e.v < bonks[i - 1].v), '每彈一次越來越輕');
  assert.deepEqual(at(0).end, flat.end, '同樣的丟法，每次都一樣');
});

test('投擲物：牆、窗戶、關著的門、柵欄、箱子會彈開，開著的門、灌木丟得過去', () => {
  for (const [name, b] of Object.entries({ 牆: B.WALL, 窗: B.WINDOW, 門: B.DOOR })) {
    const q = hurl('frag', 0, row(66, b));
    assert.ok(q.far < 5.5 && q.end.x < 4, `${name}：彈回來停在 ${q.end.x.toFixed(1)}`);
  }
  assert.ok(hurl('frag', 0, (w) => (row(66, B.WALL)(w), w.map.setBlock(66, 110, B.DOOR_OPEN))).end.x > 12, '開著的門');
  assert.ok(hurl('frag', 0, row(66, B.BUSH)).end.x > 12, '灌木');
  assert.ok(hurl('frag', -20, row(64, B.FENCE)).far < 4.2, '往下丟會撞到柵欄');
  assert.ok(hurl('frag', 0, row(64, B.FENCE)).end.x > 12, '平的丟得過柵欄');
  assert.ok(hurl('frag', -15, row(64, B.CRATE)).far < 4.2, '箱子');
  // 斜著撞牆：往旁邊彈，可以反彈到轉角後面
  const q = hurl('frag', 0, row(66, B.WALL), Math.PI / 4);
  assert.ok(q.end.y > 8 && q.end.x < 4, `彈到 ${q.end.x.toFixed(1)}, ${q.end.y.toFixed(1)}`);
  // 貼著牆丟不會穿過去
  assert.ok(hurl('frag', 0, row(61, B.WALL)).far < 0.5);
});

test('投擲物：手榴彈照原版的時間爆，閃光彈飛太久會在空中亮，煙霧彈落地才冒煙，汽油彈碰到就燒', () => {
  const when = (q, type) => q.evs.some((e) => e.type === type);
  for (const deg of [-30, 0, 40]) {
    const q = hurl('frag', deg);
    assert.ok(when(q, 'explode') && Math.abs(q.end.t - 3) < 0.06, `${deg} 度：${q.end.t}`);
  }
  assert.ok(Math.abs(hurl('flash', 40).end.t - 1.6) < 0.06);
  const smoke = hurl('smoke', 60);
  assert.ok(when(smoke, 'smoke') && smoke.end.z < 0.2, '煙霧彈在地上才冒煙');
  const fire = hurl('molotov', 0, row(69, B.WALL));
  assert.ok(when(fire, 'ignite') && fire.end.x > 8 && fire.end.t < 0.6, '汽油彈碰到牆就破');
  assert.ok(!hurl('molotov', 0).evs.some((e) => e.type === 'bonk'));
  const doll = hurl('decoy', 0);
  assert.ok(doll.evs.filter((e) => e.type === 'land').length === 1 && doll.path.some((g) => g.landed), '娃娃坐好才開始唱歌');
});

test('投擲物：丟到屋頂上會滾下來；手榴彈在屋頂上爆，屋子裡的人沒事', () => {
  const q = hurl('smoke', 35, house(74, 84));
  assert.ok(q.path.some((g) => g.z > 2.9 && g.x > 14 && g.x < 23), '有上屋頂');
  assert.ok(q.end.x > 23 && q.end.z < 0.2, '滾下來才冒煙');
  const b = hurl('frag', 35, (w) => {
    house(74, 94)(w);
    w.entities.push({ id: 9999, kind: 'npc', type: 'scav', x: 86.5, y: 110.5, px: 86.5, py: 110.5, hp: 100, maxHp: 100, frozen: true, radius: 0.3, angle: 0, weapons: [], inv: [] });
  });
  assert.ok(b.end.z > 2.9 && b.evs.some((e) => e.type === 'explode'));
  assert.equal(b.w.entities.at(-1).hp, 100);
});

test('投擲物的畫面：後面那道光照著真的飛過的路，彈開的時候會轉彎；停下來就躺平', () => {
  const view = Object.assign(Object.create(View.prototype), { time: 0 });
  const { w, p } = field();
  row(66, B.WALL)(w);
  p.inv = [makeItem(w, 'throw_frag', 1)];
  let bent = false;
  let q = null;
  for (let i = 0; i < 200; i++) {
    go(w, 1, { yaw: 0, pitch: 0, throw: i < 2 ? 'frag' : null });
    view.time += DT;
    const g = w.throwables[0];
    if (!g) continue;
    q = view.way(g, { alpha: 1 });
    const back = alongPath(q.past, Math.min(HURL.trail, q.past[0].d - q.past.at(-1).d));
    assert.ok(back.every(Number.isFinite) && back[0] < 66.01, '不會畫到牆後面');
    if (g.x < 65 && g.v.x < 0 && q.past.some((a) => a.at[0] > g.x + 0.3)) bent = true;
  }
  assert.ok(bent, '彈回來之後，光還在牆那一邊');
  assert.ok(q.lay > 0.95 && Math.abs(view.flight(w.throwables[0] ?? { ball: true, z: 0.05, landed: true })[0] - 0.04) < 0.05);
});

test('投擲物的連線：自己先算的和房主的一樣，撞牆反彈也一樣；高度送得到', () => {
  for (const wall of [0, 64, 70]) {
    const { w, p } = field();
    if (wall) row(wall, B.WALL)(w);
    const mine = toss(w, { kind: 'frag', t: 0, ox: p.x, oy: p.y }, { x: p.x, y: p.y, z: 1.6 }, 0.2, 0.1);
    const host = toss(w, { id: 900, item: 'throw_frag', kind: 'frag', owner: p.id, t: 0, fuse: 9, ox: p.x, oy: p.y }, { x: p.x, y: p.y, z: 1.6 }, 0.2, 0.1);
    w.throwables = [host];
    for (let i = 0; i < 150; i++) {
      go(w, 1);
      if (!mine.landed) flyBall(w, mine);
    }
    assert.ok(Math.hypot(mine.x - host.x, mine.y - host.y) < 1e-6 && host.landed);
  }
  const { w } = field();
  const g = { id: 3, kind: 'frag', ball: true, x: 60, y: 110, z: 2.34, dx: 1, dy: 0, ox: 58, oy: 110, t: 0.4, owner: 1, landed: false };
  const b = cleanFlyer(JSON.parse(JSON.stringify(packFlyer(g))), w);
  assert.ok(b.ball && Math.abs(b.z - 2.34) < 0.02 && b.pz === b.z && b.hz === null);
  for (const z of ['x', null, 1e9, undefined]) {
    const v = packFlyer(g);
    v[11] = z;
    const c = cleanFlyer(v, w);
    assert.ok(c.z >= -20 && c.z <= 40);
  }
});

test('榴彈：從槍口飛到準星指的地方，看得到榴彈和後面的煙；煙留在空中、爆了就不再冒', () => {
  const { w, p } = field();
  for (let y = 105; y < 117; y++) w.map.setBlock(80, y, B.WALL);
  p.weapons = [makeItem(w, 'launcher_40'), null];
  const pitch = 0.02;
  go(w, 40, { yaw: 0, pitch });
  p.weapons[0].mag = 1;
  const view = Object.assign(Object.create(View.prototype), { w, time: 0, bits: [], zone: 0, parts: { 'throw.grenade': {} }, lightAt: () => 1, quads: [] });
  view.quad = (...a) => view.quads.push(a);
  const eye = [p.x, p.eye, p.y];
  const Bs = { r: [0, 0, 1], u: [0, 1, 0], f: [1, 0, 0] };
  const v = { dt: DT, alpha: 1, far: 130 };
  let seen = 0;
  const highs = [];
  for (let i = 0; i < 80; i++) {
    go(w, 1, { yaw: 0, pitch, fire: i === 0, firePressed: i === 0 });
    const g = w.throwables.find((q) => q.shell);
    const lit = view.shells(v, eye, Bs);
    if (!g) continue;
    if (Math.hypot(g.x - g.ox, g.y - g.oy) > 2) assert.ok(lit.length > 3, '亮尾巴和亮點');
    assert.ok(g.hz, '記了高度');
    const back = cleanFlyer(JSON.parse(JSON.stringify(packFlyer(g))), w);
    assert.ok(back.shell && back.hz.every((h, j) => Math.abs(h - g.hz[j]) < 0.02), '連線的人也知道多高');
    const list = view.lying(v, eye).flatMap((o) => o.list).filter((q) => q[0] === 'throw.grenade');
    if (!list.length) continue;
    seen++;
    highs.push(list[0][1].o[1]);
    assert.ok(Math.hypot(...list[0][1].r) > 1.5, '畫大一點');
  }
  assert.ok(seen > 20, `看得到 ${seen} 步`);
  assert.ok(Math.abs(highs[0] - p.eye) < 0.4 && Math.abs(highs.at(-1) - (p.eye + 19.5 * Math.tan(pitch))) < 0.3, `高度 ${highs[0].toFixed(2)} → ${highs.at(-1).toFixed(2)}`);
  const smoke = view.bits.length;
  assert.ok(smoke > 60 && smoke < 120, `煙 ${smoke} 團`);
  assert.ok(Math.min(...view.bits.map((b) => b.x)) - p.x > 0.7, '不會在眼前冒煙');
  assert.ok(Math.max(...view.bits.map((b) => b.x)) - p.x > 17, '一路到牆邊');
  view.shells(v, eye, Bs);
  assert.ok(view.bits.length === smoke && view.puffed.size === 0);
  const thin = (a, b) => view.bits.filter((q) => q.x - p.x > a && q.x - p.x < b).reduce((m, q) => Math.max(m, q.a * q.s), 0);
  assert.ok(thin(0, 2) < thin(12, 20) * 0.25, '眼前的煙又小又淡，不會擋住');
  for (const bad of [['a', 1, 1], [1e99, 1, 1], [1]]) {
    const q = cleanFlyer([5, 5, 60, 110, 60, 110, 0, 5, 0, 1, 1, ...bad], w);
    assert.ok(q.hz === null || q.hz.every((h) => h >= 0 && h <= 40));
  }
});
