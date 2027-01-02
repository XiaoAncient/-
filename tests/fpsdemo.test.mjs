import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CASE } from '../demo/fps/fitems.js';
import { caseBits, caseGeo } from '../demo/fps/fknives.js';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build, isStub } from '../tools/webdemo.mjs';
import { MouseFilter, edgeOf, lockMouse, rawMouse, splitMoves } from '../demo/fps/fmouse.js';
import { Watch, bearing, marks } from '../demo/fps/fwatch.js';
import { musicFiles } from '../demo/fps/fambience.js';
import { REC, Sfx, hearing, sharedFiles, soundFiles, tail, voiceFile } from '../demo/fps/faudio.js';
import { HOLDS, buildHand, drawHand } from '../demo/fps/fhand.js';
import { INK, LOOK, SHADERS } from '../demo/fps/fshader.js';
import { createWorld, step, emptyCmd, hitBody, eyeOf, kickDeg, deathOf, partOf, goneOf, gunOf, lampOf, shellFed, spreadOf } from '../demo/fps/fsim.js';
import { rayWorld, rayBody, canSee, headOf } from '../demo/fps/fray.js';
import { SOLIDS, BODY, WALL_H, TUNE, TUNE_INFO, QUALITY, RECOIL, RELOAD, FLASH, GORE, SMOKE, GUNPLAY, HURL, DT, NIGHT, AWARE, FREE_KIT, SAY } from '../demo/fps/fdata.js';
import { buildChunk, houseStyles, lightField, CHUNK, BORDER } from '../demo/fps/fgeo.js';
import { Geo, STRIDE, MATS, LEAVES, GUNTEX, GILT } from '../demo/fps/fshape.js';
import { buildProps, PROPS } from '../demo/fps/fplants.js';
import { accuracy, best } from '../demo/fps/facc.js';
import { weaponStats } from '../src/sim/stats.js';
import { attFits, weaponSlots } from '../src/data/attachments.js';
import { GUN_IDS, attGeo, buildGun, fist, loadGeo, throwGeo } from '../demo/fps/fguns.js';
import { bladeBits, meleeGeo } from '../demo/fps/fblades.js';
import { OUTFITS, buildGore, buildOutfit, outfitOf } from '../demo/fps/fsoldier.js';
import { BEASTS } from '../demo/fps/fbeast.js';
import { files, readModels, uiFiles, unpack } from '../demo/fps/fassets.js';
import { helpOf, insideOf, notes, rowsOf } from '../demo/fps/fbag.js';
import { hasPic, picStyle } from '../demo/fps/ficons.js';
import { SHEET } from '../demo/fps/ficonlist.js';
import { Parts, cyclePose, drawViewGun, drawViewMelee, feedStep, gunModel, magPose, shellPose, sightOf } from '../demo/fps/fmodel.js';
import { DEATHS, DEATH_TIME, animate, drawScav, glide, livePose, newAnim } from '../demo/fps/fbody.js';
import { flashSeen, flashSize, muzzleSmoke, severed, splash, stepGib } from '../demo/fps/fgore.js';
import { extractInfo, promptText, toastOf } from '../demo/fps/fhud.js';
import { tileColor } from '../demo/fps/fmap.js';
import { viewProj } from '../demo/fps/fdraw.js';
import { B, F, SOLID } from '../src/sim/tiles.js';
import { createWorld as createRaid, stepWorld } from '../src/sim/world.js';
import { makeItem } from '../src/sim/inventory.js';
import { extractDefs } from '../src/sim/raid.js';
import { AID } from '../src/sim/trader.js';
import { WEAPONS, ITEMS, ATTACHMENTS, MELEE, headshotMult } from '../src/data/items.js';
import { ENEMIES } from '../src/data/enemies.js';
import { lineText } from '../src/data/voices.js';
import { SPAWNS } from '../src/data/raid.js';
import { VISION } from '../src/config.js';

// 第一人稱原型（demo/fps.html）：有高度的射線、瞄到頭才爆頭、和原版一樣的物品敵人、地圖的模型
const ART = new URL('../assets/fps/', import.meta.url);
// 搜打撤用得到的槍（別的模式的不算）
const RAID_GUNS = Object.keys(WEAPONS).filter((id) => !/^train_/.test(id));
const FOES = ['scav', 'merc', 'boss', 'sniper', 'dog', 'zombie', 'mistman', 'foreman', 'bear', 'elite', 'commander', 'sniperboss', 'director', 'patient', 'mutant', 'sewerhunter', 'sewerpouncer', 'sewerlurker', 'sewerboss'];

const MAG_FED = RAID_GUNS.filter((id) => ![...RELOAD.shell, ...RELOAD.drum, ...RELOAD.hinge, ...RELOAD.string].includes(id));

function clear(w) {
  for (let y = 105; y < 155; y++) {
    for (let x = 105; x < 195; x++) {
      w.map.setBlock(x, y, B.NONE);
      w.map.setFloor(x, y, F.GRASS);
      if (w.roof) w.roof[y * w.map.w + x] = 0;
    }
  }
}
// 一塊空地：玩家在 (130.5, 130.5) 往東看，敵人在正前方 d 公尺背對你（不會動、不會開槍；live 才會）
function arena(d = 10, { seed = 7, kind = 'scav', gun = null, foegun = null, live = false, face = 0 } = {}) {
  const w = createWorld(seed);
  clear(w);
  const p = w.player;
  const e = w.entities.find((x) => x.type === kind);
  for (const x of w.entities) if (x !== p && x !== e) w.byId.delete(x.id);
  w.entities = d ? [p, e] : [p];
  if (!d) w.byId.delete(e.id);
  w.enemies = d ? [e] : [];
  w.count = w.entities.length;
  w.containers.length = 0;
  Object.assign(p, { x: 130.5, y: 130.5, px: 130.5, py: 130.5, angle: 0, pitch: 0 });
  Object.assign(e, { x: 130.5 + d, y: 130.5, px: 130.5 + d, py: 130.5, angle: face, pangle: face, frozen: !live, armor: null, helmet: null, infiniteAmmo: true });
  if (gun) give(w, gun);
  if (foegun) Object.assign(e, { weapons: [makeItem(w, foegun), null], slot: 0 });
  w.dirty.length = 0;
  return { w, p, e };
}
// 主武器換成這把，子彈給很多
function give(w, id, set = {}) {
  const p = w.player;
  p.weapons[0] = Object.assign(makeItem(w, id), set);
  p.slot = 0;
  p.held = `0:${p.weapons[0].uid}`;
  p.inv = [makeItem(w, p.weapons[0].ammoId, 200)];
  return p.weapons[0];
}
const run = (w, n, f = () => ({})) => {
  const all = [];
  for (let i = 0; i < n; i++) {
    step(w, { ...emptyCmd(), ...f(i) });
    all.push(...w.out.splice(0));
  }
  return all;
};
// 還沒發現你之前，讓他站在原地看著你
const stay = (e) => void (e.hot || Object.assign(e, { x: 142.5, y: 130.5, angle: Math.PI }));
const EAST = { x: 1, y: 0, z: 0 };
// 直接放一發子彈
function bullet(w, o, gun, d = EAST, set = {}) {
  const def = WEAPONS[gun];
  w.flying.push({ ...o, px: o.x, py: o.y, pz: o.z, d, speed: 300, left: 60, range: 60, gone: 0, by: w.player.id, mine: true, gun, dmg: def.damage, dmgMul: 1, pen: 9, hs: 0, ox: o.x, oy: o.y, shot: 1, pellets: 1, deadeye: 1, ...set });
}
const shotAt = (w, e, z, gun = 'rifle_ar', set = {}) => ({ x: e.x, y: e.y, z, ox: e.x - 5, oy: e.y, d: EAST, gone: 5, range: 60, by: w.player.id, mine: true, gun, dmg: WEAPONS[gun].damage, pen: 9, hs: 0, shot: 1, pellets: 1, deadeye: 1, ...set });
// 一把槍的樣子（別的測試要很多次，留著）
const made = {};
const models = () => (made.models ??= readModels(unpack(JSON.parse(fs.readFileSync(new URL('models.json', ART), 'utf8')))));
const gunGeo = (id) => ((made.guns ??= {})[id] ??= buildGun(id, models()));

test('第一人稱：物品、敵人、AI 就是原版的：不操作的時候，一分鐘內每個敵人都和原版走得一模一樣', () => {
  const w = createWorld(7331);
  const a = createRaid(7331, null, { loadout: FREE_KIT });
  assert.equal(w.entities.length, a.entities.length);
  assert.ok(w.enemies.length > 50);
  // 保險箱裡的私密箱箱是第一人稱加的（fpscase.test.mjs），其他的一樣
  assert.deepEqual(w.containers.map((c) => c.items.filter((i) => i.id !== CASE.id).map((i) => [i.id, i.n])), a.containers.map((c) => c.items.map((i) => [i.id, i.n])), '箱子裡的東西');
  for (let i = 0; i < 3600; i++) {
    step(w, emptyCmd());
    stepWorld(a, {});
    w.out.length = a.events.length = 0;
    if (i % 60) continue;
    w.entities.forEach((e, k) => {
      const o = a.entities[k];
      assert.ok(e.x === o.x && e.y === o.y && e.state === o.state && e.hp === o.hp, `第 ${i} 步 ${e.type}`);
    });
  }
});

test('第一人稱：加在角色身上的欄位不會蓋掉原版的', () => {
  const a = createRaid(7331, null, { loadout: FREE_KIT });
  const w = createWorld(7331);
  const same = new Set(['pitch']);
  w.entities.forEach((e, k) => {
    const o = a.entities[k];
    for (const f of Object.keys(o)) {
      if (same.has(f) || typeof o[f] === 'object') continue;
      assert.equal(e[f], o[f], `${e.type} 的 ${f} 被改掉了`);
    }
  });
});

test('第一人稱：開局帶的是原版的免費補給', () => {
  const p = createWorld(3).player;
  assert.equal(p.weapons[0].id, AID.gun);
  assert.equal(p.weapons[1], null);
  assert.equal(p.weapons[0].mag + p.inv.filter((i) => i.id === AID.ammo).reduce((n, i) => n + i.n, 0), AID.rounds);
  assert.equal(p.inv.find((i) => i.id === AID.med).n, AID.meds);
  assert.equal(p.inv.find((i) => i.id === AID.splint).n, AID.splints);
  assert.equal(p.melee.id, 'melee_knife');
  assert.ok(!p.armor && !p.helmet && !p.backpack);
});

test('第一人稱：瞄到頭就是爆頭，瞄身體不會；倍率照原版每一把槍的', () => {
  for (const gun of ['rifle_ar', 'sniper_bolt']) {
    for (const [z, head] of [[BODY.stand.head, true], [1.1, false], [0.4, false]]) {
      const { w, e } = arena(10);
      e.hp = e.maxHp = 1e6;
      bullet(w, { x: 130.5, y: 130.5, z }, gun);
      const hits = run(w, 30).filter((v) => v.type === 'hit');
      assert.equal(hits.length, 1);
      assert.equal(hits[0].head, head, `高度 ${z}`);
      assert.ok(Math.abs(hits[0].dmg - WEAPONS[gun].damage * (head ? headshotMult(WEAPONS[gun]) : 1)) < 1e-6, `${hits[0].dmg}`);
    }
  }
});

test('第一人稱：「神射」詞條換成爆頭傷害 +10%／+20%／+30%；調整的爆頭倍率會用到', () => {
  const dmg = (hs, mul = 1, head = true) => {
    const { w, e } = arena(6);
    w.tune = { ...TUNE, headMul: mul };
    e.hp = e.maxHp = 1e6;
    hitBody(w, shotAt(w, e, 1.62, 'rifle_ar', { deadeye: 1 + hs * GUNPLAY.deadeye }), e, head);
    step(w, emptyCmd());
    return w.out.find((v) => v.type === 'hit').dmg;
  };
  const base = dmg(0);
  for (const [hs, k] of [[0.02, 1.1], [0.04, 1.2], [0.06, 1.3]]) assert.ok(Math.abs(dmg(hs) / base - k) < 1e-9);
  assert.equal(dmg(0.06, 1, false), dmg(0, 1, false), '打身體沒有差');
  assert.ok(Math.abs(dmg(0, 1.5) / base - 1.5) < 1e-9);
});

test('第一人稱：從頭頂上面、旁邊飛過去的打不到', () => {
  const { e } = arena(10);
  const o = (z, y = 130.5) => ({ x: 130.5, y, z });
  assert.equal(rayBody(e, o(BODY.stand.head + BODY.headR + 0.02), EAST, 50), null);
  assert.equal(rayBody(e, o(1.62, 130.5 + BODY.headR + 0.02), EAST, 50), null);
  assert.equal(rayBody(e, o(1, 130.5 + BODY.r + 0.02), EAST, 50), null);
  assert.equal(rayBody(e, o(1.62), EAST, 5), null, '還沒飛到');
  assert.equal(rayBody(e, { x: 135, y: 130.5, z: 1 }, { x: -1, y: 0, z: 0 }, 50), null, '往反方向');
});

test('第一人稱：瞄準（右鍵）對著頭開一槍會爆頭，一直打會打死，屍體搜得到他的槍', () => {
  const { w, e } = arena(12, { gun: 'rifle_ar' });
  const ev = run(w, 200, (i) => ({ yaw: 0, pitch: 0, aiming: true, fire: i > 30 }));
  assert.ok(ev.find((v) => v.type === 'hit' && v.id === e.id)?.head, '第一發打在頭上');
  assert.ok(e.dead && e.death.type);
  assert.equal(w.kills, 1);
  const c = w.containers.find((v) => v.kind === 'corpse');
  assert.ok(c.items.some((i) => i.id === e.gun?.id || WEAPONS[i.id]), '屍體上有東西');
});

test('第一人稱：敵人打你照原版的機率爆頭，不看打到哪裡', () => {
  const { w, p, e } = arena(10);
  let heads = 0;
  const hs = 0.1;
  for (let i = 0; i < 2000; i++) {
    p.hp = p.maxHp = 1e6;
    hitBody(w, shotAt(w, p, 1.6, 'pistol_old', { by: e.id, mine: false, hs }), p, true);
    if (w.events.splice(0).find((v) => v.type === 'hit').headshot) heads++;
  }
  assert.ok(heads > 2000 * hs * 0.7 && heads < 2000 * hs * 1.3, `${heads}`);
});

// 站著不動給他打：打中幾成
function foeRate(three, gun, d) {
  const w = three ? createWorld(101) : createRaid(101, null, { loadout: FREE_KIT });
  clear(w);
  const p = w.player;
  const e = w.entities.find((x) => x.type === 'scav');
  for (const x of w.entities) if (x !== p && x !== e) w.byId.delete(x.id);
  w.entities = [p, e];
  w.count = -1;
  p.weapons[0] = null;
  Object.assign(p, { maxHp: 1e9 });
  Object.assign(e, { weapons: [makeItem(w, gun), null], slot: 0, infiniteAmmo: true, x: 130 + d, y: 130, angle: Math.PI });
  let shots = 0;
  let hits = 0;
  for (let i = 0; i < 60 * 240; i++) {
    Object.assign(p, { x: 130, y: 130, hp: 1e9, bleeding: 0 });
    Object.assign(e, { x: 130 + d, y: 130 });
    if (three) {
      step(w, { ...emptyCmd(), yaw: 0, pitch: 0 });
      for (const v of w.out.splice(0)) {
        if (v.type === 'shot' && !v.me) shots++;
        if (v.type === 'hit' && v.me) hits++;
      }
    } else {
      stepWorld(w, {});
      for (const v of w.events.splice(0)) {
        if (v.type === 'muzzle' && v.id === e.id) shots++;
        if (v.type === 'hit' && v.id === p.id) hits++;
      }
    }
  }
  assert.ok(shots > 150, `${gun} ${d} 公尺只開了 ${shots} 槍`);
  return hits / shots;
}
test('第一人稱：敵人打中你的機會和原版差不多（子彈有高低之後，誤差要重算）', () => {
  let all = 0;
  const list = [['smg_worn', 6], ['smg_worn', 12], ['rifle_ar', 6], ['rifle_ar', 12]];
  for (const [gun, d] of list) {
    const [a, b] = [foeRate(false, gun, d), foeRate(true, gun, d)];
    all += b / a / list.length;
    assert.ok(b / a > 0.7 && b / a < 1.4, `${gun} ${d} 公尺：原版 ${a.toFixed(2)}，這裡 ${b.toFixed(2)}`);
  }
  assert.ok(all > 0.85 && all < 1.18, `平均是原版的 ${all.toFixed(2)} 倍`);
});

test('第一人稱：沙包擋住低的子彈，高的飛過去；一直打會爛（原版的耐久）', () => {
  const { w } = arena(0);
  w.map.setBlock(132, 130, B.BARRIER);
  const ray = (z) => rayWorld(w, { x: 131.5, y: 130.5, z }, EAST, 5, 'bullet');
  assert.equal(ray(0.5)?.b, B.BARRIER);
  assert.ok(Math.abs(ray(0.5).t - 0.5) < 1e-9);
  assert.equal(ray(1.5), null);
  for (let i = 0; i < 200 && w.map.getBlock(132, 130) !== B.NONE && w.map.getBlock(132, 130) === B.BARRIER; i++) {
    bullet(w, { x: 131, y: 130.5, z: 0.5 }, 'sniper_bolt');
    run(w, 1);
  }
  assert.notEqual(w.map.getBlock(132, 130), B.BARRIER);
});

test('第一人稱：窗戶中間打得過去、上下打不過去；門擋視線不擋子彈；屋頂擋得住', () => {
  const { w } = arena(0);
  const ray = (z, mode) => rayWorld(w, { x: 131.5, y: 130.5, z }, EAST, 5, mode);
  w.map.setBlock(133, 130, B.WINDOW);
  assert.equal(ray(1.5, 'bullet'), null);
  assert.equal(ray(1.5, 'sight'), null);
  assert.equal(ray(0.5, 'bullet').b, B.WINDOW);
  assert.equal(ray(2.4, 'bullet').b, B.WINDOW);
  w.map.setBlock(133, 130, B.DOOR);
  assert.equal(ray(1.5, 'bullet'), null);
  assert.equal(ray(1.5, 'sight').b, B.DOOR);
  w.roof[130 * w.map.w + 131] = 1;
  const up = rayWorld(w, { x: 131.5, y: 130.5, z: 1.6 }, { x: 0, y: 0, z: 1 }, 50, 'bullet');
  assert.equal(up.b, -2);
  assert.ok(Math.abs(up.t - (WALL_H - 1.6)) < 1e-9);
});

test('第一人稱：灌木擋視線；自己站在裡面往外看不擋', () => {
  const { w } = arena(0);
  w.map.setBlock(133, 130, B.BUSH);
  const a = { x: 131.5, y: 130.5, z: 1 };
  const b = { x: 136.5, y: 130.5, z: 1 };
  assert.equal(canSee(w, a, b), false);
  assert.equal(canSee(w, { ...a, z: 1.62 }, { ...b, z: 1.62 }), false, '和原版一樣：站著也看不過去');
  assert.equal(canSee(w, { ...a, x: 133.5 }, b), true);
});

test('第一人稱：F 開門、關門；門板改了畫面要重畫', () => {
  const { w, p } = arena(0);
  w.map.setBlock(132, 130, B.DOOR);
  p.x = p.px = 131.2;
  w.dirty.length = 0;
  assert.ok(run(w, 1, () => ({ use: true, yaw: 0 })).some((v) => v.type === 'door' && v.me));
  assert.equal(w.map.getBlock(132, 130), B.DOOR_OPEN);
  assert.deepEqual(w.dirty, [[132, 130, B.DOOR, B.DOOR_OPEN]]);
  run(w, 1, () => ({ yaw: 0 }));
  run(w, 1, () => ({ use: true, yaw: 0 }));
  assert.equal(w.map.getBlock(132, 130), B.DOOR);
  assert.ok(p.x === 131.2);
});

test('第一人稱：前後左右照看的方向走，跑步要往前', () => {
  const { w, p } = arena(0);
  run(w, 60, () => ({ side: 1, yaw: 0 })); // 往東看、按 D：往南
  assert.ok(p.y > 132 && Math.abs(p.x - 130.5) < 0.05);
  const y = p.y;
  run(w, 60, () => ({ fwd: 1, yaw: -Math.PI / 2 })); // 往北看、按 W：往北
  assert.ok(p.y < y - 1.5);
  const x = p.x;
  run(w, 60, () => ({ fwd: 1, sprint: true, yaw: 0 }));
  assert.ok(p.sprinting && p.x - x > 2.5);
  const st = p.stamina;
  run(w, 60, () => ({ fwd: 1, sprint: true, yaw: 0 }));
  assert.ok(p.stamina < st, '會累');
  run(w, 10, () => ({ fwd: -1, sprint: true, yaw: 0 }));
  assert.ok(!p.sprinting, '往後不能跑');
});

test('第一人稱：拾荒者看到你會喊、會開槍、打得中', () => {
  const { w, p, e } = arena(12, { live: true, face: Math.PI, foegun: 'rifle_ar' });
  p.maxHp = p.hp = 1e9;
  const ev = run(w, 900, () => stay(e) ?? { yaw: 0 });
  assert.equal(ev.filter((v) => v.type === 'spot').length, 1, '發現你只提示一次，剛說過話也要提示');
  assert.ok(ev.some((v) => v.type === 'say' && v.text));
  assert.ok(ev.some((v) => v.type === 'shot' && !v.me));
  assert.ok(ev.some((v) => v.type === 'hurt'), '打得中');
});

test('第一人稱：被打死就不能動，結果寫誰打的；沒有自動回血（和原版一樣要用醫療品）', () => {
  const { w, p, e } = arena(10);
  p.hp = 50;
  run(w, 900);
  assert.equal(p.hp, 50, '不會自己回血');
  run(w, 1, () => ({ heal: true }));
  run(w, 600);
  assert.ok(p.hp > 50, '按 H 用繃帶');
  p.hp = 1;
  hitBody(w, shotAt(w, p, 1, 'sniper_bolt', { by: e.id, mine: false }), p, false);
  const ev = run(w, 2);
  assert.ok(p.dead && ev.some((v) => v.type === 'lose'));
  assert.ok(p.result && !p.result.extracted);
  const { x } = p;
  run(w, 60, () => ({ fwd: 1, fire: true, firePressed: true }));
  assert.equal(p.x, x);
});

test('第一人稱：站在撤離點等一下就撤離，帶出身上的東西', () => {
  const { w, p } = arena(0);
  run(w, 1);
  const i = extractDefs(w).findIndex((d, k) => d.type === 'always' && w.raid.extracts[k].open);
  const def = extractDefs(w)[i];
  Object.assign(p, { x: def.x, y: def.y });
  assert.equal(extractInfo(w, i).state, 'open');
  const ev = run(w, 60 * 15);
  assert.ok(ev.some((v) => v.type === 'win'));
  assert.ok(p.result.extracted && p.result.extract === def.name);
  const t = w.time;
  step(w, emptyCmd());
  assert.equal(w.time, t, '結束了就不再走');
});

test('第一人稱：搜箱子要一點時間，拿了會進背包；裝備換上去；四種投擲物往看的方向丟', () => {
  const w = createWorld(7331);
  const p = w.player;
  for (const e of w.enemies) e.frozen = true;
  const c = w.containers.find((v) => v.items.length >= 2 && !v.locked);
  Object.assign(p, { x: c.x, y: c.y });
  run(w, 1, () => ({ use: true }));
  assert.equal(p.looting, c.id);
  assert.ok(c.searched !== true || c.items.length);
  run(w, 600);
  const it = c.items[0];
  const n = c.items.length;
  run(w, 1, () => ({ actions: [{ op: 'take', c: c.id, uid: it.uid }] }));
  assert.equal(c.items.length, n - 1);
  run(w, 1, () => ({ use: true }));
  assert.equal(p.looting, null);

  for (const kind of ['frag', 'flash', 'molotov', 'smoke']) {
    const a = arena(0);
    const id = Object.keys(ITEMS).find((k) => k === `throw_${kind}`);
    a.p.inv.push(makeItem(a.w, id, 1));
    run(a.w, 1, () => ({ throw: kind, yaw: 0, pitch: 0 }));
    run(a.w, Math.ceil((HURL.ready + HURL.leave) * 60) + 1, () => ({ yaw: 0, pitch: 0 })); // 點一下：做完準備才離手
    assert.ok(!a.p.inv.some((v) => v.id === id), kind);
    const g = a.w.throwables?.[0] ?? a.w.grenades?.[0];
    assert.ok(g, `${kind} 飛出去了`);
  }
});

test('第一人稱：趴著搜刮、丟東西、揮刀、開槍都用得到原版的規則；近戰從背後是背刺', () => {
  const { w, p, e } = arena(1.1);
  e.hp = e.maxHp = 500;
  run(w, 1, () => ({ slot: 2 }));
  assert.equal(p.slot, 2);
  run(w, 40);
  const ev = run(w, 60, (i) => ({ yaw: 0, fire: i === 0, firePressed: i === 0 }));
  const hit = ev.find((v) => v.type === 'hit' && v.id === e.id);
  assert.ok(hit?.melee && hit.crit, '他背對你');
});

test('第一人稱：地圖上每一種會擋路的地物都有高度（不然畫面上看不到、撞得到）', () => {
  const w = createWorld(7331);
  for (const id of new Set(w.map.block)) if (SOLID[id]) assert.ok(SOLIDS[id] || id === B.DEEP, `地物 ${id}`);
  assert.ok(w.roof.some((v) => v), '房子有屋頂');
});

// 一個模型：頂點都是正常的數字、三個一組、法線長度是 1、貼圖編號對得到；回傳最低和最高
function checkGeo(g, name, layers) {
  assert.ok(g.n > 0 && g.n % 3 === 0, `${name} ${g.n} 個頂點`);
  const lo = [9e9, 9e9, 9e9];
  const hi = [-9e9, -9e9, -9e9];
  for (let i = 0; i < g.n; i++) {
    for (let k = 0; k < 6; k++) if (k !== 3 && !Number.isFinite(g.f[i * 8 + k])) assert.fail(`${name} 第 ${i} 個頂點不是數字`);
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k], g.f[i * 8 + k]);
      hi[k] = Math.max(hi[k], g.f[i * 8 + k]);
    }
    const b = i * STRIDE;
    const n = Math.hypot(g.i8[b + 12], g.i8[b + 13], g.i8[b + 14]) / 127;
    if (n < 0.6 || n > 1.5) assert.fail(`${name} 第 ${i} 個頂點的法線長度 ${n}`);
    if (g.u8[b + 28] % GILT >= layers) assert.fail(`${name} 沒有第 ${g.u8[b + 28]} 張貼圖`);
  }
  return { lo, hi };
}

test('第一人稱：地圖的模型頂點都正常、貼圖編號對得到、不會跑出那一塊太遠', () => {
  const w = createWorld(7331);
  for (let cy = -BORDER; cy < 16 + BORDER; cy += 3) {
    for (let cx = -BORDER; cx < 16 + BORDER; cx += 3) {
      const { solid, ground, props } = buildChunk(w, cx, cy);
      for (const [name, g] of [['地上的東西', solid], ['地面', ground]]) {
        if (!g.n) continue;
        const { lo, hi } = checkGeo(g, `(${cx},${cy}) ${name}`, MATS.length);
        for (const [k, c] of [[0, cx], [2, cy]]) assert.ok(lo[k] > c * CHUNK - 3 && hi[k] < (c + 1) * CHUNK + 3, `(${cx},${cy}) ${name}跑出去`);
        assert.ok(lo[1] > -3 && hi[1] < 14, `(${cx},${cy}) ${name} 高度 ${lo[1]}～${hi[1]}`);
      }
      for (const [id, ...v] of props) {
        assert.ok(PROPS[id], `(${cx},${cy}) 沒有第 ${id} 種東西`);
        assert.ok(v.length === 8 && v.every(Number.isFinite), `(${cx},${cy}) ${PROPS[id]}`);
      }
    }
  }
});

test('第一人稱：美術素材都在、都不是空的、出處有寫、伺服器認得', () => {
  const list = files();
  assert.equal(new Set(list).size, MATS.length + LEAVES.length + GUNTEX.length + 3); // models.json、吳小刻的兩個檔
  const credits = fs.readFileSync(new URL('../assets/CREDITS.md', import.meta.url), 'utf8');
  const serve = fs.readFileSync(new URL('../tools/serve.mjs', import.meta.url), 'utf8');
  for (const f of list) {
    assert.ok(fs.statSync(new URL(f, ART)).size > 500, f);
    assert.match(f, /\.(webp|json)$/, `${f}：公開連結的人拿不到這種檔案`);
    assert.ok(credits.includes(`\`${f.replace(/_c\.webp$/, '')}\``), `${f} 沒有寫在 CREDITS.md`);
    assert.ok(serve.includes(`'${path.extname(f)}':`), `serve.mjs 不認得 ${f}`);
  }
  for (const f of uiFiles) assert.ok(credits.includes(`\`${f}\``) && fs.statSync(new URL(f, ART)).size > 500, f);
  assert.deepEqual(fs.readdirSync(ART).sort(), [...list, ...uiFiles].sort(), '沒有用不到的檔案');
  assert.match(fs.readFileSync(new URL('../demo/fps.html', import.meta.url), 'utf8'), /polyhaven\.com/);
});

test('第一人稱：樹、草、石頭、士兵、槍的模型都正常，遠處用的比較省', () => {
  const m = models();
  const props = buildProps(m);
  assert.deepEqual(Object.keys(props), PROPS);
  for (const [k, p] of Object.entries(props)) {
    for (const part of ['solid', 'leaf', 'crate', 'farSolid', 'farLeaf']) {
      if (!p[part]?.n) continue;
      const { lo, hi } = checkGeo(p[part], `${k}.${part}`, { crate: GUNTEX, leaf: LEAVES, farLeaf: LEAVES }[part]?.length ?? MATS.length);
      assert.ok(lo[1] > -1 && hi[1] < 18, `${k}.${part} 高度 ${lo[1]}～${hi[1]}`);
    }
    // 草不能擋住準星（站著眼睛 1.6 公尺、蹲著 1 公尺）
    if (p.fade) assert.ok(checkGeo(p.leaf, k, LEAVES.length).hi[1] < 0.8, `${k} 太高`);
  }
  const total = (o) => Object.values(o).reduce((n, g) => n + g.n, 0);
  const outfits = new Set();
  for (const type of FOES.filter((t) => !BEASTS[t])) for (let id = 0; id < 12; id++) outfits.add(outfitOf({ type, id }));
  assert.ok(outfits.size >= 10, '每一種敵人看得出來不一樣');
  for (const i of outfits) {
    const near = buildOutfit(i);
    Geo.lod = 2;
    const far = buildOutfit(i);
    Geo.lod = 1;
    for (const [k, g] of Object.entries(near)) if (g.n) checkGeo(g, `第 ${i} 套 ${k}`, MATS.length);
    for (const [k, g] of Object.entries(far)) if (g.n) checkGeo(g, `第 ${i} 套遠的 ${k}`, MATS.length);
    assert.ok(total(far) < total(near) * 0.6, `第 ${i} 套 ${total(near)} → ${total(far)}`);
  }
  for (const [id, b] of Object.entries(BEASTS)) for (const [k, g] of Object.entries(b[3]())) checkGeo(g, `${id} ${k}`, MATS.length);
});

// 一個三角形上面的幾個點
const SPOTS = [[1, 0, 0], [0, 1, 0], [0, 0, 1], [0.5, 0.5, 0], [0, 0.5, 0.5], [0.5, 0, 0.5], [0.34, 0.33, 0.33], [0.75, 0.25, 0], [0.25, 0.75, 0], [0, 0.75, 0.25], [0, 0.25, 0.75], [0.75, 0, 0.25], [0.25, 0, 0.75]];
test('第一人稱：搜打撤的每一把槍、配件、近戰、投擲物都有自己的模型，零件和握的地方對得起來', () => {
  assert.deepEqual([...GUN_IDS].sort(), [...RAID_GUNS].sort(), '沒有哪一把槍是拿別的代替');
  for (const id of RAID_GUNS) {
    const near = gunGeo(id);
    const far = buildGun(id);
    const g = gunModel(id);
    assert.deepEqual(Object.keys(far).sort(), Object.keys(near).sort(), `${id} 遠近的零件要一樣`);
    assert.deepEqual(Object.keys(near).sort(), [...g.parts].sort(), `${id} 的零件`);
    for (const set of [near, far]) for (const [n, l] of Object.entries(set)) for (const q of l) checkGeo(q.geo, `${id}.${n}`, q.tex === 'mats' ? MATS.length : GUNTEX.length);
    // 手握的地方、槍口離槍的表面很近（不會握在空氣上）
    const near3 = (p) => {
      let d = 9;
      for (const l of Object.values(near)) for (const { geo } of l) for (let i = 0; i < geo.n; i += 3) {
        const v = [0, 1, 2].map((k) => geo.f.subarray((i + k) * 8, (i + k) * 8 + 3));
        for (const [a, b, c] of SPOTS) d = Math.min(d, Math.hypot(...p.map((q, k) => v[0][k] * a + v[1][k] * b + v[2][k] * c - q)));
      }
      return d;
    };
    for (const k of ['grip', 'fore', 'tip']) assert.ok(near3(g[k]) < 0.075, `${id} 的 ${k} 離槍 ${near3(g[k]).toFixed(3)}`);
    assert.ok(g.sight > g.tip[1] - 0.005, `${id} 瞄準線不能比槍管低`);
  }
  const atts = attGeo();
  for (const id of Object.keys(ATTACHMENTS).filter((k) => !ATTACHMENTS[k].types?.includes('helmet'))) checkGeo(atts[id] ?? assert.fail(id), id, MATS.length);
  const melee = { ...meleeGeo(), ...caseGeo() };
  for (const [k, g] of Object.entries(caseBits())) checkGeo(g, k, MATS.length);
  for (const id of Object.keys(MELEE).filter((k) => !/^(zw|train)_|zombieOnly/.test(k) && !MELEE[k].zombieOnly && !MELEE[k].trainOnly)) checkGeo(melee[id] ?? assert.fail(id), id, MATS.length);
  const bombs = throwGeo();
  for (const k of ['frag', 'flash', 'molotov', 'smoke', 'grenade']) checkGeo(bombs[k] ?? assert.fail(k), k, MATS.length);
  for (const [k, g] of Object.entries(loadGeo())) checkGeo(g, k, MATS.length);
});

test('第一人稱：拾荒者和傭兵一眼分得出來，照原版：拾荒者是棕色的破衣服、沒有軍用裝備，傭兵是深色的戰術裝備', () => {
  const kinds = (type) => [...new Set(Array.from({ length: 40 }, (_, id) => outfitOf({ type, id })))];
  const [scav, merc] = [kinds('scav'), kinds('merc')];
  assert.ok(scav.length >= 5 && merc.length >= 2 && !scav.some((i) => merc.includes(i)));
  // 身上的平均顏色（照面積）
  const tone = (i) => {
    const g = buildOutfit(i).torso;
    const c = [0, 0, 0, 0];
    for (let q = 0; q < g.n; q += 3) {
      const [e, f] = [1, 2].map((m) => [0, 1, 2].map((a) => g.f[(q + m) * 8 + a] - g.f[q * 8 + a]));
      const area = Math.hypot(e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]);
      for (let a = 0; a < 3; a++) c[a] += g.u8[q * STRIDE + 24 + a] * area;
      c[3] += area;
    }
    return c.slice(0, 3).map((v) => v / c[3]);
  };
  for (const i of scav) {
    const [r, , b] = tone(i);
    assert.ok(OUTFITS[i].poor && !OUTFITS[i].vest && !['helmet', 'mask'].includes(OUTFITS[i].head), `第 ${i} 套拾荒者不該有軍用裝備`);
    assert.ok(r > b * 1.25, `第 ${i} 套拾荒者要偏棕色 ${r.toFixed(0)} ${b.toFixed(0)}`);
    for (const j of merc) {
      const m = tone(j);
      assert.ok(OUTFITS[j].elite && OUTFITS[j].vest);
      assert.ok(m[0] < m[2] * 1.25 && r > m[0] * 1.3, `第 ${i} 套拾荒者和第 ${j} 套傭兵太像 ${r.toFixed(0)} ${m.map((v) => v.toFixed(0))}`);
    }
  }
});

test('第一人稱：身體的每一節表面都朝外（朝裡面的話燈照到會是暗的）', () => {
  for (const i of [0, 1, 2, 3, 4, 5, 6, 7, 9]) {
    const o = buildOutfit(i);
    for (const k of ['thigh', 'shin', 'upper', 'lower', 'torso', 'head'].filter((n) => o[n])) {
      const g = o[k];
      let out = 0;
      let all = 0;
      // 圍著中間的直線看：法線要指向外面
      let cx = 0;
      let cz = 0;
      for (let q = 0; q < g.n; q++) {
        cx += g.f[q * 8] / g.n;
        cz += g.f[q * 8 + 2] / g.n;
      }
      for (let q = 0; q < g.n; q++) {
        const b = q * STRIDE;
        const d = [g.f[q * 8] - cx, g.f[q * 8 + 2] - cz];
        const n = [g.i8[b + 12], g.i8[b + 14]];
        if (Math.hypot(...n) < 60) continue;
        // 照面積算：繩子、縫線這種很細的東西，背面本來就朝裡
        const t = q - (q % 3);
        const [e, f] = [1, 2].map((m) => [0, 1, 2].map((a) => g.f[(t + m) * 8 + a] - g.f[t * 8 + a]));
        const area = Math.hypot(e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]);
        all += area;
        if (d[0] * n[0] + d[1] * n[1] > 0) out += area;
      }
      assert.ok(out / all > 0.6, `第 ${i} 套 ${k} 只有 ${((out / all) * 100).toFixed(0)}% 朝外`);
    }
  }
});

test('第一人稱：室內比外面暗、越裡面越暗，沒有屋頂的地方是全亮', () => {
  const w = createWorld(7331);
  const L = lightField(w);
  assert.equal(houseStyles(w).length, L.length);
  let inside = 0;
  let sum = 0;
  for (let i = 0; i < L.length; i++) {
    assert.ok(L[i] > 0.1 && L[i] <= 1);
    if (!w.roof[i]) assert.equal(L[i], 1);
    else {
      inside++;
      sum += L[i];
    }
  }
  assert.ok(inside > 100 && sum / inside < 0.7, `平均 ${sum / inside}`);
});

test('第一人稱：畫質越低，每一項都不會比較重；看多遠的預設在範圍裡', () => {
  const [a, b, c] = [QUALITY.high, QUALITY.medium, QUALITY.low];
  for (const k of ['scale', 'msaa', 'near', 'grass']) assert.ok(a[k] >= b[k] && b[k] >= c[k] && a[k] > c[k], k);
  for (const [k, v] of Object.entries(TUNE_INFO)) assert.ok(TUNE[k] >= v[0] && TUNE[k] <= v[1], k);
});

test('第一人稱：正前方的東西在畫面中間，右邊的在右邊，高的在上面', () => {
  const m = viewProj([10, 1.6, 10], 0, 0, 1, 1.6, 0.05, 100); // 往東看：南邊在右手邊
  const at = (x, h, y) => {
    const c = [0, 1, 3].map((r) => m[r] * x + m[4 + r] * h + m[8 + r] * y + m[12 + r]);
    return [c[0] / c[2], c[1] / c[2], c[2]];
  };
  const mid = at(20, 1.6, 10);
  assert.ok(Math.abs(mid[0]) < 1e-5 && Math.abs(mid[1]) < 1e-5 && mid[2] > 0);
  assert.ok(at(20, 1.6, 12)[0] > 0.05);
  assert.ok(at(20, 3, 10)[1] > 0.05);
  assert.ok(at(0, 1.6, 10)[2] < 0, '背後');
});

test('第一人稱的網頁版：只帶用得到的檔案，產生的地圖和遊戲一模一樣', async () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'webfps-'));
  try {
    fs.writeFileSync(path.join(out, 'package.json'), '{"type":"module"}');
    const list = await build(out);
    // 網頁一版最多 512 個檔案（一次傳 256 個，更新只傳有變的）：聲音合成幾個大檔，切開之後每一個都和原本的一樣，一個都不少
    assert.ok(list.length <= 400, `${list.length} 個檔案`);
    const { PACK } = await import(pathToFileURL(path.join(out, 'demo/fps/fpack.js')));
    assert.deepEqual(PACK.flatMap((q) => q.items.map((i) => i[0])).sort(), [...soundFiles()].sort());
    for (const q of PACK) {
      const all = fs.readFileSync(path.join(out, `assets/fps-audio/${q.file}.mp3`));
      for (const [n, from, size] of q.items) assert.ok(all.subarray(from, from + size).equals(fs.readFileSync(new URL(`../assets/fps-audio/${n}.mp3`, import.meta.url))), n);
    }
    // 七首配樂都有帶
    for (const n of ['title', 'safehouse', 'forest', 'mine', 'city', 'combat', 'zombie']) assert.ok(list.includes(`assets/fps-audio/shared/${n}.mp3`), n);
    assert.deepEqual(list.filter((f) => /\.(ogg|m4a|flac|avif)$/.test(f)), [], '這些格式分享給外面的人會打不開');
    // 其他模式（火車、搶劫）的程式不能放到網頁上。加班回合的同事都同意了，只有原版縮小過的頭像，沒有原始照片
    for (const f of list) {
      const { size } = fs.statSync(path.join(out, f));
      if (isStub(f)) assert.ok(!f.startsWith('src/sim/') || size < 5000, `${f} ${size}`);
      else assert.doesNotMatch(f, /train|heist|raid_(?!mine|city)|Boss photo/, f);
    }
    assert.ok(fs.statSync(path.join(out, 'src/data/enemies.js')).size < 40000);
    // 玩同一局（亂按、開槍、丟東西、搜刮）：每個敵人都和遊戲裡一模一樣，也沒有叫到空的函式
    const web = await import(pathToFileURL(path.join(out, 'demo/fps/fsim.js')));
    for (const [seed, map] of [[7331, 'forest'], [5, 'mine'], [9, 'city']]) {
      const a = createWorld(seed, { map });
      const b = web.createWorld(seed, { map });
      assert.deepEqual(b.map.block, a.map.block);
      assert.deepEqual(b.map.floor, a.map.floor);
      assert.deepEqual(b.containers.map((c) => c.items), a.containers.map((c) => c.items));
      const play = (w, go) => {
        let s = seed;
        const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
        const p = w.player;
        p.hp = p.maxHp = 1e5;
        for (const id of ['throw_frag', 'throw_flash', 'throw_molotov', 'throw_smoke']) p.inv.push(makeItem(w, id, 3));
        const log = [];
        for (let i = 0; i < 60 * (map === 'city' ? 24 : 40); i++) {
          if (i % 480 === 0) {
            const e = w.enemies[Math.floor(rnd() * w.enemies.length)];
            Object.assign(p, { x: e.x, y: e.y });
          }
          const c = w.containers[Math.floor(rnd() * w.containers.length)];
          if (i % 480 === 300) Object.assign(p, { x: c.x, y: c.y });
          go(w, {
            ...emptyCmd(), yaw: rnd() * 6, pitch: 0, fwd: rnd() < 0.5 ? 1 : 0, sprint: rnd() < 0.2, aiming: rnd() < 0.5, fire: rnd() < 0.3, firePressed: rnd() < 0.3, use: i % 480 > 300 && rnd() < 0.05,
            reload: rnd() < 0.02, heal: rnd() < 0.01, crouch: rnd() < 0.01, prone: rnd() < 0.005, throw: rnd() < 0.01 ? ['frag', 'flash', 'molotov', 'smoke'][Math.floor(rnd() * 4)] : null, slot: rnd() < 0.01 ? Math.floor(rnd() * 3) : -1,
          });
          for (const v of w.out.splice(0)) log.push(v.type);
        }
        return { log, foes: w.entities.map((e) => [e.type, e.x, e.y, e.hp, e.state]) };
      };
      const [x, y] = [play(a, step), play(b, web.step)];
      assert.deepEqual(y, x);
      for (const t of ['shot', 'reload', 'hit', 'say', 'step']) assert.ok(x.log.includes(t), t);
    }
    // 安全屋、存檔也用同一份程式玩一輪
    const camp = await import(pathToFileURL(path.join(out, 'demo/fps/fcamp.js')));
    const p = camp.load(null);
    const home = web.createSafe(p, 3);
    assert.ok(home.safehouse && home.targets.length === 1);
    for (let i = 0; i < 120; i++) web.step(home, { ...emptyCmd(), fwd: 1, yaw: i / 20, use: i % 20 === 0 });
    const w = web.createWorld(camp.depart(p), { loadout: p.loadout, upgrades: p.upgrades });
    web.step(w, emptyCmd());
    w.player.result = { extracted: true };
    camp.settle(p, w);
    assert.equal(camp.load(JSON.parse(JSON.stringify(p))).stats.extracts, 1);
    assert.ok(!('train' in p) && !('heist' in p));
    // 網頁裡不能有從最上層開始的路徑（放到網頁上會找不到）
    for (const f of ['index.html', 'demo/fps.css', 'demo/fps/shop.css', 'demo/fps/faudio.js']) assert.doesNotMatch(fs.readFileSync(path.join(out, f), 'utf8'), /(url\(|src="|href="|fetch\(['"`])\//, f);
    for (const m of fs.readFileSync(path.join(out, 'index.html'), 'utf8').matchAll(/(?:src|href)="(?!data:|https:)([^"]+)"/g)) assert.ok(fs.existsSync(path.join(out, m[1])), m[1]);
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
});

test('第一人稱：Z 趴下，眼睛很低、爬得慢；趴下的過程不能開槍；再按 Z 爬起來', () => {
  const { w, p } = arena(0, { gun: 'pistol_service' });
  const ev = run(w, 20, (i) => ({ prone: i === 0, fire: true, firePressed: true }));
  assert.ok(p.prone && p.crouching, '在原版的規則裡也算蹲著');
  assert.ok(!ev.some((v) => v.type === 'shot'), '趴下去的時候不能開槍');
  run(w, 60);
  assert.ok(p.eye < 0.45);
  const x = p.x;
  run(w, 60, () => ({ fwd: 1 }));
  assert.ok(p.x - x > 0.4 && p.x - x < 0.9, `${p.x - x}`);
  assert.ok(run(w, 5, () => ({ firePressed: true })).some((v) => v.type === 'shot'));
  run(w, 90, (i) => ({ prone: i === 0 }));
  assert.ok(!p.prone && p.eye > 1.5);
  run(w, 90, (i) => ({ crouch: i === 0 }));
  run(w, 90, (i) => ({ prone: i === 0 }));
  assert.ok(p.prone, '蹲著直接趴下');
});

test('第一人稱：趴著，胸口高度的子彈飛過去；沙包後面完全看不到', () => {
  const { w, p } = arena(10);
  p.prone = p.crouching = true;
  const at = (z) => rayBody(p, { x: 140, y: 130.5, z }, { x: -1, y: 0, z: 0 }, 50);
  assert.equal(at(1), null);
  assert.equal(at(0.35).head, true);
  const top = rayBody(p, { x: 129.8, y: 130.5, z: 3 }, { x: 0, y: 0, z: -1 }, 5);
  assert.equal(top?.head, false, '身體在頭的後面');
  const foe = { x: 140.5, y: 130.5, z: 1.62 };
  const parts = () => [headOf(p), { x: p.x - 0.7, y: p.y, z: 0.25 }];
  assert.ok(parts().some((q) => canSee(w, foe, q)));
  w.map.setBlock(131, 130, B.BARRIER);
  p.x = 130.6;
  assert.ok(parts().every((q) => !canSee(w, foe, q)));
});

test('第一人稱：趴著比較難被發現：遠一點完全看不到，近的比蹲著慢；已經在打的還是看得到', () => {
  const time = (d, set) => {
    const { w, p, e } = arena(d, { live: true, face: Math.PI });
    Object.assign(p, set);
    let t = 0;
    while (e.awareness < 1 && !e.hot && t < 40) {
      Object.assign(e, { x: 130.5 + d, y: 130.5, angle: Math.PI });
      run(w, 1, () => ({ yaw: 0, pitch: 0 }));
      t += DT;
    }
    return t;
  };
  const crouch = { crouching: true };
  const prone = { crouching: true, prone: true };
  assert.ok(time(6, {}) < time(6, crouch) && time(6, crouch) < time(6, prone), `${time(6, {})} ${time(6, crouch)} ${time(6, prone)}`);
  const far = Math.min(VISION.range * 0.9, 15);
  assert.ok(time(far, crouch) < 40);
  assert.equal(time(far, prone) >= 40, true, '遠的看不到趴著的人');
});

test('第一人稱：Q／E 探頭，頭伸出去、身體留在牆後面，敵人只打得到頭', () => {
  const { w, p, e } = arena(10);
  // 玩家在牆角後面：正前方是牆，右手邊（南）是空的
  for (let y = 120; y <= 130; y++) w.map.setBlock(132, y, B.WALL);
  Object.assign(p, { x: 131.2, y: 130.85 });
  Object.assign(e, { x: 142.5, y: 131.1, angle: Math.PI });
  const sees = (z, at = p) => canSee(w, { x: e.x, y: e.y, z: 1.62 }, { x: at.x, y: at.y, z });
  assert.equal(sees(1.1) || sees(1.62, headOf(p)), false, '沒探頭看不到');
  run(w, 30, () => ({ lean: 1, yaw: 0 }));
  assert.ok(p.leanOff > 0.35);
  assert.ok(Math.abs(p.y - 130.85) < 0.01, '人沒有走動');
  assert.ok(eyeOf(p).y > 131.2);
  assert.equal(sees(1.1), false, '身體還在牆後面');
  assert.equal(sees(1.62, headOf(p)), true, '只看得到頭');
  const h = headOf(p);
  assert.equal(rayBody(p, { x: 140, y: h.y, z: h.z }, { x: -1, y: 0, z: 0 }, 50).head, true);
  run(w, 30);
  assert.equal(p.leanOff, 0);
});

test('第一人稱：旁邊是牆，頭不會伸進牆裡；跑步不能探頭', () => {
  const { w, p } = arena(0);
  for (let x = 128; x < 134; x++) w.map.setBlock(x, 131, B.WALL);
  p.y = 130.6;
  run(w, 30, () => ({ lean: 1, yaw: 0 }));
  assert.ok(p.y + p.leanOff < 130.95, `${p.y + p.leanOff}`);
  run(w, 30, () => ({ lean: -1, yaw: 0 }));
  assert.ok(p.leanOff < -0.4);
  run(w, 30, () => ({ lean: -1, yaw: 0, fwd: 1, sprint: true }));
  assert.equal(p.leanOff, 0);
});

test('第一人稱：後座力照槍的種類不同；趴著比較小；會彈回來，但有一部分要自己拉；握把、槍口配件會讓它變小', () => {
  const k = Object.fromEntries(['smg_worn', 'rifle_556', 'rifle_ar', 'pistol_service', 'sniper_bolt', 'shotgun_pump'].map((id) => [id, kickDeg(id)]));
  assert.ok(k.smg_worn < k.rifle_556 && k.rifle_556 < k.rifle_ar && k.rifle_ar < k.pistol_service && k.pistol_service < k.sniper_bolt && k.sniper_bolt < k.shotgun_pump, JSON.stringify(k));
  for (const id of RAID_GUNS) assert.ok(kickDeg(id) > 0.05 && kickDeg(id) < 8 && RECOIL[WEAPONS[id].type], `${id} ${kickDeg(id)}`);
  const peak = (set, att) => {
    const { w, p } = arena(0, { gun: 'shotgun_pump' });
    if (att) p.weapons[0].att = att;
    Object.assign(p, set, { aim: 1 });
    let top = 0;
    let turn = 0;
    run(w, 120, (i) => {
      top = Math.max(top, p.kick);
      turn += p.turn[0];
      p.turn[0] = 0;
      return { aiming: true, firePressed: i === 1 };
    });
    return { top: (top * 180) / Math.PI, turn: (turn * 180) / Math.PI, end: p.kick };
  };
  const gun = peak({});
  const want = k.shotgun_pump;
  assert.ok(gun.top > want * 0.7 * 0.7 && gun.top < want * 0.7 * 1.2, `${gun.top} / ${want}`);
  assert.ok(gun.turn > want * 0.3 * 0.8 && gun.turn < want * 0.3 * 1.2);
  assert.ok(Math.abs(gun.end) < 1e-3, '彈回來了');
  assert.ok(peak({ crouching: true, prone: true }).top < gun.top * 0.7);
  const { p } = arena(0, { gun: 'rifle_ar' });
  const bare = kickDeg('rifle_ar', gunOf(p).def);
  p.weapons[0].att = { muzzle: 'att_brake', grip: Object.keys(ATTACHMENTS).find((q) => ATTACHMENTS[q].slot === 'grip') };
  assert.ok(kickDeg('rifle_ar', gunOf(p).def) < bare);
});

test('第一人稱：每一把槍的換彈時間、裝幾發都和原版一樣（中途不能開槍、換槍就取消、從背包拿子彈）', () => {
  for (const id of RAID_GUNS) {
    const { w, p } = arena(0, { gun: id });
    const g = p.weapons[0];
    const { mag } = gunOf(p).def;
    g.mag = 0;
    p.inv[0].n = Math.max(p.inv[0].n, mag + 20);
    const have = p.inv[0].n;
    const ev = run(w, 1, () => ({ reload: true }));
    const start = ev.find((v) => v.type === 'reload');
    assert.ok(start?.me && start.gun === id && start.n >= 1, id);
    let t = 1;
    while (p.reloadT > 0 && t < 900) {
      const shot = run(w, 1, () => ({ fire: true, firePressed: true })).some((v) => v.type === 'shot');
      assert.ok(!shot || p.reloadT <= 0, `${id} 換到一半開槍了`);
      t++;
    }
    assert.ok(Math.abs(t * DT - WEAPONS[id].reload) < 0.1, `${id} ${t * DT} 秒，原版 ${WEAPONS[id].reload}`);
    run(w, 1);
    assert.ok(g.mag === mag || g.mag === mag - 1, `${id} ${g.mag}`);
    assert.equal(p.inv.reduce((n, i) => n + (i.id === g.ammoId ? i.n : 0), 0), have - mag);
  }
  const { w, p } = arena(0, { gun: 'rifle_ar' });
  p.weapons[1] = makeItem(w, 'pistol_old');
  p.weapons[0].mag = 0;
  run(w, 30, (i) => ({ reload: i === 0 }));
  run(w, 200, (i) => ({ slot: i === 0 ? 1 : -1 }));
  assert.equal(p.weapons[0].mag, 0);
});

// 開鏡站著打 d 公尺外的敵人 n 發，打中幾發、爆頭幾發
function snipe(id, d, n, set = {}) {
  const { w, p, e } = arena(d, { gun: id });
  Object.assign(e, { hp: 1e6, maxHp: 1e6 });
  for (let x = 100; x < 290 && x < w.map.w; x++) for (let y = 126; y < 136; y++) w.map.setBlock(x, y, B.NONE);
  Object.assign(p.weapons[0], set);
  const out = { shots: 0, hit: 0, head: 0 };
  for (let i = 0; i < n; i++) {
    p.weapons[0].mag = 5;
    for (let k = 0; k < 130; k++) {
      const a = eyeOf(p);
      const h = headOf(e);
      for (const v of run(w, 1, () => ({ yaw: Math.atan2(h.y - a.y, h.x - a.x), pitch: Math.atan2(h.z - a.z, Math.hypot(h.x - a.x, h.y - a.y)), aiming: k < 60, fire: k === 26, firePressed: k === 26 }))) {
        if (v.type === 'shot') out.shots++;
        if (v.type === 'hit') out.hit++;
        if (v.type === 'hit' && v.head) out.head++;
      }
    }
  }
  return out;
}

test('第一人稱：這一發的後座力不會把這一發自己弄歪，狙擊槍開鏡瞄到頭就打得到', () => {
  for (const id of Object.keys(WEAPONS).filter((k) => WEAPONS[k].type === 'sniper')) {
    const r = snipe(id, 60, 8);
    assert.equal(r.shots, 8, id);
    assert.ok(r.head >= 7, `${id} 60 公尺 ${JSON.stringify(r)}`);
  }
});

test('第一人稱：狙擊槍至少打得到 130 公尺，其他的槍射程照舊', () => {
  assert.ok(GUNPLAY.sniperReach >= TUNE.view, '看得到就打得到');
  const reach = (id) => {
    const { w } = arena(0, { gun: id });
    run(w, 30, () => ({ aiming: true }));
    step(w, { ...emptyCmd(), aiming: true, fire: true, firePressed: true });
    return w.flying[0].range;
  };
  for (const id of ['sniper_bolt', 'sniper_single']) assert.equal(reach(id), 130, id);
  assert.ok(Math.abs(reach('sniper_amr') - WEAPONS.sniper_amr.range * GUNPLAY.rangeMul) < 1e-6);
  assert.ok(Math.abs(reach('rifle_ar') - WEAPONS.rifle_ar.range * GUNPLAY.rangeMul) < 1e-6);
});

test('第一人稱：除了狙擊槍，每一把槍沒裝配件都比較不準，配件裝齊就和最準的一樣；說明上的數字一樣', () => {
  const kit = { laser: 'att_laser', muzzle: 'att_brake', grip: 'att_grip' };
  for (const [id, d] of Object.entries(WEAPONS)) {
    if (/^(zw_|train_)/.test(id)) continue;
    const slots = weaponSlots(id);
    const att = Object.fromEntries(slots.filter((k) => kit[k]).map((k) => [k, kit[k]]));
    if (slots.includes('sight')) att.sight = attFits(id, 'att_scope') ? 'att_scope' : 'att_reddot';
    const bare = { id };
    const full = { id, att };
    const [a, b] = [bare, full].map((it) => accuracy(it, weaponStats(it)));
    if (d.type === 'sniper') {
      const rare = GUNPLAY.raritySpread[d.rarity];
      assert.ok(Math.abs(a.aim - d.aimSpread * GUNPLAY.aim * rare) < 1e-9 && Math.abs(a.hip - d.spread * GUNPLAY.hip * rare) < 1e-9, id);
      assert.equal(best(bare, d), null);
      continue;
    }
    const top = best(bare, weaponStats(bare));
    assert.ok(a.aim > b.aim * 1.4, `${id} 瞄準`);
    if (d.type !== 'launcher') assert.ok(a.hip > b.hip * 1.4, `${id} 腰射`);
    assert.ok(Math.abs(b.aim - top.aim) < 1e-9 && Math.abs(b.hip - top.hip) < 1e-9, id);
  }
  const text = notes({ uid: 1, n: 1, id: 'rifle_ar', mag: 0, ammoId: 'ammo_762' }).join('　');
  assert.match(text, /散佈 4\.0°（瞄準 0\.6°）　配件裝齊 2\.4°/);
  assert.doesNotMatch(notes({ uid: 1, n: 1, id: 'sniper_bolt', mag: 0, ammoId: 'ammo_308' }).join('　'), /裝齊/);
  assert.match(notes({ uid: 1, n: 1, id: 'att_grip' })[0], /比較準/);
});

test('第一人稱：槍越稀有散佈越小，狙擊槍以外的配件要裝齊才最準', () => {
  const M = GUNPLAY.raritySpread;
  const order = ['common', 'uncommon', 'rare', 'epic', 'legendary'];
  for (let i = 1; i < order.length; i++) assert.ok(M[order[i]] < M[order[i - 1]]);
  const { w, p } = arena(0, { gun: 'rifle_ar' });
  p.aim = 1;
  const top = WEAPONS.rifle_ar.aimSpread * GUNPLAY.aim * M[WEAPONS.rifle_ar.rarity];
  const bare = spreadOf(w, p);
  assert.ok(Math.abs(bare - top * GUNPLAY.loose.aim) < 1e-9, '沒裝配件比較不準');
  const gun = p.weapons[0];
  const list = [{ sight: 'att_reddot' }, { sight: 'att_scope' }, { sight: 'att_scope', grip: 'att_grip' }, { sight: 'att_scope', grip: 'att_grip', muzzle: 'att_suppressor' }];
  let last = bare;
  for (const att of list) {
    gun.att = att;
    const now = spreadOf(w, p);
    assert.ok(now < last, JSON.stringify(att));
    last = now;
  }
  assert.ok(Math.abs(last - top) < 1e-9, '裝齊了就是最準的樣子');
  p.aim = 0;
  const hip = spreadOf(w, p);
  gun.att = { ...gun.att, laser: 'att_laser' };
  assert.ok(Math.abs(spreadOf(w, p) - WEAPONS.rifle_ar.spread * GUNPLAY.hip * M.rare) < 1e-9 && spreadOf(w, p) < hip, '腰射看雷射');
  // 殭屍模式的槍裝不了配件：維持原本的準度
  gun.att = undefined;
  w.horde = true;
  assert.ok(Math.abs(spreadOf(w, p) - WEAPONS.rifle_ar.spread * GUNPLAY.hip * M.rare) < 1e-9);
  w.horde = undefined;
});

test('第一人稱：散佈、傷害、射速從原版的槍算出來，配件和詞條都算進去', () => {
  const { w, p } = arena(0, { gun: 'rifle_ar' });
  const a = spreadOf(w, p);
  p.aim = 1;
  const b = spreadOf(w, p);
  assert.ok(b < a * 0.3, '瞄準準很多');
  Object.assign(p, { crouching: true });
  const c = spreadOf(w, p);
  Object.assign(p, { prone: true });
  assert.ok(c < b && spreadOf(w, p) < c, '蹲著、趴著更準');
  // 射速：一秒打幾發
  Object.assign(p, { prone: false, crouching: false });
  p.weapons[0].mag = 30;
  const n = run(w, 121, () => ({ fire: true, firePressed: true, yaw: 0 })).filter((v) => v.type === 'shot').length;
  assert.ok(Math.abs(n - (WEAPONS.rifle_ar.rpm / 60) * 2) <= 2, `${n} 發`);
});

test('第一人稱：怎麼倒下去看打到哪裡、從哪邊打、什麼槍', () => {
  const kind = (o) => {
    const { w, e } = arena(6);
    Object.assign(e, { hp: 1, yaw: o.back ? 0 : Math.PI, pace: o.speed ?? 0 });
    return deathOf(w, e, shotAt(w, e, 1.1, o.gun), Boolean(o.head), o.blown);
  };
  assert.ok(['crumple', 'sitback'].includes(kind({ head: true }).type));
  assert.equal(kind({ gun: 'shotgun_pump' }).type, 'thrown');
  assert.equal(kind({ back: true }).type, 'front');
  assert.equal(kind({ speed: 4 }).type, 'stumble');
  assert.ok(['back', 'spin', 'slow'].includes(kind({}).type));
  assert.equal(kind({ blown: true }).type, 'thrown');
  // 背後有牆：不會倒進牆裡
  const { w, e } = arena(6);
  for (let y = 128; y < 134; y++) w.map.setBlock(137, y, B.WALL);
  e.yaw = Math.PI;
  assert.equal(deathOf(w, e, shotAt(w, e, 1.1, 'shotgun_pump'), false).type, 'crumple');
  for (let y = 128; y < 134; y++) w.map.setBlock(135, y, B.WALL);
  assert.equal(deathOf(w, e, shotAt(w, e, 1.1, 'shotgun_pump'), false).type, 'slump');
});

test('第一人稱：每一種死法從站著（趴著的從趴著）開始、躺在地上（不會浮在空中，也不會埋進地裡）', () => {
  const { e } = arena(6);
  const hand = (trigger) => {
    const g = new Geo();
    fist(g, 0.02, trigger);
    return [g];
  };
  const made = { 'hand.trigger': hand(true), 'hand.grip': hand(false) };
  const geoOf = (name) => (made[name] ??= name.startsWith('gun.') ? gunGeo(name.split('.')[1])[name.split('.')[2]].map((v) => v.geo) : [buildOutfit(Number(name.split('.')[1]))[name.split('.')[2]]]);
  // 只看身體，槍掉在旁邊不算
  const span = () => {
    const out = new Parts();
    drawScav(out, e, 1);
    let lo = 9;
    let hi = -9;
    for (const [name, M] of out.list) {
      assert.ok([...M.o, ...M.r, ...M.u, ...M.f].every(Number.isFinite), name);
      for (const g of geoOf(name)) {
        assert.ok(g, name);
        if (!name.startsWith('man.')) continue;
        for (let i = 0; i < g.n; i += 3) {
          const y = M.o[1] + M.r[1] * g.f[i * 8] + M.u[1] * g.f[i * 8 + 1] + M.f[1] * g.f[i * 8 + 2];
          lo = Math.min(lo, y);
          hi = Math.max(hi, y);
        }
      }
    }
    return [lo, hi];
  };
  const [lo, hi] = span();
  assert.ok(Math.abs(lo) < 0.02 && hi > 1.7 && hi < 1.85, `站著 ${lo}～${hi}`);
  e.dead = true;
  for (const type of Object.keys(DEATHS)) {
    e.death = { type, yaw: 0, from: 0, side: 1 };
    for (let t = 0; t <= DEATH_TIME(type) + 0.1; t += 0.05) {
      e.deadT = t;
      const [a, b] = span();
      assert.ok(a > -0.2, `${type} ${t.toFixed(2)} 秒埋進地裡 ${a}`);
      assert.ok(a < 0.12, `${type} ${t.toFixed(2)} 秒浮在空中 ${a}`);
      if (t === 0) assert.ok(type === 'lying' ? b < 0.75 : b > 1.6, `${type} 一開始多高 ${b}`); // 趴著被打死的從趴著開始
    }
    e.deadT = 60;
    assert.ok(span()[1] < (type === 'slump' ? 1.1 : 0.62), `${type} 沒躺平 ${span()[1]}`);
  }
});

test('第一人稱：換彈的動作從扶槍開始、回到扶槍，中間彈匣會離開槍', () => {
  for (const id of MAG_FED) {
    const g = gunModel(id);
    for (const empty of [false, true]) {
      for (const u of [0, 1]) magPose(g, u, empty, false).hand.forEach((v, i) => assert.ok(Math.abs(v - g.fore[i]) < 1e-9, `${id} ${u}`));
      assert.ok(magPose(g, 1, empty, false).mag.every((v) => Math.abs(v) < 1e-9));
      assert.equal(magPose(g, 0.5 * (empty ? 0.72 : 1), empty, false).mag, null);
    }
  }
});

test('第一人稱：一發一發塞的槍（霰彈、左輪、折開的、弩），動作從頭到尾沒有跳一下，手不會停', () => {
  for (const id of RAID_GUNS.filter((k) => !MAG_FED.includes(k))) {
    const g = gunModel(id);
    const lead = 0.4;
    let f = { k: 0, u: 0, first: false, on: false };
    let old = null;
    // 塞兩發：第一發手從護木過來
    for (let t = 0; t < 2.2; t += 1 / 60) {
      const n = t / 0.6 - lead;
      const on = n < 2;
      f = feedStep(f, on, on ? (n < 1 ? n : n - 1) : f.u, n < 1, false, 1 / 60);
      const q = shellPose(g, f.u, f.k, f.first, lead);
      const now = [...(f.k > 0 ? q.hand : g.fore), q.tilt * 0.1, q.push * 0.022, q.reach * 0.016];
      if (old) now.forEach((v, j) => assert.ok(Math.abs(v - old[j]) < 0.06, `${id} ${t.toFixed(2)} 秒 第 ${j} 個 ${old[j].toFixed(3)} → ${v.toFixed(3)}`));
      old = now;
    }
    assert.equal(f.k, 0, '最後擺正');
    const at3 = (u) => shellPose(g, u, 1).hand;
    at3(0).forEach((v, i) => assert.ok(Math.abs(v - at3(1)[i]) < 1e-6, `${id} 每一圈接得起來`));
    const v = (u) => Math.hypot(...at3(u + 0.005).map((x, i) => (x - at3(u - 0.005)[i]) / 0.01));
    for (const u of [0.01, 0.2, 0.55, 0.72, 0.99]) assert.ok(v(u) > 0.1, `${id} ${u} 停住了 ${v(u)}`);
  }
  // 塞的時候槍口、子彈種類：榴彈塞榴彈、弩放箭
  assert.equal(gunModel('launcher_40').shell, 'grenade');
  assert.equal(gunModel('crossbow').shell, 'arrow');
  assert.ok(shellFed('shotgun_pump') && !shellFed('shotgun_drum'));
});

test('第一人稱：每個程式檔都讀得懂（main.js 要瀏覽器才跑得起來，至少語法要對）', () => {
  const dir = new URL('../demo/fps/', import.meta.url);
  for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.js'))) execFileSync(process.execPath, ['--check', fileURLToPath(new URL(f, dir))], { stdio: 'pipe' });
});

test('第一人稱：換彈匣、拉槍栓的動作每一格都接得起來，手中途不會停住', () => {
  const dt = 1 / 144;
  const speed = (a, b) => Math.hypot(...a.map((v, i) => v - b[i])) / dt;
  for (const id of RAID_GUNS) {
    if (!MAG_FED.includes(id) && !RELOAD.cycle.includes(id)) continue;
    const def = WEAPONS[id];
    const g = gunModel(id);
    for (const empty of MAG_FED.includes(id) ? [false, true] : []) {
      const T = def.reload;
      let old = null;
      let still = 0; // 停了幾秒（在最低點折返的那一瞬間不算）
      for (let t = 0; t <= T; t += dt) {
        const q = magPose(g, t / T, empty, def.type === 'pistol');
        const now = { 手: q.hand, 右手: q.right ?? g.grip, 彈匣: q.mag, 槍機: [q.bolt], 翻: [q.tilt * 0.2], 轉: [q.turn * 0.2] };
        if (old) for (const k in now) if (now[k] && old[k]) assert.ok(speed(now[k], old[k]) < 2.6, `${id} ${k} 在 ${(t / T).toFixed(2)} 跳了一下`);
        still = old && t > 0.05 && T - t > 0.05 && speed(now.手, old.手) < 0.02 && speed(now.右手, old.右手) < 0.02 ? still + dt : 0;
        assert.ok(still < Math.max(0.03, T * 0.015), `${id} 手在 ${(t / T).toFixed(2)} 停住`);
        old = now;
      }
    }
    if (!RELOAD.cycle.includes(id)) continue;
    const T = 60 / def.rpm;
    let old = null;
    for (let t = 0; t <= T; t += dt) {
      const q = cyclePose(def.type, t / T);
      const now = [(q.grab ?? 0) * 0.12, (q.lift ?? 0) * 0.03, q.bolt ?? q.pump];
      if (old) assert.ok(speed(now, old) < 2, `${id} 拉槍栓在 ${(t / T).toFixed(2)} 跳了一下`);
      old = now;
    }
    assert.ok(!cyclePose(def.type, 1).grab && !cyclePose(def.type, 1).pump);
  }
});

test('第一人稱：開槍的煙一發只有幾小團、很淡、馬上散掉，瞄準時更淡（不能擋住目標）', () => {
  for (const id of RAID_GUNS) {
    if (!SMOKE.puffs[WEAPONS[id].type]) continue;
    const { type, rpm } = WEAPONS[id];
    const hip = muzzleSmoke(type, 0, [0, 0, 0], [1, 0, 0], [0, 0, 1]);
    const ads = muzzleSmoke(type, 1, [0, 0, 0], [1, 0, 0], [0, 0, 1]);
    assert.equal(hip.length, SMOKE.puffs[type]);
    for (const q of hip) {
      assert.ok(q.s * (1 + q.grow) < 0.09, `${type} 最大 ${q.s * (1 + q.grow)} 公尺`);
      assert.ok(Math.abs(q.vx) > 0.9 && q.vz > 0.4, '往旁邊、往上散開');
    }
    assert.ok(ads[0].a < hip[0].a * 0.6);
    // 一直連發，同時疊在一起的煙加起來也很淡
    const stack = Math.max(1, (SMOKE.life * rpm) / 60) * hip.length;
    assert.ok(stack * SMOKE.a < 0.32, `${type} 疊起來 ${stack * SMOKE.a}`);
  }
});

test('第一人稱：開鏡射擊看不到自己槍口的火光（每一把槍），也不會照亮槍朝自己的這一面；腰射看得到', () => {
  for (const id of RAID_GUNS) {
    const { type } = WEAPONS[id];
    assert.ok(flashSize(type, 0, false) >= 0.05, id);
    for (const aim of [FLASH.aim, 0.97, 1]) assert.equal(flashSize(type, aim, false), 0, `${id} 瞄準 ${aim}`);
    assert.ok(flashSize(type, 0, true) < flashSize(type, 0, false) * 0.5, '消音的很小');
  }
  assert.deepEqual([flashSeen(0), flashSeen(1)], [1, 0]);
  const src = fs.readFileSync(new URL('../demo/fps/fdraw.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /depthFunc\(this\.gl\.ALWAYS\)/, '火光不能穿過槍身');
  // 星芒的形狀（1）只給火光用：紅點、雷射的光點是圓的（7），不然看起來像在開火
  assert.deepEqual([...src.matchAll(/this\.quad\(.*?, 1, \[([\d.]+)[,)]/g)].map((m) => m[1]).sort(), ['5', '7', '7'], '自己的、敵人的、機槍塔的火光');
  // 狙擊鏡裡不畫槍，火光照亮旁邊的時間也要照樣倒數（不然會一直亮著）
  const fx = src.slice(src.indexOf('  gunFx(v, view'));
  assert.ok(!/flash -= v\.dt/.test(fx) && /this\.flash -= v\.dt/.test(src));
});

test('第一人稱：狙擊槍的彈匣拔掉之後，槍身上沒有另一個彈匣', () => {
  const g = gunGeo('sniper_bolt');
  const count = (list) => list.reduce((n, { tex, geo }) => {
    for (let i = 0; tex === 'guns' && i < geo.n; i += 3) {
      const c = [0, 1, 2].map((a) => (geo.f[i * 8 + a] + geo.f[(i + 1) * 8 + a] + geo.f[(i + 2) * 8 + a]) / 3);
      if (Math.abs(c[0]) < 0.0096 && c[1] < -0.045 && c[1] > -0.073 && c[2] > 0.08 && c[2] < 0.158) n++;
    }
    return n;
  }, 0);
  assert.ok(count(g.mag) > 200, '彈匣是切下來的那一塊');
  assert.equal(count(g.body), 0);
});

test('第一人稱：打到哪一節看高度和左右；斷肢看槍和距離', () => {
  const { w, e } = arena(6);
  e.yaw = Math.PI; // 面向玩家（往西看）：他的右手在北邊
  const hit = (dy, z) => partOf(e, { x: e.x - 0.2, y: e.y + dy, z });
  assert.equal(hit(0, 1.2), 'torso');
  assert.equal(hit(-0.22, 1.3), 'upperR');
  assert.equal(hit(0.22, 1.3), 'upperL');
  assert.equal(hit(0.22, 0.95), 'lowerL');
  assert.equal(hit(0.1, 0.7), 'thighL');
  assert.equal(hit(-0.1, 0.2), 'shinR');
  const rate = (gun, part, gone = 5) => {
    let n = 0;
    for (let i = 0; i < 400; i++) if (goneOf(w, { gun, gone }, part).length) n++;
    return n / 400;
  };
  assert.ok(rate('shotgun_pump', 'shinL') > 0.85);
  assert.equal(rate('shotgun_pump', 'shinL', GORE.near + 1), 0, '太遠打不斷');
  assert.ok(rate('sniper_bolt', 'head') > 0.8);
  assert.equal(rate('sniper_bolt', 'torso'), 0);
  assert.ok(rate('rifle_ar', 'lowerR') > 0.2 && rate('rifle_ar', 'lowerR') < 0.5);
  assert.equal(rate('pistol_service', 'head'), 0);
  for (const id of RAID_GUNS) assert.ok(GORE.cut[WEAPONS[id].type], id);
});

test('第一人稱：斷掉的那一節不畫、畫斷口，飛出去的肢體落地躺平、不會穿牆', () => {
  const gore = buildGore();
  for (const [k, g] of Object.entries(gore)) checkGeo(g, `gore.${k}`, MATS.length);
  for (const gone of ['head', 'upperL', 'upperR', 'lowerL', 'lowerR', 'thighL', 'thighR', 'shinL', 'shinR']) {
    const { w, e } = arena(6);
    const A = newAnim(e);
    drawScav(new Parts(), e, 1, A);
    Object.assign(e, { dead: true, deadT: 0, death: { type: 'crumple', yaw: 0, from: 0, side: 1, gone: [] } });
    const all = new Parts();
    const bones = drawScav(all, e, 1, A);
    e.death.gone = [gone];
    const cut = new Parts();
    drawScav(cut, e, 1, A);
    const tags = cut.list.map((v) => v[3]);
    assert.ok(!tags.includes(gone), `${gone} 還在`);
    assert.ok(tags.includes(`cut.${gone}`), `${gone} 沒有斷口`);
    for (let y = 126; y < 136; y++) w.map.setBlock(138, y, B.WALL);
    let s = 1;
    const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    const list = severed(bones, { gone: [gone], dir: EAST }, 'man.0', gone === 'head', rnd);
    assert.ok(list.length >= 1);
    for (const g of list) {
      let old = g.M.o;
      for (let i = 0; i < 144 * 5; i++) {
        stepGib(w, g, 1 / 144);
        assert.ok(Math.hypot(...g.M.o.map((v, k) => v - old[k])) < 0.12, `${gone} 跳了一下`);
        old = g.M.o;
      }
      assert.ok(g.M.o[0] < 138, `${gone} 穿過牆`);
      assert.ok(g.M.o[1] > 0 && g.M.o[1] < 0.12, `${gone} 停在 ${g.M.o[1]}`);
      if (g.long) assert.ok(Math.abs(g.M[g.long][1]) < 0.05, `${gone} 沒有躺平`);
      assert.ok(g.rest, `${gone} 五秒了還在動`);
    }
  }
});

test('第一人稱：血濺在牆上、地上，不會浮在半空', () => {
  const { w } = arena(0);
  w.map.setBlock(133, 130, B.WALL);
  const o = { x: 131.5, y: 130.5, z: 1.2 };
  const a = splash(w, o, EAST, 3, 0.1);
  assert.ok(a.c[0] < 133 && a.c[0] > 132.95 && a.a[2] === 0.1 && a.b[1] === 0.1);
  assert.equal(splash(w, o, EAST, 1, 0.1), null, '太遠濺不到');
  w.map.setBlock(133, 130, B.WRECK);
  assert.equal(splash(w, o, EAST, 3, 0.1), null);
  const g = splash(w, o, { x: 0.6, y: 0, z: -0.8 }, 3, 0.1);
  assert.ok(g.c[1] < 0.05 && g.b[1] === 0);
});

test('第一人稱：敵人起步、停下、舉槍、中彈，動作都是慢慢變的', () => {
  const { w, e } = arena(10);
  const A = newAnim(e);
  const dt = 1 / 144;
  let acc = 0;
  let old = null;
  let v = null;
  let top = 0;
  for (let i = 0; i < 144 * 5; i++) {
    const t = i * dt;
    acc += dt;
    while (acc >= DT) {
      acc -= DT;
      e.px = e.x;
      e.py = e.y;
      e.pwalk = e.walk;
      if (t > 0.5 && t < 2) e.y += 3 * DT;
      if (t > 2.5 && t < 3.5) e.x += 4 * DT;
      e.walk += Math.hypot(e.x - e.px, e.y - e.py);
      e.hot = t > 1;
      if (e.hitN === 0 && t > 4) Object.assign(e, { hitN: 1, hitDir: 0, hitPow: 1 });
    }
    animate(A, e, dt);
    const q = livePose(e, A, acc / DT);
    if (old) {
      const now = q.map((n, j) => (n - old[j]) / dt);
      q.forEach((n, j) => assert.ok(Math.abs(n - old[j]) < 8, `第 ${j} 個 ${t.toFixed(2)} 秒 ${old[j].toFixed(1)} → ${n.toFixed(1)}`));
      if (v && t > 4) top = Math.max(top, Math.abs(q[2]));
      v = now;
    }
    old = q;
  }
  assert.ok(top > 3 && top < 25, `中彈晃 ${top} 度`);
  assert.ok(Math.abs(A.pit) < 1, '站穩了');
  assert.ok(w);
});

test('第一人稱：倒下去從當時的姿勢接過去，速度連續，也不會衝過頭', () => {
  for (const [type, k] of Object.entries(DEATHS)) {
    const h = 1e-4;
    for (const [t] of k.slice(1, -1)) {
      const [a, b, c] = [glide(k, t - h), glide(k, t), glide(k, t + h)];
      b.forEach((n, j) => assert.ok(Math.abs((c[j] - n) / h - (n - a[j]) / h) < 5, `${type} ${t} 第 ${j} 個頓了一下`));
    }
    for (let t = 0; t < k.at(-1)[0]; t += 0.02) {
      const i = k.findIndex((q) => q[0] > t);
      glide(k, t).forEach((n, j) => {
        const [lo, hi] = [k[i - 1][1][j], k[i][1][j]].sort((p, q) => p - q);
        assert.ok(n >= lo - 1e-6 && n <= hi + 1e-6, `${type} ${t}`);
      });
    }
    // 活著的最後一格和死掉的第一格：每一節的位置接得起來
    for (const side of [1, -1]) {
      const { e } = arena(8);
      e.hot = true;
      if (type === 'lying') e.down = e.prone = true; // 趴著被打死的
      const A = newAnim(e);
      A.fwd = type === 'lying' ? 0 : 2;
      A.lie = Number(type === 'lying');
      A.lat = side;
      e.walk = e.pwalk = 0.4;
      const live = drawScav(new Parts(), e, 1, A);
      Object.assign(e, { dead: true, deadT: 0, death: { type, yaw: e.yaw, from: e.yaw, side, gone: [] } });
      const dead = drawScav(new Parts(), e, 1, A);
      for (const n of ['torso', 'head', 'thighL', 'thighR', 'shinL', 'shinR', 'upperL', 'upperR', 'lowerL', 'lowerR']) {
        const d = Math.hypot(...live[n].o.map((q, i) => q - dead[n].o[i]));
        assert.ok(d < 0.06, `${type} ${n} 跳了 ${d.toFixed(3)} 公尺`);
      }
    }
  }
});

test('第一人稱：蹲下、站起來、探頭、換槍都是慢慢加速、慢慢停', () => {
  const { w, p } = arena(0);
  let old = p.eye;
  let v = 0;
  let off = 0;
  for (let i = 0; i < 240; i++) {
    run(w, 1, () => ({ crouch: i === 10 || i === 90, prone: i === 150, lean: i > 60 && i < 90 ? 1 : 0 }));
    const n = (p.eye - old) / DT;
    assert.ok(Math.abs(n - v) < 2.2, `第 ${i} 步 眼睛的速度 ${v.toFixed(2)} → ${n.toFixed(2)}`);
    assert.ok(Math.abs(p.leanOff - off) < 0.075);
    [old, v, off] = [p.eye, n, p.leanOff];
  }
  assert.ok(p.eye < 0.4);
  assert.ok(p.was && 'aim' in p.was && 'kick' in p.was);
});

test('第一人稱：瀏覽器送來的假移動量不會讓視角亂跳，真的甩很快還是轉得動', () => {
  const W = 1920;
  const H = 1080;
  // 往右甩，中間插一筆假的
  const play = (list) => {
    const m = new MouseFilter();
    return list.map(([dx, dy, t]) => m.take(dx, dy, t, W, H));
  };
  const sweep = (bad) => Array.from({ length: 40 }, (_, i) => (i === 20 ? [...bad, i * 8] : [30 + (i % 3), 2, i * 8]));
  for (const bad of [[-900, 0], [1100, 3], [-300, 40], [12, -700], [-120, 0]]) {
    const out = play(sweep(bad));
    assert.deepEqual(out[20], [0, 0], `${bad}`);
    out.forEach(([x], i) => i === 20 || assert.ok(x >= 30, `${bad} 之後第 ${i} 筆還是要轉`));
  }
  // 連續兩筆假的（拉過去又拉回來）也擋得掉
  for (const pair of [[[900, 0], [-880, 0]]]) {
    const list = sweep([0, 0]).map(([x, y, t], i) => [x, y, i * 8]);
    list.splice(20, 1, [...pair[0], 160], [...pair[1], 160.5]);
    const turned = play(list).reduce((t, [x]) => t + x, 0);
    const want = list.reduce((t, [x], i) => t + (i === 20 || i === 21 ? 0 : x), 0);
    assert.ok(Math.abs(turned - want) < 100, `多轉了 ${turned - want}`);
  }
  // 真的甩：從停住開始越來越快、再慢下來，然後往回甩，一點都不能少（可疑的那一筆會晚一筆才算）
  const real = [];
  for (let i = 0; i < 24; i++) real.push([Math.round(260 * Math.sin((i / 24) * Math.PI)), 5, i * 16]);
  for (let i = 0; i < 24; i++) real.push([-Math.round(260 * Math.sin((i / 24) * Math.PI)), -5, (24 + i) * 16]);
  const total = (list) => list.reduce(([x, y], [dx, dy]) => [x + dx, y + dy], [0, 0]);
  for (const part of [real, real.slice(0, 24), real.slice(0, 30)]) assert.deepEqual(total(play(part)), total(part));
  // 畫面很慢（一秒 10 格，一筆就很大）：不會卡住，也不會少
  const slow = Array.from({ length: 10 }, (_, i) => [1000, 0, i * 100]);
  assert.deepEqual(total(play(slow)), [10000, 0]);
  // 瀏覽器忙的時候合成一筆的：拆開來看；加起來對不上就不拆
  const q = (movementX, movementY) => ({ movementX, movementY });
  assert.equal(splitMoves({ ...q(40, 2), getCoalescedEvents: () => [q(20, 1), q(20, 1)] }).length, 2);
  assert.deepEqual(splitMoves({ ...q(40, 2), getCoalescedEvents: () => [q(0, 0), q(0, 0)] }).map((e) => e.movementX), [40]);
  assert.equal(splitMoves(q(5, 5)).length, 1);
  // 剛鎖住滑鼠的第一筆不算
  const m = new MouseFilter();
  m.reset(1);
  assert.deepEqual(m.take(500, 300, 0, W, H), [0, 0]);
  assert.deepEqual(m.take(5, 3, 8, W, H), [5, 3]);
});

test('第一人稱：自己的兩隻手臂各從自己那一邊伸過來，手肘在畫面外，手指真的握著東西', () => {
  const base = { aim: 0, kick: 0, kickYaw: 0, push: 0, bob: 0, move: 0, lower: 0, run: 0, lean: 0, slide: 0, reload: null, feed: null, cycle: null, sway: [0, 0], strafe: 0, breath: 0 };
  const shots = [['', {}], ['瞄準', { aim: 1 }]];
  for (let u = 0; u <= 1; u += 0.1) shots.push([`換彈 ${u.toFixed(1)}`, { reload: { u, empty: true } }], [`塞 ${u.toFixed(1)}`, { feed: { k: 1, u, first: false, lead: 0.3, on: true } }], [`拉 ${u.toFixed(1)}`, { cycle: u }]);
  for (const id of RAID_GUNS) {
    for (const [name, v] of shots) {
      if (v.reload && !MAG_FED.includes(id)) continue;
      if (v.feed && MAG_FED.includes(id)) continue;
      if (v.cycle !== undefined && !RELOAD.cycle.includes(id)) continue;
      const out = new Parts();
      drawViewGun(out, id, { ...base, ...v });
      const arms = out.list.filter((q) => q[0] === 'sleeve').map((q) => q[1]);
      const palms = out.list.filter((q) => q[0] === 'hand.palm').map((q) => q[1]);
      assert.equal(arms.length, 2, id);
      const elbow = arms.map((M) => M.o.map((q, i) => q - M.f[i] * 0.47));
      assert.ok(elbow[0][0] > 0.15 && elbow[1][0] < -0.12, `${id} ${name} 右手肘 ${elbow[0]} 左手肘 ${elbow[1]}`);
      for (const e of elbow) assert.ok(e[2] > -0.02 || e[1] < e[2] * 0.6, `${id} ${name} 手肘跑進畫面 ${e}`);
      arms.forEach((M, i) => assert.ok(Math.hypot(...M.o.map((q, k) => q - palms[i].o[k])) < 0.01, `${id} ${name} 手和手臂要接著`));
      // 手和手臂的角度：手腕彎不到 90 度
      arms.forEach((M, i) => {
        const l = Math.hypot(...M.f);
        const c = M.f.reduce((t, q, k) => t + (q / l) * palms[i].f[k], 0);
        assert.ok(c > 0.1, `${id} ${name} 第 ${i} 隻手腕折到 ${((Math.acos(c) * 180) / Math.PI).toFixed(0)} 度`);
      });
    }
  }
  // 每個手勢：最後握起來的手指都貼著東西，不會穿進去也不會懸空
  for (const [k, h] of Object.entries(HOLDS)) {
    if (k === 'open') continue;
    assert.equal(h.v.length, 18);
    const out = new Parts();
    const H = { o: [0, 0, 0], r: h.r, u: h.u, f: h.f };
    drawHand(out, H, h);
    const R = { grip: 0.0175, ball: 0.0315, can: 0.0255, wrist: 0.02, bolt: 0.009, fore: 0.026, cup: 0.034, mag: 0.021, hook: 0.01, lever: 0.009, slide: 0.0145, press: 0.0055, shell: 0.0105, loose: 0.034, melee: 0.015, meleeL: 0.016 }[k];
    const tips = out.list.filter((q) => q[0] === 'hand.f2').slice(1); // 食指不一定（扳機）
    for (const [, M] of tips) {
      const to = (a) => M.o.reduce((t, q, i) => t + q * a[i], 0);
      const d = Math.hypot(to(h.r) - h.at[0], to(h.f) - h.at[1]) - R;
      assert.ok(d > 0 && d < 0.034, `${k} 手指離東西 ${d.toFixed(3)}`);
    }
    for (const g of [h.r, h.u, h.f]) assert.ok(Math.abs(Math.hypot(...g) - 1) < 1e-6);
  }
  for (const g of Object.values(buildHand())) assert.ok(g.n > 100 && [...g.f.subarray(0, g.n * 8)].every(Number.isFinite));
});

test('第一人稱：晚上的燈照原版的視野規則（裝了狙擊鏡、戰術燈會不一樣）', () => {
  assert.equal(NIGHT.range, VISION.range);
  assert.equal(NIGHT.aimRange, VISION.aimRange);
  assert.equal(NIGHT.cone, VISION.coneDeg);
  const lum = (v) => v[0] * 0.21 + v[1] * 0.72 + v[2] * 0.07;
  // 原版視野外蓋 74% 的黑（螢幕上剩 26%，換成亮度大約 5%）：月光不能比燈亮太多
  const moon = lum(LOOK.moon) + lum(LOOK.skyUp);
  assert.ok(moon / lum(LOOK.lamp) < 0.1, `${moon / lum(LOOK.lamp)}`);
  const { p } = arena(0, { gun: 'rifle_ar' });
  const bare = lampOf(p);
  assert.ok(Math.abs(bare.range - VISION.range) < 1e-9);
  p.aim = 1;
  p.aiming = true;
  assert.ok(lampOf(p).range > bare.range);
  const scope = (() => {
    p.weapons[0].att = { sight: 'att_scope' };
    return lampOf(p).range;
  })();
  p.weapons[0].att = null;
  assert.ok(scope > lampOf(p).range, '狙擊鏡看得更遠');
});

// 躲在一個空曠的地方，前面 d 公尺站一個面對你的拾荒者
test('第一人稱：慢慢被發現（原版的規則）：警覺從 0 慢慢變滿，提示的弧線讀得到；看不到了就退回去；被打到馬上知道', () => {
  const { w, p, e } = arena(10, { live: true, face: Math.PI });
  p.crouching = true;
  const seen = [];
  for (let i = 0; i < 900 && !e.hot; i++) {
    Object.assign(e, { x: 140.5, y: 130.5, angle: Math.PI });
    run(w, 1, () => ({ yaw: 0, pitch: 0 }));
    if (!e.hot) seen.push(e.heed);
  }
  assert.ok(e.hot && seen.some((v) => v > 0.05 && v < AWARE.look) && seen.some((v) => v >= AWARE.look && v < 1), `${seen.length}`);
  const b = arena(12, { live: true });
  hitBody(b.w, shotAt(b.w, b.e, 1, 'pistol_old'), b.e, false);
  const ev = run(b.w, 90);
  assert.ok(b.e.hot || b.e.dead, b.e.state);
  assert.ok(ev.some((v) => v.type === 'hit'));
});

test('第一人稱：被發現的提示指對方向，白、黃、紅；發現之後一下子就收掉', () => {
  const foe = (id, a, heed, hot = false) => ({ id, x: Math.cos(a) * 9, y: Math.sin(a) * 9, heed, hot });
  const w = { player: { x: 0, y: 0 }, enemies: [foe(1, 0, 0.2), foe(2, Math.PI / 2, 0.6), foe(3, Math.PI, 1, true), foe(4, 1, 0), { ...foe(5, 1, 0.9), dead: true }] };
  const list = marks(w, 0);
  assert.deepEqual(list.map((m) => [m.id, m.level]), [[2, 1], [1, 0]], '最快發現你的排前面，沒事的、死掉的、已經在打的不畫');
  assert.ok(Math.abs(list[0].a - Math.PI / 2) < 1e-9, '在右邊');
  assert.deepEqual([0, 1, 2, 3, -1].map((q) => bearing((q * Math.PI) / 2)), ['前面', '右邊', '後面', '左邊', '左邊']);
  assert.ok(Math.abs(marks(w, Math.PI / 2)[0].a) < 1e-9, '轉過去就在正前方');
  const h = new Watch(null);
  h.spotted(3);
  h.update(w, 0, 0.1);
  assert.equal(marks(w, 0, h.red)[0].level, 2);
  assert.ok(Math.abs(h.top - 0.6) < 1e-9, '聲音看最快發現你的人');
  for (let i = 0; i < 20; i++) h.update(w, 0, 0.1);
  assert.equal(marks(w, 0, h.red).length, 2);
});

test('第一人稱：敵人說的每一句話都有錄音，字和原版的對話框一樣；霧屍、野狗用叫的', () => {
  const list = new Set(soundFiles());
  for (const kind of ['scav', 'merc', 'boss', 'sniper']) {
    for (const line of ['spot', 'hear', 'lost', 'search', 'calm', 'flank', 'reload', 'frag', 'flash', 'molotov', 'smoke', 'nade', 'hurt', 'die', 'blind', 'burn', 'kill']) {
      for (let v = 0; v < 8; v++) {
        const text = lineText(kind, line, v, false);
        if (!text) continue;
        for (let id = 0; id < SAY.voices; id++) assert.ok(list.has(voiceFile(id, kind, line, v)), `${kind} ${line} ${v}「${text}」`);
      }
    }
  }
  for (const kind of ['dog', 'zombie', 'mistman']) assert.ok(ENEMIES[kind].beast ?? !ENEMIES[kind].human, kind);
  // 真的玩：聽到槍聲、看到你都會說話
  const { w, p, e } = arena(12, { live: true, face: Math.PI });
  p.hp = p.maxHp = 1e9;
  const said = run(w, 900, () => stay(e) ?? {}).filter((v) => v.type === 'say');
  assert.ok(said.length >= 1 && said.every((v) => typeof v.text === 'string'));
});

test('第一人稱：子彈從耳朵旁邊飛過去聽得到，離很遠的、你自己開的不算', () => {
  const pass = (off, mine = false) => {
    const { w, p, e } = arena(20);
    e.x += 40;
    bullet(w, { x: p.x + 10, y: p.y + off, z: 1.6 }, 'rifle_carbine', { x: -1, y: 0, z: 0 }, { by: mine ? p.id : e.id, mine });
    const out = [];
    for (let i = 0; i < 12; i++) {
      step(w, { ...emptyCmd(), yaw: 0, pitch: 0 });
      out.push(...w.out.splice(0).filter((v) => v.type === 'whiz'));
    }
    return out;
  };
  const near = pass(1);
  assert.equal(near.length, 1);
  assert.ok(Math.abs(near[0].y - 1) > 0 && near[0].gun === 'rifle_carbine');
  assert.equal(pass(5).length, 0);
  assert.equal(pass(1, true).length, 0);
});

test('第一人稱：聲音檔都在、沒有多的、出處有寫；越遠越小聲、越悶、越晚聽到，隔牆更悶', () => {
  const dir = new URL('../assets/fps-audio/', import.meta.url);
  const list = soundFiles().map((f) => `${f}.mp3`);
  assert.equal(new Set(list).size, list.length);
  assert.deepEqual(fs.readdirSync(dir).sort(), [...list, 'shared'].sort());
  assert.deepEqual(fs.readdirSync(new URL('shared/', dir)).sort(), [...sharedFiles(), ...musicFiles()].sort());
  for (const f of list) assert.ok(fs.statSync(new URL(f, dir)).size > 400, f);
  assert.match(fs.readFileSync(new URL('../assets/CREDITS.md', import.meta.url), 'utf8'), /assets\/fps-audio\//);
  for (const g of RAID_GUNS) assert.ok(REC[g] || ['bow', 'launcher'].includes(WEAPONS[g].type) || /^zw_(raygun|tesla|nail)$/.test(g), g); // 能量槍、釘槍是合成的（fhordesound.js 的 zShot）
  for (const f of sharedFiles()) assert.ok(fs.existsSync(new URL(`../assets/fps-audio/shared/${f}`, import.meta.url)), f);
  const [a, b, wall] = [hearing(5, 190, false), hearing(80, 190, false), hearing(5, 190, true)];
  assert.ok(a.vol > b.vol * 2 && a.lp > b.lp * 2 && b.wet > a.wet);
  assert.ok(Math.abs(b.delay - 80 / 343) < 1e-9);
  assert.ok(wall.vol < a.vol && wall.lp < a.lp / 5);
  assert.equal(hearing(200, 190, false).vol, 0);
});

test('第一人稱：鎖好滑鼠才試著換成原始訊號；不支援就照舊，不會弄丟原本的鎖', async () => {
  const doc = { pointerLockElement: null };
  const asked = [];
  const el = { requestPointerLock: async (o) => void asked.push(o) };
  assert.equal(await rawMouse(el, doc), false, '還沒鎖住不能試');
  assert.equal(asked.length, 0);
  doc.pointerLockElement = el;
  assert.equal(await rawMouse(el, doc), true);
  assert.deepEqual(asked, [{ unadjustedMovement: true }]);
  el.requestPointerLock = async () => { throw new Error('NotSupportedError'); };
  assert.equal(await rawMouse(el, doc), false);
  assert.equal(doc.pointerLockElement, el);
  el.requestPointerLock = async () => { doc.pointerLockElement = null; };
  assert.equal(await rawMouse(el, doc), false, '換的時候鎖不見了：要知道，才會重新鎖');
});

test('第一人稱：鎖滑鼠被拒絕會自己再試；真的不給鎖就講原因；滑出畫面往那一邊繼續轉', async () => {
  const wait = () => Promise.resolve();
  const make = (fails, msg) => {
    const doc = { pointerLockElement: null, addEventListener() {}, removeEventListener() {} };
    const el = { n: 0, async requestPointerLock() {
      if (this.n++ < fails) throw new Error(msg);
      doc.pointerLockElement = el;
    } };
    return [el, doc];
  };
  let [el, doc] = make(0);
  assert.equal(await lockMouse(el, doc, wait), '');
  [el, doc] = make(2, 'The user has exited the lock before this request was completed.');
  assert.equal(await lockMouse(el, doc, wait), '');
  assert.equal(el.n, 3);
  [el, doc] = make(99, "frame is sandboxed and the 'allow-pointer-lock' permission is not set");
  assert.match(await lockMouse(el, doc, wait), /sandbox/);
  assert.equal(el.n, 1, '框不給鎖就不用一直試');
  assert.equal(await lockMouse({}, doc, wait), '瀏覽器不支援');
  assert.deepEqual(edgeOf(500, 300, 1000, 600), [0, 0]);
  assert.deepEqual(edgeOf(995, 300, 1000, 600), [1, 0]);
  assert.deepEqual(edgeOf(3, 598, 1000, 600), [-1, 1]);
  assert.deepEqual(edgeOf(1003, 300, 1000, 600, true), [1, 0]);
  assert.deepEqual(edgeOf(-2, 10, 1000, 600, true), [-1, 0]);
  assert.deepEqual(edgeOf(500, -1, 1000, 600, true), [0, -1]);
});

test('第一人稱：戶外的回音是一條慢慢散掉的尾巴，沒有第二聲；同一句話不會前後腳放兩次', () => {
  const sr = 12000;
  let s = 7;
  const d = tail(sr, 2.4, false, () => (s = (s * 16807) % 2147483647) / 2147483647);
  const n = sr / 25; // 40 毫秒一段
  const e = Array.from({ length: 40 }, (_, k) => 10 * Math.log10(d.subarray(k * n, (k + 1) * n).reduce((a, v) => a + v * v, 0)));
  let low = e[1];
  for (let k = 2; k < 25; k++) {
    assert.ok(e[k] - low < 4, `${k * 40} 毫秒又大聲起來 ${(e[k] - low).toFixed(1)} dB`);
    low = Math.min(low, e[k]);
  }
  const x = new Sfx();
  const played = [];
  Object.assign(x, { ctx: { currentTime: 1 }, w: { enemies: [], byId: new Map() }, file: (f) => void played.push(f) });
  x.say({ id: 1, kind: 'scav', line: 'spot', v: 0, x: 0, y: 0 });
  x.ctx.currentTime = 1.2;
  x.say({ id: 5, kind: 'scav', line: 'spot', v: 0, x: 0, y: 0 }); // 5 號和 1 號是同一種人聲
  x.say({ id: 2, kind: 'scav', line: 'spot', v: 0, x: 0, y: 0 });
  assert.deepEqual(played, ['v2_spot_0', 'v3_spot_0']);
  x.ctx.currentTime = 4;
  x.say({ id: 5, kind: 'scav', line: 'spot', v: 0, x: 0, y: 0 });
  assert.equal(played.length, 3);
});

test('第一人稱：畫面上的字和原版一樣，按鍵換成 F', () => {
  assert.equal(promptText(null), '');
  assert.match(promptText({ kind: 'door', open: false }), /^F　開門（按住：.+）$/);
  assert.match(promptText({ kind: 'locked', key: null, lock: Object.values(ITEMS).find((d) => d.cat === 'key').lock }), /^鎖住了：要「.+」$/);
  const w = createWorld(7331);
  const c = w.containers[0];
  assert.match(promptText({ kind: 'container', c }), /^F　搜索 ./);
  extractDefs(w).forEach((d, i) => {
    const s = extractInfo(w, i);
    assert.equal(s.name, d.name);
    assert.ok(s.text && !/undefined|NaN/.test(s.text), `${d.name}：${s.text}`);
  });
  assert.deepEqual(toastOf({ type: 'bleedStart', me: true }, w), ['開始流血（按 H 治療）', 'bad', 1.8]);
  assert.equal(toastOf({ type: 'bleedStart', me: false }, w), null);
  assert.ok(toastOf({ type: 'extractOpen', extract: extractDefs(w)[0].id, kind: 'timed' }, w)[0].includes('直升機'));
  // 說明寫的按鍵和程式用的一樣
  const html = fs.readFileSync(new URL('../demo/fps.html', import.meta.url), 'utf8');
  for (const k of ['探頭', '趴', '手榴彈', '閃光彈', '汽油彈', '煙霧彈', '背包', '近戰']) assert.ok(html.includes(k), k);
  assert.ok(SPAWNS.every((s) => s.id && s.name));
});

test('第一人稱：揮刀、丟東西的手也是從自己那一邊伸過來，東西離手之後就不畫', () => {
  const base = { aim: 0, kick: 0, kickYaw: 0, push: 0, bob: 0, move: 0, lower: 0, run: 0, lean: 0, sway: [0, 0], strafe: 0, breath: 0 };
  for (const id of ['melee_knife', 'melee_axe']) {
    let old = null;
    for (let t = 0; t <= 1; t += 1 / 120) {
      const out = new Parts();
      const { M } = drawViewMelee(out, id, base, { t, windup: 0.4, recover: 0.6 });
      assert.ok(out.list.some((q) => q[0] === `melee.${id}`));
      if (old) assert.ok(Math.hypot(...M.o.map((v, i) => v - old[i])) < 0.05, `${id} ${t.toFixed(2)} 跳了一下`);
      old = M.o;
    }
  }
  assert.ok(sightOf('rifle_ar', { sight: 'att_scope' }).scoped && !sightOf('rifle_ar', null).scoped && sightOf('sniper_bolt', null).scoped);
});

test('第一人稱的背包：林場找得到的每一種東西都有圖，槍另外有側面的大圖', () => {
  const seen = new Set();
  const add = (list) => list.forEach((it) => it && [it.id, it.ammoId, ...Object.values(it.att ?? {}).map((a) => a.id ?? a)].forEach((id) => id && seen.add(id)));
  for (let seed = 1; seed <= 40; seed++) {
    const w = createWorld(seed * 97);
    for (const c of w.containers) add(c.items);
    for (const e of w.entities) add([...(e.weapons ?? []), e.melee, e.armor, e.helmet, e.backpack, ...(e.inv ?? []), ...(e.secure ?? [])]);
  }
  assert.ok(seen.size > 90, `${seen.size} 種`);
  // 箱子會隨機掉的每一種、所有的醫療品（快捷欄可以先選）
  for (const d of Object.values(ITEMS)) if ((!d.special && !d.noPool) || (d.cat === 'med' && !d.zombieOnly)) seen.add(d.id);
  assert.deepEqual([...seen].filter((id) => !hasPic(id)), []);
  assert.deepEqual([...seen].filter((id) => ITEMS[id].cat === 'weapon' && !hasPic(id, 'guns')), []);
  for (const [kind, { ids }] of Object.entries(SHEET)) {
    assert.equal(new Set(ids).size, ids.length);
    for (const id of ids) assert.ok(ITEMS[id], `${kind} ${id} 不是遊戲裡的物品`);
    // 位置都不一樣，沒有超出大圖
    const at = ids.map((id) => picStyle(id, kind).position);
    assert.equal(new Set(at).size, ids.length);
    for (const s of at) assert.ok(s.match(/[\d.]+/g).every((v) => v >= 0 && v <= 100), s);
  }
});

test('第一人稱的背包：說明的數字和第一人稱的規則一樣，沒有原版的爆頭率、按鍵', () => {
  const w = createWorld(3);
  const p = w.player;
  p.weapons[0] = { ...makeItem(w, 'rifle_ar'), aff: [{ k: 'deadeye', t: 3 }] };
  p.slot = 0;
  p.held = `0:${p.weapons[0].uid}`;
  const text = notes(p.weapons[0]).join('\n');
  assert.match(text, /✦ 神射 III：爆頭傷害 \+30%/);
  assert.match(text, /爆頭 ×2（瞄到頭就算）/);
  const deg = (aim) => {
    Object.assign(p, { aim, moving: false, crouching: false, prone: false, bloom: 0 });
    const v = spreadOf(w, p);
    return v.toFixed(aim && v < 0.3 ? 2 : 1);
  };
  assert.ok(text.includes(`散佈 ${deg(0)}°（瞄準 ${deg(1)}°）`), `${text}\n${deg(0)} ${deg(1)}`);
  p.weapons[0] = makeItem(w, 'shotgun_pump');
  p.held = `0:${p.weapons[0].uid}`;
  assert.ok(notes(p.weapons[0]).join('\n').includes(`散佈 ${deg(0)}°（瞄準 ${deg(1)}°）`));
  for (const id of SHEET.items.ids) {
    const lines = notes(makeItem(w, id));
    assert.doesNotMatch(lines.join('\n'), /爆頭率|按 E|F 丟|還沒做|undefined|NaN/, id);
    for (const s of lines) assert.equal(rowsOf(s).map(([k, v]) => (k ? `${k} ${v}` : v)).join('　'), s, '拆開來一個字都不少');
  }
  assert.deepEqual(rowsOf('傷害 28　射速 450 發/分（全自動）'), [['傷害', '28'], ['射速', '450 發/分（全自動）']]);
  assert.deepEqual(rowsOf('可以止血'), [[null, '可以止血']]);
  for (const loot of [true, false]) assert.ok(helpOf(loot).every(([k, s]) => k && s && !/E、/.test(k)));
  // 箱子的底圖都有樣式
  const css = fs.readFileSync(new URL('../demo/fps/bag.css', import.meta.url), 'utf8');
  for (const k of ['crate', 'medbox', 'gunbox', 'pile']) assert.ok(css.includes(`[data-inside='${insideOf(k)}']`), k);
});

test('第一人稱的背包：重新排版之後，原版點擊、拖曳要認的名字都還在', () => {
  // fbag.js 只能換樣子、「點一下做什麼」（act）、子彈拖到槍上（dropActions、onUp 其他的都交給原版）：其他拖曳的函式不能覆寫，格子一定要經過原版的 cell()
  const src = fs.readFileSync(new URL('../demo/fps/fbag.js', import.meta.url), 'utf8');
  for (const f of ['onDown', 'dropQuick', 'zoneAt', 'itemAt', 'sourceAt', 'setQuick']) assert.doesNotMatch(src, new RegExp(`^  ${f}\\(`, 'm'), f);
  for (const f of ['cell', 'render', 'updateProgress', 'startDrag', 'onHover', 'onUp', 'dropActions']) assert.match(src, new RegExp(`super\\.${f}\\(`), f);
});

test('第一人稱的小地圖：只換配色，牆是墨線、能走的地方不會是黑的', () => {
  const w = createWorld(5);
  const { map } = w;
  const sum = (c) => c[0] + c[1] + c[2];
  let walls = 0;
  for (let i = 0; i < map.w * map.h; i++) {
    const c = tileColor(map, i);
    if (map.block[i] === B.WALL) { walls++; assert.ok(sum(c) < 80); } else if (!map.isSolid(i % map.w, Math.floor(i / map.w))) assert.ok(sum(c) > 150, `${map.block[i]}/${map.floor[i]}`);
  }
  assert.ok(walls > 100);
});

test('第一人稱：場景是墨線平塗：沒有影子、光束、光暈，每一支著色器要的數字都有給', () => {
  assert.deepEqual(Object.keys(SHADERS).sort(), ['final', 'fx', 'ground', 'leaf', 'maid', 'sky', 'solid']);
  const draw = ['fdraw', 'fhordefx', 'fmaidgl'].map((f) => fs.readFileSync(new URL(`../demo/fps/${f}.js`, import.meta.url), 'utf8')).join('\n'); // 濃霧、停電的數字在 fhordefx.js 算
  for (const [k, l] of Object.entries(SHADERS)) {
    for (const src of l) {
      assert.ok(src.startsWith('#version 300 es') && !/undefined|NaN/.test(src), k);
      for (const [, names] of src.matchAll(/uniform \w+ ([^;]+);/g)) {
        for (const n of names.split(',')) assert.match(draw, new RegExp(`\\b${n.trim().replace(/\[\d+\]/, '')}\\b`), `${k}：${n} 沒有人給`);
      }
    }
  }
  // 顏色只分幾階：暗的比平均暗、亮的比平均亮，沒有對著燈的面要暗很多
  assert.ok(INK.dark[1] < 1 && INK.light[1] > 1 && INK.shade < 0.5);
  // 樹葉的線要少，不然整片都是黑的；煙很濃的地方不能畫線（混色的時候 alpha 要一直變小）
  assert.ok(INK.leaf[0] > INK.edge[1] * 10);
  assert.match(draw, /blendFuncSeparate\(gl\.ONE, gl\.ONE_MINUS_SRC_ALPHA, gl\.ZERO, gl\.ONE_MINUS_SRC_ALPHA\)/);
});

test('第一人稱：換畫質的時候畫面的點數也跟著換', () => {
  const src = fs.readFileSync(new URL('../demo/fps/main.js', import.meta.url), 'utf8');
  assert.match(src, /view\.setQuality\(quality\);\s*resize\(\);/);
  assert.match(src, /QUALITY\[[^\]]*quality\]\.scale/);
});
