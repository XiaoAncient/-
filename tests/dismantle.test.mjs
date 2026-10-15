import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../src/sim/world.js';
import { createSafehouse } from '../src/sim/safehouse.js';
import { newProfile, sanitizeProfile } from '../src/sim/profile.js';
import { makeItem, capacity } from '../src/sim/inventory.js';
import { dismantlables, dismantleMaterials, dismantleAt, dismantleRate, repairAtBench, countMaterial } from '../src/sim/bench.js';
import { buyUpgrade } from '../src/sim/upgrades.js';
import { sellPrice } from '../src/sim/trader.js';
import { insure, insMax, premium, INSURANCE } from '../src/sim/insurance.js';
import { previewExtracts } from '../src/sim/raid.js';
import { DISMANTLE, DISMANTLE_ITEMS, DISMANTLE_RATE, benchRepairCost } from '../src/data/workbench.js';
import { UPGRADES, UPGRADE_KEYS } from '../src/data/upgrades.js';
import { ITEMS } from '../src/data/items.js';
import { MAP_IDS } from '../src/data/maps.js';

// 工作檯改版：分解、工具組、保險顧問、情報桌

const worth = (list) => list.reduce((v, o) => v + ITEMS[o.id].value * o.n, 0);
const prof = (tools) => ({ upgrades: { tools } });

test('分解：拆出來的素材一定比直接賣掉便宜（工具組最高級也一樣），每種最多一疊', () => {
  const ids = Object.keys(ITEMS).filter((id) => Object.hasOwn(DISMANTLE, ITEMS[id].cat) || Object.hasOwn(DISMANTLE_ITEMS, id));
  assert.ok(ids.length > 40);
  for (let lv = 0; lv < DISMANTLE_RATE.length; lv++) {
    for (const id of ids) {
      const d = ITEMS[id];
      const variants = [{ id, n: d.stack }];
      if (d.dur) variants.push({ id, n: 1, dur: d.dur, max: d.dur, aff: [{ k: 'x', t: 3 }, { k: 'y', t: 3 }] }, { id, n: 1, dur: 1, max: d.dur });
      for (const it of variants) {
        const got = dismantleMaterials(it, prof(lv));
        const sell = sellPrice(it);
        assert.ok(worth(got) <= sell * DISMANTLE_RATE[lv] + 1e-9, `${id} 工具組 ${lv} 級：${worth(got)} > ${sell} × ${DISMANTLE_RATE[lv]}`);
        assert.ok(worth(got) < sell || got.length === 0, `${id} 不能拿來賺錢`);
        for (const g of got) {
          assert.equal(ITEMS[g.id].cat, 'material', `${id} 拆出來的是素材`);
          assert.ok(g.n >= 1 && g.n <= ITEMS[g.id].stack, `${id} → ${g.id} ×${g.n} 最多一疊`);
        }
      }
    }
  }
  // 工具組越高拆得越多
  const rifle = { id: 'rifle_ar', n: 1 };
  assert.ok(worth(dismantleMaterials(rifle, prof(2))) > worth(dismantleMaterials(rifle, prof(0))));
  assert.equal(dismantleRate(prof(1)), DISMANTLE_RATE[1]);
});

test('分解：從背包拆、槍裡的子彈退回來；身上裝備的、保了險的、太便宜的不能拆', () => {
  const profile = newProfile();
  profile.money = 100000;
  const world = createSafehouse(profile);
  const p = world.player;
  p.inv = [];
  const gun = makeItem(world, 'rifle_ar');
  gun.mag = 30;
  p.inv.push(gun);
  const expect = dismantleMaterials(gun, profile);
  assert.ok(expect.length);
  const res = dismantleAt(world, profile, gun.uid);
  assert.equal(res.err, undefined);
  assert.deepEqual(res.got, expect);
  assert.ok(!p.inv.includes(gun), '槍拆掉了');
  for (const g of expect) assert.equal(countMaterial(p, world.stash, g.id) >= g.n, true, `${g.id} 拿到了`);
  assert.equal(p.inv.filter((s) => s.id === gun.ammoId).reduce((n, s) => n + s.n, 0), 30, '彈匣裡的 30 發退回來');
  // 身上裝備的不能拆（要先卸下來）
  assert.match(dismantleAt(world, profile, p.weapons[0].uid).err, /找不到/);
  // 保了險的不能拆
  const helmet = makeItem(world, 'helmet_military');
  p.inv.push(helmet);
  assert.equal(insure(world, profile, helmet.uid), null);
  assert.match(dismantleAt(world, profile, helmet.uid).err, /保了險/);
  // 太便宜的拆不出東西
  const knife = makeItem(world, 'melee_knife');
  p.inv.push(knife);
  assert.match(dismantleAt(world, profile, knife.uid).err, /太便宜/);
  assert.ok(p.inv.includes(knife), '沒拆就還在');
  // 可以拆的清單：背包和倉庫裡的，身上的不算
  const list = dismantlables(p, world.stash).map((r) => r.it);
  assert.ok(list.includes(helmet) && list.includes(knife));
  assert.ok(!list.includes(p.weapons[0]));
});

test('分解：背包、倉庫都放不下就不拆（什麼都不動）；倉庫裡的也拆得到', () => {
  const profile = newProfile();
  const world = createSafehouse(profile);
  const p = world.player;
  // 背包塞滿不能疊的東西，倉庫也塞滿
  p.inv = [];
  while (p.inv.length < capacity(p)) p.inv.push(makeItem(world, 'helmet_hard'));
  world.stash.items = [];
  while (world.stash.items.length < world.stash.capacity) world.stash.items.push(makeItem(world, 'helmet_hard'));
  // 拆一件突擊步槍：會拆出好幾種素材，空出來的 1 格放不下
  const gun = makeItem(world, 'rifle_battle');
  gun.mag = 0;
  p.inv[0] = gun;
  assert.ok(dismantleMaterials(gun, profile).length > 1);
  const before = JSON.stringify([p.inv, world.stash.items]);
  assert.match(dismantleAt(world, profile, gun.uid).err, /放不下/);
  assert.equal(JSON.stringify([p.inv, world.stash.items]), before, '什麼都沒動');
  // 倉庫空出幾格：拆得了，放不下背包的放倉庫
  world.stash.items.splice(0, 5);
  const res = dismantleAt(world, profile, gun.uid);
  assert.equal(res.err, undefined);
  assert.equal(res.toStash, true);
  for (const g of res.got) assert.ok(countMaterial(p, world.stash, g.id) >= g.n);
  // 倉庫裡的東西也拆得到
  const vest = makeItem(world, 'armor_military');
  world.stash.items.push(vest);
  assert.equal(dismantleAt(world, profile, vest.uid).err, undefined);
  assert.ok(!world.stash.items.includes(vest));
});

test('工具組：修理費打折；保險顧問：多保幾件、保費比較便宜', () => {
  const profile = newProfile();
  profile.money = 200000;
  const world = createSafehouse(profile);
  const p = world.player;
  p.inv = [];
  // 工具組 2 級：修理少 30%
  profile.upgrades.tools = 2;
  const vest = makeItem(world, 'armor_heavy');
  vest.dur = 10;
  p.inv.push(vest);
  world.stash.items.push(makeItem(world, 'loot_tape', 5), makeItem(world, 'loot_screws', 10), makeItem(world, 'loot_screws', 10));
  const full = benchRepairCost(vest).money;
  const money = profile.money;
  assert.equal(repairAtBench(p, world.stash, profile, vest.uid), null);
  assert.equal(money - profile.money, Math.round(full * 0.7), '修理費少 30%');
  // 保險顧問：0 級 3 件、15%；1 級 4 件、12%
  assert.equal(insMax(profile), INSURANCE.max);
  const helmet = makeItem(world, 'helmet_visor');
  const p0 = premium(helmet, profile);
  world.stash.items.push(makeItem(world, 'loot_cigs', 5), makeItem(world, 'loot_liquor', 2));
  assert.equal(buyUpgrade(world, profile, 'broker'), null);
  assert.equal(insMax(profile), 4);
  assert.ok(premium(helmet, profile) < p0, '保費變便宜');
  assert.equal(premium(helmet, profile), Math.round(ITEMS.helmet_visor.value * 0.12));
  p.inv.push(helmet, makeItem(world, 'rifle_ar'));
  for (const it of [p.weapons[0], p.armor, helmet, p.inv.at(-1)]) assert.equal(insure(world, profile, it.uid), null, '可以保 4 件');
  const extra = makeItem(world, 'rifle_556');
  p.inv.push(extra);
  assert.match(insure(world, profile, extra.uid), /最多只能保 4 件/);
});

test('情報桌：出發前算的撤離點和真的開局一樣；下一局的種子會存檔', () => {
  for (const map of MAP_IDS) {
    for (const seed of [1, 7, 12345, 99991, 2 ** 31 - 1]) {
      const world = createWorld(seed, null, { map });
      const pre = previewExtracts(seed, map);
      assert.ok(pre.length >= 1, `${map} 有隨機的撤離點`);
      for (const e of pre) {
        const i = world.mapDef.extracts.findIndex((x) => x.id === e.id);
        assert.equal(world.raid.extracts[i].enabled, e.open, `${map} 種子 ${seed} 的 ${e.id}`);
      }
    }
  }
  const profile = newProfile();
  assert.equal(profile.nextSeed, 0);
  profile.nextSeed = 424242;
  assert.equal(sanitizeProfile(JSON.parse(JSON.stringify(profile))).nextSeed, 424242);
  for (const bad of [-1, 0, 1.5, 'x', 2 ** 31, null]) {
    profile.nextSeed = bad;
    assert.equal(sanitizeProfile(JSON.parse(JSON.stringify(profile))).nextSeed, 0, `亂改的種子 ${bad}`);
  }
});

test('升級清單：工具組、保險顧問、情報桌都有，每一級都有說明', () => {
  for (const k of ['tools', 'broker', 'intel', 'attach', 'medbay', 'range']) {
    assert.ok(UPGRADE_KEYS.includes(k));
    const u = UPGRADES[k];
    assert.equal(u.labels.length, u.levels.length + 1, `${k} 每一級的說明`);
    for (const l of u.levels) for (const id of Object.keys(l.mats)) assert.ok(ITEMS[id], `${k} 的素材 ${id}`);
  }
});

test('分解子彈：只拆換得到整數罐火藥要用的發數，多的留著（0.46）', () => {
  const profile = newProfile();
  profile.money = 100000;
  const world = createSafehouse(profile);
  const p = world.player;
  p.inv = [];
  // 38 發 9mm、工具組 1 級：拆出 1 罐火藥，用掉剛好夠的發數，其他留著
  profile.upgrades = { ...profile.upgrades, tools: 1 };
  const ammo = makeItem(world, 'ammo_9mm', 38);
  ammo.n = 38;
  p.inv.push(ammo);
  const got = dismantleMaterials(ammo, profile);
  assert.deepEqual(got, [{ id: 'loot_powder', n: 1 }]);
  const res = dismantleAt(world, profile, ammo.uid);
  assert.equal(res.err, undefined);
  assert.ok(res.used < 38 && res.left > 0, `用掉 ${res.used} 發`);
  assert.equal(res.used + res.left, 38);
  assert.ok(p.inv.includes(ammo), '那一疊還在');
  assert.equal(ammo.n, res.left);
  assert.deepEqual(dismantleMaterials({ ...ammo, n: res.used }, profile), got, '用掉的剛好換得到 1 罐');
  assert.deepEqual(dismantleMaterials({ ...ammo, n: res.used - 1 }, profile), [], '少一發就換不到');
  // 剩下的太少：再拆就拆不出東西（什麼都不動）
  const before = ammo.n;
  assert.match(dismantleAt(world, profile, ammo.uid).err, /太便宜/);
  assert.equal(ammo.n, before);
  // 很多高價子彈：一次最多 10 罐，多的留著（不會白白拆掉）
  profile.upgrades = { ...profile.upgrades, tools: 2 };
  const ap = makeItem(world, 'ammo_556_ap', 60);
  ap.n = 60;
  p.inv.push(ap);
  const r2 = dismantleAt(world, profile, ap.uid);
  assert.deepEqual(r2.got, [{ id: 'loot_powder', n: 10 }]);
  assert.ok(r2.left > 0 && ap.n === r2.left, `留著 ${r2.left} 發`);
  // 剛好用完：整疊拆掉
  const exact = makeItem(world, 'ammo_9mm', 1);
  exact.n = res.used;
  profile.upgrades = { ...profile.upgrades, tools: 1 };
  p.inv.push(exact);
  const r3 = dismantleAt(world, profile, exact.uid);
  assert.equal(r3.left, 0);
  assert.ok(!p.inv.includes(exact), '整疊拆掉');
});
