import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput, removePlayer, addPlayer } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { SIM_HZ } from '../src/config.js';
import { TM, TTURRET, TDROP_KINDS } from '../src/data/train.js';
import { newRun, swapRec, applyPerson } from '../src/sim/trainrun.js';
import { spawnHordeAt, turretLv } from '../src/sim/zombies.js';
import { placeTrainTurret } from '../src/sim/trainbuild.js';

// 1.13.2 使用者看了 1.13.1 審查「沒改的」之後決定的：砲塔的傷害固定、砲塔打死的也掉東西、斷線重連流血接著算

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
const steps = (w, n) => {
  for (let i = 0; i < n; i++) stepWorldMulti(w, idle(w));
};
// 平車的砲塔前面放一隻殭屍（在車廂裡面，砲塔看得到）
function turretWorld(round = 2) {
  const w = createWorld(5, null, { map: TRAIN_MAP, players: 1 });
  const p = w.players[0];
  p.hp = p.maxHp = 1e9;
  const k = placeTrainTurret(w, { lv: 1, hp: 1e9, ammo: 1e6 });
  w.zm.state = 'active';
  w.zm.toSpawn = 0;
  w.zm.round = round;
  const win = w.zm.windows.find((q) => q.side === 'north' && q.x > 26 && q.x < 34) ?? w.zm.windows[0];
  const add = () => {
    const z = spawnHordeAt(w, 'zombie', win, k.x, k.y - 4);
    z.zstate = 'in';
    return z;
  };
  return { w, p, k, add };
}

test('砲塔的傷害固定（每一站一樣 30，再乘等級的倍率）', () => {
  const dmg = (round) => {
    const { w, k, add } = turretWorld(round);
    add().hp = 1e9;
    for (let i = 0; i < SIM_HZ * 3; i++) {
      steps(w, 1);
      const b = w.bullets.find((q) => q.turret);
      if (b) return { d: b.dmg, k };
    }
    return null;
  };
  const early = dmg(2);
  const late = dmg(11);
  assert.ok(early && late, '開火了');
  assert.equal(early.d, TTURRET.dmg * turretLv(early.k).dmg);
  assert.equal(late.d, early.d, '後面的站一樣');
});

test('砲塔打死的殭屍也掉東西（不算誰的擊殺）', () => {
  const { w, p, add } = turretWorld();
  let drops = 0;
  let killed = 0;
  for (let n = 0; n < 60; n++) {
    const z = add();
    z.hp = 1; // 一發就死（這裡只看掉不掉）
    w.zm.drops.length = 0;
    for (let i = 0; i < SIM_HZ * 4 && !z.dead; i++) steps(w, 1);
    if (!z.dead) continue;
    killed++;
    drops += w.zm.drops.filter((d) => TDROP_KINDS.includes(d.kind)).length;
  }
  assert.ok(killed > 40, `${killed}`);
  assert.ok(drops > killed * 0.3, `${drops}/${killed}`);
  assert.equal(p.zkills ?? 0, 0, '不算玩家的擊殺');
});

test('斷線重連、換站：流血接著剩下的秒數（不會重新算 5 秒）', () => {
  const w = createWorld(5, null, { map: TRAIN_MAP, players: 2 });
  const b = w.players[1];
  b.name = '小華';
  Object.assign(b, { bleeding: true, bleedUntil: w.time + TM.bleed.secs, bleedLeft: TM.bleed.secs });
  steps(w, SIM_HZ * 3);
  assert.equal(b.bleeding, true);
  removePlayer(w, b.id);
  const b2 = addPlayer(w, { name: '小華' });
  assert.equal(b2.bleeding, true);
  assert.ok(Math.abs(b2.bleedUntil - w.time - (TM.bleed.secs - 3)) < 0.1, `剩 2 秒 ${b2.bleedUntil - w.time}`);
  steps(w, SIM_HZ * 2.2);
  assert.equal(b2.bleeding, false, '2 秒後停了');
  // 換站（帶過去的樣子）
  const c = w.players[0];
  Object.assign(c, { bleeding: true, bleedUntil: w.time + TM.bleed.secs, bleedLeft: TM.bleed.secs });
  steps(w, SIM_HZ * 4);
  const rec = swapRec(c, newRun(5));
  const v = createWorld(6, null, { map: TRAIN_MAP, players: 1 });
  applyPerson(v, v.players[0], rec);
  assert.ok(Math.abs(v.players[0].bleedUntil - v.time - (TM.bleed.secs - 4)) < 0.1);
  // 沒記下來的（舊的存檔、別的地方來的）：照舊重新算
  const old = { ...rec, bleedLeft: undefined };
  applyPerson(v, v.players[0], old);
  assert.equal(v.players[0].bleedUntil, null);
  steps(v, 1);
  assert.ok(Math.abs(v.players[0].bleedUntil - v.time - TM.bleed.secs) < 0.1);
});
