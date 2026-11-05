import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, emptyInput } from '../src/sim/world.js';
import { GameMap } from '../src/sim/map.js';
import { applyDamage } from '../src/sim/combat.js';
import { makeItem } from '../src/sim/inventory.js';
import { inSewer } from '../src/sim/zones.js';
import { ITEMS, WEAPONS, MELEE } from '../src/data/items.js';
import { SEWER_FINDS } from '../src/data/loot.js';
import { QUIET_SHOT } from '../src/sim/noise.js';

// 0.59：只有城市下水道才有的 4 把槍、巨型管鉗、3 種稀有素材

const GUNS = ['bow_steel', 'shotgun_drum', 'smg_sup556', 'sniper_amr'];
const MATS = ['loot_gland', 'loot_mycel', 'loot_chip'];
const ALL = [...GUNS, 'melee_wrench', ...MATS];

test('下水道才有的東西：只在下水道的箱子、怪物身上（別的地圖、市區地上都沒有）；箱子的抽籤抽不到', () => {
  for (const id of ALL) assert.ok(ITEMS[id] && (ITEMS[id].noPool || ITEMS[id].special), `${id} 不參加箱子的抽籤`);
  const found = Object.fromEntries(ALL.map((id) => [id, 0]));
  for (let seed = 1; seed <= 12; seed++) {
    for (const map of ['forest', 'mine', 'city']) {
      const w = createWorld(seed, null, { map });
      const lists = [...w.containers.map((c) => [c.items, inSewer(w, c.x, c.y)]), ...w.entities.filter((e) => e.kind === 'npc').map((e) => [[...(e.carry ?? []), ...(e.weapons ?? []), e.melee].filter(Boolean), inSewer(w, e.x, e.y)])];
      for (const [items, sewer] of lists) {
        for (const it of items) {
          if (!(it.id in found)) continue;
          assert.ok(sewer, `${map} 種子 ${seed}：${ITEMS[it.id].name} 出現在下水道外面`);
          found[it.id] += it.n ?? 1;
        }
      }
    }
  }
  for (const id of ALL) assert.ok(found[id] > 0, `${ITEMS[id].name} 12 局都沒出現`);
  assert.ok(found.loot_gland >= 12 * 5, `變異腺體很多（${found.loot_gland}）`);
  // 汙水巨獸一定有變異腺體 2～3 個
  const w = createWorld(3, null, { map: 'city' });
  const g = w.entities.find((e) => e.type === 'sewerboss').carry.find((i) => i.id === 'loot_gland');
  assert.ok(g && g.n >= 2 && g.n <= 3);
  assert.ok(SEWER_FINDS.gunbox.length >= 4);
});

test('穿甲鋼弩很小聲、多穿 2 級（射得穿怪物的硬皮）；整合消音衝鋒槍很小聲；反器材步槍一發打穿兩隻怪物', () => {
  assert.ok(WEAPONS.bow_steel.noise <= QUIET_SHOT && WEAPONS.smg_sup556.noise <= QUIET_SHOT);
  assert.equal(WEAPONS.bow_steel.penBonus, 2);
  assert.ok(MELEE.melee_wrench.damage > MELEE.melee_axe.damage, '比消防斧還痛');
  // 反器材步槍：前面一排兩隻盲獵者
  const map = new GameMap(60, 20);
  const world = createWorld(1, { map, spawn: { x: 5.5, y: 10.5 }, npcSpawns: [{ type: 'sewerhunter', x: 20.5, y: 10.5, angle: Math.PI }, { type: 'sewerhunter', x: 24.5, y: 10.5, angle: Math.PI }] });
  for (const e of world.entities) if (e.feral) e.frozen = true;
  const p = world.player;
  p.weapons[0] = makeItem(world, 'sniper_amr');
  p.weapons[0].ammoId = 'ammo_308_ap';
  p.inv.push(makeItem(world, 'ammo_308_ap', 10));
  p.slot = 0;
  p.angle = 0;
  for (let i = 0; i < 30; i++) stepWorld(world, { ...emptyInput(), aimX: 30, aimY: 10.5, aiming: true });
  stepWorld(world, { ...emptyInput(), firePressed: true, fireHeld: true, aimX: 30, aimY: 10.5, aiming: true });
  for (let i = 0; i < 30; i++) stepWorld(world, { ...emptyInput(), aimX: 30, aimY: 10.5 });
  const hunters = world.entities.filter((e) => e.type === 'sewerhunter');
  assert.ok(hunters.every((h) => h.hp < h.maxHp), `兩隻都打到了（${hunters.map((h) => Math.round(h.hp)).join('、')}）`);
  // 穿甲鋼弩打下水道的怪物（3 級硬皮）：穿甲弩箭 4 級 + 2 = 6 級，打得動
  const h = hunters.find((q) => !q.dead) ?? world.entities.find((e) => e.type === 'sewerhunter');
  const before = h.hp;
  applyDamage(world, h, 30, 4 + WEAPONS.bow_steel.penBonus, false, 1, p, WEAPONS.bow_steel);
  assert.ok(h.dead || before - h.hp >= 30 * 0.9 - 1e-6);
});
