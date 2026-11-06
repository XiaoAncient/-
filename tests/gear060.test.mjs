import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../src/sim/world.js';
import { GameMap } from '../src/sim/map.js';
import { makeItem } from '../src/sim/inventory.js';
import { sanitizeLoadout } from '../src/sim/loadout.js';
import { attachTo, detachFrom, dismantleAt, dismantleMaterials } from '../src/sim/bench.js';
import { createSafehouse } from '../src/sim/safehouse.js';
import { newProfile, sanitizeProfile } from '../src/sim/profile.js';
import { lightOf, lightFx } from '../src/sim/light.js';
import { sightRange } from '../src/sim/ai.js';
import { attFits, cleanAttachments } from '../src/data/attachments.js';
import { ITEMS, AMMO, GEAR } from '../src/data/items.js';
import { NPC } from '../src/config.js';
import { isFree } from '../src/sim/stash.js';
import { GOLD_AMMO, GOLD_FINDS } from '../src/data/loot.js';
import { iconPix } from '../src/render/icons.js';

// 0.60：狙擊槍裝紅外線、頭盔的配件（頭燈、夜視儀）、下水道超暗、倉庫的醫療品不佔格、筆電疊 2 個、金色背包和金色子彈

test('狙擊槍裝得上紅外線指示器', () => {
  for (const id of ['sniper_bolt', 'sniper_single', 'sniper_heavy', 'sniper_amr']) assert.ok(attFits(id, 'att_laser'), id);
});

test('頭盔的配件：頭燈、夜視儀只裝得上頭盔；存檔、連線都留著（亂的拿掉）；工作檯的配件台裝得上、拆得下', () => {
  assert.ok(attFits('helmet_hard', 'att_headlamp') && attFits('helmet_visor', 'att_nvg'));
  assert.ok(!attFits('rifle_ar', 'att_nvg') && !attFits('helmet_hard', 'att_scope') && !attFits('armor_police', 'att_headlamp'));
  const lo = sanitizeLoadout({ helmet: { id: 'helmet_military', att: { lamp: 'att_headlamp', nvg: 'att_nvg', sight: 'att_scope', __proto__: { x: 1 } } } });
  assert.deepEqual(lo.helmet.att, { lamp: 'att_headlamp', nvg: 'att_nvg' });
  assert.equal(cleanAttachments({ lamp: 'att_nvg' }, 'helmet_hard'), undefined, '格子不對');
  // 工作檯
  const profile = newProfile();
  profile.upgrades.attach = 1;
  const world = createSafehouse(profile);
  const p = world.player;
  p.helmet = makeItem(world, 'helmet_police');
  p.inv.push(makeItem(world, 'att_nvg'));
  assert.equal(attachTo(world, profile, p.helmet.uid, 'att_nvg'), null);
  assert.deepEqual(p.helmet.att, { nvg: 'att_nvg' });
  assert.ok(!p.inv.some((s) => s.id === 'att_nvg'));
  assert.equal(detachFrom(world, profile, p.helmet.uid, 'nvg'), null);
  assert.equal(p.helmet.att, undefined);
  assert.ok(p.inv.some((s) => s.id === 'att_nvg'));
});

test('下水道的照明：沒有燈很暗；手上的槍有戰術燈、頭盔有頭燈就有燈；夜視儀最好。頭燈也會讓敵人比較早發現你，夜視儀不會', () => {
  const world = createWorld(1, { map: new GameMap(20, 20), spawn: { x: 10.5, y: 10.5 }, npcSpawns: [] });
  const p = world.player;
  p.helmet = makeItem(world, 'helmet_hard');
  p.weapons[0] = makeItem(world, 'rifle_ar');
  p.slot = 0;
  assert.equal(lightOf(p), 'dark');
  assert.equal(sightRange(p), NPC.visionRange);
  p.weapons[0].att = { light: 'att_light' };
  assert.equal(lightOf(p), 'lamp', '槍上的戰術燈');
  p.slot = 2;
  assert.equal(lightOf(p), 'dark', '收起來就沒有');
  p.helmet.att = { lamp: 'att_headlamp' };
  assert.equal(lightOf(p), 'lamp', '頭燈：拿什麼都亮');
  assert.ok(Math.abs(sightRange(p) - NPC.visionRange * 1.3) < 1e-9);
  assert.ok(lightFx(p).view > 1);
  p.helmet.att = { nvg: 'att_nvg' };
  assert.equal(lightOf(p), 'nvg');
  assert.equal(sightRange(p), NPC.visionRange, '夜視儀不發光');
});

test('夜視儀只有精英傭兵身上有（箱子、別的敵人都沒有）；金色子彈、金色背包、頭燈另外擲（箱子的抽籤抽不到）', () => {
  let nvg = 0;
  const gold = new Set();
  let bag = 0;
  let lamp = 0;
  for (let seed = 1; seed <= 10; seed++) {
    for (const map of ['forest', 'mine', 'city']) {
      const w = createWorld(seed, null, { map });
      for (const c of w.containers) {
        for (const it of c.items) {
          assert.notEqual(it.id, 'att_nvg', '箱子裡沒有夜視儀');
          if (GOLD_AMMO.includes(it.id) && it.id !== 'ammo_308_hap') gold.add(it.id);
          if (it.id === 'bag_gold') bag++;
          if (it.id === 'att_headlamp') lamp++;
        }
      }
      for (const e of w.entities) {
        for (const it of e.carry ?? []) {
          if (it.id === 'att_nvg') {
            assert.equal(e.type, 'elite', `${e.type} 身上有夜視儀`);
            nvg++;
          }
          if (it.id === 'bag_gold') bag++;
        }
      }
    }
  }
  assert.ok(nvg > 0, `精英傭兵有時候有夜視儀（${nvg}）`);
  assert.ok(gold.size >= 5, `金色子彈出現了 ${gold.size} 種`);
  assert.ok(bag > 0 && lamp > 0, `金色背包 ${bag}、頭燈 ${lamp}`);
  for (const id of [...GOLD_AMMO.filter((x) => x !== 'ammo_308_hap'), 'bag_gold', 'att_headlamp', 'att_nvg']) assert.ok(ITEMS[id].noPool, `${id} 不參加抽籤`);
});

test('金色背包、每個口徑的金色子彈；筆電疊 2 個；倉庫的醫療品不佔格、素材照佔', () => {
  assert.equal(GEAR.bag_gold.rarity, 'legendary');
  assert.ok(GEAR.bag_gold.slots > GEAR.bag_military.slots);
  for (const cal of ['9mm', '45', '12g', '556', '762', '308', 'bolt']) {
    const g = Object.entries(AMMO).filter(([, a]) => a.caliber === cal && a.rarity === 'legendary');
    assert.equal(g.length, 1, `${cal} 有一種金色的`);
    const best = Math.max(...Object.values(AMMO).filter((a) => a.caliber === cal).map((a) => a.pen));
    assert.equal(g[0][1].pen, best, `${cal} 的金色子彈穿甲最高`);
  }
  assert.equal(ITEMS.loot_laptop.stack, 2);
  assert.ok(isFree('med_firstaid') && isFree('med_splint') && !isFree('loot_powder') && !isFree('loot_gland'));
});

test('金色的東西另外擲：拿掉金色的掉落表，其他東西（地上、下水道的箱子，敵人身上）完全一樣', () => {
  const NEW = new Set([...GOLD_AMMO, 'bag_gold', 'att_headlamp', 'att_nvg']);
  const snap = (w) => [...w.containers.map((c) => c.items), ...w.entities.map((e) => e.carry ?? [])]
    .map((l) => l.filter((it) => !NEW.has(it.id)).map((it) => [it.id, it.n, it.mag, it.att, it.aff, it.dur]));
  const saved = { ...GOLD_FINDS };
  for (const seed of [1, 2, 3]) {
    const a = snap(createWorld(seed, null, { map: 'city' }));
    let b;
    Object.assign(GOLD_FINDS, { loot: {}, sewer: {}, boss: [], elite: [] });
    try {
      b = snap(createWorld(seed, null, { map: 'city' }));
    } finally {
      Object.assign(GOLD_FINDS, saved);
    }
    assert.deepEqual(a, b, `市區 seed ${seed}`);
  }
});

test('0.60 以前的存檔：原本佔格的醫療品變成不佔格，超過 200 疊也不會不見', () => {
  const stash = [...Array.from({ length: 195 }, () => ({ id: 'ammo_9mm', n: 60 })), ...Array.from({ length: 10 }, () => ({ id: 'med_bandage', n: 1 }))];
  const prof = sanitizeProfile({ ...newProfile(), stash });
  assert.equal(prof.stash.length, 205);
  assert.equal(prof.stash.filter((s) => s.id === 'med_bandage').length, 10);
});

test('分解疊在一起的筆電：一次拆一個（整疊拆素材會被一疊的上限吃掉）', () => {
  assert.deepEqual(dismantleMaterials({ id: 'loot_laptop', n: 2 }, newProfile()), dismantleMaterials({ id: 'loot_laptop', n: 1 }, newProfile()));
  const profile = newProfile();
  const world = createSafehouse(profile);
  const p = world.player;
  const lap = makeItem(world, 'loot_laptop', 2);
  lap.n = 2;
  p.inv.push(lap);
  const res = dismantleAt(world, profile, lap.uid);
  assert.ok(!res.err, res.err);
  assert.equal(lap.n, 1, '剩一台');
  assert.ok(p.inv.includes(lap));
});

test('每件物品的圖示都畫得出來（金色子彈、金色背包、頭燈、夜視儀也是），而且不是空白的', () => {
  for (const d of Object.values(ITEMS)) {
    const p = iconPix(d);
    assert.ok(p.d.filter((c) => c !== 0).length >= 8, `${d.id} 的圖示`); // 最小的是手槍（14 點）
  }
});
