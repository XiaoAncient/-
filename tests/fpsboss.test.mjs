// 第一人稱的殭屍模式第三批：專用武器、誘餌娃娃、所有 Boss、加班回合（彩蛋）
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from '../tools/webdemo.mjs';
import { facesFile } from '../tools/fpsfaces.mjs';
import { createZombies, deathOf, emptyCmd, facingThing, step } from '../demo/fps/fsim.js';
import { headOf } from '../demo/fps/fray.js';
import { BOSSES, DT, OFFICE, SHAPES, WALL_H, ZOMB, ownKeys } from '../demo/fps/fdata.js';
import { animate, drawScav, newAnim } from '../demo/fps/fbody.js';
import { Parts } from '../demo/fps/fmodel.js';
import { buildOutfit, outfitOf } from '../demo/fps/fsoldier.js';
import { bossEvent, bossFx, flameOf, ghostOfBoss, quakeOf } from '../demo/fps/fbossfx.js';
import { officeEvent, officeFx, officeGeo, officeLights, officeThings, pieAt, trainAt } from '../demo/fps/fotfx.js';
import { PIXELS } from '../demo/fps/ffaces.js';
import { hordeSound } from '../demo/fps/fhordesound.js';
import { behind, bossInfo, roundText, zombiePrompt, zombieToast } from '../demo/fps/fzhud.js';
import { packCmd, cleanCmd } from '../demo/fps/fproto.js';
import { giveWeapon, skipToRound, testZombie } from '../src/sim/zombies.js';
import { OT, OT_FACE, OT_STAFF } from '../src/data/overtime.js';
import { ENEMIES } from '../src/data/enemies.js';
import { ITEMS, WEAPONS } from '../src/data/items.js';

const run = (w, sec, cmd) => {
  const out = [];
  for (let i = 0, n = Math.round(sec / DT); i < n; i++) {
    w.player.hp = w.player.maxHp = 1e7;
    const c = emptyCmd();
    c.yaw = w.player.angle;
    cmd?.(c, i);
    step(w, c);
    out.push(...w.out.splice(0));
    w.dirty.length = 0;
  }
  return out;
};
const calm = (seed = 3) => {
  const w = createZombies(seed);
  w.zm.state = 'break';
  w.zm.timer = 1e9;
  return w;
};
// 叫一隻 Boss 出來，等他進場
const boss = (type, seed = 4) => {
  const w = createZombies(seed);
  skipToRound(w, 8);
  while (w.zm.state !== 'active') run(w, 0.5);
  w.zm.bossPending = { type, t: 0.1, tries: 0 };
  const out = run(w, 3);
  return { w, out, e: w.enemies.find((e) => e.type === type && !e.dead) };
};
const overtime = (seed = 5) => {
  const w = createZombies(seed);
  w.zm.otForce = true;
  skipToRound(w, 8);
  return { w, out: run(w, 12) };
};
const view = (w) => {
  const v = { w, time: 1, bits: [], quads: [], stains: [], gore: true, stain: (s) => v.stains.push(s), quad: (...a) => v.quads.push(a) };
  return v;
};
const B = { r: [1, 0, 0], u: [0, 1, 0] };
const finite = (a) => a.every((v) => (Array.isArray(v) ? finite(v) : typeof v !== 'number' || Number.isFinite(v)));

test('殭屍第三批：每一種 Boss 都會出場，有血條、出場的字和聲音；平常和發現你的樣子頭都打得到', () => {
  for (const type of BOSSES.filter((t) => t !== 'stitchling')) {
    const { w, out, e } = boss(type);
    assert.ok(e, type);
    assert.ok(out.some((v) => v.type === 'zboss'), type);
    const bar = bossInfo(w);
    assert.match(bar.name, new RegExp(ENEMIES[type].name));
    assert.ok(bar.f > 0.9 && bar.subs.length === 0 && !bar.left, `${type} ${JSON.stringify(bar)}`);
    const A = newAnim(e);
    let sum = 0;
    let n = 0;
    for (let i = 0; i < 60 * 6; i++) {
      run(w, DT);
      if (e.dead) break;
      animate(A, e, DT, 1);
      const at = drawScav(new Parts(), e, 1, A).head.o;
      assert.ok(finite(at), type);
      assert.ok(at[1] < WALL_H - 0.1, `${type} 的頭穿過天花板：${at[1].toFixed(2)}`);
      if (i < 30 || i % 6) continue;
      const h = headOf(e);
      n++;
      sum += Math.hypot(at[0] - h.x, at[1] - h.z, at[2] - h.y);
    }
    assert.ok(n > 20 && sum / n < 0.24, `${type} 平均差 ${(sum / n).toFixed(3)}`);
  }
});

test('殭屍第三批：Boss 和同事的每一節模型都有東西，數字都正常', () => {
  for (const type of [...BOSSES, ...OFFICE]) {
    assert.ok(SHAPES[type], type);
    for (const dead of [false, true]) {
      const o = buildOutfit(outfitOf({ type, id: 1, dead }));
      for (const k of ['torso', 'head', 'thigh', 'shin', 'upper', 'lower', 'open']) {
        assert.ok(o[k].n > 60, `${type}.${k}`);
        for (let i = 0; i < o[k].n; i++) for (let j = 0; j < 3; j++) assert.ok(Math.abs(o[k].f[i * 8 + j]) < 1.6, `${type}.${k}`);
      }
    }
  }
});

test('殭屍第三批：Boss 的招式：跺地有紅圈和震波、鏡頭會晃，遠的不晃；裂成碎塊；消失的時候看不到也不提示', () => {
  const { w, e } = boss('giant');
  const v = view(w);
  e.slamW = { t: 0.5 };
  bossFx(v, { far: 60, dt: 1 / 60 }, [e.x + 2, 1.6, e.y], B);
  assert.ok(v.quads.length >= 48 && finite(v.quads));
  const hit = { type: 'zslam', x: e.x, y: e.y, r: 3.4, kind: 'giant' };
  assert.ok(bossEvent(v, hit) && v.bits.length > 30 && v.waves.length === 1);
  assert.ok(quakeOf(hit, { x: e.x + 2, y: e.y }) > 0.5 && quakeOf(hit, { x: e.x + 20, y: e.y }) === 0);
  assert.equal(quakeOf({ type: 'shot' }, w.player), 0);

  const s = boss('stitch');
  Object.assign(s.e, { hp: 1 });
  const p = s.w.player;
  Object.assign(s.e, { x: p.x + 2, y: p.y, px: p.x + 2, py: p.y });
  const out = run(s.w, 1.5, (c, i) => {
    c.yaw = Math.atan2(s.e.y - p.y, s.e.x - p.x);
    c.fire = c.firePressed = i % 20 === 5;
  });
  assert.ok(s.e.dead && out.some((q) => q.type === 'zsplit'));
  assert.ok(s.w.enemies.filter((q) => q.type === 'stitchling' && !q.dead).length >= 3);

  const d = boss('warden');
  Object.assign(d.e, { x: d.w.player.x + 2, y: d.w.player.y, zstate: 'in' });
  const back = Math.PI; // 面向另一邊
  for (const q of d.w.enemies) if (q !== d.e) q.dead = true;
  assert.equal(behind(d.w, back, 90).length, 1);
  d.e.vanish = 2;
  assert.equal(behind(d.w, back, 90).length, 0);
  assert.equal(ghostOfBoss(d.e), ZOMB.vanish);
  assert.ok(flameOf({ aflame: true })[2] > 9 && flameOf({ aflame: true, dead: true }) === null);
});

test('殭屍第三批：專用武器都拿得到、打得出去、會換彈；誘餌娃娃按 V 丟，殭屍會跑過去', () => {
  for (const id of Object.keys(WEAPONS).filter((k) => k.startsWith('zw_'))) {
    const w = calm();
    const p = w.player;
    const def = WEAPONS[id];
    giveWeapon(w, p, id);
    p.slot = p.weapons.findIndex((q) => q?.id === id);
    const gun = p.weapons[p.slot];
    assert.ok(gun, id);
    const e = testZombie(w, 'zombie', p.x + 4, p.y);
    Object.assign(e, { zstate: 'in', hp: 1e6, maxHp: 1e6 });
    run(w, 1.2);
    const out = run(w, 3, (c, i) => {
      c.yaw = Math.atan2(e.y - p.y, e.x - p.x);
      c.fire = true;
      c.firePressed = i % 20 === 0;
    });
    assert.ok(out.some((v) => v.type === 'shot' && v.gun === id) || gun.mag < def.mag, id);
    assert.ok(e.hp < 1e6, `${id} 打得到`);
  }
  const w = calm();
  const p = w.player;
  p.inv.push({ ...p.inv[0], id: 'throw_decoy', uid: 9e5, n: 3 });
  const wire = cleanCmd(JSON.parse(JSON.stringify(packCmd({ ...emptyCmd(), throw: 'decoy' }))));
  assert.equal(wire.throw, 'decoy');
  run(w, 1.5, (c, i) => (c.throw = i === 2 ? 'decoy' : null));
  assert.equal(p.inv.find((q) => q.id === 'throw_decoy')?.n, 2);
  assert.match(ownKeys(ITEMS.throw_decoy.desc), /按 V/);
  assert.match(zombieToast({ type: 'zgun', me: true, weapon: 'throw_decoy' }, w)[0], /按 V/);
});

test('加班回合：AI wang 出場、叫同事、出招；血條寫市值和還有幾個沒來，右上角是打卡鐘', () => {
  const { w, out } = overtime();
  assert.ok(w.zm.ot && out.some((v) => v.type === 'zboss'));
  const bar = bossInfo(w);
  assert.match(bar.name, /AI wang.*市值/);
  assert.ok(bar.left < OT_STAFF.length && bar.subs.length >= 1);
  assert.match(roundText(w), /加班　18:\d\d/);
  const more = run(w, 30);
  const cast = more.filter((v) => v.type === 'zotCast');
  assert.ok(cast.length >= 2);
  for (const v of cast) if (v.k !== 'turn') assert.ok(zombieToast(v, w) === null || typeof zombieToast(v, w)[0] === 'string', v.k);
});

test('加班回合：打倒發薪水，撐到 24:00 就下班；兩種都會結束', () => {
  for (const how of ['pay', 'leave']) {
    const { w } = overtime();
    const r = w.zm.round;
    if (how === 'pay') {
      const e = w.enemies.find((q) => q.type === 'aiwang');
      const p = w.player;
      e.hp = 1;
      let out = [];
      for (let k = 0; k < 40 && !w.zm.ot?.end; k++) {
        Object.assign(p, { x: e.x - Math.cos(e.angle) * -1.6, y: e.y + Math.sin(e.angle) * 1.6 });
        if (e.otGuard === false) e.hp = Math.min(e.hp, 1);
        p.weapons[1].mag = 8;
        out = out.concat(run(w, 0.5, (c, i) => {
          c.yaw = Math.atan2(e.y - p.y, e.x - p.x);
          c.pitch = 0;
          c.fire = c.firePressed = i % 15 === 3;
        }));
      }
      assert.ok(out.some((v) => v.type === 'zotCast' && v.k === 'turn'), '先轉正');
      assert.ok(e.dead && out.some((v) => v.type === 'zotEnd' && v.how === 'pay'));
      assert.deepEqual(e.death.gone, [], '同事不會斷手斷腳');
    } else {
      w.zm.ot.t = OT.dur - 0.5;
      assert.ok(run(w, 2).some((v) => v.type === 'zotEnd' && v.how === 'leave'));
    }
    run(w, 3);
    assert.ok(!w.enemies.some((q) => OFFICE.includes(q.type) && !q.dead && !q.despawn), how);
    assert.equal(w.zm.round, r);
  }
});

test('加班回合：招式的位置和原版一樣：大餅落在圈圈中間、高鐵照原版的長度和速度；光和模型都有', () => {
  const w = calm();
  w.zm.ot = { t: 1, phase: 1, marks: [], pies: [{ x: 35, y: 48, t: 9 }], lamp: { x: 36, y: 48, cx: 36, cy: 48, t: 1 }, glare: 0, ff: 0, called: 0, order: [] };
  const pie = { k: 'pie', x: 37, y: 47, x2: 41, y2: 49, r: 1.4, t: 0, dur: 1.1, w: 1.1 };
  const train = { k: 'train', x: 37, y: 30, x2: 37, y2: 66, r: 1, t: 0, dur: 2.2, w: 1.4 };
  w.zm.ot.marks.push(pie, train, { k: 'crash', x: 36, y: 50, x2: 36, y2: 50, r: 1.1, t: 1, dur: 1.3, w: 1.3 }, { k: 'meeting', x: 37, y: 48, x2: 37, y2: 48, r: 5, t: 2, dur: 4.2, w: 1.2 });
  assert.deepEqual([pieAt(pie).x, pieAt(pie).y], [41, 49]);
  const land = pieAt({ ...pie, t: 1.1 });
  assert.ok(land.x === 37 && land.y === 47 && land.z < 0.1);
  assert.equal(trainAt(train), null, '還在預警');
  const T = trainAt({ ...train, t: 1.4 + OT.train.run / 2 });
  assert.ok(Math.abs(T.front - OT.train.len / 2) < 0.01 && Math.abs(T.front - T.back - 7) < 0.01);

  const geo = officeGeo();
  for (const [k, g] of Object.entries(geo)) assert.ok(g.n > 30, k);
  train.t = 1.8;
  const used = new Set();
  officeThings(w, 1, (_x, _y, fn) => {
    const out = new Parts();
    fn(out);
    for (const [name] of out.list) used.add(name.split('.')[1]);
  });
  assert.deepEqual([...used].sort(), Object.keys(geo).sort());
  assert.equal(officeLights(w).length, 2);
  for (const t of [0.5, 1.8]) {
    train.t = t;
    const v = view(w);
    officeFx(v, { far: 60, dt: 1 / 60 }, [33, 1.6, 48], B);
    assert.ok(v.quads.length > 60 && finite(v.quads));
  }
  for (const e of [{ type: 'zotHit', k: 'pie' }, { type: 'zotHit', k: 'crash' }, { type: 'zotHit', k: 'train' }, { type: 'zotCast', k: 'turn' }, { type: 'zotFine' }, { type: 'zotRehire' }]) {
    const v = view(w);
    assert.ok(officeEvent(v, { x: 1, y: 1, ...e }) && v.bits.length > 10 && finite(v.bits.map((b) => [b.x, b.y, b.z])), e.type);
  }
  assert.equal(officeEvent(view(w), { type: 'step' }), false);
});

test('加班回合：朱老師的燈走過去按 F 關掉；每一種事件都有聲音', () => {
  const w = calm();
  const p = w.player;
  const [cx, cy] = [Math.floor(p.x) + 1, Math.floor(p.y)];
  w.zm.ot = { t: 1, phase: 1, marks: [], pies: [], lamp: { x: cx + 0.5, y: cy + 0.5, cx, cy, t: 1 }, glare: 0, ff: 0, called: 0, order: [] };
  p.angle = 0;
  const t = facingThing(w, p);
  assert.equal(t?.kind, 'zlamp');
  assert.match(zombiePrompt(t, w), /F.*關燈/);
  const out = run(w, 0.2, (c, i) => {
    c.yaw = 0;
    c.use = c.useHeld = i === 1;
  });
  assert.equal(w.zm.ot.lamp, null);
  assert.ok(out.some((v) => v.type === 'zotLamp' && !v.on));

  const src = fs.readFileSync(new URL('../src/sim/overtime.js', import.meta.url), 'utf8');
  const own = fs.readFileSync(new URL('../demo/fps/faudio.js', import.meta.url), 'utf8');
  const A = { n: 0, ctx: { currentTime: 0 }, out: () => A.n++, w, kindOf: () => 'ot_zhu', tone: () => A.n++, noise: () => A.n++, beast: () => A.n++, cry: () => A.n++ };
  for (const k of new Set([...src.matchAll(/type: '(zot\w+)'/g)].map((m) => m[1]))) {
    if (k === 'zotCall' || k === 'zotPts') continue; // 有字、有同事自己的聲音
    A.n = 0;
    hordeSound(A, { type: k, k: 'pie', how: 'pay', on: true, x: 1, y: 1, id: w.player.id, me: true });
    assert.ok(A.n > 0 || own.includes(`'${k}'`), k);
  }
});

test('加班回合：同事倒下不斷肢，臉變灰；頭像就是原版那一份', () => {
  const w = calm();
  for (const type of OFFICE) {
    assert.ok(PIXELS[OT_FACE[type]], type);
    const e = { type, id: 5, x: 30, y: 48, yaw: 0, pace: 0, kind: 'npc', beast: true };
    assert.notEqual(outfitOf(e), outfitOf({ ...e, dead: true }), type);
    for (let i = 0; i < 20; i++) assert.deepEqual(deathOf(w, e, { d: { x: 1, y: 0, z: 0 }, gun: 'shotgun_pump', gone: 1, x: 30, y: 48, z: 1 }, i % 2 === 0, i % 3 === 0).gone, []);
  }
  assert.equal(fs.readFileSync(new URL('../demo/fps/ffaces.js', import.meta.url), 'utf8'), facesFile(), '原版的頭像換了：再跑一次 node tools/fpsfaces.mjs');
});

test('殭屍第三批：打包版每一種 Boss、加班回合都跑一遍，不會叫到拿掉的程式', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fpsb-'));
  try {
    await build(dir);
    const [sim, zom] = await Promise.all(['demo/fps/fsim.js', 'src/sim/zombies.js'].map((f) => import(pathToFileURL(path.join(dir, f)))));
    const go = (w, sec) => {
      for (let i = 0; i < sec * 60; i++) {
        w.player.hp = w.player.maxHp = 1e7;
        const c = sim.emptyCmd();
        c.yaw = i / 50;
        c.fire = c.firePressed = i % 20 === 0;
        sim.step(w, c);
        w.out.length = w.dirty.length = 0;
      }
    };
    for (const type of BOSSES.filter((t) => t !== 'stitchling')) {
      const w = sim.createZombies(3);
      zom.skipToRound(w, 8);
      while (w.zm.state !== 'active') go(w, 0.5);
      w.zm.bossPending = { type, t: 0.1, tries: 0 };
      go(w, 14);
      const e = w.enemies.find((q) => q.type === type);
      assert.ok(e, type);
      e.hp = 0.5;
      go(w, 4);
    }
    const w = sim.createZombies(5);
    w.zm.otForce = true;
    zom.skipToRound(w, 8);
    go(w, 45);
    assert.ok(w.zm.ot && w.enemies.some((e) => e.type.startsWith('ot_')));
    w.zm.ot.t = 1e3;
    go(w, 4);
    assert.ok(!w.enemies.some((e) => e.type === 'aiwang' && !e.dead && !e.despawn));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
