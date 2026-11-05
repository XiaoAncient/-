import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, emptyInput } from '../src/sim/world.js';
import { GameMap } from '../src/sim/map.js';
import { applyAction } from '../src/sim/player.js';
import { findInteractable } from '../src/sim/containers.js';
import { makeItem } from '../src/sim/inventory.js';
import { inSewer } from '../src/sim/zones.js';
import { B } from '../src/sim/tiles.js';
import { fieldRecipe, carriedCount, FIELD } from '../src/sim/reloader.js';
import { AMMO_RECIPES } from '../src/data/workbench.js';
import { ENEMIES } from '../src/data/enemies.js';
import { EXTRA_LOOT, EXTRA_DROPS } from '../src/data/loot.js';

// 0.57：地圖上的裝彈台（用身上的火藥做子彈，不用錢、火藥兩倍）；火藥、碳化鎢彈芯多一點；王牌狙擊手的防彈衣改 3 級

const reloaders = (w) => {
  const out = [];
  for (let y = 0; y < w.map.h; y++) for (let x = 0; x < w.map.w; x++) if (w.map.getBlock(x, y) === B.RELOADER) out.push({ x, y });
  return out;
};

test('每張地圖都有兩個裝彈台（林場：炸藥庫、獵人小屋；礦場：火藥庫、獵寮；市區：槍械店、下水道的倉庫），靠著牆、走得到', () => {
  for (const map of ['forest', 'mine', 'city']) {
    for (const seed of [1, 12345]) {
      const w = createWorld(seed, null, { map });
      const list = reloaders(w);
      assert.equal(list.length, 2, `${map} 種子 ${seed}：${list.length} 個`);
      if (map === 'city') assert.equal(list.filter((r) => inSewer(w, r.x + 0.5, r.y + 0.5)).length, 1, '一個在下水道');
      for (const r of list) {
        assert.ok([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => w.map.getBlock(r.x + dx, r.y + dy) === B.WALL), '靠著牆');
        // 旁邊站得住、按 E 找得到
        const stand = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => [r.x + dx, r.y + dy]).find(([x, y]) => !w.map.isSolid(x, y));
        assert.ok(stand);
        const p = w.player;
        p.x = stand[0] + 0.5;
        p.y = stand[1] + 0.5;
        p.angle = Math.atan2(r.y - stand[1], r.x - stand[0]);
        p.looting = null;
        assert.equal(findInteractable(w, p)?.kind, 'reloader');
      }
    }
  }
});

function bench() {
  const map = new GameMap(30, 20);
  for (let x = 0; x < 30; x++) map.setBlock(x, 5, B.WALL);
  map.setBlock(10, 6, B.RELOADER);
  const world = createWorld(1, { map, spawn: { x: 10.5, y: 7.5 }, npcSpawns: [] });
  const p = world.player;
  p.angle = -Math.PI / 2;
  return { world, p };
}

test('裝彈台：站在旁邊、身上的火藥夠就做得出來（火藥兩倍、碳化鎢彈芯一樣，不用錢）；素材不夠、走開了都不行', () => {
  const { world, p } = bench();
  const r = fieldRecipe('ammo_308_ap');
  assert.deepEqual(r.mats, { loot_powder: AMMO_RECIPES.ammo_308_ap.mats.loot_powder * FIELD.powderMul });
  assert.deepEqual(fieldRecipe('ammo_556_hap').mats, { loot_powder: 6, loot_core: 1 });
  assert.equal(fieldRecipe('ammo_308_hap'), null, '.308 高穿甲彈不能做');
  const has = (id) => carriedCount(p, id);
  p.inv.push(makeItem(world, 'loot_powder', 3));
  applyAction(world, p, { op: 'craftAmmo', id: 'ammo_308_ap', x: 10, y: 6 });
  assert.equal(has('ammo_308_ap'), 0, '火藥不夠');
  assert.ok(world.events.some((e) => e.type === 'notice' && e.text.startsWith('素材不夠')));
  (p.secure ??= []).push(makeItem(world, 'loot_powder', 2)); // 安全包的也算
  applyAction(world, p, { op: 'craftAmmo', id: 'ammo_308_ap', x: 10, y: 6 });
  assert.equal(has('ammo_308_ap'), r.n);
  assert.equal(has('loot_powder'), 1);
  assert.ok(world.noises.some((n) => n.sourceId === p.id), '做的時候有聲音');
  // 不合法的指令：不是裝彈台、離太遠、亂的 id
  p.inv.push(makeItem(world, 'loot_powder', 10));
  for (let i = 0; i < 60; i++) stepWorld(world, emptyInput());
  const before = has('loot_powder');
  applyAction(world, p, { op: 'craftAmmo', id: 'ammo_9mm', x: 11, y: 6 });
  applyAction(world, p, { op: 'craftAmmo', id: '__proto__', x: 10, y: 6 });
  applyAction(world, p, { op: 'craftAmmo', id: 'ammo_9mm', x: 10.5, y: 6 });
  p.y += 4;
  applyAction(world, p, { op: 'craftAmmo', id: 'ammo_9mm', x: 10, y: 6 });
  assert.equal(has('loot_powder'), before, '都沒有做');
  p.y -= 4;
  const nine = has('ammo_9mm'); // 本來就帶著的
  applyAction(world, p, { op: 'craftAmmo', id: 'ammo_9mm', x: 10, y: 6 });
  applyAction(world, p, { op: 'craftAmmo', id: 'ammo_9mm', x: 10, y: 6 }); // 太快：等一下
  assert.equal(has('ammo_9mm') - nine, fieldRecipe('ammo_9mm').n);
});

test('連線：做子彈的指令跟著輸入送給房主，房主檢查過才做', () => {
  const { world, p } = bench();
  p.inv.push(makeItem(world, 'loot_powder', 4));
  const before = carriedCount(p, 'ammo_556');
  stepWorld(world, { ...emptyInput(), actions: [{ op: 'craftAmmo', id: 'ammo_556', x: 10, y: 6 }] });
  assert.equal(carriedCount(p, 'ammo_556') - before, fieldRecipe('ammo_556').n);
});

test('平衡（0.57）：火藥、碳化鎢彈芯多一點；王牌狙擊手穿 3 級的防彈衣', () => {
  assert.ok(EXTRA_LOOT.crate.find((r) => r.id === 'loot_powder').chance >= 0.15);
  assert.ok(EXTRA_LOOT.gunbox.some((r) => r.id === 'loot_core'));
  assert.ok(EXTRA_DROPS.merc.find((r) => r.id === 'loot_core').chance > 0.1);
  assert.deepEqual(Object.keys(ENEMIES.sniperboss.armor), ['armor_military']);
  const w = createWorld(1, null, { map: 'city' });
  assert.equal(w.entities.find((e) => e.type === 'sniperboss').armor.cls, 3);
});

test('審查後：裝彈台旁邊有倒地的隊友，按 E 是扶他（不打開面板；main.js 用同一個判斷）', async () => {
  const { addPlayer } = await import('../src/sim/world.js');
  const { downedMateNear } = await import('../src/sim/player.js');
  const { hasTeam } = await import('../src/sim/entity.js');
  const { world, p } = bench();
  world.coop = true;
  const m = addPlayer(world, { name: 'B', spawn: { x: 11.5, y: 7.5 } });
  m.downed = { t: 30, revive: 0 };
  assert.ok(hasTeam(world, p) && downedMateNear(world, p));
});
