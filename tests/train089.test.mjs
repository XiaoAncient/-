import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { TOP, TRAIN_LOOT, TRADE } from '../src/data/train.js';
import { RECIPES, TAFFIX_KEYS, TMAT_KEYS, FOUND_MELEE } from '../src/data/trainmelee.js';
import { MELEE, ITEMS } from '../src/data/items.js';
import { cleanAffixes, affixText } from '../src/data/affixes.js';
import { newRun, cleanRun, publicRun, stationWin } from '../src/sim/trainrun.js';
import { trainCraftItem, trainAffix, slotsOf } from '../src/sim/traincraft.js';
import { rollTrainLoot, trainDeposit } from '../src/sim/trainloot.js';
import { trainBuy } from '../src/sim/traintrade.js';
import { spawnHordeAt, updateZombie } from '../src/sim/zombies.js';
import { trainMeleeTick } from '../src/sim/trainmelee.js';
import { TM_MELEE, feelOf } from '../src/data/trainmelee.js';
import { meleeStats } from '../src/sim/stats.js';
import { makeItem } from '../src/sim/inventory.js';
import { Rng } from '../src/sim/rng.js';
import { B, boardsAt } from '../src/sim/tiles.js';

// 0.89 火車模式的近戰武器（A 批）：搜到的、自己做的、詞條、材料、工作台、隔著窗戶砍

const recipe = (id) => RECIPES.findIndex((r) => r.id === id);
const affix = (k) => TAFFIX_KEYS.indexOf(k);
function station(seed = 7) {
  const w = createWorld(seed, null, { map: TRAIN_MAP, players: 2, run: newRun(seed) });
  const p = w.players[0];
  p.x = 17; // 工作台旁邊
  p.y = TOP + 3.5;
  return { w, p, T: w.zm.train };
}
const count = (p, id) => p.inv.filter((it) => it.id === id).reduce((s, it) => s + it.n, 0);

test('工作台：材料夠才做得出來，做好的近戰武器拿在手上（原本的放進背包）；材料、零件、木板扣掉；不在工作台旁邊不行', () => {
  const { w, p, T } = station();
  const r = recipe('melee_spikehammer');
  assert.equal(trainCraftItem(w, p.id, r), false, '沒有材料');
  T.run.mats = { pipe: 1, spike: 3 };
  const parts = T.run.parts;
  p.x = 40;
  assert.equal(trainCraftItem(w, p.id, r), false, '不在工作台旁邊');
  p.x = 17;
  assert.equal(trainCraftItem(w, p.id, r), true);
  assert.equal(p.melee.id, 'melee_spikehammer');
  assert.equal(count(p, 'melee_knife'), 1, '原本的小刀放進背包');
  assert.deepEqual(T.run.mats, {});
  assert.equal(T.run.parts, parts - 10);
  assert.ok(w.events.some((e) => e.type === 'tcraft' && e.id === p.id && e.r === r));
  // 釘板棍：木板 3、釘子 2
  T.run.mats = { nail: 2 };
  const wood = T.wood;
  assert.equal(trainCraftItem(w, p.id, recipe('melee_nailbat')), true);
  assert.equal(T.wood, wood - 3);
  assert.equal(T.run.wood, T.wood);
  // 汽油彈：布 1、油 1 → 背包
  const cloth = makeItem(w, 'loot_cloth', 1);
  p.inv.push(cloth);
  T.run.mats = { oil: 1 };
  assert.equal(trainCraftItem(w, p.id, recipe('throw_molotov')), true);
  assert.equal(count(p, 'throw_molotov'), 1);
  assert.equal(count(p, 'loot_cloth'), 0);
});

test('工作台：要拿一把近戰武器來改的（自製長矛要小刀）：先用背包裡的，沒有才用手上的；都沒有做不出來', () => {
  const { w, p, T } = station();
  const r = recipe('melee_spear');
  T.run.mats = { tape: 2 };
  assert.equal(p.melee.id, 'melee_knife');
  p.inv.push(makeItem(w, 'melee_knife'));
  assert.equal(trainCraftItem(w, p.id, r), true);
  assert.equal(p.melee.id, 'melee_spear');
  assert.equal(count(p, 'melee_knife'), 1, '背包裡的小刀用掉了，手上那把放回背包');
  p.inv = p.inv.filter((it) => it.id !== 'melee_knife');
  assert.equal(trainCraftItem(w, p.id, r), false, '沒有小刀了');
  p.melee = makeItem(w, 'melee_knife');
  assert.equal(trainCraftItem(w, p.id, r), true, '用手上的');
  assert.equal(p.melee.id, 'melee_spear');
  assert.equal(count(p, 'melee_knife'), 0);
});

test('詞條：搜到的 1 格、自己做的 2 格；同一種一次；花零件；拿掉不用錢；數值套上去', () => {
  const { w, p, T } = station();
  T.run.parts = 100;
  assert.equal(slotsOf('melee_knife'), 1);
  assert.equal(slotsOf('melee_sawaxe'), 2);
  assert.equal(trainAffix(w, p.id, affix('t_sharp')), true);
  assert.equal(T.run.parts, 90);
  assert.equal(meleeStats(p.melee).damage, MELEE.melee_knife.damage * 1.2);
  assert.equal(trainAffix(w, p.id, affix('t_light')), false, '小刀只有 1 格');
  assert.equal(trainAffix(w, p.id, affix('t_sharp'), true), true, '拿掉');
  assert.equal(p.melee.aff, undefined);
  assert.equal(T.run.parts, 90, '拿掉不退錢');
  p.melee = makeItem(w, 'melee_flail');
  assert.equal(trainAffix(w, p.id, affix('t_wide')), true);
  assert.equal(trainAffix(w, p.id, affix('t_wide')), false, '同一種一次');
  assert.equal(trainAffix(w, p.id, affix('t_long')), true, '2 格（加長還要 1 塊木板）');
  assert.equal(trainAffix(w, p.id, affix('t_hook')), false, '滿了');
  const s = meleeStats(p.melee);
  assert.equal(s.cleave, MELEE.melee_flail.cleave + 1);
  assert.equal(s.arc, MELEE.melee_flail.arc + 30);
  assert.ok(Math.abs(s.reach - (MELEE.melee_flail.reach + 0.4)) < 1e-9);
  // 浸油：要油
  p.melee = makeItem(w, 'melee_bat');
  assert.equal(trainAffix(w, p.id, affix('t_oil')), false);
  T.run.mats = { oil: 1 };
  assert.equal(trainAffix(w, p.id, affix('t_oil')), true);
  assert.ok(Math.abs(meleeStats(p.melee).burn - 0.3) < 1e-9);
  assert.match(affixText(p.melee.aff[0]), /^浸油：/);
});

test('詞條的連線檢查：火車的詞條一階、最多 2 條（跟搜打撤的不混）；搜打撤的照舊', () => {
  assert.deepEqual(cleanAffixes([{ k: 't_sharp', t: 1 }, { k: 't_long', t: 1 }, { k: 't_wide', t: 1 }], 'melee', 'common', 'melee_bat', true), [{ k: 't_sharp', t: 1 }, { k: 't_long', t: 1 }]);
  assert.deepEqual(cleanAffixes([{ k: 't_sharp', t: 2 }, { k: 'sharp', t: 1 }, { k: 't_hook', t: 1 }], 'melee', 'common', 'melee_bat', true), [{ k: 't_hook', t: 1 }]);
  // 審查：存檔、加入的人帶進去的裝備（搜打撤）不能有火車的詞條（不然小刀一下砍 2 個人）
  assert.equal(cleanAffixes([{ k: 't_wide', t: 1 }, { k: 't_long', t: 1 }], 'melee', 'common', 'melee_knife'), undefined);
  assert.deepEqual(cleanAffixes([{ k: 'sharp', t: 2 }], 'melee', 'common', 'melee_knife'), [{ k: 'sharp', t: 2 }]);
});

function windowFight(weapon, type = 'zombie') {
  const { w, p } = station();
  w.entities.filter((e) => e.horde).forEach((e) => (e.dead = true));
  const win = w.zm.windows.find((q) => q.dy !== 0);
  p.x = win.ix;
  p.y = win.iy;
  p.angle = Math.atan2(win.dy, win.dx);
  p.slot = 2;
  p.fireCd = 0;
  p.melee = makeItem(w, weapon);
  const z = spawnHordeAt(w, type, win, win.ax, win.ay);
  z.zstate = 'tear';
  z.hp = z.maxHp = 5000;
  return { w, p, z, win };
}
// 0.93 火車模式的新近戰：點一下（輕擊）或按住蓄滿（重擊），揮完為止
function swing(w, p, heavy = false) {
  const n = heavy ? Math.round((TM_MELEE.tap + feelOf(p.melee.id).charge + 0.05) * 60) : 0;
  trainMeleeTick(w, p, { firePressed: true, fireHeld: n > 0 }, 1 / 60);
  for (let i = 1; i < n; i++) trainMeleeTick(w, p, { firePressed: false, fireHeld: true }, 1 / 60);
  for (let i = 0; i < 240 && (p.tm.act || p.tm.hold); i++) trainMeleeTick(w, p, { firePressed: false, fireHeld: false }, 1 / 60);
}
// 殭屍動幾步（被打退的會滑出去）
function slide(w, z, n = 40) {
  for (let i = 0; i < n; i++) {
    w.time += 1 / 60;
    updateZombie(w, z, 1 / 60);
  }
}

test('隔著窗戶砍：車裡的人用小刀砍得到窗外拆木板的殭屍（窗戶的厚度不算）', () => {
  const { w, p, z } = windowFight('melee_knife');
  swing(w, p);
  assert.ok(z.hp < 5000, '砍到了');
});

test('打退、打暈、著火、一下打很多隻', () => {
  // 球棒：打退，正在拆窗的被推開（不能接著拆）；0.93 輕擊推一點、重擊（全力橫掃）推很遠
  {
    const { w, p, z, win } = windowFight('melee_bat');
    const d0 = Math.hypot(z.x - win.ax, z.y - win.ay);
    swing(w, p);
    assert.ok(z.zstunUntil > w.time);
    slide(w, z);
    assert.ok(Math.hypot(z.x - win.ax, z.y - win.ay) > d0 + 0.25, '輕擊：被打退一點');
    const f = windowFight('melee_bat');
    const d1 = Math.hypot(f.z.x - f.win.ax, f.z.y - f.win.ay);
    swing(f.w, f.p, true);
    slide(f.w, f.z, 60);
    assert.ok(Math.hypot(f.z.x - f.win.ax, f.z.y - f.win.ay) > d1 + 1, '重擊：被打退很遠');
  }
  // 電擊棍：麻 2 秒，這段時間木板沒有少
  {
    const { w, p, z, win } = windowFight('melee_baton');
    swing(w, p);
    assert.ok(z.zstunUntil - w.time > 1.5);
    const before = boardsAt(w.map.getBlock(win.x, win.y));
    for (let i = 0; i < 90; i++) {
      w.time += 1 / 60;
      updateZombie(w, z, 1 / 60);
    }
    assert.equal(boardsAt(w.map.getBlock(win.x, win.y)), before);
  }
  // 火把：著火
  {
    const { w, p, z } = windowFight('melee_torch');
    swing(w, p);
    assert.ok(z.burn && z.burn.t > 0);
  }
  // 鏈條連枷：一下打 4 隻
  {
    const { w, p } = station();
    w.entities.filter((e) => e.horde).forEach((e) => (e.dead = true));
    p.x = 30;
    p.y = TOP + 2.5;
    p.angle = 0;
    p.slot = 2;
    p.melee = makeItem(w, 'melee_flail');
    const win = w.zm.windows[0];
    const zs = [[1, 0], [0.9, 0.7], [0.9, -0.7], [0.4, 1.1], [-1.2, 0]].map(([dx, dy]) => {
      const z = spawnHordeAt(w, 'zombie', win, p.x + dx, p.y + dy);
      z.zstate = 'in';
      z.hp = z.maxHp = 5000;
      return z;
    });
    swing(w, p);
    assert.equal(zs.filter((z) => z.hp < 5000).length, 4);
  }
});

test('Boss 不會被打退、打暈；著火照這一回合霧屍的生命算（不照 Boss 的生命，Boss 一半）', () => {
  const { w, p, z } = windowFight('melee_baton');
  z.zboss = true;
  swing(w, p);
  assert.ok(!(z.zstunUntil > w.time));
  const f = windowFight('melee_torch');
  f.z.zboss = true;
  f.z.hp = f.z.maxHp = 20000;
  swing(f.w, f.p);
  assert.ok(f.z.burn && f.z.burn.dps < 20, `Boss 每秒燒 ${f.z.burn?.dps}`);
});

test('搜刮站的箱子：材料、破片手榴彈、近戰武器（照搜刮站的種類，四分之一自帶詞條）', () => {
  const w = { nextUid: 1, zm: { train: { lootMap: { site: 'coal' } } } };
  const rng = new Rng(5);
  const got = {};
  let aff = 0;
  let melee = 0;
  for (let i = 0; i < 3000; i++) {
    for (const it of rollTrainLoot(w, rng, i % 2 ? 'toolbox' : 'gunbox')) {
      got[it.id] = (got[it.id] ?? 0) + 1;
      if (MELEE[it.id]) {
        melee++;
        if (it.aff) aff++;
        assert.ok(FOUND_MELEE.coal.some(([id]) => id === it.id), it.id);
      }
    }
  }
  for (const k of TMAT_KEYS) assert.ok(got[`train_${k}`] > 0, k);
  assert.ok(got.throw_frag > 0);
  assert.ok(aff / melee > 0.15 && aff / melee < 0.35, `${aff}/${melee}`);
  assert.ok(TRAIN_LOOT.crate.table.some(([k]) => k === 'mat'));
});

test('材料走進車廂就放進全隊的材料庫；守住一站多 1～2 個材料；商人的材料包、破片手榴彈；連線帶得過去', () => {
  const { w, p, T } = station();
  p.inv.push(makeItem(w, 'train_pipe', 2), makeItem(w, 'train_nail', 1));
  p.inv.find((it) => it.id === 'train_pipe').n = 2;
  trainDeposit(w);
  assert.equal(T.run.mats.pipe, 2);
  assert.equal(T.run.mats.nail, 1);
  assert.equal(count(p, 'train_pipe'), 0);
  assert.ok(w.events.some((e) => e.type === 'tdeposit' && e.mats === 3));
  const before = Object.values(T.run.mats).reduce((s, n) => s + n, 0);
  stationWin(w);
  const after = Object.values(T.run.mats).reduce((s, n) => s + n, 0);
  assert.ok(after - before >= 1 && after - before <= 2);
  assert.equal(T.won.mats, after - before);
  // 連線
  const run = cleanRun(publicRun(T.run));
  assert.deepEqual(run.mats, T.run.mats);
  assert.deepEqual(cleanRun({ ...newRun(1), mats: { pipe: 3, bogus: 5, nail: -1, oil: 2.5 } }).mats, { pipe: 3 });
  // 商人
  assert.ok(TRADE.goods.some((g) => g.item === 'throw_frag'));
  const k = TRADE.goods.findIndex((g) => g.team === 'mats');
  T.phase = 'route';
  T.shop = [{ k, left: 1 }];
  T.run.parts = 50;
  const m0 = Object.values(T.run.mats).reduce((s, n) => s + n, 0);
  assert.equal(trainBuy(w, p.id, 0), true);
  assert.equal(Object.values(T.run.mats).reduce((s, n) => s + n, 0), m0 + 3);
});

test('新的近戰武器：火車模式才有（搜打撤的箱子沒有、帶不出去），每一把都畫得出來', () => {
  for (const [id, d] of Object.entries(MELEE)) {
    if (!d.train) continue;
    assert.ok(d.noPool && d.zombieOnly, id);
    assert.equal(ITEMS[id].cat, 'melee');
  }
  for (const r of RECIPES) assert.ok(r.sew || r.team || ITEMS[r.id], r.id); // 1.9.0 縫口袋不是東西；1.32.1 team：做完直接加到全隊（煤磚、砲塔彈藥箱）
});

test('殭屍打人：火車模式只有五分之一（Boss、爆屍爆炸也是）；自己的手榴彈照舊；一般的殭屍模式照舊', async () => {
  const { dealDamage } = await import('../src/sim/combat.js');
  const { ZOMBIE_MAP } = await import('../src/data/maps.js');
  const { w, p } = station();
  const win = w.zm.windows[0];
  const z = spawnHordeAt(w, 'zombie', win, p.x + 1, p.y);
  dealDamage(w, p, z.dmg, z, { name: '霧屍的撲咬' }, { melee: true, bleed: 0 });
  assert.equal(p.hp, 100 - 8, '霧屍 40 → 8');
  dealDamage(w, p, 55, { id: z.id, kind: 'npc', name: '爆屍', type: 'bloater', x: z.x, y: z.y }, { name: '爆屍的爆炸' }, { blast: true });
  assert.equal(p.hp, 100 - 8 - 11, '爆屍的爆炸 55 → 11');
  dealDamage(w, p, 30, p, { name: '破片手榴彈' }, { blast: true });
  assert.equal(p.hp, 100 - 8 - 11 - 30, '自己的手榴彈照舊');
  const zw = createWorld(3, null, { map: ZOMBIE_MAP, players: 1 });
  const q = zw.players[0];
  dealDamage(zw, q, 40, { id: 999, kind: 'npc', name: '霧屍', type: 'zombie', x: q.x + 1, y: q.y }, { name: '霧屍的撲咬' }, { melee: true, bleed: 0 });
  assert.equal(q.hp, q.maxHp - 40, '一般的殭屍模式照舊');
});
