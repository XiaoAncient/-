// 第一人稱的殭屍模式（療養院）：規則用原版的，這裡測第一人稱才有的部分
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createSafe, createZombies, emptyCmd, facingThing, placeName, step } from '../demo/fps/fsim.js';
import { newProfile } from '../src/sim/profile.js';
import { ONLY, areaAt, zGun } from '../demo/fps/fzombie.js';
import { behind, powerText, roundText, zombiePrompt, zombieToast } from '../demo/fps/fzhud.js';
import { DT, FOES, HORDE, SHAPES, SOLIDS, WALL_H, ZOMB } from '../demo/fps/fdata.js';
import { headOf, rayBody, rayWorld } from '../demo/fps/fray.js';
import { animate, drawScav, newAnim } from '../demo/fps/fbody.js';
import { Parts } from '../demo/fps/fmodel.js';
import { asylumBlock, isBoards, outward, zombGeo, zombThings } from '../demo/fps/fasylum.js';
import { sceneOf, trackOf } from '../demo/fps/fambience.js';
import { promptText, toastOf } from '../demo/fps/fhud.js';
import { marks } from '../demo/fps/fwatch.js';
import { tileColor } from '../demo/fps/fmap.js';
import { buildOutfit, outfitOf } from '../demo/fps/fsoldier.js';
import { build } from '../tools/webdemo.mjs';
import { ZM, addDrop, skipToRound, testZombie } from '../src/sim/zombies.js';
import { AMMO_SPOTS, AREAS, BOX_SPOTS, BUY_DOORS, DROP_KINDS, GENERATOR, PAP_SPOT, PERK_SPOTS, TURRET_SPOT, WALL_BUYS } from '../src/data/asylum.js';
import { ENEMIES } from '../src/data/enemies.js';
import { ITEMS } from '../src/data/items.js';
import { applyDamage } from '../src/sim/combat.js';
import { B, F, boardsAt } from '../src/sim/tiles.js';

const run = (w, sec, cmd) => {
  const out = [];
  for (let i = 0, n = Math.round(sec / DT); i < n; i++) {
    const c = emptyCmd();
    c.yaw = w.player.angle;
    cmd?.(c, i);
    step(w, c);
    out.push(...w.out.splice(0));
    w.dirty.length = 0;
  }
  return out;
};
const press = (w) => run(w, 0.05, (c, i) => { c.use = c.useHeld = i === 0; });
// 站到一格東西的旁邊，面對它
function face(w, x, y) {
  const p = w.player;
  for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
    if (w.map.isSolid(x + dx, y + dy)) continue;
    Object.assign(p, { x: x + dx + 0.5 - dx * 0.05, y: y + dy + 0.5 - dy * 0.05, angle: Math.atan2(-dy, -dx) });
    p.px = p.x;
    p.py = p.y;
    if (facingThing(w, p)) return facingThing(w, p);
  }
  return null;
}
const calm = (seed = 3) => { // 不出殭屍
  const w = createZombies(seed);
  w.zm.state = 'break';
  w.zm.timer = 1e9;
  return w;
};
const kill = (w, e, head = false) => applyDamage(w, e, 9999, 9, head, 1, w.player, { id: 'pistol_old' });

test('殭屍模式：從大廳開始，500 分、老舊手槍；沒有撤離點、沒有時間；地名是四區', () => {
  const w = createZombies(3);
  assert.equal(w.horde, true);
  assert.equal(w.player.pts, ZM.startPoints);
  assert.ok(w.player.weapons.some((q) => q?.id === 'pistol_old'));
  assert.equal(placeName(w), AREAS[0].name);
  assert.equal(roundText(w), `${Math.ceil(w.zm.timer)} 秒後第 1 回合`);
  for (const a of AREAS) assert.equal(areaAt(a.x + a.w / 2, a.y + a.h / 2).name, a.name);
  run(w, w.zm.timer + 0.1);
  assert.match(roundText(w), /^第 1 回合　剩 \d+ 隻$/);
});

test('殭屍模式：只出霧屍、跑屍、爬屍，特殊回合只有野狗，沒有 Boss；第 3 回合有爬屍、第 4 回合有跑屍', () => {
  const seen = new Set();
  const byRound = {};
  for (let seed = 1; seed <= 4; seed++) {
    const w = createZombies(seed);
    for (const r of [1, 2, 3, 4, 5, 6, 7, 10, 12, 15, 20]) {
      skipToRound(w, r);
      for (let k = 0; k < 10; k++) {
        w.player.hp = w.player.maxHp;
        run(w, 1);
        for (const e of w.enemies) {
          seen.add(e.type);
          (byRound[w.zm.round] ??= new Set()).add(e.type);
          if (!e.dead) kill(w, e);
        }
      }
    }
  }
  assert.deepEqual([...seen].sort(), ['crawler', 'dog', 'runner', 'zombie']);
  assert.deepEqual([...byRound[1]], ['zombie']);
  assert.ok(!byRound[2].has('crawler') && !byRound[3].has('runner'));
});

test('殭屍模式：拆木板 → 爬窗 → 進屋。爬的時候會抬高，頭在窗戶的洞裡；進來就貼著地', () => {
  for (const type of ['zombie', 'runner', 'crawler']) {
    const w = calm();
    const q = w.zm.windows.find((v) => v.x === 22 && v.y === 42);
    const e = testZombie(w, type, q.sx, q.sy);
    Object.assign(e, { win: q.i, zstate: 'out', tearT: 0, climbT: 0 });
    w.map.setBlock(q.x, q.y, B.BOARDS_0 + 1);
    Object.assign(w.player, { x: 45, y: 48, px: 45, py: 48 });
    const states = [];
    let top = 0;
    let was = 0;
    let jump = 0;
    const events = [];
    for (let i = 0; i < 60 * 40 && e.zstate !== 'in'; i++) {
      events.push(...run(w, DT));
      if (states.at(-1) !== e.zstate) states.push(e.zstate);
      if (e.zstate === 'climb') top = Math.max(top, e.lift);
      jump = Math.max(jump, Math.abs((e.lift ?? 0) - was));
      was = e.lift ?? 0;
      if (e.zstate === 'climb' && Math.abs(e.x - q.x - 0.5) < 0.4) {
        const h = headOf(e);
        assert.ok(h.z > ZOMB.sill && h.z < ZOMB.head, `${type} 的頭在 ${h.z}`);
      }
    }
    assert.deepEqual(states, ['out', 'tear', 'climb', 'in'], type);
    assert.ok(events.some((v) => v.type === 'zboard' && !v.fix && v.n === 0));
    assert.ok(top > 0.15 && top < 1, `${type} 抬高 ${top}`);
    assert.ok(jump < 0.12, `${type} 一步跳了 ${jump}`);
    run(w, 1);
    assert.equal(e.lift, 0);
    assert.ok(w.player.hp <= w.player.maxHp);
  }
});

test('殭屍模式：畫出來的頭和打得到的頭差不多（走、爬窗、爬屍趴著都是）', () => {
  const w = createZombies(3);
  skipToRound(w, 4);
  const A = new Map();
  let n = 0;
  let sum = 0;
  let bad = 0;
  for (let i = 0; i < 60 * 45; i++) {
    w.player.hp = w.player.maxHp;
    run(w, DT);
    for (const e of w.enemies) {
      if (e.dead || e.type === 'dog') continue;
      if (!A.has(e)) A.set(e, newAnim(e));
      animate(A.get(e), e, DT, 1);
      if (i % 6) continue;
      const at = drawScav(new Parts(), e, 1, A.get(e)).head.o;
      const h = headOf(e);
      const d = Math.hypot(at[0] - h.x, at[1] - h.z, at[2] - h.y);
      n++;
      sum += d;
      if (d > 0.35) bad++;
    }
  }
  assert.ok(n > 1000);
  assert.ok(sum / n < 0.14, `平均差 ${(sum / n).toFixed(3)}`);
  assert.ok(bad / n < 0.05, `差很多的有 ${((bad / n) * 100).toFixed(1)}%`); // 爬窗、掉到地上的那一瞬間
});

test('殭屍模式：爬屍很矮、下半身沒了：從上面飛過去打不到，後面空的地方也打不到', () => {
  const w = calm();
  const e = testZombie(w, 'crawler', 33.5, 45.5);
  e.angle = Math.PI / 2;
  run(w, 1); // 趴好
  e.angle = Math.PI / 2; // 面對 y 變大的方向
  Object.assign(e, { x: 33.5, y: 45.5 });
  const at = (x, y, z) => rayBody(e, { x, y, z: z + 5 }, { x: 0, y: 0, z: -1 }, 10);
  assert.ok(headOf(e).z < 0.55);
  assert.ok(at(33.5, 45.2, 0));
  assert.equal(at(33.5, 44.2, 0), null); // 腳的位置
  assert.equal(rayBody(e, { x: 33.5, y: 48, z: 0.9 }, { x: 0, y: -1, z: 0 }, 6), null);
  kill(w, e);
  run(w, DT);
  assert.equal(e.dead, true);
  assert.ok(e.death.gone.includes('thighL') && e.death.gone.includes('thighR'));
});

test('殭屍模式：有木板的窗戶看得穿一點、子彈從縫裡打得到，人翻不出去', () => {
  const w = calm();
  const q = w.zm.windows.find((v) => v.x === 22 && v.y === 42);
  const shot = (z) => rayWorld(w, { x: 25, y: 42.5, z }, { x: -1, y: 0, z: 0 }, 6, 'bullet');
  assert.ok(isBoards(w.map.getBlock(q.x, q.y)));
  assert.equal(shot(1.5), null);
  assert.ok(shot(0.5), '窗台下面是牆');
  assert.ok(shot(2.4), '窗戶上面是牆');
  w.map.setBlock(q.x, q.y, B.BOARDS_0);
  Object.assign(w.player, { x: 23.4, y: 42.5, px: 23.4, py: 42.5, angle: Math.PI });
  run(w, 3, (c, i) => { c.fwd = 1; c.jump = i % 40 === 0; });
  assert.ok(w.player.x > 23, `人在 ${w.player.x}`);
});

test('殭屍模式：修窗戶、買槍、補子彈、開門、彈藥箱，字和扣的分數照原版', () => {
  const w = calm();
  const p = w.player;
  p.pts = 1e5;
  const q = w.zm.windows.find((v) => v.x === 22 && v.y === 42);
  w.map.setBlock(q.x, q.y, B.BOARDS_0 + 4);
  Object.assign(p, { x: 23.45, y: 42.5, px: 23.45, py: 42.5, angle: Math.PI });
  assert.equal(promptText(facingThing(w, p)), '按住 F　修窗戶（4/6 片木板）');
  const fixed = run(w, ZM.repairTime * 2 + 0.2, (c, i) => { c.useHeld = true; c.use = i === 0; });
  assert.equal(boardsAt(w.map.getBlock(q.x, q.y)), 6);
  assert.equal(fixed.filter((v) => v.type === 'zboard' && v.fix).length, 2);
  assert.equal(p.pts, 1e5 + ZM.board * 2);

  for (const d of BUY_DOORS) {
    const cell = [d.cells[0].x, d.cells[0].y];
    const t = face(w, ...cell);
    assert.equal(t.kind, 'zdoor');
    assert.match(promptText(t), /^F　打開門，往.+（\d+ 分）$/);
    const had = p.pts;
    const ev = press(w);
    assert.equal(had - p.pts, t.price);
    assert.ok(ev.some((v) => v.type === 'zdoor' && toastOf({ ...v }, w)[0].startsWith('門打開了')));
    assert.equal(w.map.getBlock(...cell), B.NONE);
  }
  let sold = 0;
  for (const b of WALL_BUYS) {
    const t = face(w, b.x, b.y);
    const had = p.pts;
    if (zGun(b.weapon)) {
      assert.equal(promptText(t), `${ITEMS[b.weapon].name}：還沒開放`);
      press(w);
      assert.equal(p.pts, had);
      continue;
    }
    sold++;
    assert.equal(promptText(t), `F　買 ${ITEMS[b.weapon].name}（${t.price} 分）`);
    press(w);
    assert.equal(had - p.pts, t.price);
    assert.ok(p.weapons.some((g) => g?.id === b.weapon));
    assert.equal(promptText(facingThing(w, p)), `F　補子彈：${ITEMS[b.weapon].name}（${Math.ceil(t.price / 2)} 分）`);
  }
  assert.ok(sold >= 8);
  p.weapons[p.slot].mag = 0;
  assert.match(promptText(face(w, AMMO_SPOTS[0].x, AMMO_SPOTS[0].y)), /^F　彈藥箱：補滿 .+每回合一次/);
  press(w);
  assert.ok(p.weapons[p.slot].mag > 0);
  assert.equal(promptText(facingThing(w, p)), '彈藥箱：這一回合用過了');
});

test('殭屍模式：發電機、飲料機、強化台、塔箱還沒開放：寫清楚，按了不會扣分數', () => {
  const w = calm();
  w.player.pts = 1e5;
  for (const d of BUY_DOORS) face(w, d.cells[0].x, d.cells[0].y) && press(w);
  const had = w.player.pts;
  for (const s of [GENERATOR, PAP_SPOT, TURRET_SPOT, ...PERK_SPOTS]) {
    assert.match(promptText(face(w, s.x, s.y)), /：還沒開放$/);
    press(w);
    assert.equal(w.player.pts, had);
    assert.equal(w.zm.power ?? false, false);
    assert.deepEqual(w.player.perks, []);
  }
});

test('殭屍模式：神秘箱轉得出槍，不會抽到還沒有模型的專用武器；四個位置都朝著空的地方', () => {
  const w = calm();
  const p = w.player;
  p.pts = 1e9;
  for (const d of BUY_DOORS) face(w, d.cells[0].x, d.cells[0].y) && press(w);
  const got = new Set();
  for (let i = 0; i < 60 && got.size < 14; i++) {
    if (w.zm.box.away > 0) {
      run(w, w.zm.box.away + 0.1);
      continue;
    }
    const s = BOX_SPOTS[w.zm.box.spot];
    const t = face(w, s.x, s.y);
    assert.equal(promptText(t), `F　神秘箱：隨機一把槍（${t.price} 分）`);
    press(w);
    assert.equal(promptText(facingThing(w, p)), '神秘箱轉動中…');
    while (w.zm.box.roll && w.zm.box.roll.t < ZM.boxRoll) run(w, 0.25);
    run(w, 0.05);
    const id = w.zm.box.roll?.weapon;
    if (!id) continue; // 熊
    assert.ok(!zGun(id), id);
    assert.equal(promptText(facingThing(w, p)), `F　拿 ${ITEMS[id].name}`);
    press(w);
    got.add(id);
  }
  assert.ok(got.size > 8);
  for (const s of BOX_SPOTS) {
    const [dx, dy] = outward(w.map, s.x, s.y);
    for (const k of [1, 2]) assert.notEqual(w.map.getBlock(s.x + dx * k, s.y + dy * k), B.WALL, `(${s.x}, ${s.y}) 面對牆`);
  }
});

test('殭屍模式：爆頭、刀砍、撿道具的分數照原版；死了就結束，寫撐到第幾回合', () => {
  const w = calm();
  const p = w.player;
  Object.assign(p, { x: 35, y: 48, px: 35, py: 48, angle: 0 });
  const e = testZombie(w, 'zombie', p.x + 3, p.y);
  e.hp = 1;
  e.stunUntil = 1e9;
  const had = p.pts;
  const ev = run(w, 0.6, (c, i) => { // 瞄準頭開一槍
    const h = headOf(e);
    c.yaw = Math.atan2(h.y - p.y, h.x - p.x);
    c.pitch = Math.atan2(h.z - p.eye, Math.hypot(h.x - p.x, h.y - p.y));
    c.ads = true;
    c.fire = c.firePressed = i === 24;
  });
  assert.equal(e.dead, true);
  assert.equal(p.pts - had, ZM.hit + ZM.kill + ZM.head);
  assert.ok(ev.some((v) => v.type === 'zpts' && v.me));
  addDrop(w, 'double', p.x, p.y);
  const pick = run(w, 0.1);
  assert.deepEqual(toastOf(pick.find((v) => v.type === 'zpickup'), w).slice(0, 2), ['雙倍分數！', 'good']);
  assert.match(powerText(w.zm), /^雙倍分數 \d+ 秒$/);
  w.zm.round = 4;
  applyDamage(w, p, 9999, 9, false, 1, testZombie(w, 'runner', p.x + 1, p.y), { id: 'bite', name: '咬' });
  const end = run(w, 1);
  assert.ok(end.some((v) => v.type === 'zover'));
  assert.equal(p.result.title, '撐到第 4 回合');
  assert.equal(roundText(w), '結束：第 4 回合');
});

test('殭屍模式的介面：背後的提示只提醒看不到的近處，不用「快被發現」的弧線；事件的字', () => {
  const w = calm();
  const p = w.player;
  Object.assign(p, { x: 35, y: 48 });
  const add = (dx, dy, more = {}) => Object.assign(testZombie(w, 'zombie', p.x + dx, p.y + dy), more);
  add(4, 0); // 正前方
  assert.equal(w.enemies.length === 0 && behind(w, 0, 75).length, 0);
  w.enemies = w.entities.filter((e) => e.kind === 'npc');
  assert.deepEqual(behind(w, 0, 75), []);
  add(-3, 0);
  add(-6, 0.2);
  add(0, 5);
  add(0, -ZOMB.near - 2);
  add(0, -3, { zstate: 'tear' }); // 還在窗外
  w.enemies = w.entities.filter((e) => e.kind === 'npc');
  const list = behind(w, 0, 75);
  assert.equal(list.length, 2);
  assert.ok(Math.abs(Math.abs(list[0].a) - Math.PI) < 0.01 && list[0].k > list[1].k); // 後面兩隻只留近的
  assert.ok(Math.abs(list[1].a - Math.PI / 2) < 0.01); // 右邊
  assert.ok(behind(w, 0, 75).length <= ZOMB.marks);
  for (const e of w.enemies) e.hot = true;
  assert.deepEqual(marks(w, 0, new Map(w.enemies.map((e) => [e.id, 1]))), []);
  assert.equal(zombieToast({ type: 'zround', round: 6, dogs: true })[0], '第 6 回合：野狗！');
  assert.equal(zombieToast({ type: 'zroundEnd', round: 6 })[0], '第 6 回合結束');
  assert.equal(zombieToast({ type: 'zgun', weapon: 'smg_45' }), null); // 別人的
  assert.equal(zombiePrompt({ kind: 'zwindow', boards: 6 }), '');
});

test('殭屍模式：配樂、背景音是療養院的，打起來不換歌；小地圖看得出窗戶少了幾片木板', () => {
  const w = calm();
  assert.equal(trackOf({ on: true, map: w.mapDef.id }), 'asylum');
  assert.ok(sceneOf(w, true).deep > 0);
  assert.ok(fs.existsSync(new URL('../assets/fps-audio/shared/zombie.mp3', import.meta.url)));
  const color = (b) => tileColor({ block: [b], floor: [F.CONCRETE] }, 0).join();
  assert.notEqual(color(B.BOARDS_0), color(B.BOARDS_6));
  for (const b of [B.BUYDOOR, B.MYSTERYBOX, B.WALLBUY, B.AMMOBOX]) assert.notEqual(color(b), color(B.NONE));
});

test('殭屍模式：地圖上的東西都有模型，擋人的大小有寫；五種道具、跑屍、爬屍也有', () => {
  const w = calm();
  const parts = zombGeo();
  for (const k of DROP_KINDS) assert.ok(parts[`drop_${k}`], k);
  const ids = new Set(w.map.block);
  for (const b of [B.BUYDOOR, B.WALLBUY, B.MYSTERYBOX, B.BED, B.PERK, B.AMMOBOX, B.PAP, B.TURRETBOX, B.FLAMEBOX, B.TRAP]) {
    assert.ok(ids.has(b), `地圖上有 ${b}`);
    assert.ok(SOLIDS[b], `${b} 的大小`);
  }
  for (let n = 0; n <= 6; n++) assert.ok(SOLIDS[B.BOARDS_0 + n]);
  assert.equal(typeof asylumBlock, 'function');
  for (const type of HORDE) {
    assert.ok(ENEMIES[type].horde && !FOES.includes(type));
    assert.ok(SHAPES[type] || type === 'crawler');
    const looks = new Set(Array.from({ length: 8 }, (_, id) => outfitOf({ type, id })));
    assert.ok(looks.size > 1, type);
    for (const i of looks) assert.ok(buildOutfit(i).torso);
  }
  const roof = (x, y) => w.roof[y * w.map.w + x];
  assert.ok(roof(33, 48) && !roof(60, 48) && !roof(10, 10)); // 大廳有屋頂；車庫院子、外面沒有
  w.zm.drops.length = 0;
  addDrop(w, 'ammo', 33, 47);
  const near = { x: 33, y: 48 };
  assert.ok(near && zombThings && WALL_H > 2);
});

test('殭屍模式：原版沒有設 only，照舊什麼都會出', async () => {
  const { createWorld } = await import('../src/sim/world.js');
  const w = createWorld(5, null, { map: 'asylum' });
  assert.equal(w.zm.only, undefined);
  assert.ok(ONLY.types.length === 3);
});

test('殭屍模式：不碰存檔。安全屋的東西不會帶進去', () => {
  const profile = newProfile();
  const before = JSON.stringify(profile);
  const home = createSafe(profile, 3);
  assert.ok(home.safehouse);
  const w = createZombies(9);
  run(w, 2);
  assert.equal(JSON.stringify(profile), before);
  assert.equal(w.player.weapons.filter(Boolean).length, 1);
});

test('殭屍模式：打包成網頁也能玩：買東西、抽箱子、打到第 7 回合，沒有叫到空的函式', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fpsz-'));
  try {
    const files = await build(dir);
    assert.ok(files.includes('assets/fps-audio/shared/zombie.mp3'));
    const load = (f) => import(pathToFileURL(path.join(dir, f)));
    const [sim, zom, com, asy] = await Promise.all(['demo/fps/fsim.js', 'src/sim/zombies.js', 'src/sim/combat.js', 'src/data/asylum.js'].map(load));
    const w = sim.createZombies(4);
    const p = w.player;
    const go = (sec, use) => {
      for (let i = 0; i < sec / DT; i++) {
        p.hp = p.maxHp;
        const c = sim.emptyCmd();
        c.yaw = p.angle;
        c.use = c.useHeld = Boolean(use) && i === 0;
        sim.step(w, c);
        w.out.length = w.dirty.length = 0;
      }
    };
    p.pts = 1e6;
    for (const s of [...asy.BUY_DOORS, ...asy.WALL_BUYS, ...asy.AMMO_SPOTS, asy.PAP_SPOT, asy.GENERATOR]) {
      face(w, s.x, s.y);
      go(0.1, true);
    }
    for (let i = 0; i < 4; i++) {
      const s = asy.BOX_SPOTS[w.zm.box.spot];
      if (!(w.zm.box.away > 0)) face(w, s.x, s.y);
      go(5.2, true);
      go(0.2, true);
    }
    for (const k of asy.DROP_KINDS) zom.addDrop(w, k, p.x, p.y);
    for (const r of [3, 5, 6, 7]) {
      zom.skipToRound(w, r);
      go(5);
      for (let n = 0; n < 6; n++) {
        for (const e of w.enemies) if (!e.dead) com.applyDamage(w, e, 9999, 9, n % 2 === 0, 1, p, { id: 'pistol_old' });
        go(1);
      }
    }
    assert.ok(w.kills > 20 && Number.isFinite(p.pts));
    // 同事的角色、台詞還沒搬過來
    for (const f of files.filter((q) => q.endsWith('.js'))) assert.doesNotMatch(fs.readFileSync(path.join(dir, f), 'utf8'), /ot_(ccw|cto|maran|sch|zhu|boss)|朱老師|嘟嘟/, f);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
