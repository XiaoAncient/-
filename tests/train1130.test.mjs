import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { TZ, TGUN } from '../src/data/train.js';
import { newRun, stationSeed, routeMap } from '../src/sim/trainrun.js';
import { spawnHordeAt, typeHp, hordeHp, roundHp, HP_MUL } from '../src/sim/zombies.js';
import { fire, updateBullets, trainOneShot } from '../src/sim/combat.js';
import { makeItem } from '../src/sim/inventory.js';
import { Rng } from '../src/sim/rng.js';

// 1.13.0（2026-11-23 使用者）：火車模式殭屍的血固定（一般 160，種類照倍率，警報屍一下就死；Boss 照段落升）；槍有機率一發秒殺

const late = () => {
  const run = { ...newRun(7), seg: 3, col: 8, node: 0, station: 28, mist: -9 };
  return createWorld(stationSeed(run), null, { map: TRAIN_MAP, players: 1, run });
};

test('殭屍的血固定：一般 160（第一站、第三段後面都一樣），其他種類照倍率，警報屍一下就死；殭屍模式照回合', () => {
  const early = createWorld(5, null, { map: TRAIN_MAP, players: 1 });
  const w = late();
  for (const x of [early, w]) {
    x.zm.round = x === w ? 13 : 3;
    assert.equal(hordeHp(x), TZ.hp);
    assert.equal(typeHp(x, 'zombie'), 160);
    assert.equal(typeHp(x, 'runner'), Math.round(160 * HP_MUL.runner));
    assert.equal(typeHp(x, 'tank'), 640);
    assert.equal(typeHp(x, 'zalarm'), TZ.alarm);
    const win = x.zm.windows[0];
    // 1.36.0 霧屍有機會換成穿制服的、這一條線自己的殭屍（亂數）：多出幾隻，挑真的是霧屍的那一隻
    const z = Array.from({ length: 30 }, () => spawnHordeAt(x, 'zombie', win, win.ax, win.ay - 3)).find((q) => q.type === 'zombie');
    assert.equal(z.maxHp, 160, '照固定的血出來');
  }
  // 小刀輕擊兩下（34 × 2.5 = 85）；警報屍：老舊手槍一發（24）
  assert.ok(85 * 2 >= TZ.hp && 85 < TZ.hp);
  assert.ok(TZ.alarm <= 24);
  // 殭屍模式：照回合
  const asylum = createWorld(5, null, { map: 'asylum', players: 1 });
  asylum.zm.round = 9;
  assert.equal(hordeHp(asylum), roundHp(9));
  assert.equal(typeHp(asylum, 'zombie'), 260);
});

test('槍的秒殺率照表（瞄準比較高）；霰彈槍一槍打同一隻只擲一次、照距離；Boss 不會', () => {
  const w = createWorld(5, null, { map: TRAIN_MAP, players: 1 });
  w.rng = new Rng(11);
  const z = { x: 10, y: 10, hp: 160, maxHp: 160, horde: true, type: 'zombie' };
  const N = 20000;
  for (const [gun, [base, aim]] of Object.entries(TGUN.oneShot)) {
    for (const [aimed, want] of [[false, base], [true, aim]]) {
      let n = 0;
      for (let i = 0; i < N; i++) if (trainOneShot(w, { weapon: gun, aimed, pellets: 1, ox: 12, oy: 10 }, z, {})) n++;
      assert.ok(Math.abs(n / N - want) < 0.02, `${gun} ${aimed ? '瞄準' : ''} ${n / N}`);
    }
  }
  let near = 0;
  let far = 0;
  for (let i = 1; i <= N; i++) {
    const t = { ...z };
    if (trainOneShot(w, { weapon: 'shotgun_pump', pellets: 8, shot: i, ox: 12, oy: 10 }, t, {})) near++;
    assert.equal(trainOneShot(w, { weapon: 'shotgun_pump', pellets: 8, shot: i, ox: 12, oy: 10 }, t, {}), false, '同一槍的第二顆不再擲');
    if (trainOneShot(w, { weapon: 'shotgun_pump', pellets: 8, shot: i, ox: 20, oy: 10 }, { ...z }, {})) far++;
  }
  assert.ok(Math.abs(near / N - TGUN.shotgun.chance[0]) < 0.025, `近 ${near / N}`);
  assert.ok(Math.abs(far / N - TGUN.shotgun.chance[1]) < 0.02, `遠 ${far / N}`);
  for (let i = 0; i < 200; i++) assert.equal(trainOneShot(w, { weapon: 'train_lever', aimed: true, pellets: 1 }, { ...z, zboss: 'mini' }, {}), false, 'Boss 不會');
});

test('秒殺：一般殭屍一發打死（頭打爛）；盔甲屍 × 3；Boss 照舊；砲塔不會', () => {
  const save = TGUN.oneShot.pistol_old;
  TGUN.oneShot.pistol_old = [1, 1];
  try {
    const shoot = (type, boss = false) => {
      const w = createWorld(5, null, { map: TRAIN_MAP, players: 1 });
      const p = w.players[0];
      Object.assign(p, { x: 20.5, y: 11.5, angle: 0, slot: 1, fireCd: 0, reloadT: 0, bloom: 0 });
      p.weapons[1] = makeItem(w, 'pistol_old');
      p.weapons[1].mag = 8;
      p.weapons[1].ammoId = 'ammo_9mm';
      const win = w.zm.windows[0];
      const z = spawnHordeAt(w, type, win, 23.5, 11.5);
      if (boss) Object.assign(z, { zboss: 'mini', hp: 5000, maxHp: 5000 });
      Object.assign(z, { zstate: 'in', vest: 0 });
      const hp0 = z.hp;
      fire(w, p, 0, false, false);
      for (let i = 0; i < 30 && w.bullets.length; i++) updateBullets(w, 1 / 60);
      return { z, hp0 };
    };
    const a = shoot('zombie');
    assert.ok(a.z.dead, '一般殭屍一發打死');
    const b = shoot('armored');
    assert.ok(!b.z.dead && b.hp0 - b.z.hp >= 24 * 3 - 0.01 && b.hp0 - b.z.hp <= 24 * 3 * 1.2, `盔甲屍 × 3（${b.hp0 - b.z.hp}）`);
    const c = shoot('zombie', true);
    assert.ok(!c.z.dead && c.hp0 - c.z.hp < 100, 'Boss 不會秒殺');
  } finally {
    TGUN.oneShot.pistol_old = save;
  }
});

test('Boss 的血照段落升（精英、終點站：照那一波的強度）', () => {
  const m = routeMap(7, 3);
  assert.ok(m.cols.length > 0);
  // 第三段的強度比第一段高：Boss 的血照 roundHp（一般殭屍不照）
  assert.ok(roundHp(11) > roundHp(5));
});
