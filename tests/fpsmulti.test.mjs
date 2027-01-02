// 連線和單人要一樣：射擊時槍不會放下去、投擲物看得到飛、紅外線從槍口、延遲、保險、打中的回饋
import test from 'node:test';
import assert from 'node:assert/strict';
import { FpsHost } from '../demo/fps/fhost.js';
import { Mirror } from '../demo/fps/fmirror.js';
import { Hands } from '../demo/fps/fhold.js';
import { View } from '../demo/fps/fdraw.js';
import { animate, livePose, newAnim } from '../demo/fps/fbody.js';
import { headOf } from '../demo/fps/fray.js';
import { earshot, hearing } from '../demo/fps/faudio.js';
import { markOf } from '../demo/fps/fhud.js';
import { pingClass } from '../demo/fps/fpals.js';
import { claimText, load, settleLate } from '../demo/fps/fcamp.js';
import { cleanFlyer, cleanLaser, cleanPings, packFlyer, packLaser } from '../demo/fps/fproto.js';
import { createWorld, dressPlayer, emptyCmd, flinch, step } from '../demo/fps/fsim.js';
import { DT, HIT, NET, TUNE } from '../demo/fps/fdata.js';
import { applyMapChanges, createMirror } from '../src/net/client.js';
import { GAME_VERSION } from '../src/config.js';
import { ITEMS, WEAPONS } from '../src/data/items.js';
import { makeItem } from '../src/sim/inventory.js';
import { addContainer, dropToGround } from '../src/sim/containers.js';
import { applyDamage } from '../src/sim/combat.js';

const CODE = '123456';
// 兩邊之間的網路：單程慢 lag 步
class Friend {
  constructor(host, { lag = 0, name = '甲', ...o } = {}) {
    Object.assign(this, { host, lag, down: [], up: [], out: [], q: 0, sn: 0 });
    this.sess = host.connect((t) => this.down.push([host.ticks + lag, t]), () => (this.closed = true));
    host.message(this.sess, JSON.stringify({ t: 'hello', v: GAME_VERSION, fv: NET.ver, code: CODE, name, ...o }));
  }
  get p() {
    return this.host.world.byId.get(this.sess.id);
  }
  step(cmd = {}) {
    const { host } = this;
    while (this.down.length && this.down[0][0] <= host.ticks) {
      const msg = JSON.parse(this.down.shift()[1]);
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
      this.m.step({ ...emptyCmd(), yaw: 0, pitch: 0, ...cmd });
      this.out.push(...this.m.w.out.splice(0));
    }
    while (this.up.length && this.up[0][0] <= host.ticks) host.message(this.sess, this.up.shift()[1]);
  }
}
const room = (seed = 5) => new FpsHost({ seed, code: CODE });
function run(host, friends, n, cmd = () => ({})) {
  for (let i = 0; i < n; i++) {
    host.tick();
    for (const f of friends) f.step(cmd(f, i) ?? {});
  }
}
// 把敵人都請走，只留 keep 個站著不動的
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
const put = (e, x, y) => Object.assign(e, { x, y, px: x, py: y });
const arm = (w, p, id) => {
  p.weapons = [makeItem(w, id), null];
  p.weapons[0].mag = WEAPONS[id].mag;
  p.slot = 0;
  p.inv = [];
};
const AUTO = Object.keys(WEAPONS).filter((id) => WEAPONS[id].auto && !/^train_/.test(id) && !ITEMS[id]?.zombieOnly && WEAPONS[id].caliber);

test('連線連發：槍一直在手上，不會放下去又拿起來；發數和單人一樣', () => {
  assert.ok(AUTO.length >= 4, AUTO.join());
  const spray = (i) => ({ fire: i >= 30, firePressed: i === 30, aiming: true });
  for (const id of AUTO) {
    const solo = createWorld(5, { tune: { ...TUNE } });
    calm(solo);
    arm(solo, solo.player, id);
    dressPlayer(solo.player);
    let want = 0;
    for (let i = 0; i < 90; i++) {
      step(solo, { ...emptyCmd(), yaw: 0, pitch: 0, ...spray(i) });
      want += solo.out.splice(0).filter((e) => e.type === 'shot' && e.me).length;
    }
    for (const lag of [0, 4, 10]) {
      const host = room();
      const f = new Friend(host, { lag });
      run(host, [f], 30 + lag * 2);
      calm(host.world);
      arm(host.world, f.p, id);
      run(host, [f], 30 + lag * 2);
      const hands = new Hands();
      const p = f.m.w.player;
      f.out.length = 0;
      let low = 0;
      for (let i = 0; i < 90; i++) {
        run(host, [f], 1, () => spray(i));
        const { down } = hands.swap(p.weapons[0] ? { kind: 'gun', id, it: p.weapons[0] } : null, DT);
        if (i >= 30) low = Math.max(low, down);
      }
      const shots = f.out.filter((e) => e.type === 'shot' && e.me).length;
      assert.equal(low, 0, `${id} 延遲 ${lag} 步：槍放下去 ${low}`);
      assert.ok(Math.abs(shots - want) <= 1, `${id} 延遲 ${lag} 步開 ${shots} 槍，單人 ${want}`);
    }
  }
});

test('連線的投擲物：自己丟的馬上飛出去，只有一顆；隊友看得到它從手上飛到落地', () => {
  for (const lag of [0, 6]) {
    const host = room();
    const a = new Friend(host, { lag });
    const b = new Friend(host, { lag, name: '乙' });
    run(host, [a, b], 30 + lag * 2);
    calm(host.world);
    put(b.p, a.p.x - 2, a.p.y);
    a.p.inv = [makeItem(host.world, 'throw_frag', 1)];
    run(host, [a, b], 20 + lag * 2);
    let most = 0;
    const seen = [];
    let gone = null; // 自己手上丟出去的那一步
    let first = null;
    for (let i = 0; i < 205; i++) {
      run(host, [a, b], 1, (f) => (f === a && i < 40 ? { throw: 'frag' } : {}));
      const mine = a.m.w.throwables.filter((g) => g.kind === 'frag');
      most = Math.max(most, mine.length);
      if (gone === null && a.out.some((e) => e.type === 'throw' && (e.me || e.id === a.sess.id))) gone = i;
      if (first === null && mine.length) first = i;
      for (const g of b.m.w.throwables) seen.push({ x: g.x, y: g.y, landed: Boolean(g.landed) });
    }
    assert.notEqual(first, null, `延遲 ${lag} 步：自己沒看到`);
    assert.ok(first <= gone + 1, `自己丟的要馬上看得到：丟 ${gone}、看到 ${first}`);
    assert.equal(most, 1, '只有一顆');
    assert.ok(seen.length > 10, '隊友看得到');
    const moved = Math.max(...seen.map((g) => Math.hypot(g.x - seen[0].x, g.y - seen[0].y))); // 可能撞到東西彈回來
    assert.ok(moved > 2, `隊友看到它飛了 ${moved.toFixed(1)} 公尺`);
    assert.ok(seen.some((g) => !g.landed) && seen.some((g) => g.landed), '飛行中和落地都看得到');
  }
});

test('連線的投擲物、紅外線、延遲：照表檢查，亂送的不會壞', () => {
  const w = createWorld(5, { tune: { ...TUNE } });
  const g = { id: 3, kind: 'smoke', x: 10, y: 11, px: 9.8, py: 11, dx: 1, dy: 0, ox: 8, oy: 11, left: 3, t: 0.2, owner: 1, landed: false };
  const back = cleanFlyer(JSON.parse(JSON.stringify(packFlyer(g))), w);
  assert.equal(back.kind, 'smoke');
  assert.ok(Math.hypot(back.x - 10, back.y - 11) < 0.02);
  for (const bad of [null, 5, [], [1], ['a', 2, 3], [1, 99, 1, 1, 1, 1, 0, 1, 1, 1], [1, 0, NaN, 1, 1, 1, 0, 1, 1, 1]]) assert.ok(!cleanFlyer(bad, w), JSON.stringify(bad));
  const l = cleanLaser(JSON.parse(JSON.stringify(packLaser({ id: 9, x0: 1, y0: 2, x1: 3, y1: 4, on: 1 }))), w);
  assert.equal(l.id, 9);
  for (const bad of [null, 5, [], [1, 2], [1, 'x', 2, 3, 4, 5]]) assert.ok(!cleanLaser(bad, w), JSON.stringify(bad));
  assert.deepEqual([...cleanPings([[1, 45.4], [2, -5], [3, 1e9], ['x', 3], null, [4, NaN]])], [[1, 45], [2, 0], [3, 999]]);
});

test('延遲：房主量每個人來回多久，大家都看得到；顏色照高低', () => {
  const host = room();
  host.now = () => host.ticks * DT * 1000;
  const a = new Friend(host);
  const b = new Friend(host, { lag: 6, name: '乙' });
  run(host, [a, b], 400);
  for (const f of [a, b]) {
    const near = f.m.w.pings.get(a.sess.id);
    const slow = f.m.w.pings.get(b.sess.id);
    assert.ok(near < 40, `沒有延遲的 ${near}`);
    assert.ok(slow > 180 && slow < 250, `單程 0.1 秒的 ${slow}`);
  }
  assert.deepEqual([50, 120, 300].map(pingClass), ['ping', 'ping mid', 'ping bad']);
});

test('狙擊手的紅外線、槍口的火光從槍口出來：站、蹲、趴、探頭都不在頭上', () => {
  const view = Object.create(View.prototype);
  view.men = [];
  view.place = () => [0, 0, 0];
  const base = { id: 5, x: 10, y: 10, px: 10, py: 10, yaw: 0, lean: 0, kind: 'npc', type: 'sniper' };
  const z = {};
  for (const [name, o] of Object.entries({ 站: {}, 蹲: { crouching: true }, 趴: { prone: true }, 左探: { lean: -1 }, 右探: { lean: 1 } })) {
    const e = { ...base, ...o };
    const m = view.muzzleOf(e);
    const h = headOf(e);
    assert.ok(m.every(Number.isFinite), name);
    assert.ok(m[1] < h.z, `${name}：槍口 ${m[1].toFixed(2)}，頭 ${h.z.toFixed(2)}`);
    assert.ok(m[0] > e.x + 0.3, `${name}：槍口在身體前面`);
    z[name] = m[1];
  }
  assert.ok(z.趴 < 0.5 && z.趴 < z.蹲 && z.蹲 < z.站, JSON.stringify(z));
});

test('打中的回饋：標記分四種；中彈的人會晃、爆頭頭往後甩、擋下來的比較小', () => {
  assert.equal(markOf({ type: 'hit', mine: true }), 'hit');
  assert.equal(markOf({ type: 'hit', mine: true, head: true }), 'head');
  assert.equal(markOf({ type: 'hit', mine: true, head: true, bounced: true }), 'block');
  assert.equal(markOf({ type: 'kill', mine: true }), 'kill');
  for (const e of [{ type: 'hit' }, { type: 'kill' }, { type: 'hit', mine: true, fire: true }, { type: 'shot', mine: true }]) assert.equal(markOf(e), null);
  for (const k of ['block', 'hit', 'head', 'kill']) assert.ok(HIT.mark[k] > 0.1, k);
  assert.ok(hearing(55, 60, false).vol < HIT.ear && earshot(55, 60, false).vol === HIT.ear, '遠的也聽得到');
  assert.equal(earshot(2, 60, false).vol, hearing(2, 60, false).vol, '近的照原本的');
  const play = (v, n = 1) => {
    const w = createWorld(5, { tune: { ...TUNE } });
    const e = w.enemies.find((q) => !q.beast && q.hitN !== undefined);
    e.yaw = 0;
    const A = newAnim(e);
    animate(A, e, DT);
    const rest = livePose(e, A);
    let body = 0;
    let head = 0;
    for (let i = 0; i < 60; i++) {
      if (i < n * 6 && i % 6 === 0) flinch(e, { x: 1, y: 0, z: 0 }, v);
      animate(A, e, DT);
      const q = livePose(e, A);
      body = Math.max(body, Math.abs(q[2] - rest[2]));
      head = Math.max(head, Math.abs(q[11] + q[2] * 0.7 - rest[11] - rest[2] * 0.7));
    }
    return [body, head];
  };
  const hit = play({ damage: 30 });
  const weak = play({ damage: 30, bounced: true });
  const top = play({ damage: 30, headshot: true });
  assert.ok(hit[0] > 6, `身體要看得出來被推 ${hit[0].toFixed(1)} 度`);
  assert.ok(weak[0] < hit[0] * 0.7, `擋下來 ${weak[0].toFixed(1)}`);
  assert.ok(top[1] > hit[1] + 8, `爆頭頭要甩 ${top[1].toFixed(1)}`);
  assert.ok(play({ damage: 90 }, 9)[0] < 45, '連續中彈不會折成兩半');
});

// 保險
const NAMES = { a: 'smg_worn', b: Object.keys(ITEMS).find((k) => ITEMS[k].cat === 'armor' && !ITEMS[k].zombieOnly), c: Object.keys(ITEMS).find((k) => ITEMS[k].cat === 'helmet' && !ITEMS[k].zombieOnly) };
function insuredRaid() {
  const mk = (id, ins) => ({ id, n: 1, ins });
  const loadout = { weapons: [mk(NAMES.a, 'a'), null], melee: { id: 'melee_knife', n: 1 }, armor: mk(NAMES.b, 'b'), helmet: mk(NAMES.c, 'c'), backpack: null, inv: [], secure: [] };
  const host = room();
  const f = new Friend(host, { loadout });
  const g = new Friend(host, { name: '乙' });
  run(host, [f, g], 10);
  calm(host.world);
  assert.equal(f.sess.insTokens.size, 3, JSON.stringify([...f.sess.insTokens, NAMES, f.p.armor, f.p.helmet, f.p.weapons]));
  return { host, f, g, w: host.world, p: f.p };
}
const die = (w, p) => applyDamage(w, p, 9999, 9, false, 1, { id: -1, kind: 'npc', name: 'x', x: p.x + 1, y: p.y }, { name: 'x', rarity: 'common' }, 2, 0, false);
const kill = (w, p) => {
  for (let i = 0; i < 3 && !p.dead; i++) die(w, p); // 有隊友：第一次倒地，再打才死
  assert.ok(p.dead);
};
const sorted = (l) => [...l].sort();

test('連線的保險：換下來丟在地上、放進箱子的也送得回來；隊友拿走的不會，也不會變兩份', () => {
  {
    const { host, f, w, p } = insuredRaid();
    const gun = p.weapons[0];
    p.weapons[0] = null;
    dropToGround(w, p.x, p.y, gun);
    const hat = p.helmet;
    p.helmet = null;
    const box = addContainer(w, { kind: 'crate', x: p.x + 30, y: p.y, items: [hat] });
    kill(w, p);
    assert.deepEqual(sorted(host.claimInsurance(f.sess)), ['a', 'b', 'c']);
    assert.ok(!box.items.includes(hat) && !w.containers.some((c) => c.items?.includes(gun)), '收走了，地上不能還有一份');
    assert.deepEqual(host.claimInsurance(f.sess), [], '只算一次');
  }
  {
    const { host, f, g, w, p } = insuredRaid();
    g.p.inv.push(p.weapons[0]); // 隊友撿走了
    p.weapons[0] = null;
    kill(w, p);
    assert.deepEqual(sorted(host.claimInsurance(f.sess)), ['b', 'c']);
  }
  {
    const { host, f, w, p } = insuredRaid(); // 活著放棄
    dropToGround(w, p.x, p.y, p.weapons[0]);
    p.weapons[0] = null;
    assert.deepEqual(sorted(host.claimInsurance(f.sess)), ['a', 'b', 'c']);
  }
  {
    const { host, f, p } = insuredRaid(); // 撤離了：東西帶出去了，不用送
    p.result = { extracted: true };
    assert.deepEqual(host.claimInsurance(f.sess), []);
  }
});

test('保險：少了哪一件、放到哪裡都說得出來', () => {
  const list = Object.entries(NAMES).map(([ins, id]) => ({ id, n: 1, ins }));
  const p = load(null);
  p.insured = list;
  const s = settleLate(p, ['a', 'b']);
  assert.ok(s.includes(ITEMS[NAMES.c].name) && !s.includes(ITEMS[NAMES.a].name), s);
  assert.equal(p.insReturn.length, 2);
  p.insured = list;
  assert.equal(settleLate(p, 'all'), '');
  assert.equal(p.insReturn.length, 5);
  const was = list.map(({ id }) => ({ id, n: 1 }));
  const t = claimText(was, [], [{ uid: 1, id: 'med_x' }, { uid: 2, id: NAMES.a }], new Set([1]));
  assert.match(t, new RegExp(`放進背包：${ITEMS[NAMES.a].name}`));
  assert.match(t, new RegExp(`放進倉庫（背包滿了）：${ITEMS[NAMES.b].name}、${ITEMS[NAMES.c].name}`));
  assert.match(claimText(was, was, [], new Set()), /都放不下/);
});

test('連線：丟得很遠、射榴彈，自己和隊友都看得到它飛到底；高延遲也一樣', () => {
  for (const lag of [0, 6, 15]) for (const what of ['frag', 'shell']) {
    const host = room();
    const a = new Friend(host, { lag });
    const b = new Friend(host, { lag, name: '乙' });
    run(host, [a, b], 30 + lag * 2);
    const w = host.world;
    calm(w);
    for (let y = 96; y < 126; y++) for (let x = 50; x < 110; x++) {
      for (const k of [w, a.m.w, b.m.w]) k.map.setBlock(x, y, 0);
    }
    put(a.p, 60.5, 110.5);
    put(b.p, 58.5, 112.5);
    a.p.inv = [makeItem(w, 'throw_frag', 1)];
    if (what === 'shell') {
      a.p.weapons[0] = makeItem(w, 'launcher_40');
      a.p.weapons[0].mag = 1;
      a.p.slot = 0;
    }
    run(host, [a, b], 90 + lag * 2);
    const seen = new Map([[a, []], [b, []]]);
    let far = 0;
    for (let i = 0; i < 200 + lag * 2; i++) {
      run(host, [a, b], 1, (f) => (f !== a ? {} : what === 'shell' ? { fire: i < 3, firePressed: i === 0, pitch: 0.03 } : { throw: i < 40 ? 'frag' : null, pitch: 0.18 }));
      for (const g of w.throwables) far = Math.max(far, Math.hypot(g.x - g.ox, g.y - g.oy));
      for (const [f, list] of seen) for (const g of f.m.w.throwables) list.push({ d: Math.hypot(g.x - g.ox, g.y - g.oy), landed: Boolean(g.landed), shell: g.shell, hz: g.hz, ball: g.ball, z: g.z });
    }
    const name = `${what}、延遲 ${lag} 步`;
    assert.ok(far > 24.5, `${name}：飛了 ${far.toFixed(1)}`);
    for (const [f, list] of seen) {
      const who = f === a ? '自己' : '隊友';
      const top = Math.max(...list.map((g) => g.d));
      assert.ok(list.length > 25, `${name}：${who}看到 ${list.length} 步`);
      assert.ok(top > far - 2.5, `${name}：${who}看到它飛到 ${top.toFixed(1)}`);
      if (what === 'shell') assert.ok(list.every((g) => g.shell && g.hz), `${name}：${who}知道它多高`);
      else assert.ok(list.some((g) => g.landed) && list.every((g) => g.ball && g.z > -0.05) && Math.max(...list.map((g) => g.z)) > 2, `${name}：${who}看到它拱起來、落地`);
    }
  }
});
