import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, emptyInput, addPlayer } from '../src/sim/world.js';
import { GameMap } from '../src/sim/map.js';
import { B, OPAQUE } from '../src/sim/tiles.js';
import { lineClear } from '../src/sim/visibility.js';
import { makeItem } from '../src/sim/inventory.js';
import { fire } from '../src/sim/combat.js';
import { createSafehouse } from '../src/sim/safehouse.js';
import { newProfile } from '../src/sim/profile.js';
import { WEAPONS, ITEMS, RARITY_ORDER } from '../src/data/items.js';
import { ENEMIES } from '../src/data/enemies.js';
import { affixesFor } from '../src/data/affixes.js';
import { FIND_LOOT, FIND_SITE, FIND_DROPS } from '../src/data/loot.js';
import { GameHost } from '../src/net/host.js';
import { createMirror, applySnapshot } from '../src/net/client.js';
import { cleanEvents } from '../src/net/events.js';
import { GAME_VERSION, MAX_THROWABLES } from '../src/config.js';

// 榴彈發射器（40mm 榴彈：飛向準心，撞到人、牆就爆，太近是啞彈）和 0.25 的新掉落（另外擲，原本的東西不變）

const GL = WEAPONS.launcher_40;
function arena(npcs = [], build) {
  const map = new GameMap(60, 40);
  if (build) build(map);
  const world = createWorld(1, { map, spawn: { x: 10.5, y: 20.5 }, npcSpawns: npcs.map((n) => ({ angle: Math.PI, ...n })) });
  const p = world.player;
  p.weapons = [makeItem(world, 'launcher_40'), null];
  p.slot = 0;
  p.inv = [Object.assign(makeItem(world, 'ammo_40mm', 6), { n: 6 })];
  p.angle = 0;
  p.hp = p.maxHp = 1000;
  return world;
}
const step = (world, input = {}, n = 1) => {
  for (let i = 0; i < n; i++) stepWorld(world, { ...emptyInput(), ...input });
};
// 開一發：瞄準 (x, y)，然後讓它飛完
function shoot(world, x, y, frames = 90) {
  world.events.splice(0);
  const events = [];
  step(world, { firePressed: true, aiming: true, aimX: x, aimY: y });
  events.push(...world.events);
  for (let i = 0; i < frames; i++) {
    world.events.splice(0);
    step(world, { aiming: true, aimX: x, aimY: y });
    events.push(...world.events);
  }
  return events;
}
const dummy = (world, x, y) => {
  const n = world.entities.find((e) => e.kind === 'npc');
  n.x = n.px = x;
  n.y = n.py = y;
  n.hp = n.maxHp = 1000;
  n.armor = null;
  n.helmet = null;
  n.inv = [];
  return n;
};

test('發射：扣彈匣（不是背包）、只出一顆榴彈、沒有子彈；飛得比手丟的快；落點最遠到射程', () => {
  const world = arena();
  const p = world.player;
  const gun = p.weapons[0];
  assert.equal(gun.mag, 1);
  step(world, { firePressed: true, aimX: 1e6, aimY: 20.5 });
  assert.equal(gun.mag, 0);
  assert.equal(p.inv[0].n, 6, '背包裡的不會少');
  assert.equal(world.bullets.length, 0);
  assert.equal(world.throwables.length, 1);
  const g = world.throwables[0];
  assert.equal(g.kind, 'shell');
  assert.ok(g.speed > 13);
  assert.ok(g.left <= GL.range + 1e-9, '最遠到射程');
  // 準心是 NaN：飛到最遠
  const w2 = arena();
  step(w2, { firePressed: true });
  assert.ok(Math.abs(w2.throwables[0].left - GL.range) < 1e-9);
  // 彈匣空了：再按是空膛，會用 40mm 換彈
  step(world, {}, 100);
  step(world, { firePressed: true, aimX: 30, aimY: 20.5 });
  assert.ok(p.reloadT > 0 || gun.mag === 1, '開始換彈');
  step(world, {}, Math.ceil(GL.reload * 60) + 5);
  assert.equal(gun.mag, 1);
  assert.equal(p.inv[0].n, 5);
});

test('爆炸：準心附近的人受傷、牆後面的不會；直接打中的比只吃爆炸痛；擊殺算發射的人', () => {
  // 準心在 (24, 20.5)，敵人在旁邊 1.5 格
  const world = arena([{ type: 'merc', x: 24.5, y: 22 }]);
  const n = dummy(world, 24.5, 22);
  const ev = shoot(world, 24.5, 20.5);
  assert.ok(ev.some((e) => e.type === 'explode'), '爆了');
  const near = 1000 - n.hp;
  assert.ok(near > 30, `旁邊的人受傷 ${near}`);
  // 直接打中：在路上的人
  const w2 = arena([{ type: 'merc', x: 20.5, y: 20.5 }]);
  const m = dummy(w2, 20.5, 20.5);
  const ev2 = shoot(w2, 30.5, 20.5);
  const direct = 1000 - m.hp;
  assert.ok(ev2.some((e) => e.type === 'explode'));
  assert.ok(direct > near, `直接打中 ${direct} > 旁邊 ${near}`);
  assert.ok(direct >= GL.damage + GL.direct - 1, `直接打中 ${direct}`);
  // 牆後面：炸不到
  const w3 = arena([{ type: 'merc', x: 24.5, y: 23.5 }], (map) => {
    for (let x = 20; x < 30; x++) map.setBlock(x, 22, B.WALL);
  });
  const k = dummy(w3, 24.5, 23.5);
  shoot(w3, 24.5, 21);
  assert.equal(k.hp, 1000, '牆後面的不會被炸到');
  // 擊殺：算發射的人
  const w4 = arena([{ type: 'merc', x: 20.5, y: 20.5 }]);
  const d = dummy(w4, 20.5, 20.5);
  d.hp = 50;
  const ev4 = shoot(w4, 30.5, 20.5);
  assert.ok(d.dead);
  assert.ok(ev4.some((e) => e.type === 'death' && e.id === d.id && e.by === w4.player.id));
});

test('啞彈：3 格內撞到牆不會爆、自己不會受傷；打自己腳邊（準心太近）也不會爆', () => {
  const world = arena([], (map) => {
    for (let y = 15; y < 26; y++) map.setBlock(12, y, B.WALL);
  });
  const p = world.player;
  const ev = shoot(world, 30, 20.5);
  assert.ok(!ev.some((e) => e.type === 'explode'), '沒有爆');
  assert.ok(ev.some((e) => e.type === 'land' && e.kind === 'shell'));
  assert.equal(p.hp, 1000);
  assert.equal(world.throwables.length, 0);
  // 準心在 2 格外：飛到準心停下來，還沒飛夠遠，不會爆
  const w2 = arena();
  const ev2 = shoot(w2, 12.5, 20.5);
  assert.ok(!ev2.some((e) => e.type === 'explode'));
  assert.equal(w2.player.hp, 1000);
});

test('炸死自己：死亡畫面寫「被自己的榴彈發射器炸死」；被別的玩家炸死寫榴彈發射器', () => {
  // 準心 4 格外（剛好會爆），自己在爆炸範圍裡
  const world = arena();
  const p = world.player;
  p.hp = 5;
  p.armor = null;
  shoot(world, 14.5, 20.5);
  assert.ok(p.dead);
  assert.match(p.result.reason, /被自己的榴彈發射器炸死/);
  // 被另一個玩家炸死
  const w2 = arena();
  const b = addPlayer(w2, { name: 'B', spawn: { x: 20.5, y: 20.5 } });
  b.hp = 20;
  b.armor = null;
  shoot(w2, 30.5, 20.5);
  assert.ok(b.dead);
  assert.equal(b.result.weapon, GL.name);
});

test('安全屋裡不能開（不扣子彈）；投擲物滿了不發也不扣；敵人不會拿；沒有擴充彈匣、神射詞條', () => {
  const sh = createSafehouse(newProfile());
  const p = sh.player;
  p.weapons = [makeItem(sh, 'launcher_40'), null];
  p.slot = 0;
  sh.events.splice(0);
  assert.equal(fire(sh, p, 0, false, false), false);
  assert.equal(p.weapons[0].mag, 1);
  assert.ok(sh.events.some((e) => e.type === 'notice' && /安全屋/.test(e.text)));
  const world = arena();
  for (let i = 0; i < MAX_THROWABLES; i++) world.throwables.push({ id: 1000 + i, item: 'throw_smoke', kind: 'smoke', owner: -1, x: 50, y: 5, px: 50, py: 5, dx: 1, dy: 0, left: 0, t: 0, fuse: 999, landed: true });
  assert.equal(fire(world, world.player, 0, false, false), false);
  assert.equal(world.player.weapons[0].mag, 1, '沒有白扣一發');
  for (const [type, e] of Object.entries(ENEMIES)) {
    for (const id of Object.keys(e.weapons ?? {})) assert.ok(!WEAPONS[id]?.launcher, `${type} 拿了 ${id}`);
  }
  const allowed = affixesFor('weapon', 'launcher_40');
  assert.ok(!allowed.includes('extended') && !allowed.includes('deadeye'));
  assert.ok(allowed.length > 0);
});

test('連線：榴彈送得到（代碼 4）、牆後面飛的不送；啞彈的落地事件收得到', () => {
  const h = new GameHost({ seed: 5, code: '123456' });
  const inbox = [];
  const a = h.connect((t) => inbox.push(JSON.parse(t)), () => {});
  h.message(a, JSON.stringify({ t: 'hello', v: GAME_VERSION, code: '123456', name: 'A' }));
  for (const e of h.world.entities) if (e.kind === 'npc') e.x = e.y = 2;
  const pa = a.player;
  const w = inbox.find((m) => m.t === 'w');
  const mirror = createMirror(w.seed, w.id);
  const shell = (x, y, owner = -5) => ({ id: 900 + h.world.throwables.length, shell: true, kind: 'shell', item: 'ammo_40mm', weapon: 'launcher_40', owner, x, y, px: x, py: y, dx: 1, dy: 0, left: 0.01, traveled: 0, speed: 0, arm: 3, direct: 0, t: 0, fuse: 99, landed: false, ox: x, oy: y, blast: { radius: 4.5, damage: 0, pen: 3, noise: 1 } });
  // 找一個看得到、一個看不到（中間有牆）的位置
  const map = h.world.map;
  let seen = null;
  let hidden = null;
  for (let dx = -12; dx <= 12 && (!seen || !hidden); dx++) {
    for (let dy = -12; dy <= 12; dy++) {
      const x = Math.floor(pa.x) + dx + 0.5;
      const y = Math.floor(pa.y) + dy + 0.5;
      if (!map.inBounds(x, y) || map.isSolid(Math.floor(x), Math.floor(y)) || Math.hypot(dx, dy) < 4) continue;
      const clear = (ox, oy) => lineClear(map, OPAQUE, ox, oy, x, y);
      if (!seen && clear(pa.x, pa.y)) seen = [x, y];
      if (!hidden && !clear(pa.x, pa.y)) hidden = [x, y];
    }
  }
  assert.ok(seen && hidden, '找得到看得到、看不到的位置');
  h.world.throwables.push(shell(seen[0], seen[1]));
  h.world.throwables.push(shell(hidden[0], hidden[1]));
  h.message(a, JSON.stringify({ t: 'in', i: emptyInput() }));
  h.tick();
  const snap = inbox.at(-1);
  assert.equal(snap.th.length, 1, '牆後面的不送');
  assert.equal(snap.th[0][2], 4);
  applySnapshot(mirror, snap);
  assert.equal(mirror.throwables[0].kind, 'shell');
  const ev = cleanEvents([{ type: 'land', x: 5, y: 5, kind: 'shell' }], 100, 100);
  assert.equal(ev[0].kind, 'shell');
});

test('0.25 的新東西：另外擲（同一個種子一樣），原本箱子、敵人身上的東西完全不變；保險箱只有稀有以上', () => {
  const NEW = new Set(['pistol_45', 'shotgun_police', 'smg_rapid', 'rifle_marksman', 'rifle_mil', 'launcher_40', 'ammo_40mm', 'loot_phone', 'loot_laptop', 'loot_luxwatch', 'loot_jewelry', 'loot_art', 'melee_hunting', 'melee_katana']); // 1.49.1 獵刀、武士刀用同一組亂數擲
  for (const id of NEW) assert.ok(ITEMS[id].noPool, `${id} 要是 noPool`);
  // 0.39 做醫療品的素材、0.48 的針劑是之後才擲的（編號接在後面，會跟著前面的變）：不比
  const LATER = new Set(['loot_cloth', 'loot_alcohol', 'loot_herb', 'loot_chem', 'med_regen', 'med_morphine', 'med_adrenaline', 'med_guard', 'med_focus', 'med_undying', 'ammo_9mm_lg', 'ammo_45_lg', 'ammo_12g_lg', 'ammo_556_lg', 'ammo_762_lg', 'ammo_bolt_lg', 'ammo_308_hap', 'bag_gold', 'att_headlamp', 'att_nvg']); // 0.60 金色的東西也是之後才擲
  const sig = (w, keepNew) => {
    const out = [];
    for (const c of w.containers) out.push(c.items.filter((it) => !LATER.has(it.id) && (keepNew || !NEW.has(it.id))).map((it) => `${it.uid}:${it.id}:${it.n}:${it.mag ?? ''}`).join(','));
    for (const e of w.entities) if (e.kind === 'npc') out.push([...(e.carry ?? []), ...(e.inv ?? [])].filter((it) => !LATER.has(it.id) && (keepNew || !NEW.has(it.id))).map((it) => `${it.uid}:${it.id}:${it.n}`).join(','));
    return out.join('|');
  };
  for (const map of ['forest', 'mine']) {
    for (const seed of [7331, 42]) {
      const a = createWorld(seed, null, { players: 0, map });
      const b = createWorld(seed, null, { players: 0, map });
      assert.equal(sig(a, true), sig(b, true), '同一個種子一樣');
      // 把新的掉落表清空再產生一次：原本的東西一樣
      const saved = [{ ...FIND_LOOT }, { ...FIND_SITE }, { ...FIND_DROPS }];
      for (const t of [FIND_LOOT, FIND_SITE, FIND_DROPS]) for (const k of Object.keys(t)) delete t[k];
      let c;
      try {
        c = createWorld(seed, null, { players: 0, map });
      } finally {
        Object.assign(FIND_LOOT, saved[0]);
        Object.assign(FIND_SITE, saved[1]);
        Object.assign(FIND_DROPS, saved[2]);
      }
      assert.equal(sig(a, false), sig(c, true), `${map} ${seed}：原本的東西不變`);
      for (const k of a.containers.filter((x) => x.kind === 'safe')) {
        for (const it of k.items) if (NEW.has(it.id)) assert.ok(RARITY_ORDER.indexOf(ITEMS[it.id].rarity) >= 2, `保險箱裡的 ${it.id}`);
      }
    }
  }
  // 地圖上找得到：兩張地圖幾個種子加起來，每一樣至少出現一次
  const found = new Set();
  for (const map of ['forest', 'mine']) {
    for (let seed = 1; seed <= 8; seed++) {
      const w = createWorld(seed, null, { players: 0, map });
      for (const c of w.containers) for (const it of c.items) if (NEW.has(it.id)) found.add(it.id);
      for (const e of w.entities) for (const it of e.carry ?? []) if (NEW.has(it.id)) found.add(it.id);
    }
  }
  assert.deepEqual([...NEW].filter((id) => !found.has(id)), [], '都找得到');
});

test('軍規突擊步槍真的比 5.56 步槍快（60 Hz 下不會卡在邊界變慢）；箱子裡找到的新槍有的已經裝了配件', () => {
  const shots = (id) => {
    const world = arena();
    const p = world.player;
    p.weapons = [makeItem(world, id), null];
    p.weapons[0].mag = 1000;
    let n = 0;
    for (let i = 0; i < 120; i++) {
      const before = p.weapons[0].mag;
      step(world, { fireHeld: true, firePressed: i === 0, aimX: 30, aimY: 20.5 });
      if (p.weapons[0].mag < before) n++;
    }
    return n;
  };
  assert.ok(shots('rifle_mil') > shots('rifle_556'), '軍規突擊步槍比較快');
  const NEW_GUNS = new Set(Object.keys(WEAPONS).filter((id) => WEAPONS[id].noPool && id !== 'pistol_silenced'));
  let boxed = 0;
  let withAtt = 0;
  for (let seed = 1; seed <= 30; seed++) {
    const w = createWorld(seed, null, { players: 0 });
    for (const c of w.containers) {
      for (const it of c.items) {
        if (!NEW_GUNS.has(it.id)) continue;
        boxed++;
        if (it.att && Object.keys(it.att).length) withAtt++;
      }
    }
    for (const e of w.entities) for (const it of e.carry ?? []) if (NEW_GUNS.has(it.id)) assert.ok(!it.att, '敵人身上帶的不裝');
  }
  assert.ok(boxed > 10, `箱子裡的新槍 ${boxed}`);
  assert.ok(withAtt > 0 && withAtt < boxed, `裝了配件的 ${withAtt}/${boxed}`);
});
