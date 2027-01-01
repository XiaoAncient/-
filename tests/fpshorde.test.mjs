// 第一人稱的殭屍模式第二批：特殊殭屍的攻擊、特殊回合、發電機、飲料、強化台、陷阱、機槍塔、火焰塔
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from '../tools/webdemo.mjs';
import { createZombies, emptyCmd, facingThing, lampOf, step } from '../demo/fps/fsim.js';
import { DT, TOWER, ZOMB } from '../demo/fps/fdata.js';
import { chainOf, ghostOfShade, hordeLights, spitAt, thingsOf, towerGeo, trapLamp, weather } from '../demo/fps/fhordefx.js';
import { hordeSound } from '../demo/fps/fhordesound.js';
import { behind, powerText, roundText, stuckText } from '../demo/fps/fzhud.js';
import { promptText, toastOf } from '../demo/fps/fhud.js';
import { Parts } from '../demo/fps/fmodel.js';
import { Fallen } from '../demo/fps/fdown.js';
import { outward } from '../demo/fps/fasylum.js';
import { cleanCmd, packCmd } from '../demo/fps/fproto.js';
import { TURRET, skipToRound, testZombie } from '../src/sim/zombies.js';
import { BUY_DOORS, FLAME_SPOT, GENERATOR, PAP_SPOT, PERKS, PERK_SPOTS, TRAPS, TRAP, TURRET_SPOT, trapZone } from '../src/data/asylum.js';
import { SPECIALS } from '../src/data/specials.js';
import { ENEMIES } from '../src/data/enemies.js';
import { AMMO, WEAPONS } from '../src/data/items.js';
import { applyDamage } from '../src/sim/combat.js';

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
const calm = (seed = 3) => {
  const w = createZombies(seed);
  w.zm.state = 'break';
  w.zm.timer = 1e9;
  return w;
};
const press = (w) => run(w, 0.05, (c, i) => { c.use = c.useHeld = i === 0; });
const put = (w, x, y, angle = 0) => Object.assign(w.player, { x, y, px: x, py: y, angle });
function face(w, x, y) {
  for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
    if (w.map.isSolid(x + dx, y + dy)) continue;
    put(w, x + dx + 0.5 - dx * 0.05, y + dy + 0.5 - dy * 0.05, Math.atan2(-dy, -dx));
    if (facingThing(w, w.player)) return facingThing(w, w.player);
  }
  return null;
}
const foe = (w, type, x, y, o = {}) => Object.assign(testZombie(w, type, x, y), { x, y, px: x, py: y, zstate: 'in', hp: 1e6, maxHp: 1e6 }, o);
const god = (w) => () => (w.player.hp = w.player.maxHp);
const openAll = (w) => {
  w.player.pts = 1e6;
  for (const d of BUY_DOORS) if (face(w, d.cells[0].x, d.cells[0].y)) press(w);
};

test('殭屍第二批：每一種特殊回合都會出，右上角和大字寫清楚是什麼、怎麼辦', () => {
  const seen = new Map();
  for (const k of Object.keys(SPECIALS)) {
    const w = createZombies(4);
    w.zm.power = true;
    w.zm.spForce = k;
    skipToRound(w, 12);
    w.player.hp = w.player.maxHp = 1e9;
    const e = run(w, 0.1).find((q) => q.type === 'zround');
    assert.equal(w.zm.sp, k);
    seen.set(k, [toastOf(e, w)[0], roundText(w)]);
    run(w, 6, god(w));
    assert.ok(w.enemies.length, k);
    if (k === 'blackout') assert.ok(w.zm.dark > 0 && !w.zm.power);
  }
  const kinds = Object.keys(SPECIALS);
  for (const k of kinds) {
    assert.ok(seen.has(k), k);
    const [big, small] = seen.get(k);
    assert.ok(big.includes(SPECIALS[k].name) && big.includes('\n') && !big.includes('按 E'), big);
    assert.match(small, k === 'horde' ? /屍潮　撐過 \d+ 秒/ : new RegExp(`：${SPECIALS[k].name.replace('回合', '')}　剩 \\d+ 隻`));
  }
});

test('殭屍第二批：吐酸屍吐出來的飛過去、落地變一灘；高度從嘴巴到地上', () => {
  const w = calm();
  put(w, 30, 48);
  const e = foe(w, 'spitter', 36, 48);
  const heal = god(w);
  let spit = null;
  const out = run(w, 6, () => {
    heal();
    if (w.zm.spits[0]) spit ??= { ...w.zm.spits[0] };
  });
  assert.ok(out.some((q) => q.type === 'zspit' && q.id === e.id) && out.some((q) => q.type === 'zacid'));
  assert.ok(spit);
  const a = spitAt({ ...spit, t: 0 });
  const b = spitAt({ ...spit, t: spit.dur });
  assert.ok(Math.abs(a.x - spit.sx) < 1e-6 && a.z > 1.2 && Math.abs(b.x - spit.tx) < 1e-6 && b.z < 0.1);
  assert.ok(spitAt({ ...spit, t: spit.dur / 2 }).z > 0.9);
});

test('殭屍第二批：勾人屍先舉手、鉤子飛過來、把人拉過去；鐵鍊從手接到人身上，寫出來怎麼掙脫', () => {
  const w = calm();
  put(w, 30, 48);
  const e = foe(w, 'snagger', 37, 48);
  const heal = god(w);
  const seen = new Set();
  let words = '';
  const near = { min: 99 };
  for (let i = 0; i < 60 * 8; i++) {
    run(w, DT);
    heal();
    if (e.hook) seen.add(e.hook.phase);
    const c = chainOf(w, e, null, [w.player.x, 1.6, w.player.y]);
    if (e.hook?.phase === 'windup') assert.equal(c, null);
    if (e.hook?.phase === 'pull') {
      words = stuckText(w.player);
      near.min = Math.min(near.min, Math.hypot(c.b[0] - w.player.x, c.b[2] - w.player.y));
      const parts = thingsOf(w, 1, () => true, Parts, () => 1, [], [0, 1.6, 0]).flatMap((q) => q.list.map((v) => v[0]));
      assert.ok(parts.includes('tower.chain') && parts.includes('tower.hook'));
    }
  }
  assert.deepEqual([...seen], ['windup', 'fly', 'pull']);
  assert.match(words, /勾人屍/);
  assert.ok(near.min < 0.3);
});

test('殭屍第二批：跳屍會撲、尖叫者會叫、爆屍死掉會爆，動作都有', () => {
  const acts = (type, d, sec = 15) => {
    const w = calm();
    put(w, 30, 48);
    const e = foe(w, type, 30 + d, 48);
    const heal = god(w);
    const got = new Set();
    const out = [];
    for (let i = 0; i < sec / DT; i++) {
      out.push(...run(w, DT));
      heal();
      if (e.act) got.add(e.act[0]);
    }
    return { got: [...got], out };
  };
  const leap = acts('jumper', 5);
  assert.ok(leap.out.some((q) => q.type === 'zleap') && leap.got.length >= 2, leap.got.join());
  const scream = acts('screamer', 8, 16);
  assert.ok(scream.out.some((q) => q.type === 'zscream') && scream.got.length, scream.got.join());
  const w = calm();
  put(w, 30, 48);
  const z = foe(w, 'bloater', 34, 48, { hp: 1, frozen: true });
  const out = run(w, 2, (c, i) => Object.assign(c, { aiming: true, fire: i === 40, firePressed: i === 40, pitch: -0.06 }));
  assert.ok(out.some((q) => q.type === 'explode') && z.exploded);
});

test('殭屍第二批：隱形屍遠看不到、靠近看得到一點；背後的提示也是靠很近才有', () => {
  const e = { cloaked: true };
  assert.ok(ghostOfShade(e, 20) < 0.15 && ghostOfShade(e, 1) > 0.3 && ghostOfShade(e, 1) < 0.6);
  assert.equal(ghostOfShade({ cloaked: false }, 20), 1);
  assert.equal(ghostOfShade({ cloaked: true, dead: true }, 20), 1);
  const w = calm();
  put(w, 30, 48, 0);
  const z = foe(w, 'shade', 25, 48, { cloaked: true });
  w.enemies = [z];
  assert.equal(behind(w, 0, 75).length, 0);
  z.x = 28.5;
  assert.equal(behind(w, 0, 75).length, 1);
  Object.assign(z, { x: 25, cloaked: false });
  assert.equal(behind(w, 0, 75).length, 1);
});

test('殭屍第二批：濃霧、停電看得比較近（照原版的比例），回合過了就恢復', () => {
  const w = calm();
  const far = lampOf(w.player, w).range;
  assert.deepEqual(weather(w, far), { mist: [0, 0, 0, 0], gloom: 0 });
  Object.assign(w.zm, { state: 'active', sp: 'fog' });
  assert.ok(Math.abs(lampOf(w.player, w).range - far * SPECIALS.fog.view) < 1e-9);
  assert.ok(weather(w, far).mist[3] > 0);
  Object.assign(w.zm, { sp: '', dark: 2 });
  assert.ok(Math.abs(lampOf(w.player, w).range - far * SPECIALS.blackout.view) < 1e-9);
  assert.equal(weather(w, far).gloom, 1 - ZOMB.gloom);
  assert.match(powerText(w.zm), /停電：還要撐 2 回合/);
});

test('殭屍第二批：發電機 → 飲料 → 強化台，每一步的字、分數、效果', () => {
  const w = calm();
  const p = w.player;
  openAll(w);
  assert.match(promptText(face(w, PERK_SPOTS[0].x, PERK_SPOTS[0].y), w), /沒有電（先去停屍間開發電機）/);
  assert.match(promptText(face(w, PAP_SPOT.x, PAP_SPOT.y), w), /強化台：沒有電/);
  assert.match(promptText(face(w, GENERATOR.x, GENERATOR.y), w), /^F　開啟發電機/);
  assert.ok(press(w).some((e) => e.type === 'zpower' && /發電機開了/.test(toastOf(e, w)[0])));
  assert.equal(w.zm.power, true);
  for (const s of PERK_SPOTS.slice(0, 3)) {
    const t = face(w, s.x, s.y);
    const had = p.pts;
    assert.equal(promptText(t, w), `F　喝${PERKS[s.perk].name}（${t.price} 分）：${PERKS[s.perk].desc}`);
    assert.ok(press(w).some((e) => e.type === 'zperk' && toastOf({ ...e, me: true }, w)[0].includes(PERKS[s.perk].name)));
    assert.equal(p.pts, had - t.price);
    assert.ok(p.perks.includes(s.perk));
    assert.match(promptText(face(w, s.x, s.y), w), /^已經喝過/);
  }
  for (const lv of [1, 2]) {
    const t = face(w, PAP_SPOT.x, PAP_SPOT.y);
    assert.match(promptText(t, w), lv === 1 ? /^F　強化 .+分）：/ : /^F　再強化一次 /);
    const e = press(w).find((q) => q.type === 'zpap');
    assert.match(toastOf({ ...e, me: true }, w)[0], lv === 1 ? /（強化）好了/ : /（強化 II）好了/);
    assert.equal(p.weapons[p.slot].pap, lv);
    run(w, 3);
  }
  assert.match(promptText(face(w, PAP_SPOT.x, PAP_SPOT.y), w), /最高/);
});

test('殭屍第二批：陷阱開了會電死走過去的，燈的顏色跟著變，亮光算進場景', () => {
  const w = calm();
  openAll(w);
  assert.equal(trapLamp(w.zm, 0), 'off');
  w.zm.power = true;
  TRAPS.forEach((d, i) => {
    assert.equal(trapLamp(w.zm, i), 'ok');
    assert.match(promptText(face(w, d.x, d.y), w), d.kind === 'fire' ? /^F　開火牆/ : /^F　開電網/);
    const e = press(w).find((q) => q.type === 'ztrap');
    assert.ok(e?.on && toastOf(e, w)[0].includes(`${TRAP.dur} 秒`));
    assert.equal(trapLamp(w.zm, i), 'on');
  });
  const z = trapZone(TRAPS[0]);
  const e = foe(w, 'zombie', (z.x0 + z.x1 + 1) / 2, (z.y0 + z.y1 + 1) / 2, { hp: 1000, maxHp: 1000, frozen: true });
  put(w, 30, 48);
  assert.ok(hordeLights(w, [30, 1.6, 48], 0).length > 0);
  run(w, 1, god(w));
  assert.ok(e.hp < 1000 || e.dead);
  run(w, TRAP.dur, god(w));
  assert.equal(trapLamp(w.zm, 0), 'cool');
});

test('殭屍第二批：機槍塔從塔上開槍、打得到殭屍、不會打到自己；B 放下和收回', () => {
  const w = calm();
  const p = w.player;
  p.pts = 1e6;
  assert.match(promptText(face(w, TURRET_SPOT.x, TURRET_SPOT.y) ?? { kind: 'zturret', tkind: 'mg', price: 3000 }, w), /^F　買機槍塔（3000 分）/);
  p.zturret = 1;
  put(w, 30, 48, 0);
  const got = run(w, 0.1, (c, i) => (c.place = i === 0));
  assert.ok(got.some((e) => e.type === 'zturret') && w.zm.turrets.length === 1 && !p.zturret);
  const k = w.zm.turrets[0];
  put(w, k.x + 2.5, k.y, Math.PI); // 站在塔和殭屍的中間
  const z = foe(w, 'zombie', k.x + 6, k.y, { frozen: true, hp: 5000, maxHp: 5000 });
  const hp = p.hp;
  const out = run(w, 3);
  const shots = out.filter((e) => e.type === 'tshot');
  assert.ok(shots.length > 5);
  for (const s of shots) assert.ok(Math.hypot(s.x - k.x, s.y - k.y) < 1 && s.z === TOWER.muzzle);
  assert.ok(!out.some((e) => e.type === 'shot' && e.id === p.id)); // 不是從人的眼睛打出去的
  assert.ok(z.hp < 5000 - 15 * (shots.length / 2));
  assert.equal(p.hp, hp);
  assert.ok(!out.some((e) => e.type === 'hit' && e.mine));
  z.dead = true;
  put(w, k.x - 0.8, k.y, 0);
  run(w, 0.1, (c, i) => (c.place = i === 0));
  assert.ok(w.zm.turrets.length === 0 && p.zturret === 1);
});

test('殭屍第二批：塔壞了、沒燃料、升級，字和事件都有；火焰塔會噴火', () => {
  const w = calm();
  const p = w.player;
  p.pts = 1e6;
  assert.ok(FLAME_SPOT);
  p.zturret = 2;
  put(w, 30, 48, 0);
  run(w, 0.1, (c, i) => (c.place = i === 0));
  const k = w.zm.turrets[0];
  assert.equal(k.kind, 'flame');
  const z = foe(w, 'zombie', k.x + 3, k.y, { frozen: true, hp: 5000, maxHp: 5000 });
  const out = run(w, 2);
  assert.ok(out.some((e) => e.type === 'zflame') && z.hp < 5000 && k.firing);
  z.dead = true;
  put(w, k.x - 0.9, k.y, 0);
  assert.match(promptText(facingThing(w, p), w), /^F　升級火焰塔：Lv1 → Lv2/);
  assert.match(toastOf({ ...press(w).find((e) => e.type === 'zturretUp'), me: true }, w)[0], /火焰塔升到 Lv2/);
  k.fuel = 1;
  assert.match(promptText(facingThing(w, p), w), /加燃料/);
  Object.assign(k, { broken: true, hp: 0 });
  assert.match(promptText(facingThing(w, p), w), /^F　修理火焰塔（1500 分）/);
  const names = thingsOf(w, 1, () => true, Parts, () => 1, [], [0, 1.6, 0]).flatMap((q) => q.list.map((v) => v[0]));
  const geo = towerGeo();
  for (const n of names) assert.ok(geo[n.replace('tower.', '')], n);
  assert.ok(names.includes('tower.flame') && TURRET.hp > 0);
});

test('殭屍第二批：會穿透的子彈打穿第一隻、第二隻也會痛，少兩成；普通的打不穿', () => {
  const shoot = (id) => {
    const w = calm();
    const p = w.player;
    put(w, 28, 48, 0);
    Object.assign(p.weapons[p.slot], { id, ammoId: Object.keys(AMMO).find((k) => AMMO[k].caliber === WEAPONS[id].caliber) });
    const a = foe(w, 'zombie', 31, 48, { frozen: true });
    const b = foe(w, 'zombie', 33, 48, { frozen: true });
    for (let n = 0; n < 4; n++) {
      p.weapons[p.slot].mag = 5;
      run(w, 2, (c, i) => Object.assign(c, { aiming: true, fire: i === 90, firePressed: i === 90, pitch: -0.09 }));
    }
    return [1e6 - a.hp, 1e6 - b.hp];
  };
  const [a0, b0] = shoot('pistol_old');
  assert.ok(a0 > 0 && b0 < a0 * 0.3, `${a0} ${b0}`);
  const [a1, b1] = shoot('sniper_amr');
  assert.ok(WEAPONS.sniper_amr.pierce > 0 && a1 > 0 && b1 > a1 * 0.4, `${a1} ${b1}`);
});

test('殭屍第二批：喝了「自救」倒下會自己站起來，倒著還能用手槍打', () => {
  const w = calm();
  const p = w.player;
  p.perks = ['revive'];
  put(w, 28, 48, 0);
  const z = foe(w, 'zombie', 31, 48, { frozen: true });
  applyDamage(w, p, 9999, 9, false, 1, z, { name: '咬' });
  const out = run(w, 2, (c, i) => Object.assign(c, { fire: i % 30 === 20, firePressed: i % 30 === 20, pitch: 0.2 }));
  assert.ok(p.downed?.self && !p.dead);
  assert.ok(out.some((e) => e.type === 'shot' && e.id === p.id));
  assert.match(toastOf({ type: 'downed', me: true }, w)[0], /自救中/);
  const f = new Fallen();
  for (let i = 0; i < 90; i++) f.step(p, 0, DT, false, true);
  assert.ok(f.stow === 0 && f.lay === 0); // 手上還拿著槍
  run(w, 3);
  assert.ok(!p.downed && !p.dead && !p.prone);
  assert.deepEqual(p.perks, []);
});

test('殭屍第二批：多帶一把槍：按 4 和背上那把交換', () => {
  const w = calm();
  const p = w.player;
  p.perks = ['mule'];
  p.weapons[2] = { ...(p.weapons[1] ?? p.weapons[0]), uid: 777 };
  const held = p.weapons[p.slot].uid;
  run(w, 0.5);
  run(w, 0.1, (c, i) => (c.slot = i === 0 ? 3 : -1));
  assert.equal(p.weapons[p.slot].uid, 777);
  assert.equal(p.weapons[2].uid, held);
  // 連線也送得過去，亂填的不算
  const back = cleanCmd(packCmd({ ...emptyCmd(), slot: 3, place: true }));
  assert.ok(back.slot === 3 && back.place === true);
  assert.notEqual(cleanCmd({ ...packCmd(emptyCmd()), slot: 4 })?.slot, 4);
});

test('殭屍第二批：原版規則會發的事件都有聲音（或寫明不用）', () => {
  const src = fs.readFileSync(new URL('../src/sim/zombies.js', import.meta.url), 'utf8');
  const own = fs.readFileSync(new URL('../demo/fps/faudio.js', import.meta.url), 'utf8');
  const A = { n: 0, tone: () => A.n++, noise: () => A.n++, beast: () => A.n++ };
  const quiet = new Set(['zpts', 'zover', 'zrespawn', 'zgun', 'zacidw']); // 分數、結束（另外有音樂）、第四批的重來、另外有拿槍的聲音；zacidw 是火車模式的
  const later = new Set(['zboss', 'zbossDown', 'zsplit', 'zslam', 'zslamW', 'zvanish', 'zsummon']); // 第三批
  for (const k of new Set([...src.matchAll(/type: '(z\w+)'/g)].map((m) => m[1]))) {
    if (quiet.has(k) || later.has(k)) continue;
    A.n = 0;
    const done = hordeSound(A, { type: k, x: 1, y: 1, on: true, me: true, level: 2 });
    assert.ok((done && A.n > 0) || own.includes(`'${k}'`), k);
  }
  assert.equal(hordeSound(A, { type: 'step' }), false);
});

test('第一人稱殭屍模式：打包版（網址、單一檔案）每一種殭屍、特殊回合、機器都跑一遍，不會叫到拿掉的程式', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fpsh-'));
  try {
    await build(dir);
    const load = (f) => import(pathToFileURL(path.join(dir, f)));
    const [sim, zom, asy, dat] = await Promise.all(['demo/fps/fsim.js', 'src/sim/zombies.js', 'src/data/asylum.js', 'demo/fps/fdata.js'].map(load));
    let clawed = 0; // 從窗外抓到幾次
    for (const kind of Object.keys(SPECIALS)) {
      const w = sim.createZombies(3);
      const p = w.player;
      const go = (sec, f) => {
        for (let i = 0; i < sec * 60; i++) {
          p.hp = p.maxHp;
          const c = sim.emptyCmd();
          c.yaw = p.angle;
          f?.(c, i);
          sim.step(w, c);
          w.out.length = w.dirty.length = 0;
        }
      };
      p.pts = 1e6;
      go(0.5);
      for (const s of [asy.GENERATOR, ...asy.PERK_SPOTS, asy.PAP_SPOT, asy.TURRET_SPOT, ...asy.TRAPS]) {
        const [x, y] = [s.x ?? s.sx, s.y ?? s.sy];
        const [dx, dy] = [[0, 1], [0, -1], [1, 0], [-1, 0]].find(([a, b]) => !w.map.isSolid(x + a, y + b));
        Object.assign(p, { x: x + dx + 0.5, y: y + dy + 0.5, px: x + dx + 0.5, py: y + dy + 0.5, angle: Math.atan2(-dy, -dx) });
        go(0.1, (c, i) => (c.use = c.useHeld = i === 0));
      }
      Object.assign(p, { x: 33.5, y: 48.5, px: 33.5, py: 48.5 });
      go(0.5, (c, i) => (c.place = i === 0));
      for (const [i, k] of dat.HORDE.entries()) zom.testZombie(w, k, 37 + (i % 4), 46 + (i % 3));
      // 站在窗邊讓窗外的抓（第一批的網址版就是在這裡當掉）
      const q = w.zm.windows[0];
      go(4, (c, i) => {
        c.fire = c.firePressed = i % 20 === 0;
        c.yaw = i / 40;
      });
      Object.assign(p, { x: q.ix, y: q.iy, px: q.ix, py: q.iy });
      w.zm.spForce = kind;
      zom.skipToRound(w, 12);
      go(7);
      assert.ok(w.zm.round >= 12, kind);
      const had = p.lastHitTime;
      for (const e of w.entities) if (e.horde && e.zstate === 'out') Object.assign(e, { win: 0, x: q.ax, y: q.ay, px: q.ax, py: q.ay });
      go(3);
      clawed += p.lastHitTime !== had;
    }
    assert.ok(clawed > 0, '沒有測到從窗外抓人');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
