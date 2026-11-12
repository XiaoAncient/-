import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, emptyInput, spawnEnemy } from '../src/sim/world.js';
import { ITEMS } from '../src/data/items.js';
import { STARTER, DEPLOYS, HOLD_KINDS } from '../src/data/heist.js';
import { soundAlarm, placeDeploy, ownSentryNear } from '../src/sim/heist.js';
import { doPing, MARK } from '../src/sim/ping.js';
import { GameServer } from '../src/net/server.js';
import { GAME_VERSION, SIM_DT } from '../src/config.js';

// 0.72：哨戒砲塔不會消失（補子彈、B 收回、警察打得壞、修好）；標記敵人（搶劫模式、殭屍模式：隔著牆 10 秒）

const secs = (s) => Math.ceil(s / SIM_DT);
const heist = (pick = {}, map = 'heist_bank', seed = 4242) => {
  const w = createWorld(seed, null, { map, heist: { ...STARTER, cls: 'technician', ...pick } });
  w.player.hsMasked = true;
  return w;
};
const put = (p, x, y, fx = x, fy = y - 1) => {
  p.x = p.px = x;
  p.y = p.py = y;
  p.vx = p.vy = 0;
  p.angle = Math.atan2(fy - y, fx - x);
};
const only = (w) => {
  w.entities = w.entities.filter((e) => e.kind !== 'npc');
};
const run = (w, n = 1, inp = emptyInput()) => {
  const out = [];
  for (let i = 0; i < n; i++) {
    stepWorld(w, inp);
    out.push(...w.events);
  }
  return out;
};
const cop = (w, type, x, y, angle = 0) => {
  const e = spawnEnemy(w, type, x, y, angle);
  Object.assign(e, { police: true, huntUntil: 1e9, carry: [], noLoot: true });
  return e;
};
const ammoOf = (p, cal) => p.inv.filter((it) => ITEMS[it.id]?.cat === 'ammo' && ITEMS[it.id].caliber === cal).reduce((s, it) => s + it.n, 0);
const LOBBY = [30.5, 22.5];

test('砲塔：子彈打完不會消失；按住 E 用手上那把槍的子彈補（霰彈一發換 3 發）；放完了站在旁邊按 B 收回來，子彈跟著', () => {
  const w = heist();
  only(w);
  soundAlarm(w);
  const p = w.player;
  put(p, ...LOBBY);
  placeDeploy(w, p);
  const k = w.hs.deps[0];
  assert.equal(k.kind, 'sentry');
  assert.equal(k.hp, DEPLOYS.sentry.hp);
  k.ammo = 0;
  run(w, secs(1));
  assert.equal(w.hs.deps.length, 1, '不會消失');
  // 補子彈：手上的衝鋒槍（9mm）
  put(p, k.x, k.y + 0.9, k.x, k.y);
  const before = ammoOf(p, '9mm');
  run(w, secs(DEPLOYS.sentry.load + 0.2), { ...emptyInput(), interactHeld: true });
  assert.equal(k.ammo, Math.min(k.max, before), '一發換一發');
  assert.equal(ammoOf(p, '9mm'), before - k.ammo, '身上的子彈少了');
  // 霰彈槍：一發換 3 發
  const s = heist({ primary: 'shotgun_pump' });
  only(s);
  soundAlarm(s);
  const q = s.player;
  put(q, ...LOBBY);
  placeDeploy(s, q);
  const k2 = s.hs.deps[0];
  k2.ammo = k2.max - 30;
  put(q, k2.x, k2.y + 0.9, k2.x, k2.y);
  const shells = ammoOf(q, '12g');
  run(s, secs(DEPLOYS.sentry.load + 0.2), { ...emptyInput(), interactHeld: true });
  assert.equal(k2.ammo, k2.max);
  assert.equal(shells - ammoOf(q, '12g'), 30 / DEPLOYS.sentry.shell, '10 發霰彈');
  // B 收回（部署物放完了才是收回）、再放下來子彈照舊
  k.ammo = 77;
  assert.equal(p.hsDep, null);
  assert.ok(ownSentryNear(w, p));
  placeDeploy(w, p);
  assert.equal(w.hs.deps.length, 0, '收回來了');
  assert.equal(p.hsDep, 'sentry');
  put(p, LOBBY[0] - 3, LOBBY[1]);
  placeDeploy(w, p);
  assert.equal(w.hs.deps[0].ammo, 77, '子彈跟著');
  assert.ok(HOLD_KINDS.includes('hsload') && HOLD_KINDS.includes('hsfix'));
});

test('砲塔：警察打得壞（壞了停下來），按住 E 修好；玩家的子彈打不壞', () => {
  const w = heist();
  only(w);
  soundAlarm(w);
  w.hs.huntT = 1e9;
  const p = w.player;
  put(p, ...LOBBY);
  placeDeploy(w, p);
  const k = w.hs.deps[0]; // 有子彈的砲塔才會被打（警察打不死）
  Object.assign(k, { ammo: 9999, max: 9999 });
  // 玩家朝砲塔開槍：打不壞
  put(p, k.x - 3, k.y, k.x, k.y);
  run(w, secs(0.5), { ...emptyInput(), firePressed: true, fireHeld: true, aimX: k.x + 3, aimY: k.y });
  assert.equal(k.hp, DEPLOYS.sentry.hp, '玩家打不壞');
  // 玩家走開（看不到），警察看得到砲塔
  put(p, 2.5, 34.5);
  const c = cop(w, 'swat', k.x + 6, k.y, Math.PI);
  c.hp = c.maxHp = 1e6;
  const ev = [];
  for (let i = 0; i < secs(60) && !k.broken; i++) {
    w.hs.spawnT = 1e9;
    ev.push(...run(w, 1));
  }
  assert.ok(k.broken, '被打壞了');
  assert.ok(ev.some((x) => x.type === 'hsSentry' && x.kind === 3));
  // 壞了不會開槍
  k.ammo = 50;
  c.dead = true;
  const c2 = cop(w, 'cop', k.x + 4, k.y, Math.PI);
  c2.frozen = true;
  run(w, secs(2));
  assert.equal(k.ammo, 50, '壞了：停下來');
  // 修好
  put(p, k.x, k.y + 0.9, k.x, k.y);
  run(w, secs(DEPLOYS.sentry.fix + 0.2), { ...emptyInput(), interactHeld: true });
  assert.ok(!k.broken && k.hp === DEPLOYS.sentry.hp, '修好了');
  put(p, 2.5, 34.5);
  run(w, secs(2));
  assert.ok(k.ammo < 50, '修好了又開始打');
});

test('標記：中鍵點看得到的敵人，標記 10 秒（死了、時間到就沒了）；隔著牆不行；主遊戲不能標記', () => {
  const w = heist();
  only(w);
  soundAlarm(w);
  const p = w.player;
  put(p, ...LOBBY);
  const e = cop(w, 'cop', LOBBY[0] + 5, LOBBY[1], Math.PI);
  e.frozen = true;
  doPing(w, p, { k: 'spot', x: e.x + 0.6, y: e.y });
  assert.ok(e.marked && Math.abs(e.markUntil - (w.time + MARK.time)) < 1e-6, '標記了');
  assert.ok(w.events.some((x) => x.type === 'ping' && x.k === 'warn'), '地上也打一個「小心」');
  run(w, secs(MARK.time - 1));
  assert.ok(e.marked);
  run(w, secs(1.2));
  assert.ok(!e.marked, '10 秒就沒了');
  // 死了就沒了
  p.pingAt = -99;
  doPing(w, p, { k: 'spot', x: e.x, y: e.y });
  assert.ok(e.marked);
  e.dead = true;
  run(w, 1);
  assert.ok(!e.marked);
  // 隔著牆：只是一般的標記
  const hidden = cop(w, 'cop', 38.5, 8.5);
  hidden.frozen = true;
  p.pingAt = -99;
  doPing(w, p, { k: 'spot', x: hidden.x, y: hidden.y });
  assert.ok(!hidden.marked, '看不到的不能標記');
  // 主遊戲
  const m = createWorld(7);
  const s = spawnEnemy(m, 'scav', m.player.x + 4, m.player.y, Math.PI);
  m.map.setBlock(Math.floor(m.player.x + 2), Math.floor(m.player.y), 0);
  doPing(m, m.player, { k: 'spot', x: s.x, y: s.y });
  assert.ok(!s.marked, '主遊戲不能標記敵人');
  // 殭屍模式可以
  const z = createWorld(11, null, { map: 'asylum' });
  const zp = z.player;
  const zz = spawnEnemy(z, 'zombie', zp.x + 1.5, zp.y, Math.PI);
  if (zz) {
    doPing(z, zp, { k: 'spot', x: zz.x, y: zz.y });
    assert.ok(zz.marked, '殭屍模式可以標記');
  }
});

test('標記：連線的時候被標記的敵人送給全隊（隔著牆也看得到）', () => {
  const CODE = '727272';
  const srv = new GameServer({ seed: 13, code: CODE });
  const open = () => {
    const c = { inbox: [] };
    c.link = srv.connect((t) => c.inbox.push(JSON.parse(t)), () => {});
    c.say = (m) => srv.message(c.link, JSON.stringify(m));
    c.last = (t) => [...c.inbox].reverse().find((m) => m.t === t);
    return c;
  };
  const a = open();
  a.say({ t: 'hello', v: GAME_VERSION, code: CODE, name: '甲', room: 'heist_bank' });
  const b = open();
  b.say({ t: 'hello', v: GAME_VERSION, code: CODE, name: '乙', room: 'heist_bank' });
  srv.tick();
  b.say({ t: 'ready', on: true });
  srv.tick();
  a.say({ t: 'start' });
  srv.tick();
  const world = srv.rooms.get('heist_bank').world;
  const pa = a.link.sess.player;
  const pb = b.link.sess.player;
  const at = (p, x, y) => {
    p.x = p.px = x;
    p.y = p.py = y;
  };
  at(pa, 5.5, 35.5); // 大街的西邊
  at(pb, 2.5, 34.5);
  const e = spawnEnemy(world, 'cop', 38.5, 8.5, 0); // 經理辦公室（誰都看不到）
  Object.assign(e, { police: true, frozen: true });
  for (let i = 0; i < 3; i++) srv.tick();
  assert.ok(!(a.last('s').e ?? []).some((o) => o.i === e.id), '還沒標記：看不到');
  e.marked = true;
  e.markUntil = world.time + 10;
  (world.marks ??= new Set()).add(e.id);
  for (let i = 0; i < 3; i++) srv.tick();
  const o = (a.last('s').e ?? []).find((q) => q.i === e.id);
  assert.ok(o && o.tg === 1, '標記了：隔著牆也送過來');
  const sentry = { id: 1, kind: 'sentry', owner: pa.id, x: 6, y: 35, angle: 0, ammo: 0, max: 180, hp: 150, hpMax: 300, broken: true, cd: 0, uses: 0, t: 0 };
  world.hs.deps.push(sentry);
  srv.tick();
  srv.tick();
  const dp = a.last('s').hs.dp.find((q) => q[0] === 1);
  assert.deepEqual(dp.slice(10), [0.5, 1], '砲塔的生命、壞了沒');
});

test('審查修正：站在砲塔上不會變成盾牌；離開再回來收回的砲塔照舊；放的人離開了，空的、壞的砲塔收掉；沒子彈的砲塔警察不理；隱形的標記不了', async () => {
  const { addPlayer, removePlayer } = await import('../src/sim/world.js');
  const w = heist();
  only(w);
  soundAlarm(w);
  w.hs.huntT = 1e9;
  const p = w.player;
  put(p, ...LOBBY);
  placeDeploy(w, p);
  const k = w.hs.deps[0];
  k.ammo = 0;
  // 站在砲塔上：警察照樣打得到你
  put(p, k.x, k.y);
  p.hp = p.maxHp = 1e6;
  const c = cop(w, 'swat', k.x + 6, k.y, Math.PI);
  c.hp = c.maxHp = 1e6;
  const armor = p.hsArmor;
  for (let i = 0; i < secs(6) && p.hsArmor === armor && p.hp === p.maxHp; i++) {
    w.hs.spawnT = 1e9;
    run(w, 1);
  }
  assert.ok(p.hsArmor < armor || p.hp < p.maxHp, '站在砲塔上也會被打到');
  assert.equal(k.hp, DEPLOYS.sentry.hp, '空的砲塔警察不理');
  c.dead = true;
  // 收回來（空的），離開再回來：還是空的
  Object.assign(k, { hp: 40, broken: true });
  placeDeploy(w, p);
  assert.equal(p.hsDep, 'sentry');
  const mate = addPlayer(w, { name: '隊友', heist: { ...STARTER, cls: 'technician' } });
  const me = { name: p.name };
  removePlayer(w, p.id);
  const back = addPlayer(w, { name: me.name, heist: { ...STARTER, cls: 'technician' } });
  back.hsMasked = true;
  put(back, LOBBY[0] - 3, LOBBY[1]);
  placeDeploy(w, back);
  const k2 = w.hs.deps.find((q) => q.owner === back.id);
  assert.ok(k2 && k2.ammo === 0 && k2.broken && k2.hp === 40, '收回來的砲塔照舊（不會變新的）');
  // 放的人離開了：空的、壞的收掉；還有子彈的留著
  removePlayer(w, back.id);
  run(w, 1);
  assert.ok(!w.hs.deps.includes(k2), '收不回來了：收掉');
  put(mate, LOBBY[0] + 3, LOBBY[1]);
  mate.hsMasked = true;
  placeDeploy(w, mate);
  const k3 = w.hs.deps.find((q) => q.owner === mate.id);
  removePlayer(w, mate.id);
  run(w, 1);
  assert.ok(w.hs.deps.includes(k3), '還有子彈的留著');
  // 隱形的標記不了
  const v = heist();
  only(v);
  const vp = v.player;
  put(vp, ...LOBBY);
  const ghost = cop(v, 'cop', LOBBY[0] + 4, LOBBY[1]);
  Object.assign(ghost, { frozen: true, cloaked: true });
  doPing(v, vp, { k: 'spot', x: ghost.x, y: ghost.y });
  assert.ok(!ghost.marked, '隱形的標記不了');
  ghost.cloaked = false;
  vp.pingAt = -99;
  doPing(v, vp, { k: 'spot', x: ghost.x, y: ghost.y });
  assert.ok(ghost.marked);
  ghost.vanish = 3;
  run(v, 1);
  assert.ok(!ghost.marked, '消失了：標記拿掉');
});
