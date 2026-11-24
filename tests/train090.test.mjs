import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../src/sim/world.js';
import { TRAIN_MAP, ZOMBIE_MAP } from '../src/data/maps.js';
import { TOP, REWARD, FOUND_GUNS, TRAIN_AMMO_BY } from '../src/data/train.js';
import { RECIPES } from '../src/data/trainmelee.js';
import { ENEMIES } from '../src/data/enemies.js';
import { newRun, ammoCard, rollOffer, trainPick, stationWin } from '../src/sim/trainrun.js';
import { trainCraftItem } from '../src/sim/traincraft.js';
import { rollTrainLoot } from '../src/sim/trainloot.js';
import { spawnHordeAt, UNIFORM, updateZombieMode } from '../src/sim/zombies.js';
import { updateBullets, dealDamage } from '../src/sim/combat.js';
import { makeItem } from '../src/sim/inventory.js';
import { Rng } from '../src/sim/rng.js';

// 0.90 火車模式的遠程武器：每把槍的子彈卡、安靜的遠程（弩、釘槍）、撿回弩箭、穿制服的殭屍

function station(seed = 7) {
  const w = createWorld(seed, null, { map: TRAIN_MAP, players: 2, run: newRun(seed) });
  const p = w.players[0];
  p.x = 17;
  p.y = TOP + 3.5;
  return { w, p, T: w.zm.train };
}
const hold = (w, p, id) => {
  p.weapons[0] = makeItem(w, id);
  p.slot = 0;
};
const count = (p, id) => p.inv.filter((it) => it.id === id).reduce((s, it) => s + it.n, 0);

test('子彈卡：照拿著的槍換算（9mm 一樣、12 號、槓桿步槍、弩箭少、釘槍 20），選了拿到的就是這個數', () => {
  const { w, p } = station();
  const card = (id) => {
    hold(w, p, id);
    return ammoCard(p, 30);
  };
  assert.deepEqual(card('pistol_old'), { gun: 'pistol_old', ammo: 'ammo_9mm', n: 30 });
  assert.deepEqual(card('smg_worn'), { gun: 'smg_worn', ammo: 'ammo_9mm', n: 30 });
  assert.deepEqual(card('shotgun_pump'), { gun: 'shotgun_pump', ammo: 'ammo_12g', n: 8 });
  assert.deepEqual(card('rifle_556'), { gun: 'rifle_556', ammo: 'ammo_556', n: 30 });
  assert.deepEqual(card('train_lever'), { gun: 'train_lever', ammo: 'ammo_556', n: 7 });
  assert.deepEqual(card('crossbow'), { gun: 'crossbow', ammo: 'ammo_bolt', n: 7 });
  assert.deepEqual(card('zw_nail'), { gun: 'zw_nail', ammo: 'ammo_nail', n: 20 });
  // 拿著近戰武器：看身上的槍（先看副武器）
  p.weapons[1] = makeItem(w, 'shotgun_double');
  p.slot = 2;
  assert.equal(ammoCard(p, 30).ammo, 'ammo_12g');
  // 選了：拿到換算過的數量（1.12.0 一般的站守住了不選卡：用屍潮的站）
  w.zm.train.station = { ...w.zm.train.station, type: 'horde' };
  stationWin(w);
  const T = w.zm.train;
  T.phase = 'route';
  const r = T.rewards[p.id];
  const i = r.opts.findIndex((o) => o.k === 'ammo');
  const before = count(p, 'ammo_12g');
  assert.equal(trainPick(w, p.id, i), true);
  assert.equal(count(p, 'ammo_12g') - before, Math.round(r.opts[i].n * 0.27));
});

test('精英的站：一定有的第三個選項可能是 5.56 突擊步槍（選了拿到一把，彈匣是滿的）', () => {
  const rng = new Rng(3);
  let rifle = 0;
  for (let i = 0; i < 400; i++) if (rollOffer(rng, true)[2]?.k === 'rifle') rifle++;
  assert.ok(rifle > 60 && rifle < 150, `${rifle}`);
  assert.ok(REWARD.thirdPool.every(([k]) => k !== 'rifle'), '一般的站沒有');
  const { w, p } = station();
  const T = w.zm.train;
  T.phase = 'route';
  T.rewards = { [p.id]: { name: p.name, dead: false, bandage: false, opts: [{ k: 'ammo', n: 30 }, { k: 'rifle', n: 1 }], pick: null } };
  assert.equal(trainPick(w, p.id, 1), true);
  const it = p.inv.find((q) => q.id === 'rifle_556') ?? p.weapons.find((q) => q?.id === 'rifle_556');
  assert.ok(it);
  assert.equal(it.mag, 30);
});

test('工作台：自製十字弩、氣動釘槍（沒裝子彈，放進背包）；弩箭 ×5、釘條 ×10', () => {
  const { w, p, T } = station();
  const r = (id) => RECIPES.findIndex((q) => q.id === id);
  T.run.mats = { pipe: 2, tape: 1, battery: 2, nail: 2 };
  T.run.parts = 50;
  assert.equal(trainCraftItem(w, p.id, r('train_xbow')), true);
  const xbow = p.inv.find((it) => it.id === 'train_xbow');
  assert.ok(xbow);
  assert.equal(xbow.mag, 0);
  assert.equal(trainCraftItem(w, p.id, r('zw_nail')), true);
  assert.equal(p.inv.find((it) => it.id === 'zw_nail').mag, 0);
  assert.equal(trainCraftItem(w, p.id, r('ammo_bolt')), true);
  assert.equal(count(p, 'ammo_bolt'), 5);
  assert.equal(trainCraftItem(w, p.id, r('ammo_nail')), true);
  assert.equal(count(p, 'ammo_nail'), 10);
  assert.deepEqual(T.run.mats, {});
});

test('火車模式射出去的弩箭大約七成撿得回來（掉在停下來的地方）；其他子彈不會；別的模式不會', () => {
  const shoot = (w, cal, ammoId) => {
    const p = w.players[0];
    w.bullets.push({ x: p.x, y: p.y, px: p.x, py: p.y, dx: 1, dy: 0, speed: 30, left: 6, traveled: 0, shooter: p.id, shooterName: p.name, shooterKind: 'player', weapon: 'crossbow', pen: 2, dmgMul: 1, hs: 0, pellets: 1, dmg: 75, shot: 0, tier: 1, cal, ammoId, pierce: 0 });
    for (let i = 0; i < 60 && w.bullets.length; i++) updateBullets(w, 1 / 60);
  };
  const piles = (w) => w.containers.reduce((s, c) => s + c.items.filter((it) => it.id === 'ammo_bolt').reduce((a, it) => a + it.n, 0), 0);
  const { w, p } = station();
  p.x = 30;
  p.y = TOP + 8.5;
  for (let i = 0; i < 100; i++) shoot(w, 'bolt', 'ammo_bolt');
  const back = piles(w);
  assert.ok(back > 55 && back < 85, `撿得回來 ${back}/100`);
  for (const c of w.containers.filter((q) => q.kind === 'pile')) assert.equal(w.map.getBlock(Math.floor(c.x), Math.floor(c.y)), 0, '掉在走得到的地方');
  const { w: w2, p: p2 } = station();
  p2.x = 30;
  p2.y = TOP + 8.5;
  for (let i = 0; i < 20; i++) shoot(w2, '9mm', 'ammo_9mm');
  assert.equal(w2.containers.filter((c) => c.kind === 'pile').length, 0); // 1.14.0 生活車廂的雜物箱不算
});

test('穿制服的殭屍：火車模式的霧屍大約一成（軍人三成、警察七成），打倒偶爾掉一點子彈；一般的殭屍模式沒有', () => {
  const { w } = station();
  const win = w.zm.windows[0];
  let uni = 0;
  let soldier = 0;
  const list = [];
  for (let i = 0; i < 1000; i++) {
    const e = spawnHordeAt(w, 'zombie', win, win.sx, win.sy);
    list.push(e);
    if (ENEMIES[e.type].uniform) uni++;
    if (e.type === 'zsoldier') soldier++;
  }
  assert.ok(uni > 60 && uni < 140, `${uni}`);
  assert.ok(soldier / uni > 0.15 && soldier / uni < 0.45);
  assert.equal(UNIFORM.chance, 0.1);
  // 打倒：偶爾掉子彈（9mm、5.56），很少
  const p = w.players[0];
  const cops = list.filter((e) => e.type === 'zcop').slice(0, 40);
  for (const e of cops) dealDamage(w, e, 1e6, p, { name: 't', rarity: 'common' }, { bleed: 0 });
  updateZombieMode(w, 1 / 60, 0); // 處理這幾隻死掉的事件
  w.events.length = 0;
  const nine = w.containers.reduce((s, c) => s + c.items.filter((it) => it.id === 'ammo_9mm').reduce((a, it) => a + it.n, 0), 0);
  assert.ok(nine > 20 && nine < 200, `${cops.length} 隻警察殭屍掉了 ${nine} 發`);
  // 一般的殭屍模式
  const zw = createWorld(3, null, { map: ZOMBIE_MAP, players: 1 });
  for (let i = 0; i < 200; i++) assert.equal(spawnHordeAt(zw, 'zombie', zw.zm.windows[0], 5, 5).type, 'zombie');
});

test('搜刮站的槍、子彈照種類：村子有雙管獵槍、12 號多；倉庫區有槓桿步槍、5.56 多', () => {
  const roll = (site) => {
    const w = { nextUid: 1, zm: { train: { lootMap: { site } } } };
    const rng = new Rng(9);
    const got = {};
    for (let i = 0; i < 4000; i++) for (const it of rollTrainLoot(w, rng, 'gunbox')) got[it.id] = (got[it.id] ?? 0) + it.n;
    return got;
  };
  const v = roll('village');
  const d = roll('depot');
  assert.ok(v.shotgun_double > 0 && !v.train_lever);
  assert.ok(d.train_lever > 0 && d.rifle_556 > 0);
  assert.ok(v.ammo_12g / v.ammo_9mm > d.ammo_12g / d.ammo_9mm);
  assert.ok(d.ammo_556 > v.ammo_556);
  assert.ok(Object.keys(FOUND_GUNS).every((k) => TRAIN_AMMO_BY[k]));
});
