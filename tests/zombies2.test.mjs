import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, stepWorldMulti, emptyInput, addPlayer } from '../src/sim/world.js';
import { ZM, skipToRound, addDrop, openBuyDoor, roundHp, roundCount, pickType, dogCount, reserveFor, ammoBoxPrice, giveWeapon } from '../src/sim/zombies.js';
import { B, boardsAt } from '../src/sim/tiles.js';
import { PERKS, PERK_SPOTS, GENERATOR, ASYLUM_SPAWNS, BUY_DOORS, AREAS, AMMO_SPOTS, AMMO_BOX, WALL_BUYS } from '../src/data/asylum.js';
import { generateAsylum } from '../src/sim/mapgen_asylum.js';
import { findInteractable } from '../src/sim/containers.js';
import { dealDamage, startReload, DOWNED, SELF_REVIVE, reviveTime } from '../src/sim/combat.js';
import { GameHost } from '../src/net/host.js';
import { createMirror, applySnapshot } from '../src/net/client.js';
import { cleanEvents } from '../src/net/events.js';
import { GAME_VERSION, SIM_HZ, PLAYER } from '../src/config.js';

// 殭屍模式第二批（0.30）：發電機、能力飲料、掉落道具、野狗回合、吐酸屍、盔甲屍、尖叫者

function calm(seed = 5) {
  const world = createWorld(seed, null, { map: 'asylum' });
  world.zm.timer = 1e9;
  for (let i = 0; i < BUY_DOORS.length; i++) openBuyDoor(world, i, null); // 四區都開，走得到每一台飲料機
  return world;
}
function stand(p, cell, face) {
  p.x = p.px = cell.x + 0.5;
  p.y = p.py = cell.y + 0.5;
  p.angle = Math.atan2(face.y - cell.y, face.x - cell.x);
}
function steps(world, n, input = {}) {
  const p = world.player;
  for (let i = 0; i < n; i++) stepWorld(world, { ...emptyInput(), aimX: p.x + Math.cos(p.angle) * 2, aimY: p.y + Math.sin(p.angle) * 2, ...input });
}
function pressE(world) {
  steps(world, 1, { interactPressed: true, interactHeld: true });
  steps(world, 1);
}
// 站到某個東西旁邊（四周走得到的那一格），面向它
function beside(world, p, c) {
  const cell = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => ({ x: c.x + dx, y: c.y + dy })).find((k) => !world.map.isSolid(k.x, k.y));
  stand(p, cell, c);
}
const spotOf = (perk) => PERK_SPOTS.find((s) => s.perk === perk);
// 第 r 回合的一隻殭屍，換成 type，放在玩家面前 dist 格（已經爬進來了）
function zombieAt(world, r, type, dist) {
  const p = world.player;
  world.zm.timer = 0;
  skipToRound(world, r);
  let z = null;
  for (let i = 0; i < 6 * SIM_HZ && !z; i++) {
    steps(world, 1);
    z = world.entities.find((e) => e.horde && !e.dead && !e.despawn);
  }
  world.zm.toSpawn = 0;
  for (const e of world.entities) if (e.horde && e !== z) e.despawn = true;
  z.type = type;
  z.zstate = 'in';
  z.x = z.px = p.x + Math.cos(p.angle) * dist;
  z.y = z.py = p.y + Math.sin(p.angle) * dist;
  return z;
}

test('療養院：發電機和每一台能力飲料機都摸得到（開了門之後）', () => {
  const { map } = generateAsylum(3);
  const s = ASYLUM_SPAWNS[0];
  const seen = new Uint8Array(map.w * map.h);
  const q = [[s.x, s.y]];
  seen[s.y * map.w + s.x] = 1;
  const pass = (x, y) => !map.isSolid(x, y) || map.getBlock(x, y) === B.BUYDOOR;
  while (q.length) {
    const [x, y] = q.pop();
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
      if (seen[ny * map.w + nx] || !pass(nx, ny)) continue;
      seen[ny * map.w + nx] = 1;
      q.push([nx, ny]);
    }
  }
  const near = (c) => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => seen[(c.y + dy) * map.w + c.x + dx]);
  assert.equal(map.getBlock(GENERATOR.x, GENERATOR.y), B.GENERATOR);
  assert.ok(near(GENERATOR));
  for (const k of PERK_SPOTS) {
    assert.equal(map.getBlock(k.x, k.y), B.PERK);
    assert.ok(near(k), `${PERKS[k.perk].name} 摸得到`);
  }
  for (const c of AMMO_SPOTS) {
    assert.equal(map.getBlock(c.x, c.y), B.AMMOBOX);
    assert.ok(near(c), '彈藥箱摸得到');
  }
});

test('平衡（0.31）：第 9 回合之後生命每回合 ×1.03、數量 1.5 倍、場上沒有上限（0.47）；神秘箱的槍備彈是彈匣 × 8，牆上的槍、開局的手槍 × 7（1.49.0 試玩：之前 × 5）', () => {
  assert.equal(roundHp(9), 260);
  assert.ok(Math.abs(roundHp(30) - 260 * 1.03 ** 21) < 1e-9);
  assert.equal(roundCount(10), 54);
  assert.equal(ZM.maxAlive, Infinity);
  assert.equal(reserveFor('pistol_old'), 56);
  assert.equal(reserveFor('rifle_carbine'), 70, '牆上的槍：彈匣 × 7');
  assert.equal(reserveFor('pistol_revolver'), 42, '牆上買得到的（神秘箱也有）照牆上的');
  assert.equal(reserveFor('rifle_ar'), 240);
  assert.equal(reserveFor('lmg_556'), 400, '最多 400');
  assert.equal(reserveFor('sniper_bolt'), 50, '狙擊槍至少 50');
  assert.equal(reserveFor('shotgun_police'), 56);
  assert.equal(reserveFor('launcher_40'), 8);
});

test('彈藥箱：補滿手上那把槍（神秘箱的槍 1500、牆上的槍半價、開局的手槍 300），每一回合每個人一次', () => {
  const world = calm();
  const p = world.player;
  world.zm.round = 3;
  p.pts = 10000;
  beside(world, p, AMMO_SPOTS[0]);
  assert.equal(findInteractable(world, p).kind, 'zammo');
  // 子彈是滿的：不收錢
  pressE(world);
  assert.equal(p.pts, 10000);
  // 開局的手槍
  p.weapons[1].mag = 0;
  p.inv = p.inv.filter((s) => s.id !== 'ammo_9mm');
  assert.equal(findInteractable(world, p).price, AMMO_BOX.starter);
  pressE(world);
  assert.equal(p.pts, 10000 - AMMO_BOX.starter);
  assert.equal(p.weapons[1].mag, 8);
  assert.equal(p.inv.filter((s) => s.id === 'ammo_9mm').reduce((n, s) => n + s.n, 0), reserveFor('pistol_old'));
  // 同一回合不能再用
  p.weapons[1].mag = 0;
  const pts = p.pts;
  assert.equal(findInteractable(world, p).used, true);
  pressE(world);
  assert.equal(p.pts, pts);
  assert.equal(p.weapons[1].mag, 0);
  // 下一回合：神秘箱的槍 1500
  world.zm.round = 4;
  giveWeapon(world, p, 'rifle_ar');
  p.weapons[0].mag = 3;
  p.inv = p.inv.filter((s) => s.id !== 'ammo_762');
  assert.equal(ammoBoxPrice('rifle_ar'), AMMO_BOX.price);
  pressE(world);
  assert.equal(p.pts, pts - AMMO_BOX.price);
  assert.equal(p.weapons[0].mag, 30);
  assert.equal(p.inv.filter((s) => s.id === 'ammo_762').reduce((n, s) => n + s.n, 0), 240);
  // 牆上的槍：半價
  const wb = WALL_BUYS.find((g) => g.weapon === 'smg_worn');
  assert.equal(ammoBoxPrice('smg_worn'), Math.ceil(wb.price / 2));
  // 拿著刀：不行
  world.zm.round = 5;
  p.slot = 2;
  const pts2 = p.pts;
  pressE(world);
  assert.equal(p.pts, pts2);
});

test('能力飲料：沒電只有自救能喝；開了發電機才能喝其他的；生命上限、換彈快、射速快、耐力都有效；最多 4 種', () => {
  const world = calm();
  const p = world.player;
  p.pts = 100000;
  beside(world, p, spotOf('jug'));
  assert.equal(findInteractable(world, p).kind, 'zperk');
  assert.equal(findInteractable(world, p).power, false);
  pressE(world);
  assert.ok(!p.perks.includes('jug'), '沒電喝不到');
  assert.equal(p.pts, 100000);
  beside(world, p, GENERATOR);
  assert.equal(findInteractable(world, p).kind, 'zpower');
  pressE(world);
  assert.equal(world.zm.power, true);
  for (const perk of ['jug', 'speed', 'tap', 'stamina']) {
    beside(world, p, spotOf(perk));
    pressE(world);
    assert.ok(p.perks.includes(perk), `喝到了${PERKS[perk].name}`);
  }
  assert.equal(p.pts, 100000 - PERKS.jug.price - PERKS.speed.price - PERKS.tap.price - PERKS.stamina.price);
  assert.equal(p.maxHp, 250);
  assert.equal(p.hp, 250, '喝下去就多 150 血');
  assert.equal(p.staminaMax, PLAYER.staminaMax * 2.5, '耐力：體力 2.5 倍');
  assert.equal(p.staminaRegenMul, 2, '體力回復快一倍');
  assert.ok(p.staminaDelayMul < 1, '停下來很快就開始回復');
  // 換彈快：換彈時間減半
  p.weapons[1].mag = 0;
  p.slot = 1;
  startReload(world, p);
  assert.ok(Math.abs(p.reloadT - 1.4 * 0.5) < 1e-6);
  p.reloadT = 0;
  // 射速快：開一槍之後的冷卻 ×0.75
  p.weapons[1].mag = 8;
  p.fireCd = 0;
  steps(world, 1, { firePressed: true, fireHeld: true });
  assert.ok(Math.abs(p.fireCd - (60 / 300) * 0.75 + 1 / SIM_HZ) < 0.02, `冷卻 ${p.fireCd}`);
  // 最多 4 種
  beside(world, p, spotOf('revive'));
  pressE(world);
  assert.ok(!p.perks.includes('revive'));
  assert.equal(p.perks.length, 4);
  // 倒地（死掉）：全部沒了
  dealDamage(world, p, 1e6, { id: -5, kind: 'npc', name: '霧屍', x: p.x, y: p.y }, { name: '霧屍的撲咬', rarity: 'common' });
  steps(world, 1);
  assert.deepEqual(p.perks, []);
  assert.equal(p.maxHp, 100);
});

test('自救（單人）：倒下時先倒地，4 秒後自己站起來，能力飲料都沒了；一場最多買 3 次；沒喝就直接結束', () => {
  const world = calm();
  const p = world.player;
  p.pts = 100000;
  beside(world, p, spotOf('revive'));
  assert.equal(findInteractable(world, p).price, PERKS.revive.price);
  pressE(world);
  assert.ok(p.perks.includes('revive'), '自救不用電');
  const zsrc = { id: -5, kind: 'npc', name: '霧屍', x: p.x + 1, y: p.y };
  dealDamage(world, p, 1e6, zsrc, { name: '霧屍的撲咬', rarity: 'common' });
  assert.ok(p.downed && p.downed.self, '先倒地');
  assert.ok(!p.dead);
  steps(world, 1);
  assert.deepEqual(p.perks, []);
  assert.equal(world.zm.over, null);
  steps(world, SELF_REVIVE * SIM_HZ + 2);
  assert.equal(p.downed, null, '自己站起來了');
  assert.ok(p.hp >= DOWNED.hp && p.hp < DOWNED.hp + 5, '站起來只剩一點血（之後慢慢回）');
  for (let i = 0; i < 2; i++) {
    pressE(world);
    assert.ok(p.perks.includes('revive'));
    p.perks = [];
  }
  pressE(world);
  assert.ok(!p.perks.includes('revive'), '第 4 次買不到');
  dealDamage(world, p, 1e6, zsrc, { name: '霧屍的撲咬', rarity: 'common' });
  assert.ok(p.dead, '沒喝自救：直接死');
  steps(world, 2);
  assert.ok(world.zm.over);
});

test('合作：自救比較貴，喝了之後扶隊友快一倍；隊友倒地時不會自己站起來', () => {
  const world = calm();
  world.coop = true;
  const a = world.player;
  const b = addPlayer(world, { name: 'B' });
  a.pts = 5000;
  beside(world, a, spotOf('revive'));
  assert.equal(findInteractable(world, a).price, PERKS.revive.coopPrice);
  pressE(world);
  assert.ok(a.perks.includes('revive'));
  assert.equal(reviveTime(a), DOWNED.revive / 2);
  b.x = b.px = a.x + 0.6;
  b.y = b.py = a.y;
  dealDamage(world, b, 1e6, { id: -5, kind: 'npc', name: '霧屍', x: b.x, y: b.y }, { name: '霧屍的撲咬', rarity: 'common' });
  assert.ok(b.downed && !b.downed.self);
  const inputs = new Map([[a.id, { ...emptyInput(), interactHeld: true }]]);
  for (let i = 0; i < (DOWNED.revive / 2) * SIM_HZ + 3; i++) stepWorldMulti(world, inputs);
  assert.equal(b.downed, null, '2.5 秒就扶起來了');
});

test('掉落道具：一擊必殺、雙倍分數、全場爆炸（不算分數、爆屍不爆）、木板全修、彈藥補滿', () => {
  const world = calm();
  const p = world.player;
  p.hp = p.maxHp = 1e6;
  const at = (kind) => {
    addDrop(world, kind, p.x + 0.3, p.y);
    steps(world, 1);
  };
  // 一擊必殺
  const z = zombieAt(world, 20, 'zombie', 1.6);
  z.hp = z.maxHp = 600;
  at('insta');
  assert.ok(world.zm.insta > 0);
  for (let i = 0; i < 20 && !z.dead; i++) steps(world, 1, { firePressed: true, fireHeld: true, aimX: z.x, aimY: z.y });
  assert.ok(z.dead, '一發就死');
  world.zm.insta = 0;
  // 雙倍分數
  at('double');
  const z2 = zombieAt(world, 3, 'zombie', 1.6);
  z2.hp = 1;
  const before = p.pts;
  for (let i = 0; i < 20 && !z2.dead; i++) steps(world, 1, { firePressed: true, fireHeld: true, aimX: z2.x, aimY: z2.y });
  assert.ok(z2.dead);
  assert.ok([2 * (ZM.hit + ZM.kill), 2 * (ZM.hit + ZM.kill + ZM.head)].includes(p.pts - before), `雙倍：${p.pts - before}`);
  world.zm.double = 0;
  // 全場爆炸：殭屍全死、每個人 +400、不算殺了幾隻；爆屍不會再爆
  const z3 = zombieAt(world, 6, 'bloater', 1.2);
  const kills = p.zkills;
  const hp = p.hp;
  const pts = p.pts;
  at('nuke');
  assert.ok(z3.dead);
  steps(world, 2);
  assert.equal(p.zkills, kills);
  assert.equal(p.pts, pts + ZM.nukePts);
  assert.equal(p.hp, hp, '爆屍沒有爆');
  assert.ok(Math.hypot(world.zm.lastKill.x - z3.x, world.zm.lastKill.y - z3.y) < 1e-6, '全場爆炸炸死的也記得死在哪裡');
  // 木板全修
  for (const w of world.zm.windows) world.map.setBlock(w.x, w.y, B.BOARDS_0 + 1);
  const pts2 = p.pts;
  at('carpenter');
  assert.ok(world.zm.windows.every((w) => boardsAt(world.map.getBlock(w.x, w.y)) === 6));
  assert.equal(p.pts, pts2 + ZM.carpenterPts);
  // 彈藥補滿
  p.weapons[1].mag = 0;
  p.inv = p.inv.filter((s) => s.id !== 'ammo_9mm' && s.id !== 'throw_frag');
  at('ammo');
  assert.equal(p.weapons[1].mag, 8);
  assert.equal(p.inv.filter((s) => s.id === 'ammo_9mm').reduce((n, s) => n + s.n, 0), reserveFor('pistol_old'));
  assert.equal(p.inv.filter((s) => s.id === 'throw_frag').reduce((n, s) => n + s.n, 0), ZM.grenadesMax);
  // 沒撿：時間到就消失
  addDrop(world, 'double', p.x + 8, p.y);
  steps(world, (ZM.dropLife + 1) * SIM_HZ);
  assert.equal(world.zm.drops.length, 0);
});

test('打死殭屍偶爾掉道具，一回合最多 4 個', () => {
  const world = calm();
  const p = world.player;
  p.hp = p.maxHp = 1e9;
  stand(p, { x: ASYLUM_SPAWNS[0].x, y: ASYLUM_SPAWNS[0].y }, { x: ASYLUM_SPAWNS[0].x + 1, y: ASYLUM_SPAWNS[0].y });
  const drop = ZM.drop;
  ZM.drop = 1; // 一定掉：看上限
  try {
    zombieAt(world, 4, 'zombie', 1.6).hp = 1;
    for (let k = 0; k < 6; k++) {
      let z = world.entities.find((e) => e.horde && !e.dead && !e.despawn);
      if (!z) {
        world.zm.state = 'active'; // 上一隻死了這一回合就結束了：讓它繼續出
        world.zm.toSpawn = 1;
        world.zm.spawnT = 0;
        for (let i = 0; i < 5 * SIM_HZ && !z; i++) {
          steps(world, 1);
          z = world.entities.find((e) => e.horde && !e.dead && !e.despawn);
        }
        z.zstate = 'in';
        z.x = z.px = p.x + Math.cos(p.angle) * 1.6;
        z.y = z.py = p.y + Math.sin(p.angle) * 1.6;
        z.hp = 1;
      }
      for (let i = 0; i < 30 && !z.dead; i++) steps(world, 1, { firePressed: true, fireHeld: true, aimX: z.x, aimY: z.y, reloadPressed: p.weapons[1].mag === 0 });
      assert.ok(z.dead);
    }
  } finally {
    ZM.drop = drop;
  }
  assert.equal(world.zm.dropsRound, ZM.dropsPerRound);
});

test('野狗回合：直接出現在屋子裡（離人遠一點），全部打死之後掉一個彈藥補滿，下一次在 4～6 回合後', () => {
  const world = calm(9);
  const p = world.player;
  p.hp = p.maxHp = 1e9;
  const zm = world.zm;
  assert.ok(zm.dogRound >= 5 && zm.dogRound <= 7);
  zm.timer = 0;
  skipToRound(world, zm.dogRound);
  steps(world, 1);
  assert.equal(zm.dogs, true);
  assert.equal(zm.toSpawn, dogCount(zm.round, 1));
  assert.ok(world.events.some((e) => e.type === 'zround' && e.dogs));
  let dogs = [];
  for (let i = 0; i < 30 * SIM_HZ && zm.toSpawn > 0; i++) steps(world, 1);
  dogs = world.entities.filter((e) => e.horde && e.type === 'dog');
  assert.ok(dogs.length >= 3);
  for (const d of dogs) {
    assert.equal(d.zstate, 'in');
    assert.ok(AREAS.some((a) => d.x >= a.x && d.x < a.x + a.w + 1 && d.y >= a.y && d.y < a.y + a.h + 1), '在屋子裡');
  }
  const round = zm.round;
  // 全部打死
  for (let i = 0; i < 60 && world.entities.some((e) => e.horde && !e.dead); i++) {
    for (const e of world.entities) if (e.horde && !e.dead) dealDamage(world, e, 1e6, p, { name: '老舊手槍', rarity: 'common' });
    steps(world, 1);
  }
  steps(world, 2);
  assert.equal(zm.state, 'break');
  assert.ok(zm.drops.some((d) => d.kind === 'ammo'), '掉了彈藥補滿');
  assert.ok(zm.dogRound >= round + 4 && zm.dogRound <= round + 6);
  assert.equal(zm.dogs, false);
});

test('吐酸屍：幾格外停下來吐酸液，落地一灘；站在裡面扣血、走得慢', () => {
  const world = calm();
  const p = world.player;
  stand(p, { x: ASYLUM_SPAWNS[0].x, y: ASYLUM_SPAWNS[0].y }, { x: ASYLUM_SPAWNS[0].x + 1, y: ASYLUM_SPAWNS[0].y });
  p.hp = p.maxHp = 1000;
  const z = zombieAt(world, 9, 'spitter', 5);
  z.hp = z.maxHp = 1e6;
  let spat = false;
  for (let i = 0; i < 3 * SIM_HZ && !world.zm.acids.length; i++) {
    steps(world, 1);
    if (z.spitW) spat = true;
  }
  assert.ok(spat, '有停下來準備吐');
  assert.ok(world.zm.acids.length, '地上有一灘酸液');
  const a = world.zm.acids[0];
  assert.ok(Math.hypot(a.x - p.x, a.y - p.y) < 1, '吐在你站的地方');
  const hp = p.hp;
  z.x = z.px = p.x + 20; // 拿遠一點，不要咬到
  steps(world, SIM_HZ);
  assert.ok(p.hp < hp, '站在酸液裡扣血');
  assert.ok(p.zslow > world.time, '走得慢');
  steps(world, 7 * SIM_HZ);
  assert.equal(world.zm.acids.length > 0 ? world.zm.acids.every((k) => k !== a) : true, true, '過幾秒就乾了');
});

test('盔甲屍：手槍打身體幾乎沒用，打頭照樣痛', () => {
  assert.equal(pickType({ float: () => 0.99 }, 20), 'zombie');
  assert.equal(pickType({ float: () => 0.5 }, 1), 'zombie');
  const world = calm();
  const p = world.player;
  const z = zombieAt(world, 9, 'armored', 1.6);
  z.hide = 2;
  z.headHide = 0;
  z.hp = z.maxHp = 1000;
  // 子彈打身體 pen 1 vs 2 級 → ×0.25；打頭沒有保護
  const before = z.hp;
  steps(world, 1, { firePressed: true, fireHeld: true, aimX: z.x, aimY: z.y });
  for (let i = 0; i < 10; i++) steps(world, 1);
  const hit = world.events.filter((e) => e.type === 'hit' && e.id === z.id).at(-1);
  assert.ok(hit, '打中了');
  assert.ok(hit.headshot ? hit.damage > 20 : hit.damage <= 24 * 0.25 + 1e-6, `傷害 ${hit.damage}（爆頭 ${hit.headshot}）`);
  assert.ok(z.hp < before);
});

test('一擊必殺：刀砍有硬皮的盔甲屍也是一下就死', () => {
  const world = calm();
  const p = world.player;
  const z = zombieAt(world, 9, 'armored', 1.6);
  z.hide = 2;
  z.hp = z.maxHp = 300;
  world.zm.insta = 10;
  dealDamage(world, z, 34, p, { name: '生鏽小刀', rarity: 'common' }, { melee: true });
  assert.ok(z.dead);
});

test('尖叫者：叫一聲，附近的殭屍跑得更快一陣子', () => {
  const world = calm();
  const p = world.player;
  stand(p, { x: ASYLUM_SPAWNS[0].x, y: ASYLUM_SPAWNS[0].y }, { x: ASYLUM_SPAWNS[0].x + 1, y: ASYLUM_SPAWNS[0].y });
  p.hp = p.maxHp = 1e9;
  const s = zombieAt(world, 11, 'screamer', 6);
  s.hp = s.maxHp = 1e6;
  // 旁邊一隻普通的
  world.zm.toSpawn = 1;
  world.zm.spawnT = 0;
  let o = null;
  for (let i = 0; i < 5 * SIM_HZ && !o; i++) {
    steps(world, 1);
    o = world.entities.find((e) => e.horde && !e.dead && !e.despawn && e !== s);
  }
  o.zstate = 'in';
  o.hp = o.maxHp = 1e6;
  o.x = o.px = s.x + 1;
  o.y = o.py = s.y;
  const base = o.baseSpeed;
  let screamed = false;
  for (let i = 0; i < 8 * SIM_HZ && !screamed; i++) {
    steps(world, 1);
    screamed = world.events.some((e) => e.type === 'zscream');
  }
  assert.ok(screamed, '叫了');
  steps(world, 1);
  assert.ok(o.rushUntil > world.time);
  assert.ok(Math.abs(o.speed - base * ENEMY_BOOST) < 1e-6, '變快了');
});
const ENEMY_BOOST = 1.35;

test('連線：電、能力飲料、掉落道具、酸液送給加入的人（照表檢查）', () => {
  const h = new GameHost({ seed: 79, code: '123456', map: 'asylum' });
  const msgs = [];
  const sess = h.connect((t) => msgs.push(JSON.parse(t)), () => {});
  h.message(sess, JSON.stringify({ t: 'hello', v: GAME_VERSION, code: '123456', name: '小明' }));
  const w = msgs.find((m) => m.t === 'w');
  const me = h.world.byId.get(w.id);
  const mirror = createMirror(w.seed, w.id, w.mapId);
  const zm = h.world.zm;
  zm.power = true;
  zm.insta = 12;
  me.perks = ['jug', 'tap'];
  addDrop(h.world, 'nuke', me.x + 3, me.y);
  zm.acids.push({ x: me.x + 2, y: me.y, t: 1, dur: 6, r: 1.3, dps: 10, owner: 1, type: 'spitter' });
  h.tick();
  applySnapshot(mirror, msgs.at(-1));
  assert.equal(mirror.zm.power, true);
  assert.ok(Math.abs(mirror.zm.insta - 12) < 0.1);
  assert.deepEqual(mirror.player.perks, ['jug', 'tap']);
  assert.equal(mirror.zm.drops[0].kind, 'nuke');
  assert.equal(mirror.zm.acids.length, 1);
  // 壞掉的資料不會讓加入的人當掉
  applySnapshot(mirror, { t: 's', k: 1, tm: 1, e: [], b: [], c: [], ev: [], zm: { dr: [['length', 1, 2, 3], [99, 1, 1, 1], 'x'], ac: [[NaN, 1]], sp: [{}], pu: 'x' }, me: { zp: ['__proto__', 'jug', 'jug', 5] } });
  assert.deepEqual(mirror.zm.drops, []);
  assert.deepEqual(mirror.zm.acids, []);
  assert.equal(mirror.zm.insta, 0);
  const ev = cleanEvents([
    { type: 'zperk', id: 1, perk: 'jug' }, { type: 'zperk', id: 1, perk: 'toString' },
    { type: 'zpickup', kind: 'nuke', by: 1 }, { type: 'zdrop', kind: 'constructor', x: 1, y: 1 },
    { type: 'zround', round: 6, dogs: true }, { type: 'zscream', id: 3, x: 1, y: 2 },
  ], 96, 76);
  assert.deepEqual(ev.map((e) => e.type), ['zperk', 'zpickup', 'zround', 'zscream']);
});
