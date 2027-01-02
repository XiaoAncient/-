import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, emptyInput } from '../src/sim/world.js';
import { GameMap } from '../src/sim/map.js';
import { rollItem, rollNewFinds } from '../src/sim/containers.js';
import { trainCraftItem, trainAffix, slotsOf } from '../src/sim/traincraft.js';
import { makeItem } from '../src/sim/inventory.js';
import { newRun } from '../src/sim/trainrun.js';
import { Rng } from '../src/sim/rng.js';
import { CONTAINERS, FIND_LOOT, FIND_SITE, FIND_DROPS } from '../src/data/loot.js';
import { ITEMS, MELEE } from '../src/data/items.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { TOP } from '../src/data/train.js';
import { FOUND_MELEE, RECIPES, TAFFIX_KEYS, TM_FEEL, TM_HEAVY_TEXT } from '../src/data/trainmelee.js';
import { WEAPON_ART } from '../src/render/sprites.js';
import { iconPix } from '../src/render/icons.js';
import { cleanEvents } from '../src/net/events.js';

// 1.49.1 三把新的刀：獵刀、武士刀（搜打撤）、鋸片刀（火車模式的工作台）

function arena(id) {
  const world = createWorld(1, { map: new GameMap(60, 40), spawn: { x: 10.5, y: 20.5 }, npcSpawns: [] });
  const p = world.player;
  Object.assign(p, { angle: 0, slot: 2, melee: makeItem(world, id) });
  return world;
}
function dummy(world, x, y) {
  const d = { id: world.nextId++, kind: 'dummy', name: '假人', x, y, px: x, py: y, angle: Math.PI, pangle: Math.PI, radius: 0.34, hp: 100, maxHp: 100, dead: false, weapons: [], armor: makeItem(world, 'armor_juggernaut'), helmet: null, recentDmg: 0, recentT: -1, lastHitBy: -1 };
  world.entities.push(d);
  world.byId.set(d.id, d);
  return d;
}
// 按住砍到他倒下：花了幾步
function kill(id) {
  const world = arena(id);
  const d = dummy(world, 11.5, 20.5);
  for (let i = 1; i < 300; i++) {
    stepWorld(world, { ...emptyInput(), fireHeld: true, firePressed: i === 1 });
    if (d.dead) return i;
  }
  return Infinity;
}

test('獵刀：揮得跟小刀一樣快，更痛、更容易流血；武士刀：最遠、範圍最大，兩下砍死一個人，但比祭刀慢', () => {
  const { melee_knife: knife, melee_machete: machete, melee_hunting: hunting, melee_katana: katana, melee_ritual: ritual } = MELEE;
  const gap = (m) => m.windup + m.recover;
  assert.ok(Math.abs(gap(hunting) - gap(knife)) < 1e-9);
  assert.ok(hunting.damage > machete.damage && hunting.bleed > machete.bleed && hunting.reach < machete.reach);
  const raid = Object.values(MELEE).filter((m) => !m.train);
  assert.equal(Math.max(...raid.map((m) => m.reach)), katana.reach);
  assert.equal(Math.max(...raid.map((m) => m.arc)), katana.arc);
  assert.equal(Math.ceil(100 / katana.damage), 2);
  // 祭刀（Boss 的掉落）還是最好的
  assert.ok(ritual.damage / gap(ritual) > katana.damage / gap(katana) && ritual.damage / gap(ritual) > hunting.damage / gap(hunting));
  const t = Object.fromEntries(['melee_knife', 'melee_machete', 'melee_hunting', 'melee_katana', 'melee_ritual'].map((id) => [id, kill(id)]));
  assert.ok(t.melee_ritual < t.melee_katana && t.melee_katana < t.melee_hunting && t.melee_hunting <= t.melee_knife && t.melee_knife < t.melee_machete, JSON.stringify(t));
});

test('武士刀砍得到 1.3 格外的人，祭刀砍不到', () => {
  for (const [id, hit] of [['melee_katana', true], ['melee_ritual', false]]) {
    const world = arena(id);
    const d = dummy(world, 10.5 + 0.34 * 2 + 1.25, 20.5);
    for (let i = 0; i < 30; i++) stepWorld(world, { ...emptyInput(), firePressed: i === 0 });
    assert.equal(d.hp < 100, hit, id);
  }
});

test('獵刀、武士刀另外擲：一般的類別抽籤抽不到；獵刀在櫃子、武器箱，武士刀每張地圖只有一種地方的保險箱有', () => {
  const world = createWorld(1, { map: new GameMap(20, 20), spawn: { x: 10.5, y: 10.5 }, npcSpawns: [] });
  const rng = new Rng(5);
  for (let i = 0; i < 3000; i++) {
    const it = rollItem(world, rng, { melee: 1 }, { common: 1, uncommon: 1, rare: 1, epic: 1, legendary: 1 });
    assert.ok(['melee_knife', 'melee_machete', 'melee_axe'].includes(it.id), it.id);
  }
  const where = (id) => [
    ...Object.entries(FIND_LOOT).filter(([, l]) => l.some((r) => r.id === id)).map(([k]) => k),
    ...Object.entries(FIND_SITE).flatMap(([s, kinds]) => Object.entries(kinds).filter(([, l]) => l.some((r) => r.id === id)).map(([k]) => `${s}.${k}`)),
    ...Object.entries(FIND_DROPS).filter(([, l]) => l.some((r) => r.id === id)).map(([k]) => k),
  ];
  assert.deepEqual(where('melee_hunting'), ['cabinet', 'gunbox']);
  assert.deepEqual(where('melee_katana'), ['shrine.safe', 'plant.safe', 'jewelry.safe']);
  assert.ok(where('melee_hunting').every((k) => CONTAINERS[k]));
  for (const [map, site] of [['forest', 'shrine'], ['mine', 'plant'], ['city', 'jewelry']]) {
    const w = createWorld(3, null, { map });
    const spots = w.buildings.filter((b) => b.name === site);
    const safe = w.containers.find((c) => c.kind === 'safe' && c.tile !== undefined && spots.some((s) => c.x > s.x && c.x < s.x + s.w && c.y > s.y && c.y < s.y + s.h));
    assert.ok(safe, `${map} 的 ${site} 有保險箱`);
    // 真的擲得到：同一張地圖重擲很多次
    w.containers = [safe];
    w.entities = [];
    let n = 0;
    for (let i = 0; i < 2000; i++) {
      safe.items = [];
      rollNewFinds(w, new Rng(i + 1));
      n += safe.items.filter((it) => it.id === 'melee_katana').length;
    }
    assert.ok(n > 220 && n < 380, `${map} 2000 次有 ${n} 把（15%）`);
  }
});

test('鋸片刀：木板 1、鋸片 1、膠帶 1 在工作台做得出來，直接拿在手上，詞條 2 格；火車外面搜不到，也不會跑到其他模式', () => {
  const w = createWorld(7, null, { map: TRAIN_MAP, players: 2, run: newRun(7) });
  const p = w.players[0];
  const T = w.zm.train;
  Object.assign(p, { x: 17, y: TOP + 3.5 });
  const r = RECIPES.findIndex((q) => q.id === 'melee_sawknife');
  assert.equal(r, RECIPES.length - 1, '加在最後面：原本的編號不變');
  T.run.mats = { blade: 1 };
  assert.equal(trainCraftItem(w, p.id, r), false, '少膠帶');
  T.run.mats = { blade: 1, tape: 1 };
  const wood = T.wood;
  assert.equal(trainCraftItem(w, p.id, r), true);
  assert.equal(p.melee.id, 'melee_sawknife');
  assert.equal(T.wood, wood - 1);
  assert.deepEqual(T.run.mats, {});
  assert.equal(cleanEvents([{ type: 'tcraft', id: p.id, r }], 60, 40)[0]?.r, r, '連線的檢查認得新的編號');
  const slash = { type: 'slash', id: p.id, weapon: 'melee_sawknife', x: 5, y: 5, angle: 0, reach: 1, hit: true };
  assert.equal(cleanEvents([slash], 60, 40)[0]?.weapon, 'melee_sawknife');
  assert.equal(slotsOf('melee_sawknife'), 2);
  T.run.parts = 50;
  assert.equal(trainAffix(w, p.id, TAFFIX_KEYS.indexOf('t_sharp')), true);
  assert.equal(trainAffix(w, p.id, TAFFIX_KEYS.indexOf('t_light')), true);
  const m = ITEMS.melee_sawknife;
  assert.ok(m.train && m.noPool && m.zombieOnly && m.crafted);
  assert.ok(!Object.values(FOUND_MELEE).flat().some(([id]) => id === 'melee_sawknife'));
  // 輕的：比小刀痛一點，比柴刀快一點
  const F = TM_FEEL;
  const per = (id) => F[id].windup + F[id].recover;
  assert.equal(F.melee_sawknife.cls, 'light');
  assert.ok(MELEE.melee_knife.damage < m.damage && m.damage < MELEE.melee_machete.damage && per('melee_sawknife') < per('melee_machete'));
});

test('三把新的刀都有自己的圖：拿在手上的、背包裡的，跟其他刀都不一樣；鋸片刀寫得出重擊是什麼', () => {
  const look = (id) => JSON.stringify(WEAPON_ART[MELEE[id].type]?.px);
  const icon = (id) => JSON.stringify(iconPix(ITEMS[id]));
  const ids = Object.keys(MELEE);
  for (const id of ['melee_hunting', 'melee_katana', 'melee_sawknife']) {
    assert.ok(WEAPON_ART[MELEE[id].type], id);
    for (const o of ids) if (o !== id) assert.ok(look(o) !== look(id) && icon(o) !== icon(id), `${id} 和 ${o} 一樣`);
  }
  assert.match(TM_HEAVY_TEXT.melee_sawknife, /兩隻/);
});
