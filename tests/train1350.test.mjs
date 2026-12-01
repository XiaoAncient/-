import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { SIM_HZ } from '../src/config.js';
import { LINE_Z } from '../src/data/train.js';
import { ENEMIES } from '../src/data/enemies.js';
import { newRun, routeMap, stationSeed } from '../src/sim/trainrun.js';
import { spawnHordeAt, HP_MUL } from '../src/sim/zombies.js';
import { placeTrainTurret } from '../src/sim/trainbuild.js';
import { riotShield } from '../src/sim/combat.js';
import { boardsAt } from '../src/sim/tiles.js';
import { cleanEvents } from '../src/net/events.js';

// 1.35.0 後段可玩性（第 10 批的第四步）：市區線自己的殭屍（腐蝕屍、防暴屍）

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
function fightRun(seg = 1, extra = {}) {
  for (let seed = 1; seed < 3000; seed++) {
    const m = routeMap(seed, seg);
    for (let j = 0; j < m.cols[1].length; j++) if (m.cols[1][j].type === 'fight') return { ...newRun(seed), seg, col: 1, node: j, path: [0, j], station: 1, mist: -3, ...extra };
  }
  return null;
}
const worldOf = (run, players = 1) => createWorld(stationSeed(run), null, { map: TRAIN_MAP, players, run });

test('市區線（第二段）一般的霧屍有一成多換成腐蝕屍、防暴屍；第一、三段沒有', () => {
  for (const [seg, want] of [[1, false], [2, true], [3, false]]) {
    const w = worldOf(fightRun(seg));
    const types = [];
    for (let i = 0; i < 400; i++) types.push(spawnHordeAt(w, 'zombie', w.zm.windows[0], 5, 5).type);
    const n = types.filter((t) => t === 'zacid' || t === 'zriot').length;
    if (want) {
      assert.ok(n > 400 * LINE_Z[2].chance * 0.5 && n < 400 * LINE_Z[2].chance * 1.6, `第二段 ${n} 隻`);
      assert.ok(types.includes('zacid') && types.includes('zriot'));
    } else assert.equal(n, 0, `第 ${seg} 段沒有`);
  }
  assert.ok(HP_MUL.zriot > 1 && HP_MUL.zacid < 1);
  assert.ok(ENEMIES.zacid.acid && ENEMIES.zriot.shield);
});

test('腐蝕屍：停在幾格外對著窗戶吐，一口融掉一片木板（不用走到窗戶旁邊）；木板沒了才走過來', () => {
  const w = worldOf(fightRun(2));
  w.players[0].hp = w.players[0].maxHp = 1e6;
  w.zm.toSpawn = 0;
  const win = w.zm.windows.find((q) => !q.steel && q.dy === -1);
  const e = spawnHordeAt(w, 'zacid', win, win.ax, win.ay - 4);
  e.zstate = 'out';
  e.hp = e.maxHp = 1e6;
  const n0 = boardsAt(w.map.getBlock(win.x, win.y));
  assert.ok(n0 > 0);
  const y0 = e.y;
  for (let i = 0; i < SIM_HZ * 1.5; i++) stepWorldMulti(w, idle(w));
  const n1 = boardsAt(w.map.getBlock(win.x, win.y));
  assert.equal(n1, n0 - 1, '一口融掉一片');
  assert.ok(Math.abs(e.y - y0) < 0.5, '站著吐，沒有走過去');
  assert.ok(w.events.some((q) => q.type === 'zacidw'));
  for (let i = 0; i < SIM_HZ * 2; i++) stepWorldMulti(w, idle(w));
  assert.equal(boardsAt(w.map.getBlock(win.x, win.y)), n1, '冷卻：3.5 秒才吐下一口');
  // 木板沒了：走過來爬
  w.map.setBlock(win.x, win.y, w.map.getBlock(win.x, win.y) - boardsAt(w.map.getBlock(win.x, win.y)));
  for (let i = 0; i < SIM_HZ * 3; i++) stepWorldMulti(w, idle(w));
  assert.ok(Math.hypot(e.x - win.ax, e.y - win.ay) < 1 || e.zstate === 'climb' || e.zstate === 'in', '走過來了');
  const ce = cleanEvents([{ type: 'zacidw', x: 1, y: 2, tx: 3, ty: 4 }], 100, 100);
  assert.equal(ce.length, 1);
  assert.equal(ce[0].tx, 3, '加入的人收得到吐到哪一扇窗（1.36.1 審查）');
});

test('防暴屍：正面打來的子彈只剩兩成（不會爆頭、不會秒殺）；霰彈、穿甲彈、從後面打照常', () => {
  const S = ENEMIES.zriot.shield;
  const e = { type: 'zriot', angle: 0, x: 0, y: 0 }; // 面向東邊
  const front = { dx: -1, dy: 0, pen: 2, pellets: 1 }; // 從東邊往西打過來
  assert.equal(riotShield(e, front), S, '正面');
  assert.equal(riotShield(e, { ...front, dx: 1 }), null, '從後面');
  assert.equal(riotShield(e, { ...front, pellets: 6 }), null, '霰彈');
  assert.equal(riotShield(e, { ...front, pen: 6 }), null, '穿甲彈');
  assert.equal(riotShield({ ...e, type: 'zombie' }, front), null, '一般的殭屍沒有盾牌');
  // 機槍塔對著打：面向砲塔的打不太動，背對的照常
  const hurt = (faceTurret, spec = null) => {
    const w = worldOf(fightRun(2, { tspec: spec }));
    w.players[0].hp = w.players[0].maxHp = 1e6;
    w.zm.toSpawn = 0;
    const k = placeTrainTurret(w, { lv: 5, hp: 1e9, ammo: 120, kind: 'mg' });
    const z = spawnHordeAt(w, 'zriot', w.zm.windows[0], k.x + 3, k.y - 3);
    z.hp = z.maxHp = 1e6;
    for (let i = 0; i < SIM_HZ * 2; i++) {
      z.x = k.x + 3;
      z.y = k.y - 3;
      z.zstate = 'out';
      const toTurret = Math.atan2(k.y - z.y, k.x - z.x);
      z.angle = faceTurret ? toTurret : toTurret + Math.PI;
      k.ammo = 120;
      stepWorldMulti(w, idle(w));
    }
    return 1e6 - z.hp;
  };
  const front2 = hurt(true);
  const back2 = hurt(false);
  assert.ok(back2 > 0 && front2 > 0, `${front2} ${back2}`);
  assert.ok(front2 < back2 * 0.35, `正面 ${front2}、背面 ${back2}`);
  const ap = hurt(true, 'ap');
  assert.ok(ap > back2 * 0.8, `穿甲彈正面照常 ${ap}`);
});
