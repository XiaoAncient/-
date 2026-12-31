import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { collect as bundle } from '../tools/webdemo.mjs';
import { depart, load, passOk } from '../demo/fps/fcamp.js';
import { DT, FOES, TEST } from '../demo/fps/fdata.js';
import { createSafe, createTest, emptyCmd, facingThing, respawn, step } from '../demo/fps/fsim.js';
import { CATS, call, listOf, press, sweep } from '../demo/fps/ftest.js';
import { ENEMIES } from '../src/data/enemies.js';
import { ITEMS, WEAPONS } from '../src/data/items.js';
import { MAPS } from '../src/data/maps.js';
import { dealDamage } from '../src/sim/combat.js';
import { makeItem } from '../src/sim/inventory.js';

// 第一人稱的測試房間（demo/fps/ftest.js，地圖和規則是原版的 src/sim/testroom.js）
const run = (w, sec, cmd = {}) => {
  for (let i = 0; i < sec / DT; i++) {
    step(w, { ...emptyCmd(), yaw: w.player.yaw, pitch: 0, ...cmd });
    w.out.length = 0;
  }
};
const kill = (w) => {
  w.player.hp = 1;
  dealDamage(w, w.player, 500, w.player, WEAPONS.pistol_old);
};

test('第一人稱測試房間：密碼 1234 才進得去，原始碼、網頁版裡都沒有寫出密碼的雜湊以外的東西', async () => {
  assert.equal(passOk('1234'), true);
  assert.equal(passOk(' 1234 '), true, '前後的空白不算');
  for (const bad of ['', '1235', '123', '12345', '0617', null, undefined, 1234, '1234'.repeat(20)]) assert.equal(passOk(bad), false, String(bad));
  const html = fs.readFileSync(new URL('../demo/fps.html', import.meta.url), 'utf8');
  assert.match(html, /id="passbox" type="password"/);
  assert.ok(!/1234/.test(html));
  const { files } = await bundle();
  const room = files.get('src/sim/testroom.js');
  assert.ok(!/PW_HASH|zombies|testPassword|zBoss|asylum/.test(room), '網頁版不帶殭屍模式的和原版的密碼');
  for (const f of ['generateTestRoom', 'createTestRoom', 'spawnTestEnemy', 'respawnTester']) assert.match(room, new RegExp(`export function ${f}`));
});

test('第一人稱測試房間：只有一個假人、沙包擋不到，在靶場按 F 或用面板換護甲；大廳有屋頂', () => {
  const w = createTest(3, { cls: 2 });
  assert.ok(!Object.hasOwn(MAPS, w.mapDef.id));
  assert.equal(w.targets.length, 1);
  assert.equal(w.targets[0].armor.cls, 2);
  const [x, y] = TEST.dummy;
  for (let i = 28; i < x; i++) for (const j of [-0.4, 0.4]) assert.equal(w.map.isSolid(i, Math.floor(y + j)), false, `${i} 格擋住了`);
  assert.equal(w.roof[12 * w.map.w + 14], 1);
  assert.equal(w.roof[8 * w.map.w + 40], 0);
  assert.equal(facingThing(w, w.player)?.kind, undefined);
  Object.assign(w.player, { x: 40, y: 7, px: 40, py: 7 });
  assert.equal(facingThing(w, w.player).kind, 'dummy');
  step(w, { ...emptyCmd(), use: true });
  assert.equal(w.targets[0].armor.cls, 3);
  assert.deepEqual(press(w, 'dummy', { cls: '6' }), ['假人換成 6 級防彈衣']);
  assert.equal(w.targets[0].armor.cls, 6);
  press(w, 'dummy', { cls: '0' });
  assert.equal(w.targets[0].armor, null);
  assert.equal(press(w, 'dummy', { cls: '9' })[1], true);
});

test('第一人稱測試房間：搜打撤的每一種東西都拿得到，沒有火車模式的材料；背包滿了放在腳下', () => {
  const all = CATS.flatMap(([k]) => listOf(k));
  const want = Object.values(ITEMS).filter((d) => !d.zombieOnly && !d.id.startsWith('train_')).map((d) => d.id).sort();
  assert.deepEqual(all.map((d) => d.id).sort(), want);
  for (const d of all) {
    const w = createTest(3);
    const n = w.player.inv.filter((it) => it.id === d.id).reduce((k, it) => k + it.n, 0);
    const [text, bad] = press(w, 'give', { id: d.id });
    assert.ok(!bad && text.includes(d.name), d.id);
    assert.ok(w.player.inv.filter((it) => it.id === d.id).reduce((k, it) => k + it.n, 0) > n, d.id);
  }
  const w = createTest(3);
  for (let i = 0; i < 60; i++) press(w, 'give', { id: 'med_firstaid' });
  assert.match(press(w, 'give', { id: 'rifle_ar' })[0], /放在腳下/);
  assert.match(press(w, 'empty')[0], /清掉了 \d+ 格/);
  assert.equal(w.player.inv.length, 0);
  assert.equal(press(w, 'give', { id: '__proto__' })[1], true);
});

test('第一人稱測試房間：19 種敵人都叫得出來，站著不動的不會動，不會疊在一起，清掉就乾淨', () => {
  assert.equal(FOES.length, 19);
  const w = createTest(3);
  assert.equal(w.enemies.length, 0);
  w.test.god = true;
  for (const type of FOES) {
    assert.deepEqual(press(w, 'foe', { type }), [`叫出來了：${ENEMIES[type].name}`]);
    assert.equal(w.enemies.length, 1, type);
    run(w, 1);
    sweep(w);
    assert.equal(w.enemies.length, 0);
  }
  for (const bad of ['cop', 'nobody', '__proto__']) assert.equal(call(w, bad), null);
  press(w, 'still');
  press(w, 'back');
  w.player.angle = 0;
  const [a, b] = [call(w, 'merc'), call(w, 'bear')];
  assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > 1.4);
  const at = [a.x, a.y, b.x, b.y];
  run(w, 2);
  assert.deepEqual([a.x, a.y, b.x, b.y], at);
  a.hp = 1;
  dealDamage(w, a, 500, w.player, WEAPONS.pistol_old);
  run(w, 0.5);
  assert.ok(a.dead && a.death);
  assert.ok(w.containers.some((c) => c.kind === 'corpse'));
  assert.equal(sweep(w), 1);
  assert.ok(!w.containers.some((c) => c.kind === 'corpse'));
});

test('第一人稱測試房間：無敵、子彈無限、回滿、受傷', () => {
  const w = createTest(3);
  const p = w.player;
  press(w, 'god');
  dealDamage(w, p, 60, p, WEAPONS.pistol_old);
  assert.equal(p.hp, p.maxHp);
  press(w, 'god');
  press(w, 'hurt', { what: 'hp' });
  assert.equal(p.hp, p.maxHp - 30);
  press(w, 'hurt', { what: 'leg' });
  press(w, 'hurt', { what: 'bleed' });
  assert.ok(p.fracture.leg && p.bleeding);
  press(w, 'heal');
  assert.ok(p.hp === p.maxHp && !p.fracture && !p.bleeding);
  // 換彈不用子彈
  press(w, 'ammo');
  press(w, 'empty');
  p.weapons[0].mag = 1;
  step(w, { ...emptyCmd(), slot: 0 });
  run(w, 0.6);
  step(w, { ...emptyCmd(), reload: true });
  run(w, 5);
  assert.ok(p.weapons[0].mag >= 8, `彈匣 ${p.weapons[0].mag}`);
  press(w, 'see');
  assert.equal(w.test.see, true);
});

test('第一人稱測試房間：死了在出生點重來，帶進來的裝備還在，屍體看得到也搜得到', () => {
  const profile = load(null);
  profile.loadout.weapons[0] = { id: 'rifle_ar', mag: 5 };
  const gear = JSON.parse(JSON.stringify({ loadout: profile.loadout }));
  const w = createTest(3, gear);
  Object.assign(w.player, { x: 30, y: 7, px: 30, py: 7 });
  const old = w.player;
  press(w, 'ammo');
  kill(w);
  run(w, TEST.again + 0.1);
  assert.ok(old.dead && old.death && old.deadT > 1);
  const p = respawn(w, gear);
  assert.equal(w.player, p);
  assert.ok(p !== old && !p.dead && p.hp === p.maxHp && p.eye > 1);
  assert.equal(p.weapons[0].id, 'rifle_ar');
  assert.equal(p.infiniteAmmo, true, '開著的開關還在');
  assert.ok(Math.abs(p.x - w.spawn.x) < 1 && Math.abs(p.y - w.spawn.y) < 1);
  assert.deepEqual(w.pals, [old]);
  assert.ok(w.containers.some((c) => c.kind === 'corpse' && Math.hypot(c.x - 30, c.y - 7) < 1.5 && c.items.length));
  run(w, 1);
  // 倒很多次也不會壞
  for (let i = 0; i < 3; i++) {
    kill(w);
    run(w, 1.6);
    respawn(w, gear);
  }
  assert.equal(w.pals.length, 4);
  sweep(w);
  assert.equal(w.pals.length, 0);
  run(w, 0.5);
});

test('第一人稱測試房間：存檔不會變', () => {
  const profile = load(null);
  const before = JSON.stringify(profile);
  const w = createTest(3, JSON.parse(JSON.stringify({ loadout: profile.loadout, upgrades: profile.upgrades })));
  press(w, 'give', { id: 'loot_goldbar' });
  press(w, 'empty');
  kill(w);
  run(w, 2);
  assert.equal(JSON.stringify(profile), before);
  assert.equal(profile.inRaid, false);
  // 回到安全屋、再出發都正常
  const safe = createSafe(profile, 5);
  assert.ok(safe.safehouse && !safe.test);
  assert.ok(depart(profile) > 0);
  assert.ok(makeItem(safe, 'med_bandage'));
});
