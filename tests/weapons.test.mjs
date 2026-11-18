import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, emptyInput } from '../src/sim/world.js';
import { GameMap } from '../src/sim/map.js';
import { makeItem } from '../src/sim/inventory.js';
import { WEAPONS, AMMO, ITEMS, CALIBER_NAME, defaultAmmo } from '../src/data/items.js';
import { WEAPON_ART } from '../src/render/sprites.js';
import { NPC } from '../src/config.js';

function arena(weapon) {
  const world = createWorld(1, { map: new GameMap(60, 40), spawn: { x: 10.5, y: 20.5 }, npcSpawns: [] });
  const p = world.player;
  p.weapons = [makeItem(world, weapon), null];
  p.slot = 0;
  p.inv = [makeItem(world, defaultAmmo(WEAPONS[weapon].caliber), 60)];
  p.angle = 0;
  return world;
}

test('36 把槍（含工頭的鎮暴霰彈槍、兩把消音槍、0.25 的 5 把新槍和榴彈發射器、0.56 狙擊手的重型狙擊槍、0.59 下水道的 4 把）＋殭屍模式專用的 9 把（特殊 3 把、一般 6 把）：每把都有子彈可用、有外觀、口徑有名字', () => {
  assert.equal(Object.values(WEAPONS).filter((w) => !w.zombieOnly).length, 36);
  assert.equal(Object.values(WEAPONS).filter((w) => w.zombieOnly && !w.train).length, 9);
  assert.equal(Object.values(WEAPONS).filter((w) => w.train).length, 2, '0.90 火車模式的槓桿步槍（5.56）、自製十字弩');
  for (const [id, w] of Object.entries(WEAPONS)) {
    assert.ok(defaultAmmo(w.caliber), `${id} 沒有子彈`);
    assert.ok(WEAPON_ART[w.art ?? w.type], `${id} 沒有外觀`);
    assert.ok(CALIBER_NAME[w.caliber], `${id} 的口徑沒有名字`);
  }
  // 每個口徑都有三階（弩箭只有兩種、40mm 榴彈一種）；0.60 起每個口徑都有金色（傳說）的：多一個第 4 階（.308 的高穿甲彈本來就是金色的）
  const tiers = {};
  for (const a of Object.values(AMMO)) (tiers[a.caliber] ??= []).push(a.tier);
  const one = ['40mm', 'cell', 'gas', 'tesla', 'nail']; // 只有一種（榴彈、殭屍模式專用的）
  for (const [cal, t] of Object.entries(tiers)) assert.deepEqual(t.sort(), cal === 'bolt' ? [1, 2, 4] : one.includes(cal) ? [1] : cal === '308' ? [1, 2, 3] : [1, 2, 3, 4], `${cal} 的子彈階數`);
  for (const cal of ['9mm', '45', '12g', '556', '762', '308', 'bolt']) assert.ok(Object.values(AMMO).some((a) => a.caliber === cal && a.rarity === 'legendary'), `${cal} 有金色的子彈`);
});

test('每把槍都射得出去，彈匣會少一發', () => {
  for (const id of Object.keys(WEAPONS)) {
    const world = arena(id);
    const gun = world.player.weapons[0];
    const before = gun.mag;
    stepWorld(world, { ...emptyInput(), firePressed: true, aimX: 30, aimY: 20.5 });
    assert.equal(gun.mag, before - 1, `${id} 沒有射出去`);
    // 榴彈發射器射出去的是榴彈；殭屍模式的氣爆炮、雷電槍是一瞬間打到（事件）
    assert.ok(world.bullets.length + world.throwables.length >= 1 || world.events.some((ev) => ev.type === 'zblast' || ev.type === 'zchain'), `${id} 沒有東西射出去`);
  }
});

test('獵弩幾乎無聲：拾荒者要貼很近才聽得到；箭飛得比子彈慢', () => {
  assert.ok(WEAPONS.crossbow.noise * NPC.hearing < 3);
  assert.ok(WEAPONS.crossbow.speed < Math.min(...Object.values(WEAPONS).filter((w) => w.type !== 'bow' && !w.launcher && !w.cone && !w.chain).map((w) => w.speed)));
  assert.equal(ITEMS.ammo_bolt.stack, 20);
});

test('拿輕機槍走得比較慢', () => {
  const run = (id) => {
    const world = arena(id);
    const x0 = world.player.x;
    for (let i = 0; i < 60; i++) stepWorld(world, { ...emptyInput(), moveX: 1 });
    return world.player.x - x0;
  };
  assert.ok(run('lmg_556') < run('rifle_556') * 0.95);
});

test('雙管獵槍：兩發就要換彈', () => {
  const world = arena('shotgun_double');
  for (let i = 0; i < 60; i++) stepWorld(world, { ...emptyInput(), firePressed: i % 20 === 0, aimX: 30, aimY: 20.5 });
  assert.ok(world.player.reloadT > 0 || world.player.weapons[0].mag === 2, '打完兩發會開始換彈');
});

test('消音槍：手槍槍聲 4 格、步槍和衝鋒槍 6 格；拾荒者只在一半的距離內聽得到', async () => {
  const { NPC } = await import('../src/config.js');
  assert.equal(WEAPONS.pistol_silenced.noise, 4);
  assert.equal(WEAPONS.rifle_silenced.noise, 6);
  assert.equal(WEAPONS.smg_silenced.noise, 6);
  assert.equal(WEAPONS.pistol_silenced.noise * NPC.hearing, 2);
  assert.equal(WEAPONS.rifle_silenced.noise * NPC.hearing, 3);
});
