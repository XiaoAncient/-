import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, emptyInput, addPlayer, spawnEnemy } from '../src/sim/world.js';
import { dealDamage } from '../src/sim/combat.js';
import { findPath } from '../src/sim/pathfind.js';
import { B } from '../src/sim/tiles.js';
import { WEAPONS } from '../src/data/items.js';
import { ENEMIES } from '../src/data/enemies.js';
import { STARTER, STEALTH, XP, DIFFS, HEIST, POLICE, SPECIALS, TASER, CLOAKER, HOSTAGE, HEIST_LAYOUTS, HOLD_KINDS, cleanDiff, cleanHeistSave } from '../src/data/heist.js';
import { soundAlarm, setHeistDiff, policeCap, heistPay, heistTargets, objectives, specialMix } from '../src/sim/heist.js';
import { shieldBlocks } from '../src/sim/copspecial.js';
import { TEST_ENEMIES } from '../src/sim/testroom.js';
import { GameServer } from '../src/net/server.js';
import { createMirror, applySnapshot, cleanRooms, cleanLobby } from '../src/net/client.js';
import { encodeEntity } from '../src/net/host.js';
import { cleanEvents } from '../src/net/events.js';
import { GAME_VERSION, SIM_DT } from '../src/config.js';

// 0.67：搶劫模式的特殊警察（盾牌、電擊、隱形人、推土機）、人質（換回被抓的隊友、喘息久一點）、難度、公司大樓

const secs = (s) => Math.ceil(s / SIM_DT);
const run = (w, n = 1, inp = emptyInput()) => {
  const e0 = w.events.length;
  for (let i = 0; i < n; i++) stepWorld(w, inp);
  return w.events.slice(e0);
};
const heist = (map = 'heist_bank', pick = {}, seed = 4242) => {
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
const civs = (w) => w.entities.filter((e) => e.civ && !e.dead);
const free = (w, x, y) => !w.map.isSolid(Math.floor(x), Math.floor(y));
const LOBBY = [30.5, 22.5]; // 銀行大廳
// 警報響了的銀行大廳：只有自己和 type 這個特殊警察（站在 dx 格外，面向你）
function vs(type, dx = 5, pick = {}) {
  const w = heist('heist_bank', pick);
  only(w);
  soundAlarm(w);
  const p = w.player;
  put(p, ...LOBBY, LOBBY[0] + dx, LOBBY[1]);
  const e = spawnEnemy(w, type, LOBBY[0] + dx, LOBBY[1], Math.PI);
  e.police = true;
  return { w, p, e };
}

test('難度：警察打人更痛、更多血、更多人、來得更快；錢、經驗更多；潛入被發現得更快；存檔等級不夠換成普通', () => {
  assert.equal(DIFFS.length, 4);
  assert.deepEqual([cleanDiff(3), cleanDiff(4), cleanDiff(-1), cleanDiff('2'), cleanDiff(1.5)], [3, 0, 0, 0, 0]);
  const w = heist('heist_bank');
  assert.equal(w.hs.diff, 0, '一開始是普通');
  setHeistDiff(w, 99);
  assert.equal(w.hs.diff, 0, '不認得的換成普通');
  // 傷害（扣護甲條）
  const hit = (d) => {
    const v = heist('heist_bank');
    setHeistDiff(v, d);
    const p = v.player;
    p.hsArmor = p.hsArmorMax = 999;
    dealDamage(v, p, 10, v.entities.find((e) => e.type === 'guard'), WEAPONS.pistol_service);
    return 999 - p.hsArmor;
  };
  assert.ok(Math.abs(hit(0) - 10 * DIFFS[0].copDmg) < 1e-6 && Math.abs(hit(3) - 10 * DIFFS[3].copDmg) < 1e-6, '超殺打得比普通痛');
  // 場上最多幾個警察
  assert.ok(policeCap(1, 1, 3) > policeCap(1, 1, 0));
  assert.equal(policeCap(1, 1), policeCap(1, 1, 0));
  // 警察的生命：照難度
  const c = heist('heist_bank');
  setHeistDiff(c, 3);
  only(c);
  soundAlarm(c);
  Object.assign(c.hs, { phase: 'assault', wave: 1, timer: 60, spawnT: 0 });
  run(c, 1);
  const cop = c.entities.find((e) => e.police && !e.sniper);
  assert.ok(cop, '來了一個警察');
  assert.equal(cop.maxHp, Math.round(ENEMIES[cop.type].hp * DIFFS[3].hp * HEIST.copHp)); // 0.69：一般警察的生命 × copHp
  assert.ok(Math.abs(c.hs.spawnT - POLICE.every[0] * DIFFS[3].every) < 0.5, '來得比較快');
  // 錢、經驗
  const pay = (d) => {
    const v = heist('heist_bank');
    setHeistDiff(v, d);
    v.hs.secured.money = 4;
    soundAlarm(v);
    return heistPay(v);
  };
  assert.equal(pay(2), Math.round(pay(0) * DIFFS[2].pay));
  const x = heist('heist_jewelry');
  setHeistDiff(x, 1);
  x.hs.secured.jewel = 3;
  const z = x.hs.van.zone;
  put(x.player, z.x0 + 1.5, z.y0 + 1.5);
  run(x, secs(4));
  assert.ok(x.hs.over?.won);
  assert.equal(x.player.result.xp, Math.round((3 * XP.bag + XP.win.heist_jewelry + STEALTH.xp) * DIFFS[1].xp), '經驗 × 難度');
  // 潛入：監視器看得快
  const cam = (d) => {
    const v = heist('heist_bank');
    setHeistDiff(v, d);
    for (const e of v.entities) if (e.kind === 'npc') e.frozen = true;
    const k = v.hs.cams[0];
    put(v.player, k.x + Math.cos(k.base) * 4, k.y + Math.sin(k.base) * 4);
    run(v, secs(0.5));
    return k.detect;
  };
  const r = cam(3) / cam(0);
  assert.ok(Math.abs(r - DIFFS[3].detect) < 0.12, `被發現得快（${r.toFixed(2)}）`);
  // 存檔
  assert.equal(cleanHeistSave({ xp: 0, diff: 3 }).diff, 0, '等級不夠：普通');
  assert.equal(cleanHeistSave({ xp: 1e7, diff: 3 }).diff, 3);
  assert.equal(cleanHeistSave({ diff: 'x' }).diff, 0);
});

test('特殊警察：第幾波開始來、場上最多幾個（難度高的早幾波、多一個）；測試房間叫得出來', () => {
  const w = heist('heist_bank');
  soundAlarm(w);
  only(w);
  const mix = (wave) => {
    w.hs.wave = wave;
    return Object.keys(specialMix(w)).sort();
  };
  assert.deepEqual(mix(1), [], '普通第 1 波沒有');
  assert.deepEqual(mix(2), ['hshield', 'htaser']);
  assert.deepEqual(mix(3), ['hcloaker', 'hdozer', 'hshield', 'htaser']);
  spawnEnemy(w, 'hdozer', 30.5, 22.5);
  assert.ok(!mix(3).includes('hdozer'), `推土機最多 ${SPECIALS.hdozer.max} 台`);
  setHeistDiff(w, 3);
  assert.ok(mix(3).includes('hdozer'), '超殺多一台');
  assert.deepEqual(mix(1), ['hcloaker', 'hdozer', 'hshield', 'htaser'], '超殺第 1 波就有');
  setHeistDiff(w, 1);
  assert.deepEqual(mix(1), ['hshield', 'htaser'], '困難早一波');
  for (const t of ['hshield', 'htaser', 'hcloaker', 'hdozer']) assert.ok(TEST_ENEMIES.includes(t), `測試房間叫得出 ${t}`);
  // 推土機：很多血、5 級甲、面罩、走得慢、大隻
  const d = spawnEnemy(w, 'hdozer', 33.5, 22.5);
  assert.deepEqual([d.maxHp, d.armor.cls, d.helmet.cls, d.moveMul, d.radius], [600, 5, 4, 0.7, 0.42]);
  assert.equal(spawnEnemy(w, 'hcloaker', 34.5, 22.5).quietMul < 1, true, '隱形人腳步很輕');
});

test('盾牌特警：正面打來的子彈擋掉（穿甲 4 以上打得穿），從後面打有效', () => {
  const { w, p, e } = vs('hshield', 4);
  e.frozen = true;
  assert.ok(shieldBlocks(e, { dx: 1, dy: 0, pen: 3 }), '正面');
  assert.ok(!shieldBlocks(e, { dx: 1, dy: 0, pen: 4 }), '穿甲 4 打得穿');
  assert.ok(!shieldBlocks(e, { dx: 0, dy: 1, pen: 1 }), '從旁邊');
  assert.ok(!shieldBlocks(e, { dx: -1, dy: 0, pen: 1 }), '從後面');
  run(w, 10);
  const ev = run(w, 40, { ...emptyInput(), firePressed: true, fireHeld: true, aimX: e.x, aimY: e.y });
  assert.ok(ev.some((x) => x.type === 'hsShield'), '鏘');
  assert.equal(e.hp, e.maxHp, '正面打不到');
  put(p, e.x + 4, e.y, e.x, e.y);
  run(w, 40, { ...emptyInput(), firePressed: true, fireHeld: true, aimX: e.x, aimY: e.y });
  assert.ok(e.hp < e.maxHp, '從後面打得到');
});

test('電擊特警：舉槍、電到不能走、護甲一直掉，幾秒後倒地；打倒他、閃到他就放開', () => {
  const a = vs('htaser', 5);
  const ev = [];
  for (let i = 0; i < secs(3) && !a.p.hsTased; i++) ev.push(...run(a.w, 1));
  assert.ok(a.p.hsTased, '電到了');
  assert.ok(ev.some((x) => x.type === 'hsTaseW') && ev.some((x) => x.type === 'hsTase' && x.id === a.p.id));
  const x0 = a.p.x;
  const ar = a.p.hsArmor;
  run(a.w, 30, { ...emptyInput(), moveX: -1 });
  assert.ok(Math.abs(a.p.x - x0) < 0.01, '不能走');
  assert.ok(a.p.hsArmor < ar, '護甲一直掉');
  const tase = encodeEntity(a.e).tz;
  assert.deepEqual(tase, [a.p.id, 2], '連線：電誰');
  dealDamage(a.w, a.e, 9999, a.p, WEAPONS.pistol_service);
  run(a.w, 2);
  assert.ok(!a.p.hsTased, '打倒他就放開');
  run(a.w, 30, { ...emptyInput(), moveX: -1 });
  assert.ok(a.p.x < x0 - 0.3, '可以走了');
  // 電滿：倒地
  const b = vs('htaser', 5);
  for (let i = 0; i < secs(3 + TASER.hold) && !b.p.downed; i++) run(b.w, 1);
  assert.ok(b.p.downed, `電 ${TASER.hold} 秒倒地`);
  assert.ok(!b.p.hsTased);
  // 閃光彈閃到他：放開
  const c = vs('htaser', 5);
  for (let i = 0; i < secs(3) && !c.p.hsTased; i++) run(c.w, 1);
  c.e.blindT = 2;
  run(c.w, 2);
  assert.ok(!c.p.hsTased && !c.e.tase, '閃到了就放開');
});

test('隱形人：悄悄靠近不開槍，衝過來一腳踢倒（不管護甲、生命），踢完跑開', () => {
  const { w, p, e } = vs('hcloaker', 9);
  const ev = [];
  for (let i = 0; i < secs(6) && !p.downed; i++) ev.push(...run(w, 1));
  assert.ok(p.downed && !p.dead, '一腳就倒地（護甲、生命是滿的也一樣）');
  const kick = ev.findIndex((x) => x.type === 'hsKick');
  assert.ok(ev.some((x) => x.type === 'hsCloak') && kick >= 0);
  assert.ok(!ev.slice(0, kick).some((x) => x.type === 'muzzle' && x.id === e.id), '靠近的時候不開槍');
  assert.equal(e.cloak.phase, 'flee', '踢完跑開');
  assert.ok(e.cloak.ready > w.time + CLOAKER.cooldown - 1);
  assert.equal(p.hsDowns, 1);
});

test('人質：警報響了把趴著的平民綁起來；手上的人質讓喘息久一點；有隊友被抓，按住 E 用人質換他回來', () => {
  const w = heist('heist_bank');
  const p = w.player;
  const mate = addPlayer(w, { name: '隊友', heist: STARTER });
  const c = civs(w).find((e) => !e.manager);
  only(w, [c]);
  soundAlarm(w);
  run(w, 1);
  assert.equal(c.civState, 'down', '警報響了：趴著');
  const at = [[0.8, 0], [-0.8, 0], [0, 0.8], [0, -0.8]].map(([dx, dy]) => [c.x + dx, c.y + dy]).find(([x, y]) => free(w, x, y));
  put(p, at[0], at[1], c.x, c.y);
  assert.ok(heistTargets(w, p).some((t) => t.kind === 'hstie'));
  assert.ok(!heistTargets(w, p).some((t) => t.kind === 'hstrade'), '沒有人被抓：不能換');
  hold(w, secs(STEALTH.tie) + 2);
  assert.equal(c.civState, 'tied', '綁成人質');
  run(w, 1);
  assert.equal(w.hs.hostages, 1);
  assert.ok(objectives(w).some(([t]) => t.startsWith('人質 1 個')));
  // 隊友被抓了
  Object.assign(mate, { dead: true, hp: 0 });
  run(w, 1);
  assert.equal(w.hs.custody, 1);
  assert.ok(heistTargets(w, p).some((t) => t.kind === 'hstrade'), '可以換');
  const ev = hold(w, secs(HOSTAGE.trade) + 2);
  assert.ok(ev.some((x) => x.type === 'hsTrade' && x.who === mate.id));
  assert.ok(!mate.dead && Math.hypot(mate.x - p.x, mate.y - p.y) < 4, '回來了，在你旁邊');
  assert.ok(!w.entities.includes(c), '人質放走了');
  run(w, 1);
  assert.equal(w.hs.hostages, 0);
  // 喘息：每個人質多幾秒
  const v = heist('heist_bank');
  const cs = civs(v).slice(0, 4);
  only(v, cs);
  soundAlarm(v);
  for (const e of cs) e.civState = 'tied';
  Object.assign(v.hs, { phase: 'assault', wave: 1, timer: 0.01 });
  run(v, 1);
  assert.equal(v.hs.phase, 'break');
  assert.ok(Math.abs(v.hs.timer - (v.hs.times.rest + HOSTAGE.max)) < 0.1, `最多多 ${HOSTAGE.max} 秒`);
});

test('公司大樓：門禁卡、機房的伺服器（駭客程式：很安靜、會斷線）、資料室的硬碟、CEO 的保險櫃；綁 CEO 問伺服器密碼', () => {
  for (const seed of [1, 2, 3]) {
    const w = heist('heist_tower', {}, seed);
    const L = HEIST_LAYOUTS.heist_tower;
    const hack = w.hs.drills.find((d) => d.kind === 'hack');
    const safe = w.hs.drills.find((d) => d.kind === 'safe');
    assert.ok(hack && safe && w.hs.card, '伺服器、保險櫃、門禁卡');
    assert.deepEqual([hack.need, safe.need], [L.drill.time, L.drill.safe]);
    assert.ok(w.hs.bags.length >= L.data[0] && w.hs.bags.length <= L.data[1] && w.hs.bags.every((b) => b.kind === 'data'));
    assert.ok(civs(w).some((e) => e.manager), 'CEO');
    const from = [Math.floor(w.player.x), Math.floor(w.player.y)];
    assert.ok(findPath(w.map, ...from, Math.floor(safe.x), Math.floor(safe.y), 40000), '走得到 CEO 的保險櫃');
    assert.equal(findPath(w.map, ...from, Math.floor(hack.x), Math.floor(hack.y), 40000), null, '機房要門禁卡');
  }
  const w = heist('heist_tower');
  const p = w.player;
  only(w);
  w.hs.looped = true;
  const hack = w.hs.drills.find((d) => d.kind === 'hack');
  put(p, hack.x, hack.y + 0.6, hack.x, hack.y);
  const ts = heistTargets(w, p);
  assert.ok(ts.some((t) => t.kind === 'hsdrill' && t.drill === 'hack'));
  hold(w, secs(2));
  assert.ok(hack.placed, '裝好駭客程式');
  const ev = run(w, secs(5));
  assert.ok(!ev.some((x) => x.type === 'noise' && x.noise.kind === 'generator'), '很安靜');
  assert.equal(w.hs.alarm, false);
  hack.jams = [];
  hack.t = hack.need - 0.01;
  const open = run(w, 2);
  assert.ok(hack.done && open.some((x) => x.type === 'hsOpen' && x.kind === 2), '資料室打開了');
  for (const t of hack.tiles) assert.equal(w.map.getBlock(t.x, t.y), B.NONE);
  assert.ok(objectives(w).some(([t, done]) => t === '資料室打開了' && done));
  // 綁 CEO 問密碼：伺服器輸入密碼就開
  const v = heist('heist_tower');
  only(v);
  v.hs.code = true;
  const h2 = v.hs.drills.find((d) => d.kind === 'hack');
  put(v.player, h2.x, h2.y + 0.6, h2.x, h2.y);
  assert.ok(heistTargets(v, v.player).some((t) => t.kind === 'hsvault'), '知道密碼：輸入');
  hold(v, secs(STEALTH.vault) + 2);
  assert.ok(h2.done);
  assert.ok(objectives(heist('heist_tower')).some(([t]) => t.includes('保全室、CEO、秘書')));
});

test('連線：房長在大廳選難度（別人、開始之後不行）；畫面狀態送難度、人質、被電擊；房間清單有公司大樓和難度；加入的人只收合理的數字', () => {
  const CODE = '676767';
  const srv = new GameServer({ seed: 11, code: CODE });
  const open = () => {
    const c = { inbox: [] };
    c.link = srv.connect((t) => c.inbox.push(JSON.parse(t)), () => {});
    c.say = (m) => srv.message(c.link, JSON.stringify(m));
    c.last = (t) => [...c.inbox].reverse().find((m) => m.t === t);
    return c;
  };
  const a = open();
  a.say({ t: 'hello', v: GAME_VERSION, code: CODE, name: '房長', room: 'heist_tower' });
  const b = open();
  b.say({ t: 'hello', v: GAME_VERSION, code: CODE, name: '隊員', room: 'heist_tower' });
  srv.tick();
  const room = srv.rooms.get('heist_tower');
  a.say({ t: 'diff', d: 2 });
  b.say({ t: 'diff', d: 3 });
  srv.tick();
  assert.equal(room.world.hs.diff, 2, '只有房長能選');
  assert.equal(cleanLobby(a.last('lobby')).diff, 2, '大廳看得到');
  b.say({ t: 'ready', on: true });
  srv.tick();
  a.say({ t: 'start' });
  a.say({ t: 'diff', d: 0 });
  srv.tick();
  assert.equal(room.world.hs.diff, 2, '開始之後不能改');
  const q = open();
  q.say({ t: 'info', v: GAME_VERSION, code: CODE });
  const info = cleanRooms(q.last('i').rooms).find((r) => r.id === 'heist_tower');
  assert.ok(info, '房間清單有公司大樓');
  assert.equal(info.hd, 2);
  // 畫面狀態
  const world = room.world;
  const pa = a.link.sess.player;
  soundAlarm(world);
  const t = spawnEnemy(world, 'htaser', pa.x + 3, pa.y, Math.PI);
  Object.assign(t, { police: true, frozen: true, tase: { phase: 'zap', t: 0, id: pa.id } });
  pa.hsTased = { by: t.id };
  for (let i = 0; i < 3; i++) srv.tick();
  const snap = a.last('s');
  assert.equal(snap.hs.df, 2);
  assert.equal(snap.me.tz, 1);
  const w = a.last('w');
  const mirror = createMirror(w.seed, w.id, w.mapId);
  applySnapshot(mirror, snap);
  assert.equal(mirror.hs.diff, 2);
  assert.ok(mirror.player.hsTased, '自己被電擊（不能走）');
  const mt = mirror.entities.find((e) => e.id === t.id);
  assert.ok(mt && mt.tase?.phase === 'zap' && mt.tase.id === pa.id, '看得到電誰');
  applySnapshot(mirror, { ...snap, hs: { ...snap.hs, df: 99, hg: 1e9, cu: -3 }, me: { ...snap.me, tz: 'x' }, e: (snap.e ?? []).map((o) => (o.id === t.id ? { ...o, tz: ['a', 2] } : o)) });
  assert.deepEqual([mirror.hs.diff, mirror.hs.hostages, mirror.hs.custody], [0, 99, 0]);
  assert.equal(mirror.player.hsTased, null);
  assert.deepEqual(cleanLobby({ diff: 7 }).diff, 0);
  // 事件
  const ev = cleanEvents([{ type: 'hsTase', id: 1, by: 2, x: 3, y: 3 }, { type: 'hsKick', id: 1, by: 2, x: 3, y: 3 }, { type: 'hsShield', x: 1, y: 1 }, { type: 'hsTrade', id: 1, who: 'x', x: 2, y: 2 }, { type: 'hsCloak', id: 2, x: 2, y: 2 }, { type: 'hsTaseW', id: 2, x: 1, y: 1 }, { type: 'hsOpen', x: 1, y: 1, kind: 2 }], 76, 52);
  assert.deepEqual(ev.map((x) => x.type), ['hsTase', 'hsKick', 'hsShield', 'hsTrade', 'hsCloak', 'hsTaseW', 'hsOpen']);
  assert.equal(ev[3].who, -1);
  assert.equal(ev[6].kind, 2);
  assert.ok(HOLD_KINDS.includes('hstrade'));
});

test('審查修正：被電擊不能按住 E；飛踢不管鋼鐵意志；兩個電擊特警不會一起電；隱形人踢完真的跑開；輸入密碼打開照種類提示；倒地、被抓回來電擊清掉', () => {
  // 被電擊：按住 E 綁不了人
  const w = heist('heist_bank');
  const c = civs(w).find((e) => !e.manager);
  only(w, [c]);
  soundAlarm(w);
  run(w, 1);
  const p = w.player;
  const at = [[0.8, 0], [-0.8, 0], [0, 0.8], [0, -0.8]].map(([dx, dy]) => [c.x + dx, c.y + dy]).find(([x, y]) => free(w, x, y));
  put(p, at[0], at[1], c.x, c.y);
  const t = spawnEnemy(w, 'htaser', p.x, p.y, 0);
  Object.assign(t, { frozen: true, police: true, tase: { phase: 'zap', t: 0, id: p.id } });
  p.hsTased = { by: t.id };
  hold(w, secs(STEALTH.tie) + 2);
  assert.equal(c.civState, 'down', '被電擊：綁不了');
  dealDamage(w, t, 9999, p, WEAPONS.pistol_service);
  hold(w, secs(STEALTH.tie) + 2);
  assert.equal(c.civState, 'tied', '放開了就能綁');
  // 鋼鐵意志精通（護甲打光那一下不扣血）：飛踢照樣倒
  const k = vs('hcloaker', 9);
  k.p.hsMods = { ...k.p.hsMods, overflow: 1 };
  for (let i = 0; i < secs(6) && !k.p.downed; i++) run(k.w, 1);
  assert.ok(k.p.downed, '飛踢不管護甲');
  // 兩個電擊特警：同時只有一個在電
  const a = vs('htaser', 5);
  const t2 = spawnEnemy(a.w, 'htaser', LOBBY[0] + 5, LOBBY[1] + 1.2, Math.PI);
  t2.police = true;
  for (let i = 0; i < secs(3) && !a.p.hsTased; i++) run(a.w, 1);
  run(a.w, secs(1));
  assert.equal([a.e, t2].filter((e) => e.tase?.phase === 'zap').length, 1, '只有一個在電');
  // 隱形人踢完跑開（隊友在旁邊也不會走過去）
  const b = vs('hcloaker', 9);
  const mate = addPlayer(b.w, { name: '隊友', heist: STARTER });
  put(mate, LOBBY[0] - 2, LOBBY[1] + 1);
  for (let i = 0; i < secs(6) && !b.p.downed && !mate.downed; i++) run(b.w, 1);
  assert.equal(b.e.cloak.phase, 'flee');
  const d0 = Math.hypot(b.e.x - mate.x, b.e.y - mate.y);
  run(b.w, secs(CLOAKER.flee - 0.5));
  assert.ok(Math.hypot(b.e.x - mate.x, b.e.y - mate.y) > d0, '跑開，不是去找隊友');
  // 輸入金庫密碼打開：提示照種類（金庫門）
  const v = heist('heist_bank');
  only(v);
  v.hs.code = true;
  const vault = v.hs.drills.find((d) => d.kind === 'vault');
  put(v.player, vault.x, vault.y + 0.6, vault.x, vault.y);
  const ev = hold(v, secs(STEALTH.vault) + 2);
  assert.ok(ev.some((x) => x.type === 'hsOpen' && x.kind === 0));
  // 倒地：電擊清掉
  const d = heist('heist_bank');
  const q = d.player;
  q.hsTased = { by: 12345 };
  q.hsArmor = 0;
  dealDamage(d, q, 9999, d.entities.find((e) => e.type === 'guard'), WEAPONS.pistol_service);
  assert.ok(q.downed && !q.hsTased);
});
