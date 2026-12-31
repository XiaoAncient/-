// 第一人稱的 G胖的私密箱箱：保險箱裡撿、安全屋裡買鑰匙開，開出來的刀
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { CASE, JUNK, KNIVES, RARES } from '../demo/fps/fitems.js';
import { REEL, casesOf, hideCases, keyPrice, oddsOf, openCase, openNo, reelAt, reelOf, rollCase } from '../demo/fps/fcase.js';
import { createSafe, createWorld, emptyCmd } from '../demo/fps/fsim.js';
import { FpsHost } from '../demo/fps/fhost.js';
import { greeting, importSave, load } from '../demo/fps/fcamp.js';
import { BITS, caseBits, caseGeo } from '../demo/fps/fknives.js';
import { FLIPS, STANCE } from '../demo/fps/fflips.js';
import { trickPose } from '../demo/fps/ftricks.js';
import { meleeGeo } from '../demo/fps/fblades.js';
import { Parts, drawViewMelee } from '../demo/fps/fmodel.js';
import { hasPic } from '../demo/fps/ficons.js';
import { GIFT, INTRO, REMARK } from '../demo/fps/fcaseui.js';
import { NET, TUNE } from '../demo/fps/fdata.js';
import { Mirror } from '../demo/fps/fmirror.js';
import { cleanEvent } from '../demo/fps/fproto.js';
import { GAME_VERSION } from '../src/config.js';
import { createMirror } from '../src/net/client.js';
import { ITEMS, MELEE } from '../src/data/items.js';
import { capacity, makeItem } from '../src/sim/inventory.js';
import { newProfile, stashSlots } from '../src/sim/profile.js';
import { syncProfile } from '../src/sim/safehouse.js';
import { usedSlots } from '../src/sim/stash.js';

const boxes = (w) => w.containers.flatMap((c) => c.items.filter((i) => i.id === CASE.id).map(() => c));
const home = (n = 1, money = 20000) => {
  const profile = newProfile();
  profile.money = money;
  const w = createSafe(profile, 5);
  for (let i = 0; i < n; i++) w.stash.items.push(makeItem(w, CASE.id));
  return { w, profile };
};
// 依序給這幾個數字的亂數
const seq = (...list) => () => list.shift();

test('開箱：每個保險箱 20% 有一箱，別的地方沒有；同一局每次都一樣，連線的房主也有', () => {
  let safes = 0;
  let n = 0;
  for (let s = 1; s <= 24; s++) for (const map of ['forest', 'mine']) {
    const w = createWorld(s * 131, { map });
    const got = boxes(w);
    assert.ok(got.every((c) => c.kind === 'safe') && new Set(got).size === got.length, '一個保險箱最多一箱');
    safes += w.containers.filter((c) => c.kind === 'safe').length;
    n += got.length;
  }
  assert.ok(safes > 250);
  // 一次一次擲，數量夠多的時候很接近 20%
  const w = { nextUid: 1, containers: Array.from({ length: 20000 }, (_, i) => ({ kind: 'safe', tile: i, items: [] })) };
  hideCases(w, 9);
  assert.ok(Math.abs(boxes(w).length / 20000 - CASE.safe) < 0.01 && CASE.safe === 0.2);
  assert.ok(Math.abs(n / safes - 0.2) < 0.09, `${n}/${safes}`);
  assert.deepEqual(boxes(createWorld(262)).map((c) => c.id), boxes(createWorld(262)).map((c) => c.id));
  // 連線：房主那一局也一樣
  const seed = [131, 262, 393, 524].find((v) => boxes(createWorld(v)).length);
  const host = new FpsHost({ seed });
  assert.equal(boxes(host.world).length, boxes(createWorld(host.seed)).length);
});

test('開箱：3% 是稀有刀，再照比重決定哪一把', () => {
  assert.equal(CASE.rare, 0.03);
  assert.equal(RARES.length, 8);
  assert.equal(JUNK.length, 3);
  assert.ok(RARES.includes('melee_butterfly') && RARES.includes('melee_karambit'));
  for (const t of [CASE.rares, CASE.junk]) assert.equal(Object.values(t).reduce((a, b) => a + b, 0), 100);
  assert.ok(Math.abs([...RARES, ...JUNK].reduce((t, id) => t + oddsOf(id), 0) - 1) < 1e-9);
  // 把 0～1 切成很細，一格一格數：和寫的機率一樣
  const n = 1000;
  const count = {};
  for (let i = 0; i < n; i++) for (const first of [0, 0.0299, 0.03, 0.999]) {
    const r = rollCase(seq(first, (i + 0.5) / n));
    assert.equal(r.rare, first < 0.03);
    assert.equal(r.rare, r.id in CASE.rares);
    count[r.id] = (count[r.id] ?? 0) + 1 / (2 * n);
  }
  for (const id of [...RARES, ...JUNK]) assert.ok(Math.abs(count[id] * (id in CASE.rares ? 0.03 : 0.97) - oddsOf(id)) < 1e-6, id);
});

test('開箱：扣 5,000 元、箱子不見、刀放在箱子原來的地方；錢不夠、沒有箱子、倉庫滿了不能開', () => {
  const { w, profile } = home(2);
  const n = w.stash.items.length;
  const r = openCase(w, profile, seq(0.01, 0));
  assert.ok(r.rare && r.id === 'melee_butterfly' && !r.inBag);
  assert.equal(profile.money, 15000);
  assert.equal(casesOf(w).length, 1);
  assert.equal(w.stash.items.length, n);
  assert.ok(w.stash.items.includes(r.knife));
  // 身上的先開，刀放在背包裡，就算背包、倉庫都滿了
  w.player.inv.push(makeItem(w, CASE.id));
  while (w.player.inv.length < capacity(w.player)) w.player.inv.push(makeItem(w, 'melee_axe'));
  while (usedSlots(w.stash.items) < stashSlots(profile)) w.stash.items.push(makeItem(w, 'melee_axe'));
  const size = w.player.inv.length;
  const q = openCase(w, profile, seq(0.5, 0.99));
  assert.ok(q.inBag && !q.rare && w.player.inv.includes(q.knife) && w.player.inv.length === size);
  // 剩倉庫裡那一箱：倉庫滿了
  assert.match(openCase(w, profile).no, /倉庫滿了/);
  assert.equal(profile.money, 10000);
  w.stash.items.pop();
  profile.money = 4999;
  assert.match(openCase(w, profile).no, /錢不夠/);
  assert.equal(profile.money, 4999);
  assert.equal(casesOf(w).length, 1);
  assert.match(openNo(home(0).w, profile), /沒有箱子/);
  assert.match(openNo(createWorld(3), profile), /安全屋/);
});

test('開箱：見面禮送一箱、第一把鑰匙免費；每個存檔只送一次，之前就在玩的也有', () => {
  const again = (p) => load(JSON.parse(JSON.stringify(p)));
  const count = (p) => p.stash.filter((i) => i.id === CASE.id).length;
  const old = { ...newProfile(), money: 300 }; // 還沒有見面禮的時候存的
  assert.equal(old.gift, undefined);
  for (const first of [load(null), again(old), importSave(JSON.stringify(old))]) {
    assert.equal(count(first), 1);
    assert.equal(first.gift, 1);
    assert.match(greeting(first), /G胖.*免費/);
    let p = again(again(first)); // 沒開就關掉網頁：還在，不會多送
    assert.equal(count(p), 1);
    p.money = 0;
    const w = createSafe(p, 5);
    w.stash.items.push(makeItem(w, CASE.id));
    assert.equal(keyPrice(p), 0);
    const r = openCase(w, p, seq(0.5, 0));
    assert.ok(r.free && r.id === 'melee_butter' && p.money === 0, '沒有錢也能開');
    assert.equal(keyPrice(p), CASE.key);
    assert.match(openCase(w, p).no, /錢不夠/, '第二箱要錢');
    p.money = CASE.key;
    assert.equal(openCase(w, p, seq(0.5, 0)).free, false);
    assert.equal(p.money, 0);
    syncProfile(w, p);
    p = again(p);
    assert.equal(count(p), 0, '開過了不再送');
    assert.equal(p.gift, 0);
    assert.ok(!/G胖/.test(greeting(p)));
    assert.equal(count(importSave(JSON.stringify(p))), 0);
  }
  for (const bad of [-1, 99, 'x', null]) assert.equal(load({ ...newProfile(), gift: bad }).gift, 1);
  assert.ok(REMARK.free.length >= 2);
});

test('開箱：箱子和刀存檔再讀回來都還在，拿得到手上；打起來和生鏽小刀一樣，死了照原版會掉', () => {
  const { w, profile } = home(1);
  for (const id of Object.keys(KNIVES)) w.stash.items.push(makeItem(w, id));
  w.player.melee = makeItem(w, 'melee_karambit');
  syncProfile(w, profile);
  const back = load(JSON.parse(JSON.stringify(profile)));
  const s = createSafe(back, 6);
  const ids = s.stash.items.map((i) => i.id);
  for (const id of [CASE.id, ...Object.keys(KNIVES)]) assert.ok(ids.includes(id), id);
  assert.equal(s.player.melee.id, 'melee_karambit');
  const same = ['type', 'damage', 'windup', 'recover', 'reach', 'arc', 'bleed', 'noise'];
  for (const id of Object.keys(KNIVES)) {
    for (const k of same) assert.equal(MELEE[id][k], MELEE.melee_knife[k], `${id} ${k}`);
    assert.ok(ITEMS[id].noPool && ITEMS[id].special && !ITEMS[id].keep, '別的地方撿不到');
  }
  // 爛刀賣不到幾十元；稀有刀的期望值比鑰匙低很多，不會變成刷錢的方法
  assert.ok(JUNK.every((id) => ITEMS[id].value < 50));
  const worth = [...RARES, ...JUNK].reduce((t, id) => t + oddsOf(id) * ITEMS[id].value, 0);
  assert.ok(worth < CASE.key * 0.4, `平均 ${worth}`);
});

test('開箱：原版的遊戲沒有這些東西', () => {
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', `const {ITEMS,MELEE}=await import(${JSON.stringify(new URL('../src/data/items.js', import.meta.url).href)});await import(${JSON.stringify(new URL('../src/sim/world.js', import.meta.url).href)});console.log(['loot_gabenbox','melee_butterfly','melee_butter'].filter((k)=>ITEMS[k]||MELEE[k]).length)`], { encoding: 'utf8' });
  assert.equal(out.trim(), '0');
});

test('開箱：轉盤停在真的開到的那一格，越轉越慢，不會倒轉；每次都看得到三個金色問號跑過去', () => {
  const list = reelOf('melee_flip');
  assert.equal(list.length, REEL.n);
  assert.equal(list[REEL.stop], 'melee_flip');
  assert.ok(list.every((id) => KNIVES[id]));
  for (const off of [-0.4, 0, 0.4]) {
    assert.equal(Math.round(reelAt(REEL.time, off)), REEL.stop);
    assert.equal(reelAt(REEL.time + 5, off), reelAt(REEL.time, off));
    let [was, step] = [reelAt(0, off), 99];
    for (let t = 0.05; t <= REEL.time; t += 0.05) {
      const x = reelAt(t, off);
      assert.ok(x >= was && x - was <= step + 1e-9);
      [was, step] = [x, x - was];
    }
  }
  assert.ok(REEL.stop + 5 < REEL.n, '停下來的時候右邊還有東西');
  // 每一條都有三個稀有刀經過，全部在停下來之前就過去了；不會緊貼在停下來那一格旁邊（不演成差一點就中）
  for (let i = 0; i < 1500; i++) {
    const at = reelOf('melee_butter').flatMap((id, k) => (id in CASE.rares ? [k] : []));
    assert.equal(at.length, 3);
    assert.ok(at.every((k) => k > reelAt(0) + 2 && k < REEL.stop - 3), String(at));
  }
  assert.ok(REMARK.rare.length >= 2 && REMARK.junk.length >= 4);
});

test('開箱的刀：每一把有自己的模型、圖、花招；會動的零件頭尾都是打開的，離開刀柄的時候手是張開的', () => {
  const geo = caseGeo();
  const bits = caseBits();
  const old = meleeGeo();
  assert.deepEqual(Object.keys(geo).sort(), Object.keys(KNIVES).sort());
  for (const id of [...Object.keys(KNIVES), CASE.id]) assert.ok(hasPic(id), `${id} 沒有圖`);
  const size = (id) => geo[id].n + (BITS[id] ?? []).reduce((t, b) => t + bits[b.name].n, 0);
  for (const id of RARES) {
    assert.ok(size(id) > old.melee_knife.n * 2, `${id} 細節 ${size(id)}`);
    assert.ok(FLIPS[id].look.spin.length >= 2 || FLIPS[id].look.bits, id);
  }
  const used = Object.values(BITS).flat().map((b) => b.name);
  assert.deepEqual(used.sort(), Object.keys(bits).sort());
  const near = (v) => Math.abs(v - Math.round(v));
  for (const [id, list] of Object.entries(BITS)) for (const { name, slide } of list) {
    assert.ok(near(trickPose(id, 'draw', 1).bits[name]) < 1e-9 && near(trickPose(id, 'look', 0).bits[name]) < 1e-9 && near(trickPose(id, 'look', 1).bits[name]) < 1e-9, `${id} ${name}`);
    let was = null;
    for (const [k, act] of ['draw', 'look'].entries()) for (let i = 0, n = 60 * (k ? 6.4 : 1.8); i <= n; i++) {
      const T = trickPose(id, act, i / n);
      const v = T.bits[name];
      // 一格不會轉超過三分之一圈（刀片推出來一格不會跳超過 1.5 公分）
      if (i && !slide) assert.ok(near(v - was) < 0.34, `${id} ${act} ${name} ${(i / n).toFixed(2)}`);
      if (i && slide) assert.ok(Math.abs(v - was) < 0.015);
      was = v;
    }
    // 花招做到一半揮刀：收回打開的樣子，不會多轉
    for (const b of [0.3, 0.45, 0.6]) assert.ok(near(trickPose(id, 'look', b, 0).bits[name] ?? 0) < 1e-9);
  }
});

test('開箱的刀：蝴蝶刀的三片接在一起；暗影雙匕兩隻手各一把，左右對稱；揮的時候兩把都往前', () => {
  const v = { aim: 0, kick: 0, kickYaw: 0, push: 0, bob: 0, move: 0, lower: 0, run: 0, lean: 0, sway: [0, 0], strafe: 0, breath: 0, raise: null };
  const at = (M, y, z) => [0, 1, 2].map((i) => M.o[i] + M.u[i] * y + M.f[i] * z);
  const gap = (a, b) => Math.hypot(...a.map((q, i) => q - b[i]));
  const [{ at: p1 }, { at: p2 }] = BITS.melee_butterfly;
  for (let b = 0; b <= 1; b += 0.02) {
    const out = new Parts();
    drawViewMelee(out, 'melee_butterfly', { ...v, raise: { kind: 'blade', act: 'look', a: 1, b, w: 1, len: 6 } });
    const M = (n) => out.list.find(([k]) => k === `melee.${n}`)[1];
    assert.ok(gap(at(M('melee_butterfly'), ...p1), M('fly_blade').o) < 1e-9);
    assert.ok(gap(at(M('fly_blade'), ...p2), M('fly_bite').o) < 1e-9, '另一片刀柄接在刀身上');
  }
  assert.ok(STANCE.melee_shadow.two);
  const two = (swing) => {
    const out = new Parts();
    drawViewMelee(out, 'melee_shadow', v, swing);
    const l = out.list.filter(([k]) => k === 'melee.melee_shadow').map(([, M]) => M);
    assert.equal(l.length, 2);
    assert.equal(out.list.filter(([k]) => k === 'hand.palm').length, 2);
    return l;
  };
  const [a, b] = two(null).sort((p, q) => q.o[0] - p.o[0]);
  assert.ok(a.o[0] > 0.1 && Math.abs(a.o[0] + b.o[0]) < 1e-6 && Math.abs(a.o[1] - b.o[1]) < 1e-6);
  const det = (M) => M.r[0] * (M.u[1] * M.f[2] - M.u[2] * M.f[1]) - M.r[1] * (M.u[0] * M.f[2] - M.u[2] * M.f[0]) + M.r[2] * (M.u[0] * M.f[1] - M.u[1] * M.f[0]);
  assert.ok(Math.sign(det(a)) === Math.sign(det(b)), '左手的那一把不會內外翻過來');
  const hit = two({ t: 0.2, windup: 0.15, recover: 0.35 });
  assert.ok(hit.every((M) => M.o[2] < a.o[2] - 0.08), '往前刺');
});

test('開箱：商人的面板有「開箱」，說明寫了在哪裡找、怎麼開', () => {
  const src = (f) => fs.readFileSync(new URL(`../demo/fps/${f}`, import.meta.url), 'utf8');
  assert.ok(src('fshop.js').includes("this.show('case')"));
  assert.ok(src('main.js').includes('shop.onCase') && src('main.js').includes('inv.onCase'));
  // 保留驚喜：箱子的說明、介紹、面板、筆記都不寫機率，也不寫裡面有什麼刀；轉盤上的稀有刀是問號
  const texts = [ITEMS[CASE.id].desc, GIFT, ...INTRO, src('fcaseui.js'), src('fshop.js').match(/h\('G胖的私密箱箱'\);[^]*?h\(/)[0]];
  for (const t of texts) for (const word of ['%', 'oddsOf', '稀有刀的機率', ...RARES.map((id) => ITEMS[id].name)]) assert.ok(!t.includes(word), word);
  assert.ok(src('fcaseui.js').includes("'cell case-secret'"));
  assert.ok(new Set(INTRO).size >= 5);
  assert.ok(ITEMS[CASE.id].desc.includes('安全屋') && ITEMS[CASE.id].desc.includes('5,000'));
});

test('開箱：連線的時候隊友看得到你拿新刀，揮刀、背包裡的箱子送得過去', () => {
  const { w, profile } = home(1);
  w.player.melee = makeItem(w, 'melee_butterfly');
  w.player.inv.push(makeItem(w, CASE.id));
  syncProfile(w, profile);
  const host = new FpsHost({ seed: 5, code: '123456' });
  const join = (name, loadout) => {
    const mail = [];
    const sess = host.connect((t) => mail.push(JSON.parse(t)), () => mail.push({ t: 'closed' }));
    host.message(sess, JSON.stringify({ t: 'hello', v: GAME_VERSION, fv: NET.ver, code: '123456', name, loadout }));
    return { sess, mail };
  };
  const a = join('甲', JSON.parse(JSON.stringify(profile.loadout)));
  const b = join('乙');
  const p = host.world.byId.get(a.sess.id);
  assert.equal(p.melee.id, 'melee_butterfly');
  assert.ok(p.inv.some((i) => i.id === CASE.id));
  const q = host.world.byId.get(b.sess.id);
  Object.assign(p, { slot: 2, x: q.x, y: q.y, px: q.x, py: q.y }); // 站在一起才看得到
  for (let i = 0; i < 30; i++) host.tick();
  const m = b.mail.find((k) => k.t === 'w');
  const world = createMirror(m.seed, m.id, m.mapId);
  const mirror = new Mirror(world, m.seed, { ...TUNE }, () => 0);
  for (const k of b.mail.filter((x) => x.t === 's')) mirror.receive(k);
  for (let i = 0; i < 20; i++) mirror.step({ ...emptyCmd(), yaw: 0, pitch: 0 });
  const pal = mirror.w.pals.find((e) => e.id === a.sess.id);
  assert.equal(pal.melee?.id, 'melee_butterfly');
  assert.equal(cleanEvent({ type: 'swing', id: a.sess.id, weapon: 'melee_karambit', x: 1, y: 1, angle: 0 }, host.world)?.weapon, 'melee_karambit');
});
