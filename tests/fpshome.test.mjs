import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { KEEP, NAME, SLOTS, Save, Slots, newer } from '../demo/fps/fsave.js';
import { FACE, linesOf } from '../demo/fps/fslots.js';
import { depart, gearText, greeting, importSave, intelText, keepSecure, load, resume, seedOf, settle } from '../demo/fps/fcamp.js';
import { createSafe, createWorld, emptyCmd, facingThing, step } from '../demo/fps/fsim.js';
import { reword } from '../demo/fps/fshop.js';
import { helpOf } from '../demo/fps/fbag.js';
import { promptText } from '../demo/fps/fhud.js';
import { outfitOf } from '../demo/fps/fsoldier.js';
import { lightField } from '../demo/fps/fgeo.js';
import { DT, SOLIDS, TUNE } from '../demo/fps/fdata.js';
import { B } from '../src/sim/tiles.js';
import { findInteractable } from '../src/sim/containers.js';
import { makeItem } from '../src/sim/inventory.js';
import { insure } from '../src/sim/insurance.js';
import { newProfile } from '../src/sim/profile.js';
import { syncProfile } from '../src/sim/safehouse.js';
import { STARTER_LOADOUT } from '../src/sim/loadout.js';
import { extractDefs, extractStatus } from '../src/sim/raid.js';
import { buy } from '../src/sim/trader.js';
import { applyDamage } from '../src/sim/combat.js';
import { WEAPONS } from '../src/data/items.js';

// 第一人稱的安全屋、存檔（demo/fps/fcamp.js、fsave.js、fhome.js、fshop.js）
const copy = (v) => JSON.parse(JSON.stringify(v));
const again = (profile) => load(copy(profile)); // 存起來、重新打開網頁
function raidOf(profile, seed = depart(profile)) {
  const w = createWorld(seed, { loadout: copy(profile.loadout), upgrades: profile.upgrades });
  for (const e of w.enemies) e.frozen = true;
  return w;
}
function leave(w) {
  step(w, emptyCmd()); // 撤離點第一步才打開
  const i = extractDefs(w).findIndex((_, k) => extractStatus(w, k).state === 'open');
  const e = extractDefs(w)[i];
  Object.assign(w.player, { x: e.x, y: e.y, px: e.x, py: e.y });
  for (let k = 0; k < 60 * 12 && !w.player.result; k++) step(w, emptyCmd());
  assert.ok(w.player.result?.extracted);
}
const ids = (list) => list.map((i) => i.id);

test('第一人稱的存檔：第一次玩和原版一樣（錢、裝備），不帶搶劫和火車的', () => {
  const p = load(null);
  const real = newProfile();
  assert.equal(p.money, real.money);
  assert.deepEqual(p.loadout, copy(STARTER_LOADOUT));
  assert.ok(!('heist' in p) && !('train' in p));
  assert.ok(p.trader.stock.length > 5);
  assert.match(greeting(p), /免費補給/);
  assert.match(gearText(p), /價值 [\d,]+ 元/);
  // 亂的存檔不會壞掉
  assert.equal(load({ money: 'x', stash: 7 }).money >= 0, true);
});

test('第一人稱：撤離之後，身上的東西留到下一次打開', () => {
  const p = load(null);
  const seed = seedOf(p);
  assert.equal(seedOf(p), seed); // 出發前重開也是同一局
  assert.equal(depart(p), seed);
  assert.notEqual(p.nextSeed, seed);
  const w = raidOf(p, seed);
  assert.deepEqual([w.player.weapons[0].id, w.player.weapons[1].id], ids(p.loadout.weapons));
  w.player.inv.push(makeItem(w, 'loot_goldbar', 1));
  leave(w);
  settle(p, w);
  const q = again(p);
  assert.ok(ids(q.loadout.inv).includes('loot_goldbar'));
  assert.deepEqual([q.stats.raids, q.stats.extracts, q.stats.deaths, q.inRaid], [1, 1, 0, false]);
  assert.equal(resume(q), '');
  // 回到安全屋：身上看得到，放進倉庫也存得起來
  const home = createSafe(q, 3);
  const i = home.player.inv.findIndex((s) => s.id === 'loot_goldbar');
  home.player.looting = home.stash.id;
  Object.assign(home.player, { x: home.stash.x + 1, y: home.stash.y });
  step(home, { ...emptyCmd(), actions: [{ op: 'store', uid: home.player.inv[i].uid, c: home.stash.id }] });
  syncProfile(home, q);
  assert.ok(ids(q.stash).includes('loot_goldbar'));
  assert.ok(ids(createSafe(again(q), 4).stash.items).includes('loot_goldbar'));
});

test('第一人稱：死掉、放棄、局中關掉網頁，只剩安全包和小刀；保險送回商人那裡', () => {
  for (const how of ['死掉', '關掉']) {
    const p = load(null);
    const home = createSafe(p, 5);
    assert.equal(insure(home, p, home.player.weapons[0].uid), null);
    syncProfile(home, p);
    const w = raidOf(p);
    assert.equal(p.inRaid, true);
    w.player.secure.push(makeItem(w, 'loot_battery', 1));
    assert.equal(keepSecure(p, w.player), true);
    assert.equal(keepSecure(p, w.player), false); // 沒變就不用再存
    let q = p;
    if (how === '死掉') {
      w.player.dead = true;
      w.player.result = { killer: '拾荒者' };
      settle(p, w);
      settle(p, w); // 叫兩次也只算一次
      q = again(p);
      assert.equal(resume(q), '');
    } else {
      q = again(p);
      assert.match(resume(q), /安全包/);
    }
    assert.deepEqual(q.loadout.weapons.filter(Boolean), [], how);
    assert.deepEqual(q.loadout.inv, []);
    assert.equal(q.loadout.melee.id, 'melee_knife');
    assert.deepEqual(ids(q.loadout.secure), ['loot_battery']);
    assert.deepEqual(ids(q.insReturn), ['smg_worn']);
    assert.equal(q.stats.deaths, 1);
    assert.ok(ids(q.stash).length >= 3, '倉庫不受影響');
  }
});

test('第一人稱：在商人那裡買東西，錢和背包都存得起來', () => {
  const p = load(null);
  const w = createSafe(p, 5);
  const i = p.trader.stock.findIndex((s) => s.id === 'med_bandage');
  const [money, n] = [p.money, w.player.inv.find((s) => s.id === 'med_bandage').n];
  const { price } = p.trader.stock[i];
  assert.equal(buy(w, w.player, w.stash, p, i), null);
  syncProfile(w, p);
  const q = again(p);
  assert.equal(q.money, money - price);
  assert.ok(q.loadout.inv.filter((s) => s.id === 'med_bandage').reduce((a, s) => a + s.n, 0) > n);
});

test('第一人稱：匯入只收存檔，匯入的不會停在局裡', () => {
  const p = load(null);
  depart(p);
  assert.equal(importSave(JSON.stringify(p)).inRaid, false);
  for (const s of ['', 'x', '{}', '[]', 'null', '{"version":3}']) assert.equal(importSave(s), null, s);
});

test('第一人稱：情報桌說的撤離點和真的那一局一樣', () => {
  const p = load(null);
  assert.match(intelText(p), /蓋了/);
  p.upgrades.intel = 1;
  for (let k = 0; k < 4; k++) {
    const says = intelText(p);
    const w = raidOf(p);
    extractDefs(w).forEach((d, i) => {
      if (d.type !== 'random') return;
      assert.ok(says.includes(`${d.name}${w.raid.extracts[i].enabled ? '會開' : '不開'}`), `${says} ${d.name}`);
    });
  }
});

test('第一人稱的安全屋：商人、倉庫、工作檯、地圖、筆記、出發都走得到、按 F 有反應', () => {
  const w = createSafe(load(null), 7);
  const { player: p, map } = w;
  assert.equal(p.x > 0 && !map.isSolid(Math.floor(p.x), Math.floor(p.y)), true);
  // 從出生的地方走得到的格子
  const seen = new Set();
  const todo = [[Math.floor(p.x), Math.floor(p.y)]];
  while (todo.length) {
    const [x, y] = todo.pop();
    const k = y * map.w + x;
    if (seen.has(k) || !map.inBounds(x, y) || (map.isSolid(x, y) && ![B.DOOR, B.DOOR_OPEN].includes(map.getBlock(x, y)))) continue;
    seen.add(k);
    todo.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
  }
  const found = new Map();
  for (const k of seen) {
    Object.assign(p, { x: (k % map.w) + 0.5, y: Math.floor(k / map.w) + 0.5 });
    const t = findInteractable(w, p);
    if (!t) continue;
    const s = promptText(t);
    assert.match(s, /^F　/, t.kind);
    assert.doesNotMatch(s, /undefined|E　/);
    found.set(t.kind + (t.what ?? ''), t);
  }
  for (const k of ['trader', 'bench', 'exit', 'container', 'readmaps']) assert.ok(found.has(k), `${k}：${[...found.keys()]}`);
  assert.ok([...found.keys()].some((k) => k.startsWith('read') && k !== 'readmaps'), '牆上的筆記');
  // 按下去會送出開面板的事件
  const t = [...seen].map((k) => [(k % map.w) + 0.5, Math.floor(k / map.w) + 0.5]).find(([x, y]) => findInteractable(w, Object.assign(p, { x, y }))?.kind === 'trader');
  Object.assign(p, { x: t[0], y: t[1], px: t[0], py: t[1] });
  step(w, { ...emptyCmd(), use: true });
  assert.ok(w.out.some((e) => e.type === 'ui' && e.ui === 'trader'));
  assert.equal(outfitOf(w.merchant), 12);
});

test('第一人稱的安全屋：每一樣家具都有高度，燈照得到每一個角落', () => {
  const w = createSafe(load(null), 7);
  for (const b of new Set(w.map.block)) if (b !== B.NONE) assert.ok(b in SOLIDS || b === B.DOOR_OPEN, `地物 ${b}`);
  const light = lightField(w);
  for (let i = 0; i < light.length; i++) if (w.roof[i] && !w.map.isSolid(i % w.map.w, Math.floor(i / w.map.w))) assert.ok(light[i] >= 0.45 && light[i] <= 1, String(light[i]));
});

test('第一人稱的靶場：打得到假人、看得到傷害，不花子彈；在房間裡不能開槍', () => {
  const w = createSafe(load(null), 7, { tune: { ...TUNE, recoil: 0 } });
  const { player: p } = w;
  const e = w.targets[0];
  const mag = p.weapons[0].mag;
  const shoot = (n, yaw = -Math.PI / 2, pitch = -0.05) => {
    for (let i = 0; i < n; i++) step(w, { ...emptyCmd(), yaw, pitch, aiming: true, fire: i > 40, firePressed: i === 41 });
  };
  shoot(60);
  assert.equal(w.shots, 0, '走廊不能開槍');
  Object.assign(p, { x: e.x - 20, y: e.y, px: e.x - 20, py: e.y }); // 20 公尺外
  w.out.length = 0;
  shoot(120, 0, -0.02);
  assert.ok(w.shots > 3);
  assert.equal(p.weapons[0].mag, mag);
  const hit = w.out.filter((q) => q.type === 'hit');
  assert.ok(hit.length > 1 && hit.every((q) => q.dummy && q.mine));
  assert.ok(e.recentDmg > 0 && !e.dead);
  assert.ok(w.time > DT * 100);
});

test('第一人稱的靶場：只有一個假人，在裡面按 F 換沒穿、1～6 級的防彈衣，傷害跟著變', () => {
  const w = createSafe(load(null), 7);
  const { player: p } = w;
  const [e] = w.targets;
  assert.equal(w.targets.length, 1);
  assert.deepEqual(w.entities.filter((q) => q.kind === 'target'), [e]);
  assert.equal(w.byId.get(e.id), e);
  step(w, { ...emptyCmd(), use: true });
  assert.equal(e.armor, null, '不在靶場裡，按 F 不會換');
  Object.assign(p, { x: e.x - 5, y: e.y, px: e.x - 5, py: e.y });
  assert.match(promptText(facingThing(w, p)), /^F　換假人的防彈衣：現在 沒穿/);
  const seen = [];
  const press = (sprint = false) => {
    w.out.length = 0;
    step(w, { ...emptyCmd(), use: true, sprint });
    assert.equal(w.out.find((q) => q.type === 'dummy').cls, e.armor?.cls ?? 0);
    return e.armor?.cls ?? 0;
  };
  const dmg = () => {
    applyDamage(w, e, 40, 2, false, 1, p, WEAPONS.rifle_ar, 1, 0, false);
    const d = e.recentDmg;
    assert.equal(e.hp, e.maxHp);
    return d;
  };
  const bare = dmg();
  for (let i = 0; i < 7; i++) seen.push([press(), dmg()]);
  assert.deepEqual(seen.map((q) => q[0]), [1, 2, 3, 4, 5, 6, 0]);
  assert.ok(seen[5][1] < seen[2][1] && seen[2][1] < bare && seen[6][1] === bare, JSON.stringify(seen));
  assert.deepEqual([press(true), press(true)], [6, 5], 'Shift＋F 往回');
  assert.equal(createSafe(load(null), 8, { cls: 5 }).targets[0].armor.cls, 5, '記得上次選的');
  // 門旁邊按 F 還是開門
  const door = [...w.map.block].findIndex((b, i) => (b === B.DOOR || b === B.DOOR_OPEN) && Math.floor(i / w.map.w) === w.home.y + 9);
  Object.assign(p, { x: (door % w.map.w) + 0.5, y: w.home.y + 10.5 });
  assert.equal(facingThing(w, p).kind, 'door');
});

// ---------- 存在哪裡 ----------
function box(init = {}) {
  const m = new Map(Object.entries(init));
  return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) };
}
function cloud({ rec = null, fail = false, cached = false, refuse = false, hang = false, none = false } = {}) {
  const c = { rec, sets: 0, path: '' };
  c.use = async (n) => {
    if (hang) return new Promise(() => {});
    if (none) return null;
    if (n === 'user') return { id: async () => 'me' };
    return { collection: (a) => ({ doc: (b) => ((c.path = `${a}/${b}`), {
      get: async () => {
        if (fail) throw new Error('壞了');
        return { exists: Boolean(c.rec), data: () => Object.freeze({ ...c.rec }), metadata: { fromCache: cached } };
      },
      set: async (v) => {
        c.sets++;
        if (refuse) throw new Error('不能寫');
        c.rec = v;
      },
    }) }) };
  };
  return c;
}
const rec = (money, at, rev = 1, more = {}) => ({ v: 1, at, rev, data: JSON.stringify({ money }), ...more });

test('第一人稱的存檔：存在瀏覽器，用自己的名字，不碰原版的；備份留最近幾份', async () => {
  const s = box();
  const a = new Save({ storage: s });
  assert.deepEqual(await a.open(), { data: null, unsure: false });
  a.put({ money: 5 });
  assert.deepEqual((await new Save({ storage: s }).open()).data, { money: 5 });
  for (let i = 0; i < KEEP + 3; i++) a.backup({ money: i });
  assert.equal(a.backups().length, KEEP);
  assert.equal(JSON.parse(a.backups()[0].data).money, KEEP + 2);
  assert.ok([...s.m.keys()].every((k) => k.startsWith('fps')));
  assert.match(a.where, /這個瀏覽器/);
  // 瀏覽器不給存：說清楚，不會當掉
  const b = new Save({ storage: null });
  assert.equal((await b.open()).data, null);
  b.put({ money: 1 });
  assert.match(b.where, /不給存檔/);
  assert.deepEqual(b.backups(), []);
  // 存檔的程式沒有用到原版存檔的位置
  for (const f of ['main', 'fsave', 'fcamp', 'fshop']) assert.doesNotMatch(fs.readFileSync(new URL(`../demo/fps/${f}.js`, import.meta.url), 'utf8'), /api\/save/, f);
});

test('第一人稱的存檔：網頁版存到自己的帳號，換一台電腦接得下去；兩邊挑新的', async () => {
  const c = cloud();
  const a = new Save({ storage: box(), use: c.use });
  await a.open();
  assert.equal(c.path, 'data/users/me/save');
  a.put({ money: 7 }, true);
  await a.flush();
  assert.deepEqual((await new Save({ storage: box(), use: c.use }).open()).data, { money: 7 });
  assert.match(a.where, /Claude 帳號/);
  assert.equal(newer(rec(1, 10), rec(2, 20)).at, 20);
  assert.equal(newer(rec(1, 30), rec(2, 20)).at, 30);
  // 兩台各玩各的：沒用到的那一份留在備份
  const s = box({ fpsSave1: JSON.stringify(rec(1, 10, 9)) });
  const b = new Save({ storage: s, use: cloud({ rec: rec(2, 20, 4) }).use });
  assert.deepEqual((await b.open()).data, { money: 2 });
  assert.equal(JSON.parse(b.backups()[0].data).money, 1);
});

test('第一人稱的存檔：帳號那份讀不到，不會當成第一次玩、也不會把它蓋掉', async () => {
  for (const o of [{ fail: true }, { hang: true }, { cached: true }]) {
    const c = cloud({ rec: rec(999, 5), ...o });
    const s = box();
    const a = new Save({ storage: s, use: c.use, wait: 20 });
    assert.deepEqual(await a.open(), { data: null, unsure: true }, JSON.stringify(o));
    a.playTemp();
    a.put({ money: 1 }, true);
    await a.flush();
    assert.equal(c.sets, 0);
    // 下次讀得到了：用帳號的，先玩的那份留在備份
    const b = new Save({ storage: s, use: cloud({ rec: rec(999, 5) }).use });
    assert.deepEqual((await b.open()).data, { money: 999 });
    assert.equal(JSON.parse(b.backups()[0].data).money, 1);
  }
});

test('第一人稱的存檔：不能寫進帳號（別人分享的、沒登入）就只存在瀏覽器', async () => {
  const s = box();
  const c = cloud({ refuse: true });
  const a = new Save({ storage: s, use: c.use, lazy: 1 });
  await a.open();
  for (let i = 0; i < 4; i++) {
    a.put({ money: i }, true);
    await new Promise((ok) => setTimeout(ok, 10));
  }
  assert.equal(a.cloudState, 'refused');
  assert.equal(c.sets, 3);
  assert.deepEqual((await new Save({ storage: s }).open()).data, { money: 3 });
  const n = new Save({ storage: s, use: cloud({ none: true }).use });
  assert.deepEqual((await n.open()).data, { money: 3 });
  assert.match(n.where, /不能存到 Claude 帳號/);
});

test('第一人稱的面板：按鍵、神射、連線才有的字都換掉了', () => {
  // 原版 shop.js 裡這幾句都還在（原版改了字，這裡會提醒）
  const src = fs.readFileSync(new URL('../src/ui/shop.js', import.meta.url), 'utf8');
  const lines = [...src.matchAll(/'([^'\n]*)'|`([^`\n]*)`/g)].map((m) => m[1] ?? m[2]).filter((t) => /按 E|E 或|E 關閉|ESC|火藥庫|下水道|醫院|工頭|被別人撿走/.test(t));
  assert.ok(lines.length >= 4, String(lines.length));
  for (const t of lines) if (!/搶劫|火車|機務段|測試/.test(t)) assert.doesNotMatch(reword(t), /按 E|E 或|E 關閉|被別人撿走/, t);
  assert.equal(reword('✦ 神射 II：爆頭率 +4%'), '✦ 神射 II：爆頭傷害 +20%');
  for (const safe of [true, false]) for (const loot of [true, false]) assert.ok(helpOf(loot, safe).length > 4);
  assert.ok(helpOf(false, true).every(([, t]) => !t.includes('丟在地上')));
  // fshop.js 只能換樣子：買賣、修理這些不能自己寫
  const mine = fs.readFileSync(new URL('../demo/fps/fshop.js', import.meta.url), 'utf8');
  for (const f of ['act', 'onDown', 'renderTrade', 'renderBench', 'itemAt']) assert.doesNotMatch(mine, new RegExp(`^  ${f}\\(`, 'm'), f);
});

test('三格存檔：第一格是原本的那一個；換格、取名字、複製、刪除都只動那一格', async () => {
  const s = box({ fpsSave1: JSON.stringify(rec(500, 10, 3)) });
  const open = async (opts = {}) => {
    const q = new Slots({ storage: s, now: () => (clock += 10), ...opts });
    for (const x of q.list) await x.open();
    return q;
  };
  let clock = 1000;
  const q = await open();
  assert.equal(q.list.length, SLOTS);
  assert.equal(q.n, 1);
  assert.deepEqual(q.list.map((x) => x.info().state), ['full', 'empty', 'empty']);
  assert.equal(q.store.info().money, 500);
  assert.equal(q.store.info().at, 10);
  // 開第二格
  q.use(2).put({ money: 7, stash: [1, 2], stats: { raids: 3, extracts: 2 } }, true);
  const i = q.at(2).info();
  assert.deepEqual([i.name, i.money, i.stash, i.raids, i.extracts], ['存檔 2', 7, 2, 3, 2]);
  assert.equal(q.at(1).info().money, 500, '別格不會動到');
  // 名字：太長、空白、空的
  assert.ok(q.rename(2, '  我的   第二輪存檔超級無敵長的名字 '));
  assert.equal([...q.at(2).info().name].length, NAME);
  assert.equal(q.at(2).info().at, i.at, '改名字不算玩過');
  assert.equal(q.rename(3, '空的'), false);
  q.rename(2, '朋友用');
  // 重新打開：記得用第二格、名字還在
  const r = await open();
  assert.equal(r.n, 2);
  assert.equal(r.store.info().name, '朋友用');
  assert.equal(r.store.info().money, 7);
  // 複製到空的那一格；沒有空的就不做，不會蓋掉
  assert.equal(r.copy(2), 3);
  assert.equal(r.at(3).info().name, '朋友用 複本');
  assert.equal(r.at(3).info().money, 7);
  assert.equal(r.copy(1), 0);
  // 刪除：現在用的不能刪；刪掉的留在那一格的備份
  assert.equal(r.erase(2), false);
  assert.ok(r.erase(3));
  assert.equal(r.at(3).info().state, 'empty');
  assert.equal(r.at(3).info().name, '存檔 3');
  assert.equal(JSON.parse(r.at(3).backups()[0].data).money, 7);
  assert.equal(r.at(1).backups().length + r.at(2).backups().length, 0, '備份各自算');
  assert.equal((await open()).at(3).info().state, 'empty');
  assert.deepEqual((await new Save({ storage: s, slot: 3 }).open()).data, null);
  // 壞掉的「現在用第幾格」
  for (const bad of ['9', '"x"', '{', '0']) {
    s.setItem('fpsSlot', bad);
    assert.equal(new Slots({ storage: s }).n, 1);
  }
  assert.ok([...s.m.keys()].every((k) => k.startsWith('fps')));
  assert.equal(new Slots({ storage: null }).store.info().state, 'empty');
});

test('三格存檔：各自存到帳號裡；在別台電腦刪掉的，這台舊的不會又跑回來', async () => {
  const docs = {};
  const use = async (what) => (what === 'user' ? { id: async () => 'me' } : { collection: (c) => ({ doc: (d) => ({
    get: async () => ({ exists: `${c}/${d}` in docs, data: () => docs[`${c}/${d}`], metadata: {} }),
    set: async (v) => { docs[`${c}/${d}`] = JSON.parse(JSON.stringify(v)); },
  }) }) });
  let clock = 100;
  const pc = async (storage) => {
    const q = new Slots({ storage, use, now: () => ++clock });
    for (const x of q.list) await x.open();
    return q;
  };
  const [one, two] = [box(), box()];
  const a = await pc(one);
  a.at(1).put({ money: 1 }, true);
  a.at(2).put({ money: 2 }, true);
  a.rename(2, '第二輪');
  await a.flush();
  assert.deepEqual(Object.keys(docs).sort(), ['data/users/me/save', 'data/users/me/save2']);
  const b = await pc(two);
  assert.equal(b.at(2).info().name, '第二輪');
  b.erase(2);
  await b.flush();
  const again = await pc(one);
  assert.equal(again.at(2).info().state, 'empty');
  assert.equal(again.at(1).info().money, 1);
  // 讀不到的那一格：不能當成空的
  const bad = new Slots({ storage: box(), use: async () => { throw new Error('沒網路'); } });
  await bad.at(3).open();
  assert.equal(bad.at(3).info().state, 'unsure');
  assert.equal(bad.copy(1), 0);
  assert.equal(linesOf(bad.at(3).info())[0], FACE.unsure);
  assert.match(linesOf(again.at(1).info()).join(), /1 元.*出發 0 次.*最後玩/);
});

test('第一人稱的安全屋：家具、出發的門都不會伸進旁邊的牆裡', async () => {
  const { homeBlock, furnish } = await import('../demo/fps/fhome.js');
  const w = createSafe(load(null), 7);
  w.light ??= new Float32Array(w.map.w * w.map.h).fill(1);
  const bad = [];
  let what = '';
  // 一塊方塊和牆那一格疊在一起多深（三公分以內是貼著牆的）
  const check = (x0, h0, y0, x1, h1, y1) => {
    for (let y = Math.floor(y0); y < y1; y++) {
      for (let x = Math.floor(x0); x < x1; x++) {
        if (w.map.getBlock(x, y) !== B.WALL) continue;
        const deep = Math.min(Math.min(x1, x + 1) - Math.max(x0, x), Math.min(y1, y + 1) - Math.max(y0, y));
        if (deep > 0.03) bad.push(`${what} (${x},${y}) ${deep.toFixed(2)}`);
      }
    }
  };
  const g = { set: () => g, loft: () => g, box: (...q) => (check(...q), g) };
  const seen = new Set();
  w.map.block.forEach((id, i) => {
    const [x, y] = [i % w.map.w, Math.floor(i / w.map.w)];
    what = `方塊 ${id}`;
    if (homeBlock(g, id, x, y, 1, (x0, h0, y0, x1, h1, y1) => check(x + x0, h0, y + y0, x + x1, h1, y + y1), () => {})) seen.add(id);
  });
  assert.ok(seen.has(B.EXIT) && seen.has(B.BED) && seen.has(B.BENCH));
  what = '擺設';
  furnish(g, w, () => true);
  assert.deepEqual(bad, []);
});

test('第一人稱的安全屋：在床邊醒來、從出發的門走回來，都站得住、看得到房間', () => {
  for (const from of ['bed', 'door']) {
    const w = createSafe(load(null), 7, { from });
    const p = w.player;
    const at = [p.x, p.y];
    for (let i = 0; i < 30; i++) step(w, { ...emptyCmd(), yaw: p.angle, pitch: 0 });
    assert.ok(Math.hypot(p.x - at[0], p.y - at[1]) < 0.01, `${from} 卡在東西裡被擠開了`);
    const near = (id, far) => [...w.map.block].some((b, i) => b === id && Math.hypot((i % w.map.w) + 0.5 - p.x, Math.floor(i / w.map.w) + 0.5 - p.y) < far);
    if (from === 'bed') assert.ok(near(B.BED, 2) && near(B.STASHBOX, 3), '床邊，倉庫箱也近');
    else assert.ok(near(B.EXIT, 4) && !findInteractable(w, p), '門裡面，還不會跳出「出發」');
    // 走得到房間中間：床邊要繞過地圖桌出房門，門口直直往前
    const go = (x, y) => {
      for (let i = 0; i < 700 && Math.hypot(w.home.x + x - p.x, w.home.y + y - p.y) > 0.3; i++) step(w, { ...emptyCmd(), fwd: 1, yaw: Math.atan2(w.home.y + y - p.y, w.home.x + x - p.x), pitch: 0 });
      assert.ok(Math.hypot(w.home.x + x - p.x, w.home.y + y - p.y) <= 0.3, `${from} 走不到 ${x},${y}`);
    };
    if (from === 'bed') go(5, 4.5);
    go(8, from === 'bed' ? 4.5 : 8);
  }
  assert.equal(createSafe(load(null), 7).player.x, createSafe(load(null), 7, { from: 'bed' }).player.x, '沒寫就是床邊');
});
