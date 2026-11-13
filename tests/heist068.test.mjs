import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, emptyInput, addPlayer, removePlayer, spawnEnemy } from '../src/sim/world.js';
import { dealDamage, revive } from '../src/sim/combat.js';
import { findPath } from '../src/sim/pathfind.js';
import { B } from '../src/sim/tiles.js';
import { WEAPONS } from '../src/data/items.js';
import { STARTER, DRILL, EVIDENCE, BAGS, BAG_KINDS, HEIST_LAYOUTS, HOLD_KINDS, HEIST, STEALTH, DIFFS, XP } from '../src/data/heist.js';
import { soundAlarm, heistTargets, heistPay, payParts, objectives, updateHeistMode, heistFinish, throwBag, securedCount, fileLocker, STAT_KEYS } from '../src/sim/heist.js';
import { inRestricted, ALARM_WHY } from '../src/sim/stealth.js';
import { payLine } from '../src/ui/heiststats.js';
import { promptText } from '../src/ui/hud.js';
import { GameServer } from '../src/net/server.js';
import { createMirror, applySnapshot, cleanHeistStats } from '../src/net/client.js';
import { cleanEvents } from '../src/net/events.js';
import { GAME_VERSION, SIM_DT } from '../src/config.js';

// 0.68：搶劫模式的運鈔車、警察局（證物櫃、關鍵證物、檔案室的電腦、槍械架）、結算畫面的統計

const secs = (s) => Math.ceil(s / SIM_DT);
const run = (w, n = 1, inp = emptyInput()) => {
  const e0 = w.events.length;
  for (let i = 0; i < n; i++) stepWorld(w, inp);
  return w.events.slice(e0);
};
const heist = (map, pick = {}, seed = 4242) => {
  const w = createWorld(seed, null, { map, heist: { ...STARTER, ...pick } });
  w.player.hsMasked = true;
  return w;
};
const put = (p, x, y, fx = x, fy = y + 1) => {
  p.x = p.px = x;
  p.y = p.py = y;
  p.angle = Math.atan2(fy - y, fx - x);
};
const hold = (w, n) => run(w, n, { ...emptyInput(), interactHeld: true });
const only = (w, keep = []) => {
  w.entities = w.entities.filter((e) => e.kind !== 'npc' || keep.includes(e));
};
const free = (w, x, y) => !w.map.isSolid(Math.floor(x), Math.floor(y));
// 站在這一格（地物）旁邊空著的地方，面向它
const standAt = (w, p, tx, ty) => {
  const at = [[0, 1], [0, -1], [1, 0], [-1, 0]].map(([dx, dy]) => [tx + 0.5 + dx, ty + 0.5 + dy]).find(([x, y]) => free(w, x, y));
  put(p, at[0], at[1], tx + 0.5, ty + 0.5);
};
const tiles = (w, blk) => {
  const out = [];
  for (let y = 0; y < w.map.h; y++) for (let x = 0; x < w.map.w; x++) if (w.map.getBlock(x, y) === blk) out.push({ x, y });
  return out;
};
const openCardDoors = (w) => {
  for (const t of tiles(w, B.CARDDOOR)) w.map.setBlock(t.x, t.y, B.DOOR_OPEN);
};
// 在這一步的事件裡（統計看這一步的死亡事件）：先做 fn，再跑一次搶劫的更新
const inStep = (w, fn) => {
  const e0 = w.events.length;
  fn();
  updateHeistMode(w, SIM_DT, e0);
};

test('運鈔車：路上停 2～3 台（每局不一樣）、每台 2 個保全、旁邊是員工區；後門裝鑽頭鑽開，袋子掉在後門前面、搬得到車上', () => {
  const L = HEIST_LAYOUTS.heist_truck;
  const counts = new Set();
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
    const w = heist('heist_truck', {}, seed);
    const p = w.player;
    const from = [Math.floor(p.x), Math.floor(p.y)];
    const trucks = w.hs.drills.filter((d) => d.kind === 'truck');
    counts.add(trucks.length);
    assert.ok(trucks.length >= L.truckN[0] && trucks.length <= L.truckN[1]);
    assert.equal(w.entities.filter((e) => e.type === 'guard').length, trucks.length * 2 + 1, '每台 2 個保全（0.74：+ 便利商店看監視器的）');
    assert.ok(trucks.reduce((n, d) => n + d.safeBags.length, 0) >= L.minBags, '袋子夠搬');
    assert.equal(w.hs.card, null);
    for (const d of trucks) {
      assert.equal(d.need, L.drill.time);
      for (const t of d.tiles) assert.equal(w.map.getBlock(t.x, t.y), B.TRUCKDOOR);
      assert.ok(free(w, d.x, d.y) && findPath(w.map, ...from, Math.floor(d.x), Math.floor(d.y), 40000), '走得到後門前面');
      assert.ok(inRestricted(w.hs, d.x, d.y), '運鈔車旁邊是員工區');
      assert.ok(d.safeBags.every((k) => k === 'money' || k === 'gold'));
    }
    for (const e of w.entities) if (e.kind === 'npc') assert.ok(free(w, e.x, e.y), `${e.name} 沒有站在牆裡`);
  }
  assert.ok(counts.has(2) && counts.has(3), '有時候 2 台、有時候 3 台');
  // 鑽開一台
  const w = heist('heist_truck', {}, 6);
  const p = w.player;
  only(w);
  const d = w.hs.drills.find((q) => q.kind === 'truck');
  put(p, d.x, d.y, d.x - d.side[0], d.y);
  const t = heistTargets(w, p).find((q) => q.kind === 'hsdrill' && q.i === d.i);
  assert.ok(t && t.drill === 'truck');
  assert.ok(promptText(t, w).includes('運鈔車的後門'));
  hold(w, secs(DRILL.place) + 2);
  assert.ok(d.placed, '裝好鑽頭');
  const ev = run(w, secs(2));
  assert.ok(ev.some((x) => x.type === 'noise' && x.noise.kind === 'generator'), '鑽頭很吵');
  assert.ok(objectives(w).some(([s]) => s.includes('鑽開運鈔車的後門（0/') && s.includes('鑽 ')));
  d.jams = [];
  d.t = d.need - 0.01;
  const n0 = w.hs.bags.length;
  const open = run(w, 2);
  assert.ok(d.done && open.some((x) => x.type === 'hsOpen' && x.kind === 3), '後門鑽開了');
  for (const q of d.tiles) assert.equal(w.map.getBlock(q.x, q.y), B.TRUCKDOOR_OPEN);
  const out = w.hs.bags.slice(n0);
  assert.deepEqual(out.map((b) => b.kind), d.safeBags);
  const van = [Math.floor(w.hs.van.x) + 1, Math.floor(w.hs.van.y) + 2];
  for (const b of out) {
    assert.ok(free(w, b.x, b.y), '袋子掉在空地上');
    assert.ok(Math.hypot(b.x - d.x, b.y - d.y) < 1.2, '在後門前面');
    assert.ok(findPath(w.map, Math.floor(b.x), Math.floor(b.y), ...van, 40000) || findPath(w.map, Math.floor(b.x), Math.floor(b.y), Math.floor(w.player.x), Math.floor(w.player.y), 40000));
  }
  assert.ok(objectives(w).some(([s]) => s.startsWith('鑽開運鈔車的後門（1/')));
});

test('警察局：證物室要門禁卡；11 個證物櫃（1 櫃關鍵證物、6 櫃證物、其他空的，每局不一樣）；值班的是警察，警報響了 12 秒就到', () => {
  const L = HEIST_LAYOUTS.heist_police;
  const where = new Set();
  for (const seed of [1, 2, 3, 4]) {
    const w = heist('heist_police', {}, seed);
    const p = w.player;
    const from = [Math.floor(p.x), Math.floor(p.y)];
    const ks = w.hs.lockers;
    assert.equal(ks.length, 11);
    assert.equal(ks.filter((k) => k.bag === 'file').length, L.lockers.file);
    assert.equal(ks.filter((k) => k.bag === 'evidence').length, L.lockers.evidence);
    where.add(ks.findIndex((k) => k.bag === 'file'));
    for (const k of ks) assert.equal(w.map.getBlock(k.x, k.y), B.LOCKER);
    const near = (k) => [[0, 1], [0, -1], [1, 0], [-1, 0]].some(([dx, dy]) => free(w, k.x + dx, k.y + dy) && findPath(w.map, ...from, k.x + dx, k.y + dy, 40000));
    assert.ok(ks.every((k) => !near(k)), '證物室關著');
    assert.ok(tiles(w, B.GUNRACK).every((k) => !near(k)), '槍械室在證物室裡面');
    assert.ok(w.hs.card && findPath(w.map, ...from, Math.floor(w.hs.card.x), Math.floor(w.hs.card.y), 40000), '走得到門禁卡');
    assert.ok(tiles(w, B.RECORDS).every(near), '走得到檔案室的電腦');
    const safe = w.hs.drills.find((d) => d.kind === 'safe');
    assert.ok(safe && findPath(w.map, ...from, Math.floor(safe.x), Math.floor(safe.y), 40000), '走得到局長的保險櫃');
    openCardDoors(w);
    assert.ok(ks.every(near) && tiles(w, B.GUNRACK).every(near), '打開門禁門：每一櫃、每一架都走得到');
    const guards = w.entities.filter((e) => e.type === 'guard');
    assert.equal(guards.length, L.guards + 1); // 0.74：巡邏的 + 值班室看監視器的
    assert.ok(guards.every((e) => e.name === '值班警察'));
  }
  assert.ok(where.size > 1, '關鍵證物每局在不同櫃');
  const w = heist('heist_police');
  soundAlarm(w);
  assert.equal(w.hs.timer, 12, '警察 12 秒就到');
  assert.ok(objectives(heist('heist_police')).some(([s]) => s.includes('局長辦公室、更衣室、值班台')));
  assert.equal(heist('heist_bank').hs.lockers.length, 0, '其他地圖沒有證物櫃');
});

test('警察局：檔案室的電腦查出關鍵證物（標出來）；證物櫃按住 E 打開（空的、證物）；手上有袋子拿到的放地上；槍械架的武器箱很重不能跑', () => {
  const w = heist('heist_police');
  const p = w.player;
  only(w);
  w.hs.looped = true;
  openCardDoors(w);
  const rec = tiles(w, B.RECORDS)[0];
  standAt(w, p, rec.x, rec.y);
  const t = heistTargets(w, p).find((q) => q.kind === 'hsfile');
  assert.ok(t);
  assert.ok(promptText(t, w).includes('查檔案'));
  assert.ok(objectives(w).some(([s]) => s.includes('檔案室的電腦')));
  const ev = hold(w, secs(EVIDENCE.records) + 2);
  assert.ok(w.hs.fileKnown && ev.some((x) => x.type === 'hsFile'), '查到了');
  assert.ok(!heistTargets(w, p).some((q) => q.kind === 'hsfile'), '查過就不用再查');
  assert.ok(objectives(w).some(([s]) => s.includes('打開標出來的證物櫃')));
  const file = fileLocker(w);
  standAt(w, p, file.x, file.y);
  assert.ok(heistTargets(w, p).some((q) => q.kind === 'hslocker' && q.file), '提示：關鍵證物在這一櫃');
  // 空的、證物
  const empty = w.hs.lockers.find((k) => !k.bag);
  standAt(w, p, empty.x, empty.y);
  const e1 = hold(w, secs(EVIDENCE.locker) + 2);
  assert.equal(w.map.getBlock(empty.x, empty.y), B.LOCKER_OPEN);
  assert.ok(e1.some((x) => x.type === 'hsLocker' && x.kind === 0), '空的');
  assert.equal(p.hsBag, null);
  const ev2 = w.hs.lockers.find((k) => k.bag === 'evidence');
  standAt(w, p, ev2.x, ev2.y);
  hold(w, secs(EVIDENCE.locker) + 2);
  const carried = w.hs.bags.find((b) => b.id === p.hsBag);
  assert.equal(carried?.kind, 'evidence', '背起證物');
  standAt(w, p, file.x, file.y);
  const e3 = hold(w, secs(EVIDENCE.locker) + 2);
  assert.ok(e3.some((x) => x.type === 'hsLocker' && x.kind === BAG_KINDS.indexOf('file') + 1));
  const fb = w.hs.bags.find((b) => b.kind === 'file');
  assert.ok(fb && fb.carrier === null, '手上有袋子：關鍵證物放地上');
  assert.equal(fileLocker(w), null);
  assert.ok(objectives(w).some(([s, done]) => s === '拿到關鍵證物了' && done));
  // 槍械架
  const v = heist('heist_police');
  only(v);
  openCardDoors(v);
  const rack = tiles(v, B.GUNRACK)[1];
  standAt(v, v.player, rack.x, rack.y);
  const rt = heistTargets(v, v.player).find((q) => q.kind === 'hsrack');
  assert.ok(rt && promptText(rt, v).includes('很重'));
  hold(v, secs(EVIDENCE.rack) + 2);
  assert.equal(v.map.getBlock(rack.x, rack.y), B.GUNRACK_EMPTY);
  assert.equal(v.hs.bags.find((b) => b.id === v.player.hsBag)?.kind, 'guns');
  run(v, 1);
  assert.equal(v.player.hsNoSprint, true, '武器箱不能跑');
  assert.ok(v.player.hsSpeed < 0.8);
  assert.ok(objectives(v).some(([s]) => s.startsWith('拿武器箱（1/3')));
  assert.ok(['hslocker', 'hsrack', 'hsfile'].every((k) => HOLD_KINDS.includes(k)));
  assert.equal(BAGS.guns.sprint, false);
});

test('結算的統計：打倒幾個（特殊警察另外算）、搬上車（丟上車算丟的人）、倒地、被抓、扶人、平民；中途離開又回來接著算；錢怎麼算的', () => {
  const w = heist('heist_bank');
  const p = w.player;
  const civ = w.entities.find((e) => e.civ);
  inStep(w, () => dealDamage(w, civ, 999, p, WEAPONS.smg_worn));
  assert.equal(p.hsStats.v, 1, '殺了平民');
  only(w);
  soundAlarm(w);
  const q = addPlayer(w, { name: '隊友', heist: { ...STARTER } });
  q.hsMasked = true;
  const cop = spawnEnemy(w, 'cop', p.x + 3, p.y, 0);
  const shield = spawnEnemy(w, 'hshield', p.x + 3, p.y + 1, 0);
  Object.assign(cop, { police: true });
  Object.assign(shield, { police: true });
  inStep(w, () => {
    dealDamage(w, cop, 9999, p, WEAPONS.smg_worn);
    dealDamage(w, shield, 9999, p, WEAPONS.smg_worn);
  });
  assert.deepEqual([p.hsStats.k, p.hsStats.s], [2, 1], '打倒 2 個，1 個是特殊警察');
  // 倒地、扶人
  const shooter = spawnEnemy(w, 'cop', q.x + 5, q.y, 0);
  q.hsArmor = 0;
  dealDamage(w, q, 9999, shooter, WEAPONS.smg_worn);
  assert.ok(q.downed);
  assert.equal(q.hsStats.d, 1);
  revive(w, q, p);
  assert.equal(p.hsStats.r, 1, '扶起隊友');
  // 被抓
  q.hsDowns = q.hsDownMax;
  q.hsArmor = 0;
  inStep(w, () => dealDamage(w, q, 9999, shooter, WEAPONS.smg_worn));
  assert.ok(q.dead);
  assert.equal(q.hsStats.c, 1, '被抓');
  // 搬上車：背上車的、丟進去的
  const z = w.hs.van.zone;
  const zx = (z.x0 + z.x1) / 2;
  const zy = (z.y0 + z.y1) / 2;
  const b1 = w.hs.bags[0];
  Object.assign(b1, { carrier: p.id, x: p.x, y: p.y });
  p.hsBag = b1.id;
  put(p, zx, zy);
  run(w, 2);
  assert.equal(p.hsStats.b, 1, '背上車');
  const b2 = w.hs.bags[0];
  Object.assign(b2, { carrier: p.id, x: p.x, y: p.y });
  p.hsBag = b2.id;
  put(p, zx - 3, zy);
  throwBag(w, p, zx, zy);
  run(w, secs(1));
  assert.equal(securedCount(w.hs), 2);
  assert.equal(p.hsStats.b, 2, '丟上車也算');
  // 中途離開又回來：接著算
  const before = { ...p.hsStats };
  const r = addPlayer(w, { name: '路人', heist: { ...STARTER } });
  r.hsStats.k = 7;
  removePlayer(w, r.id);
  const back = addPlayer(w, { name: '路人', heist: { ...STARTER } });
  assert.equal(back.hsStats.k, 7, '回來接著算');
  // 倒地的時候離開：算被抓（統計也 +1）
  back.hsArmor = 0;
  dealDamage(w, back, 9999, shooter, WEAPONS.smg_worn);
  assert.ok(back.downed && !back.dead);
  removePlayer(w, back.id);
  const again = addPlayer(w, { name: '路人', heist: { ...STARTER } });
  assert.equal(again.hsStats.c, 1, '倒地的時候離開算被抓');
  assert.ok(again.dead, '回來還是被抓');
  removePlayer(w, again.id);
  // 結束：結果裡有統計，錢的算法和 heistPay 一樣
  w.hs.civKilled = 1;
  const parts = payParts(w);
  assert.equal(parts.base, BAGS[b1.kind].value + BAGS[b2.kind].value);
  assert.deepEqual([parts.allOut, parts.stealth, parts.civ], [false, false, 1]);
  heistFinish(w, true);
  const st = p.result.stats;
  assert.ok(st && p.result.heist);
  assert.equal(st.pl.length, w.players.length);
  const mine = st.pl.find((row) => row[0] === p.name);
  assert.deepEqual(mine.slice(1, 1 + STAT_KEYS.length), STAT_KEYS.map((k) => before[k]));
  assert.equal(mine[1 + STAT_KEYS.length], p.id, '最後一個是 id（找自己那一列）');
  assert.equal(st.why, ALARM_WHY.indexOf(w.hs.why), '警報為什麼響（平民看到屍體）');
  assert.equal(w.hs.why, 'body');
  assert.equal(st.civ, 1);
  assert.equal(st.all, 0, '有人被抓：沒有 10%');
  assert.equal(st.base, parts.base);
  assert.ok(st.t >= 0 && st.w === 0);
  assert.equal(p.result.pay, heistPay(w));
  const line = payLine(st, true, p.result.pay);
  assert.ok(line.includes('殺了 1 個平民 −5%') && line.endsWith(`＝ ${p.result.pay.toLocaleString()} 元`), line);
  assert.ok(!line.includes('沒響警報'));
  assert.ok(payLine({ ...st, why: -1, all: 1, civ: 0, df: 1 }, true, 1).includes(`大家都上車 +10% → 沒響警報 +30% → 困難 ×${DIFFS[1].pay}`));
  assert.ok(payLine(st, false, 0).includes('任務失敗'));
  assert.ok(XP.win.heist_truck > 0 && XP.win.heist_police > XP.win.heist_bank);
  assert.ok(HEIST.allOut > 0 && STEALTH.bonus > 0);
});

test('連線：檔案室查過了、結算的統計送給加入的人（每個數字都檢查）；新的事件；房間清單有運鈔車、警察局', () => {
  const CODE = '686868';
  const srv = new GameServer({ seed: 12, code: CODE });
  const open = () => {
    const c = { inbox: [] };
    c.link = srv.connect((t) => c.inbox.push(JSON.parse(t)), () => {});
    c.say = (m) => srv.message(c.link, JSON.stringify(m));
    c.last = (t) => [...c.inbox].reverse().find((m) => m.t === t);
    return c;
  };
  assert.ok(srv.rooms.has('heist_truck') && srv.rooms.has('heist_police'));
  const a = open();
  a.say({ t: 'hello', v: GAME_VERSION, code: CODE, name: '房長', room: 'heist_police' });
  const b = open();
  b.say({ t: 'hello', v: GAME_VERSION, code: CODE, name: '隊員', room: 'heist_police' });
  srv.tick();
  b.say({ t: 'ready', on: true });
  srv.tick();
  a.say({ t: 'start' });
  srv.tick();
  const world = srv.rooms.get('heist_police').world;
  const pa = a.link.sess.player;
  world.hs.fileKnown = true;
  pa.hsStats.k = 5;
  for (let i = 0; i < 3; i++) srv.tick();
  const w0 = a.last('w');
  const mirror = createMirror(w0.seed, w0.id, w0.mapId);
  assert.equal(mirror.hs.lockers.length, 11, '證物櫃照種子自己算');
  assert.deepEqual(mirror.hs.lockers.map((k) => k.bag), world.hs.lockers.map((k) => k.bag));
  applySnapshot(mirror, a.last('s'));
  assert.equal(mirror.hs.fileKnown, true);
  assert.ok(fileLocker(mirror));
  world.hs.secured.file = 1;
  world.hs.secured.evidence = 3;
  heistFinish(world, true);
  for (let i = 0; i < 3; i++) srv.tick();
  const snap = a.last('s');
  applySnapshot(mirror, snap);
  const st = mirror.player.result?.stats;
  assert.ok(st, '結果裡有統計');
  const row = st.pl.find((r) => r[0] === '房長');
  assert.equal(row[1], 5);
  assert.equal(row[1 + STAT_KEYS.length], mirror.player.id, '加入的人自己的名字是「你」：照 id 找自己那一列');
  assert.equal(mirror.player.name, '你');
  assert.deepEqual([st.sec[BAG_KINDS.indexOf('file')], st.sec[BAG_KINDS.indexOf('evidence')]], [1, 3]);
  assert.equal(st.base, BAGS.file.value + 3 * BAGS.evidence.value);
  applySnapshot(mirror, { ...snap, hs: { ...snap.hs, fk: 'yes' } });
  assert.equal(mirror.hs.fileKnown, false);
  // 亂送的統計
  const bad = cleanHeistStats({ t: -5, w: 1e9, why: 99, sec: ['x', 1e9], base: 1e12, all: 2, civ: -1, df: 9, pl: [[{}, 1e9, -3, 'a'], 'x', ...Array.from({ length: 20 }, () => ['人', 1, 1, 1, 1, 1, 1, 1])] });
  assert.deepEqual([bad.t, bad.w, bad.why, bad.sec[0], bad.sec[1], bad.base, bad.all, bad.civ, bad.df], [0, 999, -1, 0, 999, 1e8, 0, 0, 0]);
  assert.equal(bad.sec.length, BAG_KINDS.length);
  assert.equal(bad.pl.length, 8);
  assert.deepEqual(bad.pl[0].slice(1), [9999, 0, 0, 0, 0, 0, 0, -1]);
  assert.equal(cleanHeistStats({ pl: [['a', 1, 1, 1, 1, 1, 1, 1, 7.5]] }).pl[0][8], -1);
  assert.equal(typeof bad.pl[0][0], 'string');
  assert.equal(cleanHeistStats('x'), null);
  assert.equal(cleanHeistStats([1]), null);
  // 事件
  const ev = cleanEvents([{ type: 'hsLocker', id: 1, kind: 9, x: 3, y: 3 }, { type: 'hsFile', id: 'x' }, { type: 'hsOpen', x: 1, y: 1, kind: 3 }], 70, 54);
  assert.deepEqual(ev.map((x) => x.type), ['hsLocker', 'hsFile', 'hsOpen']);
  assert.equal(ev[1].id, -1);
  assert.equal(ev[2].kind, 3);
});

test('審查修正：衝撞撞死的警察也算打倒；沒有門禁卡按 E 的提示照地圖寫', () => {
  const w = heist('heist_bank', { skills: { e_sg: 2, e_mule: 2, e_ammo: 2, e_heavy: 2, e_throw: 2, e_shove: 2 } }); // 第 3 層要先點 10 點
  const p = w.player;
  only(w);
  soundAlarm(w);
  assert.equal(p.hsMods.shove, 3);
  const cop = spawnEnemy(w, 'cop', p.x + 0.7, p.y, Math.PI);
  Object.assign(cop, { police: true, frozen: true, hp: 10 });
  p.sprinting = true;
  inStep(w, () => {});
  assert.ok(cop.dead, '撞死了');
  assert.equal(p.hsStats.k, 1, '衝撞撞死的也算');
  const v = heist('heist_police');
  only(v);
  const door = tiles(v, B.CARDDOOR)[0];
  standAt(v, v.player, door.x, door.y);
  const ev = run(v, 2, { ...emptyInput(), interactPressed: true });
  const note = ev.find((x) => x.type === 'notice');
  assert.ok(note && note.text.includes('局長辦公室、更衣室、值班台'), note?.text);
});
