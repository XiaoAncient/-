import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../src/sim/world.js';
import { GameMap } from '../src/sim/map.js';
import { dealDamage, bleedChance, BLEED } from '../src/sim/combat.js';
import { WEAPONS } from '../src/data/items.js';
import { ENEMIES } from '../src/data/enemies.js';

// 流血機率：槍「傷害 ÷ 65」最高 40%；霰彈一槍只算一次（用合計傷害）

function setup() {
  const world = createWorld(7, { map: new GameMap(20, 20), spawn: { x: 10.5, y: 10.5 }, npcSpawns: [] });
  const p = world.player;
  p.armor = null;
  const src = { id: 999, kind: 'npc', x: 5, y: 5 };
  return { world, p, src };
}

// 打 n 次，回傳流血的比例
function rate(n, hit) {
  const { world, p, src } = setup();
  let bled = 0;
  for (let i = 0; i < n; i++) {
    p.hp = 1e9;
    p.bleeding = false;
    hit(world, p, src, i + 1);
    if (p.bleeding) bled++;
  }
  return bled / n;
}

test('流血：傷害 ÷ 65，最高 40%；不到 3 點不會流血', () => {
  assert.equal(bleedChance(2.9), 0);
  assert.ok(Math.abs(bleedChance(24) - 24 / 65) < 1e-9, '老舊手槍 37%');
  assert.equal(bleedChance(80), BLEED.max, '狙擊槍封頂 40%');
  const r = rate(4000, (w, p, s) => dealDamage(w, p, 24, s, WEAPONS.pistol_old));
  assert.ok(Math.abs(r - 24 / 65) < 0.03, `實際 ${r}`);
});

test('流血：霰彈一槍 8 顆全中只算一次（約 40%，不是以前的 89%）', () => {
  const r = rate(4000, (w, p, s, shot) => {
    for (let k = 0; k < 8; k++) dealDamage(w, p, 11, s, WEAPONS.shotgun_pump, { shot });
  });
  assert.ok(Math.abs(r - 0.4) < 0.03, `實際 ${r}`);
  // 只中 2 顆：合計 22 點，約 34%
  const r2 = rate(4000, (w, p, s, shot) => {
    for (let k = 0; k < 2; k++) dealDamage(w, p, 11, s, WEAPONS.shotgun_pump, { shot });
  });
  assert.ok(Math.abs(r2 - 22 / 65) < 0.03, `實際 ${r2}`);
});

test('流血：近戰、野獸照武器自己的機率；霧中人 60%', () => {
  assert.equal(ENEMIES.mistman.attack.bleed, 0.6);
  const r = rate(4000, (w, p, s) => dealDamage(w, p, 30, s, null, { melee: true, bleed: 0.6 }));
  assert.ok(Math.abs(r - 0.6) < 0.03, `實際 ${r}`);
});

test('繃帶：拿槍的敵人身上 1～2 個、霧屍 0～1 個；用了止血，10 秒內慢慢回 15 生命', async () => {
  const { stepWorld, emptyInput } = await import('../src/sim/world.js');
  const { makeItem } = await import('../src/sim/inventory.js');
  const world = createWorld(5, { map: new GameMap(40, 30), spawn: { x: 5.5, y: 5.5 }, npcSpawns: [
    { type: 'scav', x: 20.5, y: 20.5, angle: 0 }, { type: 'merc', x: 25.5, y: 20.5, angle: 0 }, { type: 'zombie', x: 30.5, y: 20.5, angle: 0 },
  ] });
  const count = (e) => (e.carry ?? []).filter((s) => s.id === 'med_bandage').reduce((n, s) => n + s.n, 0);
  for (const e of world.entities.filter((x) => x.kind === 'npc')) assert.ok(e.type === 'zombie' ? count(e) <= 1 : count(e) >= 1 && count(e) <= 2, `${e.type}：${count(e)}`);
  const p = world.player;
  p.maxHp = 100;
  p.hp = 50;
  p.bleeding = true;
  const b = makeItem(world, 'med_bandage', 1);
  p.inv = [b];
  stepWorld(world, { ...emptyInput(), actions: [{ op: 'use', uid: b.uid }] });
  for (let i = 0; i < 60 * 13; i++) stepWorld(world, emptyInput());
  assert.equal(p.bleeding, false, '止血');
  assert.ok(Math.abs(p.hp - 65) < 1, `回 15：${p.hp}`);
});
