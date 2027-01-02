// 第一人稱連線（demo/fps/fhost.js、fmirror.js、fproto.js）：只打電腦敵人，玩家打不到玩家
import test from 'node:test';
import assert from 'node:assert/strict';
import { FpsHost, FpsServer } from '../demo/fps/fhost.js';
import { Mirror } from '../demo/fps/fmirror.js';
import { cleanBody, cleanCmd, cleanEvent, cleanSelf, EVENT_TYPES, holdCmd, mergeCmd, packBody, packCmd, packEvent } from '../demo/fps/fproto.js';
import { emptyCmd, eyeOf, ghostOf, stepAll, dirOf } from '../demo/fps/fsim.js';
import { headOf } from '../demo/fps/fray.js';
import { DOORS, JUMP, NET, TUNE } from '../demo/fps/fdata.js';
import { applyMapChanges, createMirror } from '../src/net/client.js';
import { GAME_VERSION } from '../src/config.js';
import { DOWNED } from '../src/sim/combat.js';
import { WEAPONS } from '../src/data/items.js';
import { B } from '../src/sim/tiles.js';
import { addItem, makeItem } from '../src/sim/inventory.js';

const CODE = '123456';
const hello = (o = {}) => JSON.stringify({ t: 'hello', v: GAME_VERSION, fv: NET.ver, code: CODE, name: '甲', ...o });
// 兩邊之間的網路：單程慢 lag 步
class Friend {
  constructor(host, { lag = 0, name = '甲', ...o } = {}) {
    Object.assign(this, { host, lag, down: [], up: [], out: [], q: 0, sn: 0, got: [], log: [] });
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
// 一顆馬上爆炸的手榴彈
const boom = (w, who, x, y) => w.throwables.push({ id: w.nextThrowId++, item: 'throw_frag', kind: 'frag', owner: who.id, ownerName: who.name, x, y, px: x, py: y, dx: 1, dy: 0, left: 0, t: 99, fuse: 1, landed: true, ox: x, oy: y });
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
const put = (e, x, y) => Object.assign(e, { x, y, px: x, py: y });
const far = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

test('第一人稱連線：兩個人進同一局，都看得到對方，位置、姿勢對得上', () => {
  const host = room();
  const a = new Friend(host, { name: '甲', lag: 3 });
  const b = new Friend(host, { name: '乙', lag: 5 });
  calm(host.world);
  run(host, [a, b], 30);
  assert.ok(far(a.p, b.p) < 8, '出生在一起');
  run(host, [a, b], 90, (f, i) => (f === b ? { fwd: 1, prone: i === 5 } : { crouch: i === 5 }));
  run(host, [a, b], 60);
  const seen = a.m.w.pals.find((e) => e.id === b.sess.id);
  assert.ok(far(seen, b.p) < 0.05 && seen.prone && seen.down, '乙趴著');
  assert.equal(seen.name, '乙');
  const other = b.m.w.pals.find((e) => e.id === a.sess.id);
  assert.ok(other.crouching && !other.prone, '甲蹲著');
  assert.ok(far(b.m.w.player, b.p) < 0.01, '自己先走的和房主一樣');
  assert.equal(a.m.w.team.length, 2);
});

test('第一人稱連線：自己先走，不用等網路；中間沒有一直被拉回來', () => {
  const host = room();
  const a = new Friend(host, { lag: 6 });
  calm(host.world);
  run(host, [a], 40);
  const { w } = a.m;
  const x0 = w.player.x;
  const y0 = w.player.y;
  a.step({ fwd: 1 });
  a.step({ fwd: 1 });
  a.step({ fwd: 1 });
  assert.ok(Math.hypot(w.player.x - x0, w.player.y - y0) > 0.005, '按了馬上動');
  let slip = 0;
  let gap = 0;
  run(host, [a], 400, (f, i) => {
    slip = Math.max(slip, Math.hypot(w.slip.x, w.slip.y));
    gap = Math.max(gap, Math.hypot(w.player.x - w.player.px, w.player.y - w.player.py));
    a.yaw = i * 0.02;
    return { fwd: 1, side: i % 90 < 40 ? 1 : 0, sprint: i % 200 < 100, jump: i % 77 === 0, crouch: i % 131 === 0, lean: i % 60 < 20 ? 1 : 0 };
  });
  assert.ok(slip < 0.12, `修正最多 ${slip}`);
  assert.ok(gap < 0.35, `一步最多 ${gap}`);
  run(host, [a], 30);
  assert.ok(far(w.player, a.p) < 0.01);
});

test('第一人稱連線：開槍馬上有反應，只響一次，子彈數和房主一樣', () => {
  const host = room();
  const a = new Friend(host, { lag: 6 });
  calm(host.world);
  run(host, [a], 40);
  const { w } = a.m;
  const mag = a.p.weapons[a.p.slot].mag;
  a.out.length = 0;
  a.step({ firePressed: true, fire: true });
  assert.equal(a.out.filter((e) => e.type === 'shot' && e.me).length, 1, '按了那一步就開槍');
  assert.ok(w.player.kickV > 0, '後座力');
  assert.equal(w.player.weapons[w.player.slot].mag, mag - 1);
  run(host, [a], 200, (f, i) => (i % 40 === 20 ? { firePressed: true, fire: true } : {}));
  const fired = mag - a.p.weapons[a.p.slot].mag;
  assert.equal(fired, 6);
  assert.equal(a.out.filter((e) => e.type === 'shot').length, 6);
  assert.equal(w.shots, 6);
  assert.equal(w.player.weapons[w.player.slot].mag, a.p.weapons[a.p.slot].mag);
});

// 一片空地：甲在西邊看著東邊
function range(host, f, d = 9) {
  const w = host.world;
  const [e] = calm(w, 1);
  const spot = () => {
    for (let y = 12; y < w.map.h - 12; y++) for (let x = 12; x < w.map.w - 24; x++) {
      let ok = true;
      for (let i = -2; i < d + 6 && ok; i++) for (let j = -4; j < 5 && ok; j++) ok = w.map.getBlock(x + i, y + j) === 0;
      if (ok) return [x + 0.5, y + 0.5];
    }
    throw new Error('找不到空地');
  };
  const [x, y] = spot();
  put(f.p, x, y);
  put(e, x + d, y);
  w.past?.clear();
  return e;
}
const aim = (f, at) => {
  const from = eyeOf(f.m.w.player);
  const d = { x: at.x - from.x, y: at.y - from.y, z: at.z - from.z };
  f.yaw = Math.atan2(d.y, d.x);
  f.pitch = Math.atan2(d.z, Math.hypot(d.x, d.y));
};

test('第一人稱連線：照開槍的人看到的算，瞄著會動的頭打得到', () => {
  const rate = (comp, move = 2) => {
    const host = room(9);
    const a = new Friend(host, { lag: 4 });
    run(host, [a], 4);
    const e = range(host, a, 5);
    a.p.maxHp = a.p.hp = 1e6;
    let head = 0;
    let shots = 0;
    const y0 = e.y;
    for (let i = 0; i < 700; i++) {
      host.tick();
      const w = host.world;
      e.hp = e.maxHp = 1e6;
      e.y = y0 + Math.sin(w.tick * 0.045) * move; // 一直左右跑，每秒最快 5 公尺多
      const it = a.p.weapons[a.p.slot];
      it.mag = 8;
      it.att = { sight: 'att_reddot', muzzle: 'att_brake', grip: 'att_grip' }; // 配件裝齊：只看有沒有往回算，不看散佈
      const seen = a.m?.w.byId.get(e.id);
      const fire = i > 60 && i % 30 === 0;
      if (seen && a.m.now) aim(a, headOf(seen));
      a.step({ aiming: true, firePressed: fire, fire });
      if (!comp && a.p) a.sess.queue.forEach((c) => (c.view = null));
    }
    for (const v of a.out) if (v.type === 'shot') shots++;
    for (const v of a.out) if (v.type === 'hit' && v.mine && v.head) head++;
    return { head, shots };
  };
  const on = rate(true);
  const off = rate(false);
  assert.ok(on.shots >= 18, JSON.stringify(on));
  const still = rate(true, 0);
  assert.ok(on.head >= still.head * 0.85, `往回算：${JSON.stringify(on)}，站著不動：${JSON.stringify(still)}`);
  assert.ok(on.head > off.head * 1.5, `沒有往回算：${JSON.stringify(off)}`);
});

test('第一人稱連線：最多往回算 0.2 秒；改過的遊戲說看到更早的也沒用', () => {
  const host = room();
  const a = new Friend(host);
  run(host, [a], 40);
  a.sess.queue.length = 0;
  host.message(a.sess, JSON.stringify({ t: 'in', i: { yaw: 0, pitch: 0, view: 0 }, q: 9999 }));
  host.tick();
  assert.equal(a.p.lag, NET.back);
  host.message(a.sess, JSON.stringify({ t: 'in', i: { yaw: 0, pitch: 0, view: 1e9 }, q: 10000 }));
  host.tick();
  assert.equal(a.p.lag, 0);
  const e = host.world.enemies[0];
  assert.ok(host.world.past.get(e.id).length <= NET.back + 1);
  assert.equal(ghostOf(host.world, e, 0).x, host.world.past.get(e.id).at(-1)[0]);
});

test('第一人稱連線：玩家打不到玩家：子彈穿過去，刀、手榴彈、火都沒事；自己的手榴彈會炸到自己', () => {
  const host = room();
  const a = new Friend(host, { name: '甲' });
  const b = new Friend(host, { name: '乙' });
  run(host, [a, b], 4);
  const e = range(host, a);
  const w = host.world;
  put(b.p, a.p.x + 1.2, a.p.y);
  b.p.armor = makeItem(w, 'armor_military');
  const dur = b.p.armor.dur;
  a.yaw = 0;
  a.pitch = 0;
  const { hp } = b.p;
  e.hp = e.maxHp = 1e6;
  run(host, [a, b], 200, (f, i) => (f === a ? { aiming: true, firePressed: i > 30 && i % 25 === 0 } : {}));
  assert.ok(a.out.some((v) => v.type === 'hit' && v.mine && v.id === e.id), '子彈穿過隊友打到後面的敵人');
  a.p.melee ??= makeItem(w, 'knife_rusty');
  run(host, [a, b], 90, (f, i) => (f === a ? { slot: i === 0 ? 2 : -1, firePressed: i > 30 && i % 20 === 0 } : {}));
  boom(w, a.p, b.p.x, b.p.y + 0.3);
  w.fires.push({ item: 'throw_molotov', x: b.p.x, y: b.p.y, t: 0, dur: 5, radius: 2.5, tick: 0.99, owner: a.p.id, ownerName: '甲', ox: a.p.x, oy: a.p.y });
  put(a.p, a.p.x - 1, a.p.y);
  run(host, [a, b], 60);
  assert.equal(b.p.hp, hp);
  assert.equal(b.p.armor.dur, dur, '護甲也不會被磨掉');
  assert.equal(b.p.burn, null);
  assert.ok(a.p.hp < a.p.maxHp || a.p.downed, '自己被自己的東西傷到');
});

test('第一人稱連線：倒地 30 秒，隊友按住 F 扶起來；沒有隊友就直接死', () => {
  const host = room();
  const a = new Friend(host, { name: '甲', lag: 2 });
  const b = new Friend(host, { name: '乙', lag: 2 });
  run(host, [a, b], 20);
  const w = host.world;
  range(host, a);
  put(b.p, a.p.x + 0.9, a.p.y);
  b.p.hp = 40;
  boom(w, b.p, b.p.x + 0.2, b.p.y);
  Object.assign(a.p, { hp: 100, downed: null, dead: false });
  run(host, [a, b], 40);
  assert.ok(b.p.downed && b.p.prone, '乙倒地');
  assert.ok(b.m.w.player.downed, '乙的畫面也知道');
  assert.ok(a.m.w.pals[0].downed && a.m.w.pals[0].prone, '甲看到他趴著');
  run(host, [a, b], 100, () => ({ firePressed: true }));
  const at = b.out.filter((v) => v.type === 'shot' && v.me).length;
  run(host, [a, b], Math.ceil(DOWNED.revive * 60) + 20, (f) => (f === a ? { useHeld: true, use: false } : {}));
  assert.equal(b.p.downed, null, '扶起來了');
  assert.equal(at, 0, '倒地不能開槍');
  assert.ok(b.p.hp > 0 && b.p.hp <= DOWNED.hp);
  host.disconnect(a.sess);
  boom(w, b.p, b.p.x, b.p.y);
  run(host, [b], 30);
  assert.ok(b.m.w.player.dead && b.out.some((v) => v.type === 'lose'));
});

test('第一人稱連線：別人打死的敵人也會倒下，只有打死的人算一個', () => {
  const host = room(9);
  const a = new Friend(host, { name: '甲', lag: 3 });
  const b = new Friend(host, { name: '乙', lag: 3 });
  run(host, [a, b], 4);
  const e = range(host, a);
  put(b.p, a.p.x, a.p.y + 2);
  e.hp = 1;
  run(host, [a, b], 60);
  aim(a, { x: e.x, y: e.y, z: 1 });
  run(host, [a, b], 90, (f, i) => (f === a ? { aiming: true, firePressed: i > 20 && i % 25 === 0 } : {}));
  assert.ok(e.dead);
  for (const f of [a, b]) {
    const m = f.m.w.byId.get(e.id);
    assert.ok(m.dead && m.death.type === e.death.type && m.deadT > 0, '倒法一樣');
    assert.equal(f.out.filter((v) => v.type === 'kill').length, 1);
  }
  assert.equal(a.m.w.kills, 1);
  assert.equal(b.m.w.kills, 0);
  assert.ok(b.m.w.containers.some((c) => c.entityId === e.id), '屍體可以搜');
});

test('第一人稱連線：搜箱子、換彈、換槍、開關門都是房主算，加入的人看得到結果', () => {
  const host = room();
  const a = new Friend(host, { lag: 3 });
  calm(host.world);
  run(host, [a], 10);
  const w = host.world;
  const c = w.containers.find((k) => k.items.length > 1 && k.kind !== 'corpse');
  const side = [[1, 0], [-1, 0], [0, 1], [0, -1]].find(([x, y]) => w.map.getBlock(Math.floor(c.x + x), Math.floor(c.y + y)) === 0) ?? [1, 0];
  put(a.p, c.x + side[0], c.y + side[1]);
  a.yaw = Math.atan2(-side[1], -side[0]);
  run(host, [a], 30);
  run(host, [a], 300, (f, i) => ({ use: i === 0 }));
  assert.equal(a.m.w.player.looting, c.id);
  assert.equal(a.m.w.containerById.get(c.id).revealed, c.revealed);
  assert.ok(c.revealed > 0);
  a.p.weapons[a.p.slot].mag = 1;
  addItem(w, a.p, makeItem(w, a.p.weapons[a.p.slot].ammoId, 20));
  a.out.length = 0;
  run(host, [a], 200, (f, i) => ({ reload: i === 5 }));
  assert.equal(a.out.filter((v) => v.type === 'reload' && v.me).length, 1);
  assert.ok(a.m.w.player.weapons[a.m.w.player.slot].mag > 1);
  // 子彈拖到槍上：壓子彈，兩邊看到的一樣
  const gun = a.p.weapons[a.p.slot];
  gun.mag = 1;
  run(host, [a], 20);
  const shot = a.m.w.player.inv.find((s) => s.id === gun.ammoId);
  a.out.length = 0;
  run(host, [a], 240, (f, i) => ({ actions: i === 5 ? [{ op: 'load', uid: shot.uid, slot: `w${a.p.slot}` }] : [] }));
  const load = a.out.filter((v) => v.type === 'reload' && v.me);
  assert.ok(load.length === 1 && load[0].press === true && a.m.w.player.press === true);
  assert.ok(gun.mag > 1);
  const rounds = a.out.filter((v) => v.type === 'round' && !v.back);
  assert.ok(rounds.length >= 2 && rounds.every((v) => v.me && v.gun === gun.id), `聽到壓 ${rounds.length} 發`);
  assert.ok(Math.abs(rounds.length + 1 - a.m.w.player.weapons[a.p.slot].mag) <= 1, '壓幾發，自己畫面上的槍就多幾發');
  // 壓到一半按 R：兩邊都停
  run(host, [a], 200, (f, i) => ({ reload: i === 5 }));
  assert.ok(gun.mag < WEAPONS[gun.id].mag && a.p.reloadT <= 0 && a.m.w.player.reloadT <= 0);
  assert.equal(a.m.w.player.weapons[a.p.slot].mag, gun.mag);
  assert.equal(a.out.filter((v) => v.type === 'round' && v.back).length, 1);
});

test('第一人稱連線：跳起來、翻越和單人一樣，隊友也看得到你離地', () => {
  const host = room();
  const a = new Friend(host, { name: '甲', lag: 3 });
  const b = new Friend(host, { name: '乙', lag: 3 });
  run(host, [a, b], 20);
  range(host, a);
  put(b.p, a.p.x, a.p.y + 2);
  run(host, [a, b], 60);
  let mine = 0;
  let seen = 0;
  run(host, [a, b], 60, (f, i) => {
    mine = Math.max(mine, a.m.w.player.hop);
    seen = Math.max(seen, b.m.w.pals[0]?.hop ?? 0);
    return f === a && i === 3 ? { jump: true } : {};
  });
  assert.ok(Math.abs(mine - JUMP.up) < 0.06 && seen > JUMP.up * 0.7, `${mine} ${seen}`);
  assert.equal(a.out.filter((v) => v.type === 'jump').length, 1);
  assert.equal(b.out.filter((v) => v.type === 'jump').length, 0);
});

test('第一人稱連線：組隊房間一起進去、死了可以觀戰、撤離了知道結果', () => {
  const host = room();
  const a = new Friend(host, { name: '甲', squad: true });
  const b = new Friend(host, { name: '乙', squad: true });
  run(host, [a, b], 3);
  assert.equal(a.log.findLast((m) => m.t === 'lobby').players.length, 2);
  host.message(b.sess, '{"t":"ready","on":true}');
  host.message(a.sess, '{"t":"start"}');
  calm(host.world);
  run(host, [a, b], 30);
  assert.ok(a.p && b.p && a.p.team === b.p.team && far(a.p, b.p) < 8);
  Object.assign(b.p, { downed: { t: 0.02, src: null, def: null, revive: 0 }, hp: 0 });
  run(host, [a, b], 30);
  assert.ok(b.m.w.player.dead);
  host.message(b.sess, '{"t":"watch","dir":0}');
  run(host, [a, b], 10);
  assert.equal(b.m.w.watch.id, a.sess.id);
  a.p.result = { extracted: true, id: 'x' };
  run(host, [a, b], 10);
  assert.ok(a.m.w.player.result?.extracted);
});

test('第一人稱連線：版本不同、房號不對進不來；洗版會被斷線', () => {
  const bad = (o) => {
    const host = room();
    const f = new Friend(host, o);
    run(host, [f], 1);
    return [f.closed, f.log[0]?.text ?? ''];
  };
  assert.match(bad({ fv: 999 })[1], /第一人稱版的版本不同/);
  assert.match(bad({ v: '0.0.1' })[1], /版本不同/);
  assert.ok(bad({ code: '000000' })[0]);
  const host = room();
  const f = new Friend(host);
  for (let i = 0; i < 4000 && !f.closed; i++) host.message(f.sess, '{"t":"in","i":{}}');
  assert.ok(f.closed);
});

test('第一人稱連線：伺服器可以查詢、重置時間；裡面有人不能重置', () => {
  const s = new FpsServer({ seed: 3, code: CODE });
  const ask = (o) => {
    const got = [];
    s.message(s.connect((t) => got.push(JSON.parse(t)), () => {}), JSON.stringify({ v: GAME_VERSION, code: CODE, ...o }));
    return got[0];
  };
  assert.deepEqual(ask({ t: 'info' }).rooms.map((r) => r.id), ['forest', 'mine', 'city', 'asylum']);
  const link = s.connect(() => {}, () => {});
  s.message(link, hello());
  s.tick();
  assert.equal(ask({ t: 'info' }).rooms[0].inside, 1);
  assert.equal(ask({ t: 'info' }).rooms[1].inside, 0, '兩張地圖是分開的');
  assert.equal(ask({ t: 'reset', room: 'forest' }).ok, false);
  assert.equal(ask({ t: 'reset', room: 'mine' }).ok, true, '礦場沒有人：可以重置');
  s.disconnect(link);
  assert.equal(ask({ t: 'reset', room: 'forest' }).ok, true);
  for (const room of [undefined, 'asylum', '__proto__', 5]) assert.equal(ask({ t: 'reset', room }).ok, false, String(room));
  assert.equal(ask({ t: 'info', code: '999999' }).t, 'x');
});

test('第一人稱連線：操作照表檢查，亂送的不會壞', () => {
  for (const v of [null, 5, 'x', [], { yaw: 'a', pitch: {}, fwd: 1e9, slot: 99, throw: 'nuke', actions: 'x', lean: NaN, view: -3, kick: 50 }]) {
    const c = cleanCmd(v);
    assert.ok(Math.abs(c.fwd) <= 1 && Math.abs(c.kick) <= 0.6 && Math.abs(c.lean) <= 1 && [-1, 0, 1, 2].includes(c.slot) && c.throw === null && Array.isArray(c.actions) && c.view === null);
  }
  const c = { ...emptyCmd(), yaw: 1, pitch: 0.2, fwd: 1, fire: true, firePressed: true, slot: 1, view: 30, kick: 0.01, kickYaw: 0 };
  assert.deepEqual(cleanCmd(JSON.parse(JSON.stringify(packCmd(c)))), c);
  const m = mergeCmd({ ...c, crouch: true }, emptyCmd());
  assert.ok(m.crouch && m.firePressed && m.slot === 1 && !m.fire);
  assert.ok(!holdCmd(c).firePressed && holdCmd(c).fire && holdCmd(c).slot === -1);
  const host = room();
  const f = new Friend(host);
  run(host, [f], 5);
  for (const i of [{ yaw: 1e308, actions: [{ type: '__proto__' }, null, 5, { type: 'move', from: {} }], ping: { k: 'x', x: 'a' } }, null, { slot: 2, throw: 'frag', use: true, useHeld: true }]) host.message(f.sess, JSON.stringify({ t: 'in', i, q: 5 }));
  run(host, [f], 5);
  assert.ok(Number.isFinite(f.p.x + f.p.angle));
});

test('第一人稱連線：事件、姿勢照表檢查；送過去再檢查，內容不變', () => {
  const w = room().world;
  const base = {
    id: 3, by: 4, to: 5, gun: 'ak', x: 10, y: 11, z: 1.5, yaw: 0.5, noise: 40, d: { x: 1, y: 0, z: 0 }, dir: { x: 0, y: 1, z: 0 }, dmg: 20, ar: 1, from: 0.4, name: '拾荒者', death: 'spin', gone: ['shinL'], b: 3, r: 20,
    floor: 1, how: 'run', n: 5, dur: 2, speed: 300, left: 80, tier: 2, cal: '7.62', head: true,
  };
  const { WEAPON } = { WEAPON: w.entities.find((e) => e.weapons?.[0])?.weapons[0].id };
  for (const type of EVENT_TYPES) {
    const kind = type === 'heard' || type === 'noise' ? 'gun' : type === 'bonk' ? 'frag' : 'scav';
    const ev = cleanEvent(JSON.parse(JSON.stringify(packEvent({ ...base, type, gun: WEAPON, kind, beast: type === 'step' ? 'dog' : true, zone: 0 }))), w);
    assert.ok(ev && ev.type === type, type);
    for (const bad of [NaN, 'x', {}, null, [], 1e99]) for (const k of Object.keys(ev)) {
      if (k === 'type') continue;
      const q = cleanEvent({ ...ev, [k]: bad }, w);
      if (q) for (const [f, v] of Object.entries(q)) if (typeof ev[f] === 'number' && v !== undefined) assert.ok(Number.isFinite(v), `${type}.${f}`);
    }
  }
  assert.equal(cleanEvent({ type: 'constructor' }, w), null);
  assert.equal(cleanEvent({ type: 'nope' }, w), null);
  const e = { id: 7, kind: 'npc', prone: true, down: true, hot: false, crouching: false, leanOff: 0.2, hop: 0, reloadT: 1, reloadDur: 2, heed: 0.5, dead: true, deadT: 3, death: { type: 'spin', yaw: 1, from: 2, side: -1, part: 'thighR', gone: ['shinL'] } };
  const b = cleanBody(JSON.parse(JSON.stringify(packBody(e))));
  assert.deepEqual(b.death, e.death);
  assert.ok(b.prone && b.down && !b.hot && b.leanOff === 0.2);
  for (const v of [null, [], [1], ['a', 2], [1, 2, 'x', null, {}, [], NaN, 'q', [99, 'a', null, 5, -4, ['x', 99]]]]) assert.doesNotThrow(() => cleanBody(v));
  assert.equal(cleanSelf([1, 'x'], w).stanceT, 0);
  assert.equal(cleanSelf(null, w), null);
});

test('第一人稱連線：五個人一起打，跑一步不超過時間的一半，送的資料不會太多', () => {
  const host = room(21);
  const list = Array.from({ length: 5 }, (_, i) => new Friend(host, { name: `人${i}`, lag: 3 }));
  run(host, list, 60);
  const t0 = performance.now();
  let bytes = 0;
  for (let i = 0; i < 300; i++) {
    host.tick();
    for (const f of list) {
      for (const [, t] of f.down.splice(0)) bytes += t.length;
      host.message(f.sess, JSON.stringify({ t: 'in', i: packCmd({ ...emptyCmd(), yaw: i / 50, pitch: 0, fwd: 1, sprint: true, fire: true, view: host.world.tick - 6 }), q: 1000 + i, a: f.sess.sent }));
    }
  }
  const ms = (performance.now() - t0) / 300;
  assert.ok(ms < 8, `一步 ${ms.toFixed(2)} 毫秒`);
  assert.ok(bytes / 5 / 5 < 220e3, `一個人每秒 ${(bytes / 5 / 5 / 1000).toFixed(0)} KB`);
});

test('第一人稱連線：一局的時間到了，換新的一局', () => {
  const host = room();
  const a = new Friend(host);
  run(host, [a], 5);
  const { seed } = host;
  host.world.time = 1e5;
  for (let i = 0; i < 5; i++) host.tick();
  assert.notEqual(host.seed, seed);
  assert.ok(a.closed && host.world.pve && host.world.flying);
  assert.ok(stepAll && dirOf);
});

test('第一人稱連線：加入的人按住 F 慢慢開門，隊友看得到門在轉，敵人聽不到；點一下就聽得到', () => {
  const host = room();
  const w = host.world;
  const [a, b] = [new Friend(host, { lag: 3 }), new Friend(host, { lag: 3, name: '乙' })];
  run(host, [a, b], 30);
  calm(w);
  const [X, Y] = [132, 130];
  for (const q of [w, a.m.w, b.m.w]) {
    for (let y = 124; y < 138; y++) for (let x = 124; x < 140; x++) q.map.setBlock(x, y, x === X ? B.WALL : B.NONE);
    q.map.setBlock(X, Y, B.DOOR);
    q.dirty.length = 0;
  }
  put(a.p, X - 0.8, Y + 0.5);
  put(b.p, X - 4, Y + 2.5);
  run(host, [a, b], 60);
  const noisy = [];
  const door = () => noisy.push(...w.noises.filter((n) => n.kind === 'door'));
  const hold = Math.ceil((DOORS.hold - DOORS.tap) * 60) + 12;
  for (const f of [a, b]) f.out.length = f.m.w.dirty.length = 0;
  run(host, [a, b], hold, (f) => (door(), { ease: f === a }));
  run(host, [a, b], 10);
  assert.equal(w.map.getBlock(X, Y), B.DOOR_OPEN);
  assert.equal(noisy.length, 0);
  for (const f of [a, b]) {
    assert.equal(f.m.w.map.getBlock(X, Y), B.DOOR_OPEN);
    assert.deepEqual(f.m.w.dirty.filter(([x, y]) => x === X && y === Y), [[X, Y, B.DOOR, B.DOOR_OPEN]], '畫面靠這個知道門要轉');
    assert.deepEqual(f.out.filter((v) => v.type === 'ease').map((v) => [v.on, v.x, v.y]), [[true, X, Y]], '開始推的時候只說一次');
    assert.ok(!f.out.some((v) => v.type === 'door'), '沒有開門的聲音');
  }
  run(host, [a, b], 12, (f, i) => (door(), { use: f === a && i === 0 }));
  assert.equal(w.map.getBlock(X, Y), B.DOOR);
  assert.ok(noisy.length > 0);
  assert.ok(b.out.some((v) => v.type === 'door'), '隊友也聽得到');
});
