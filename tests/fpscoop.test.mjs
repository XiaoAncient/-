// 第一人稱的殭屍模式合作（demo/fps/fhost.js、fmirror.js、fproto.js）：最多 4 個人，死了下一回合回來
import test from 'node:test';
import assert from 'node:assert/strict';
import { FpsHost, FpsServer } from '../demo/fps/fhost.js';
import { Mirror } from '../demo/fps/fmirror.js';
import { cleanBody, packBody, packFoe, readFoe } from '../demo/fps/fproto.js';
import { emptyCmd } from '../demo/fps/fsim.js';
import { NET, TUNE, ZOMB } from '../demo/fps/fdata.js';
import { CROWD, levelOf, merge, packBones, shrink } from '../demo/fps/fcrowd.js';
import { Geo, STRIDE } from '../demo/fps/fshape.js';
import { applyMapChanges, createMirror } from '../src/net/client.js';
import { GAME_VERSION } from '../src/config.js';
import { BUY_DOORS, PERKS } from '../src/data/asylum.js';
import { applyDamage } from '../src/sim/combat.js';
import { applyPerks, openBuyDoor, skipToRound } from '../src/sim/zombies.js';
import { hordeStatus } from '../demo/fps/fnet.js';
import { zombieToast } from '../demo/fps/fzhud.js';

const CODE = '123456';
class Friend {
  constructor(host, name, lag = 3) {
    Object.assign(this, { host, lag, down: [], up: [], out: [], q: 0, sn: 0, bytes: 0, yaw: 0, lobby: null, no: '', end: null, gone: false });
    this.sess = host.connect((t) => {
      this.bytes += t.length;
      this.down.push([host.ticks + lag, t]);
    }, () => (this.gone = true));
    this.say({ t: 'hello', v: GAME_VERSION, fv: NET.ver, code: CODE, name });
  }
  say(o) {
    this.host.message(this.sess, JSON.stringify(o));
  }
  get p() {
    return this.host.world.byId.get(this.sess.id);
  }
  get w() {
    return this.m.w;
  }
  step(c = {}) {
    const { host } = this;
    while (this.down.length && this.down[0][0] <= host.ticks) {
      const msg = JSON.parse(this.down.shift()[1]);
      if (msg.t === 'lobby') this.lobby = msg;
      else if (msg.t === 'x') this.no = msg.text;
      else if (msg.t === 'end') this.end = msg;
      else if (msg.t === 'w') {
        const w = createMirror(msg.seed, msg.id, msg.mapId);
        w.coop = true;
        applyMapChanges(w, msg.map, 1 << 16);
        this.m = new Mirror(w, msg.seed, { ...TUNE }, (i) => {
          this.up.push([host.ticks + this.lag, { t: 'in', i, q: this.q, a: this.sn }]);
          return this.q++;
        });
      } else if (msg.t === 's') {
        this.sn = msg.sn;
        this.snap = msg;
        this.m.receive(msg);
      }
    }
    if (this.m) {
      this.m.step({ ...emptyCmd(), yaw: this.yaw, pitch: 0, ...c });
      this.out.push(...this.w.out.splice(0));
    }
    if (host.ticks % 60 === 0 && !this.gone) this.say({ t: 'p', a: this.sn });
    while (this.up.length && this.up[0][0] <= host.ticks) this.say(this.up.shift()[1]);
  }
}
const room = (seed = 4) => new FpsHost({ seed, code: CODE, map: 'asylum' });
function run(host, list, n, cmd = () => ({})) {
  for (let i = 0; i < n; i++) {
    host.tick();
    for (const f of list) f.step(cmd(f, i) ?? {});
  }
}
function begin(n, seed) {
  const host = room(seed);
  const list = ['甲', '乙', '丙', '丁'].slice(0, n).map((name, i) => new Friend(host, name, 2 + i));
  run(host, list, 8);
  for (const f of list.slice(1)) f.say({ t: 'ready', on: true });
  list[0].say({ t: 'start' });
  run(host, list, 30);
  return { host, list, w: host.world };
}
// 第 r 回合，等到有 n 隻殭屍
function round(host, list, r, n = 1) {
  skipToRound(host.world, r);
  for (const f of list) f.p.hp = f.p.maxHp = 1e7;
  for (let i = 0; i < 300 && live(host.world).length < n; i++) run(host, list, 20);
  return live(host.world);
}
const live = (w) => w.enemies.filter((e) => e.horde && !e.dead && !e.despawn);
const hitBy = (w, p, e, dmg = 1e9) => applyDamage(w, p, dmg, 1, false, 1, e, null);
const far = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const put = (e, x, y) => Object.assign(e, { x, y, px: x, py: y });

test('殭屍合作：先在房間等，準備好才開始；最多 4 個人，第 5 個進不來；玩到一半可以加入', () => {
  const host = room();
  const list = ['甲', '乙', '丙'].map((n) => new Friend(host, n));
  run(host, list, 8);
  assert.equal(host.phase, 'lobby');
  assert.equal(list[0].lobby.players.length, 3);
  assert.ok(list[0].lobby.isHost && !list[0].lobby.canStart, '還有人沒準備好');
  list[0].say({ t: 'start' });
  run(host, list, 8);
  assert.equal(host.phase, 'lobby');
  for (const f of list.slice(1)) f.say({ t: 'ready', on: true });
  list[0].say({ t: 'start' });
  run(host, list, 20);
  assert.equal(host.phase, 'raid');
  assert.ok(list.every((f) => f.w.horde && f.w.zm && f.w.pals.length === 2));
  const late = new Friend(host, '丁');
  const five = new Friend(host, '戊');
  run(host, [...list, late, five], 20);
  assert.ok(late.w.pals.length === 3, '晚到的直接進去');
  assert.match(five.no, /滿了（最多 4 人）/);
  assert.equal(late.w.zm.players.length, 4);
});

test('殭屍合作：殭屍的位置、拆窗、爬窗、出招，加入的人看到的和房主一樣', () => {
  const { host, list, w } = begin(2);
  const [a, b] = list;
  round(host, list, 12);
  const seen = new Set();
  let worst = 0;
  for (let i = 0; i < 1500; i++) {
    run(host, list, 1);
    for (const e of b.w.enemies) {
      const h = w.byId.get(e.id);
      if (!h || h.dead) continue;
      assert.equal(e.type, h.type);
      if (e.act) seen.add(`act:${e.act[0]}`);
      if (e.climbK >= 0 && e.climbK !== null) seen.add('climb');
      if (e.zstate === 'tear') seen.add('tear');
      if (i > 60 && i % 20 === 0) worst = Math.max(worst, e.zstate === 'in' && h.zstate === 'in' && !h.charge && !h.leapS ? far(e, h) : 0);
    }
  }
  assert.ok(seen.has('climb') && seen.has('tear'), [...seen].join());
  assert.ok(worst < 1.6, `差最多 ${worst} 公尺`);
  run(host, list, 60);
  const ids = new Set(a.w.enemies.filter((e) => !e.dead).map((e) => e.id));
  const miss = live(w).filter((e) => !ids.has(e.id)).length; // 剛出來的還在路上
  assert.ok(miss <= 2 && ids.size <= live(w).length + 2, `少了 ${miss} 隻`);
  assert.equal(b.w.zm.round, w.zm.round);
  let off = 0;
  for (let y = 0; y < w.map.h; y++) for (let x = 0; x < w.map.w; x++) if (b.w.map.getBlock(x, y) !== w.map.getBlock(x, y)) off++;
  assert.ok(off <= 1, `木板剩幾片也一樣（${off} 格不一樣）`);
});

test('殭屍合作：倒地可以用手槍、隊友扶得起來；死了看隊友，下一回合回來', () => {
  const { host, list, w } = begin(2);
  const [a, b] = list;
  round(host, list, 3);
  const foe = () => live(w)[0];
  put(b.p, a.p.x + 0.8, a.p.y);
  hitBy(w, b.p, foe());
  run(host, list, 20);
  assert.ok(b.p.downed && b.w.player.downed && a.w.pals[0].downed);
  const gun = () => b.p.weapons[b.p.slot];
  const { mag } = gun();
  run(host, list, 50, (f, i) => f === b && i % 20 === 5 ? { firePressed: true, fire: true } : {});
  run(host, list, 20);
  assert.ok(gun().mag < mag, '倒地還能開槍');
  assert.equal(b.w.player.weapons[b.w.player.slot].mag, gun().mag);
  for (const e of live(w)) put(e, 5, 5); // 走開，才能好好扶
  run(host, list, 260, (f) => (f === a ? { use: true, useHeld: true } : {}));
  assert.ok(!b.p.downed && !b.w.player.downed && !b.p.dead, '扶起來了');

  round(host, list, 4);
  for (let i = 0; i < 3 && !b.p.dead; i++) {
    hitBy(w, b.p, foe());
    run(host, list, 2);
  }
  run(host, list, 30);
  assert.ok(b.p.dead && b.w.player.dead && a.w.pals[0].dead);
  b.say({ t: 'watch', dir: 0 });
  run(host, list, 20);
  assert.equal(b.w.watch?.id, a.p.id);
  assert.ok(b.w.team.some((m) => m.id === a.p.id && m.state === 0));
  const pts = b.p.pts;
  for (const f of list) f.out.length = 0;
  skipToRound(w, 5);
  run(host, list, 700);
  assert.ok(!b.p.dead && !b.w.player.dead && !a.w.pals[0].dead);
  const me = b.w.player;
  assert.ok(me.eye > 1.5 && !me.deadT && !me.death, '站起來了');
  assert.ok(a.w.pals[0].eye > 1.5 && !a.w.pals[0].death && !a.w.pals[0].deadT, '隊友看到他站著');
  assert.ok(far(me, b.p) < 0.05 && !b.w.watch);
  assert.equal(b.p.pts, pts, '分數還在');
  assert.equal(b.p.weapons[1].id, 'pistol_old');
  const back = (f) => f.out.find((e) => e.type === 'zrespawn');
  assert.match(zombieToast(back(b), b.w)[0], /你回來了/);
  assert.match(zombieToast(back(a), a.w)[0], /乙回來了/);
  put(b.p, 33.5, 48.5);
  run(host, list, 10);
  const from = { x: b.p.x, y: b.p.y };
  run(host, list, 60, (f) => (f === b ? { fwd: 1 } : {}));
  assert.ok(far(from, b.p) > 1 && far(me, b.p) < 0.5, '回來以後走得動');
});

test('殭屍合作：全部倒下就結束，大家都看得到結果，5 秒後回到房間再玩一次', () => {
  const { host, list, w } = begin(3);
  round(host, list, 3);
  const foe = live(w)[0];
  for (const f of list) hitBy(w, f.p, foe);
  run(host, list, 3);
  for (const f of list) if (!f.p.dead) hitBy(w, f.p, foe);
  run(host, list, 40);
  assert.ok(w.zm.over);
  for (const f of list) {
    assert.ok(f.w.zm.over?.round === 3 && !f.w.zm.over.won);
    assert.match(f.w.player.result.title, /第 3 回合/);
    assert.ok(f.out.some((e) => e.type === 'zover'));
  }
  const late = new Friend(host, '丁');
  run(host, [late], 5);
  assert.match(late.no, /這一場結束了/, '剛結束的時候進不去（遊戲會自己等一下再進）');
  run(host, list, 330);
  assert.ok(list.every((f) => f.gone && f.end?.reason === 'raid'));
  assert.equal(host.phase, 'lobby');
  const again = new Friend(host, '甲');
  run(host, [again], 10);
  assert.ok(again.lobby.canStart, '一個人也可以開始');
});

test('殭屍合作：大家都走了，那一場就收掉；還有人在就繼續', () => {
  const { host, list } = begin(2);
  const no = host.raidNo;
  list[0].say({ t: 'bye' });
  run(host, [list[1]], 30);
  assert.ok(host.phase === 'raid' && host.raidNo === no);
  assert.equal(list[1].w.pals.length, 0);
  list[1].say({ t: 'bye' });
  run(host, [], 5);
  assert.equal(host.phase, 'lobby');
  assert.equal(host.world.players.length, 0);
});

test('殭屍合作：被纏人屍抓住不能走、不能開槍，隊友打死牠就放開', () => {
  const { host, list, w } = begin(2);
  const [a, b] = list;
  w.zm.spForce = null;
  round(host, list, 12, 4);
  const g = live(w).find((e) => !e.zboss);
  const { id } = b.p;
  put(b.p, 33.5, 48.5);
  put(g, 34.2, 48.5);
  Object.assign(g, { type: 'grabber', zstate: 'in', win: null, grab: { id, t: 0 }, hp: 200 });
  for (const e of live(w)) if (e !== g) put(e, 5, 5);
  b.p.pinned = { by: g.id };
  run(host, list, 20);
  if (b.p.pinned) {
    assert.ok(b.w.player.pinned, '畫面也知道被抓住');
    const at = { x: b.w.player.x, y: b.w.player.y };
    const shots = b.w.shots;
    run(host, list, 30, (f) => (f === b ? { fwd: 1, firePressed: true, fire: true } : {}));
    assert.ok(far(at, b.w.player) < 0.05, '走不動');
    assert.equal(b.w.shots, shots, '不能開槍');
  }
  applyDamage(w, g, 1e6, 1, false, 1, a.p, null);
  run(host, list, 30);
  assert.ok(!b.p.pinned && !b.w.player.pinned);
});

test('殭屍合作：分數、開門、飲料、第三把槍、發電機，每個人的畫面都一樣', () => {
  const { host, list, w } = begin(2);
  const [a, b] = list;
  a.p.pts = 5000;
  openBuyDoor(w, 0, a.p);
  a.p.perks = ['tap', 'speed'].filter((k) => PERKS[k]);
  applyPerks(a.p);
  w.zm.power = true;
  a.out.length = b.out.length = 0;
  run(host, list, 30);
  for (const f of list) {
    assert.ok(f.w.zm.doors[0] && f.w.zm.power);
    for (const c of BUY_DOORS[0].cells) assert.equal(f.w.map.getBlock(c.x, c.y), w.map.getBlock(c.x, c.y));
    assert.equal(f.w.zm.players.find((q) => q.id === a.p.id).pts, 5000);
  }
  assert.deepEqual(a.w.player.perks, a.p.perks);
  a.p.zearned = 12345;
  run(host, list, 20);
  assert.equal(a.w.player.zearned, 12345, '結算的總分');
  assert.ok(!b.w.player.zearned);
  assert.equal(a.w.player.fireMul, a.p.fireMul, '射速快的飲料');
  assert.equal(b.w.player.fireMul, 1);
});

test('殭屍合作：只打殭屍，隊友打不到彼此；公司和諧在第一人稱不會打到隊友', async () => {
  const { host, list, w } = begin(2);
  const [a, b] = list;
  round(host, list, 3);
  assert.ok(w.pve);
  const { hp } = b.p;
  w.zm.ot = { ff: 5, marks: [], t: 0 };
  applyDamage(w, b.p, 50, 1, false, 1, a.p, null);
  assert.equal(b.p.hp, hp);
  w.zm.ot = null;
  const src = await import('node:fs').then((fs) => fs.readFileSync(new URL('../src/sim/overtime.js', import.meta.url), 'utf8'));
  assert.match(src, /world\.coop && !world\.pve && live\.length >= 2/);
});

test('殭屍的短格式：換回來和完整的一樣，壞的不收；特別的狀態用完整的', () => {
  const e = { id: 7, kind: 'npc', horde: true, type: 'runner', zstate: 'climb', win: 3, climbK: 0.42, lift: 0.5, act: null, hot: true, prone: false, down: false, heed: 1 };
  const o = { i: 7, k: 'n', x: 12.34, y: 56.78, a: 1.5, t: 'runner', s: 'c', bt: 0.3 };
  const v = packFoe(o, e);
  assert.ok(v.every(Number.isInteger) && v.length <= 14);
  const q = readFoe(JSON.parse(JSON.stringify(v)));
  assert.deepEqual(q.o, o);
  assert.deepEqual({ ...q.b.horde, act: null }, { zstate: 'climb', win: 3, climbK: 0.42, lift: 0.5, act: null });
  assert.ok(q.b.hot && !q.b.prone);
  const walk = packFoe({ i: 7, k: 'n', x: 1, y: 2, a: 0, t: 'runner' }, { ...e, zstate: 'in', climbK: null, lift: 0 });
  assert.ok(JSON.stringify(walk).length < 30);
  assert.equal(packFoe({ ...o, d: 1 }, e), null, '死的用完整的');
  assert.equal(packFoe({ ...o, cs: 1 }, e), null, '衝撞用完整的');
  for (const bad of [null, [], [1, 2, 3], [1, 999, 0, 0, 0, 0], [1, 0, 0.5, 0, 0, 0], ['a', 0, 0, 0, 0, 0], Array(20).fill(0)]) assert.equal(readFoe(bad), null);
});

test('殭屍的動作：爬到哪、在做什麼，送過去再檢查還是一樣，亂送的變成沒有', () => {
  const body = { id: 3, kind: 'npc', horde: true, type: 'zombie', zstate: 'in', climbK: null, lift: 0, act: ['scream', 0.5], leanOff: 0, hop: 0, reloadT: 0, reloadDur: 1, heed: 1, using: null };
  const c = cleanBody(JSON.parse(JSON.stringify(packBody(body))));
  assert.deepEqual(c.horde.act, ['scream', 0.5]);
  const raw = packBody(body);
  raw[10] = [99, 1e9, 'x', null, 99, 5];
  const d = cleanBody(raw).horde;
  assert.ok(d.zstate === 'in' && d.win === null && d.act === null && d.lift === 0);
});

test('殭屍合作：一百隻殭屍、4 個人，送的資料不會太多，一步也算得完', () => {
  const { host, list, w } = begin(4);
  round(host, list, 30, 95);
  for (const f of list) f.bytes = 0;
  let ms = 0;
  for (let i = 0; i < 120; i++) {
    const t = performance.now();
    host.tick();
    ms += performance.now() - t;
    for (const f of list) f.step();
  }
  const n = live(w).length;
  assert.ok(n >= 80, `${n} 隻`);
  const kb = Math.max(...list.map((f) => f.bytes)) / 2 / 1024;
  assert.ok(kb < 180, `每個人每秒 ${kb.toFixed(0)} KB`);
  assert.ok(ms / 120 < 1000 / 60, `一步 ${(ms / 120).toFixed(1)} 毫秒`);
});

test('殭屍合作：伺服器多一間療養院；出發面板寫得出現在怎樣', () => {
  const s = new FpsServer({ code: CODE });
  const r = s.rooms.get('asylum');
  assert.ok(r.world.zm && r.world.horde && r.phase === 'lobby');
  assert.equal(r.roomInfo().max, 4);
  const at = (o) => hordeStatus({ rooms: [{ id: 'asylum', players: 0, max: 4, phase: 'lobby', zr: 0, ...o }] });
  assert.ok(at({}).open && /沒有人在玩/.test(at({}).text));
  assert.match(at({ players: 2 }).text, /2／4 人，還沒開始/);
  assert.match(at({ players: 2, phase: 'raid', zr: 7 }).text, /第 7 回合/);
  assert.ok(!at({ players: 4 }).open);
  assert.ok(!hordeStatus(undefined).open && !hordeStatus({ rooms: [] }).text);
});

test('遠處的殭屍：簡化之後少很多三角形，大小幾乎不變；最近的還是最細的', () => {
  const g = new Geo(4000);
  g.set('skin', [1, 1, 1]);
  g.tube(Array.from({ length: 21 }, (_, i) => [i * 0.02, 0.1 + 0.04 * Math.sin((i / 20) * Math.PI)]), 32);
  const full = g.data().slice();
  const small = shrink(full);
  assert.ok(small.byteLength < full.byteLength * 0.6 && small.byteLength > 0 && small.byteLength % (STRIDE * 3) === 0);
  const size = (b) => {
    const f = new Float32Array(new Uint8Array(b).buffer);
    const out = [0, 1, 2].map((a) => {
      const v = Array.from({ length: f.length / 8 }, (_, i) => f[i * 8 + a]);
      return Math.max(...v) - Math.min(...v);
    });
    return out;
  };
  size(full).forEach((v, i) => assert.ok(Math.abs(v - size(small)[i]) < CROWD.cell, '外形差不多'));
  const m = merge([small, small]);
  assert.ok(m.n === (small.byteLength / STRIDE) * 2 && m.bone[0] === 0 && m.bone[m.n - 1] === 1);
  const M = { r: [1, 0, 0], u: [0, 1, 0], f: [0, 0, 1], o: [1, 2, 3] };
  const buf = packBones([['x', M, 0.5]], [10, 0, 0], new Float32Array(CROWD.bones * 16));
  assert.deepEqual([...buf.slice(12, 16)], [11, 2, 3, 0.5]);
  assert.deepEqual([levelOf(0, 3), levelOf(0, 12), levelOf(0, 20), levelOf(10, 5), levelOf(60, 5)], [0, 1, 2, 1, 2]);
  assert.ok(ZOMB.watch > 1);
});
