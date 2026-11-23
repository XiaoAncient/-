import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { DRIVE_SECS, ROOF, TOP } from '../src/data/train.js';
import { newRun, nextChoices, nextWorldRun, stationSeed, cleanRun } from '../src/sim/trainrun.js';
import { legSecs, secAt, nextSec, trainLever, roofAdd, roofDrops, roofDropFor } from '../src/sim/traindrive.js';
import { spawnHordeAt } from '../src/sim/zombies.js';
import { cleanEvents } from '../src/net/events.js';
import { B } from '../src/sim/tiles.js';
import { SIM_HZ } from '../src/config.js';

// 1.10.0 開車途中：隧道、長橋、車頂的殭屍（2026-11-23 使用者：照提案；橋上照樣踹，踹下橋的殭屍直接死）

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
function driveWorld(gear = 1, players = 2, seed = 9, cars = []) {
  const st = createWorld(seed, null, { map: TRAIN_MAP, players, run: { ...newRun(seed), cars } });
  st.zm.train.next = nextChoices(st.zm.train.run)[0].node;
  const run = nextWorldRun(st);
  run.drive.gear = gear;
  const w = createWorld(stationSeed(run), null, { map: TRAIN_MAP, players, run });
  return { run, w, T: w.zm.train };
}
const steps = (w, n) => {
  for (let i = 0; i < n; i++) stepWorldMulti(w, idle(w));
};
// 把路程推到這一段的第幾成（直接改開了多遠）
const at = (T, f) => {
  T.drive.done = T.drive.dist * f;
};

test('隧道、長橋照種子：一段路最多各一個、不重疊、在路的中間；屍潮的路沒有；機率照第幾段', () => {
  const n = { tunnel: [0, 0, 0], bridge: [0, 0, 0] };
  const N = 3000;
  for (let seg = 1; seg <= 3; seg++) {
    for (let s = 1; s <= N; s++) {
      const L = legSecs(s, seg, 2, 1, 0);
      assert.deepEqual(L, legSecs(s, seg, 2, 1, 0), '一樣的種子一樣');
      assert.ok(L.length <= 2);
      assert.equal(new Set(L.map((q) => q.k)).size, L.length);
      for (const q of L) {
        assert.ok(q.a >= 0.1 && q.b <= 0.92 && q.b > q.a, JSON.stringify(q));
        n[q.k][seg - 1]++;
      }
      if (L.length === 2) {
        const [x, y] = [...L].sort((p, q) => p.a - q.a);
        assert.ok(x.b <= y.a, '不重疊');
      }
    }
  }
  for (const k of ['tunnel', 'bridge']) for (let i = 0; i < 3; i++) assert.ok(Math.abs(n[k][i] / N - DRIVE_SECS.chance[k][i]) < 0.03, `${k} ${i} ${n[k][i]}`);
  assert.deepEqual(legSecs(5, 1, 2, 1, 0, true), [], '屍潮的路沒有');
  assert.notDeepEqual([1, 2, 3, 4, 5, 6].map((s) => legSecs(s, 1, 2, 0, 1)), [1, 2, 3, 4, 5, 6].map((s) => legSecs(s, 1, 2, 0, 0)), '每一條路不一樣');
});

test('開車的世界：房主、加入的人算出來的隧道、長橋一樣（照歡迎訊息的 run）', () => {
  const { run, T } = driveWorld();
  assert.deepEqual(T.drive.secs, legSecs(run.seed, run.seg, run.col, run.node, run.drive.to, T.drive.horde));
  const mirror = createWorld(stationSeed(run), null, { map: TRAIN_MAP, players: 0, run: cleanRun(JSON.parse(JSON.stringify(run))) });
  assert.deepEqual(mirror.zm.train.drive.secs, T.drive.secs);
});

test('隧道：只能慢慢開（拉桿拉不動），出了隧道換回原本的檔位；田裡的殭屍被擋在外面；新的從縫、前後兩頭過來', () => {
  const { w, T } = driveWorld(2);
  T.drive.secs = [{ k: 'tunnel', a: 0.2, b: 0.4 }];
  // 田裡、離火車很遠的一隻
  const far = spawnHordeAt(w, 'zombie', w.zm.windows[0], 20, 2);
  at(T, 0.19);
  assert.equal(nextSec(T).k, 'tunnel');
  at(T, 0.21);
  steps(w, 1);
  assert.equal(secAt(T).k, 'tunnel');
  assert.equal(T.drive.gear, 0, '只能慢慢開');
  assert.ok(far.despawn, '田裡的被擋在隧道外面');
  const p = w.players[0];
  assert.equal(trainLever(w, p), false);
  assert.ok(w.events.some((e) => e.type === 'notice' && /隧道/.test(e.text)));
  // 新出來的：都在縫裡（車上下 band 格內）、在前後兩頭
  T.drive.spawnT = 0;
  T.drive.spawnD = 0;
  const seen = new Map(w.entities.map((e) => [e.id, null]));
  for (let i = 0; i < 60 * 4; i++) {
    T.drive.done = T.drive.dist * 0.25;
    stepWorldMulti(w, idle(w));
    for (const e of w.entities) if (e.horde && !seen.has(e.id)) seen.set(e.id, { x: e.x, y: e.y }); // 剛出來的那一步
  }
  const fresh = [...seen.values()].filter(Boolean);
  assert.ok(fresh.length >= 2, `出了 ${fresh.length} 隻`);
  const band = DRIVE_SECS.tunnel.band + 0.2;
  for (const q of fresh) {
    assert.ok(q.y >= TOP - band && q.y <= TOP + 6 + band, `y ${q.y}`);
    assert.ok(q.x <= 4.2 || q.x >= w.map.w - 4.2, `x ${q.x}`);
  }
  // 出了隧道
  at(T, 0.41);
  steps(w, 1);
  assert.equal(secAt(T), null);
  assert.equal(T.drive.gear, 2, '換回原本的檔位');
});

test('長橋：不能換檔；還在跑的殭屍掉進河裡；踹下去的直接死（算踹的人的）；殭屍從鋼架跳到車頂，再從平車下來', () => {
  const { w, T } = driveWorld(1);
  T.drive.secs = [{ k: 'bridge', a: 0.2, b: 0.5 }];
  const runner = spawnHordeAt(w, 'runner', w.zm.windows[0], 14, 10);
  at(T, 0.25);
  steps(w, 1);
  assert.equal(secAt(T).k, 'bridge');
  assert.equal(T.drive.gear, 1, '檔位不變');
  assert.ok(runner.despawn, '掉進河裡');
  assert.ok(w.events.some((e) => e.type === 'tsplash'));
  const p = w.players[0];
  assert.equal(trainLever(w, p), false);
  // 上了橋才變成在地上跑的（扒窗被擠開的）：一樣掉下去
  const late = spawnHordeAt(w, 'zombie', w.zm.windows[2], 14, TOP + 8);
  steps(w, 1);
  assert.ok(late.despawn, '橋上才出現的也掉進河裡');
  // 扒在窗戶上的：踹下去直接死
  const win = w.zm.windows[0];
  const z = spawnHordeAt(w, 'zombie', win, win.ax, win.ay);
  z.zstate = 'tear';
  p.x = win.x + 0.5;
  p.y = win.y + 1.5;
  const k0 = p.zkills ?? 0;
  // F（踹）在這一步裡面處理：死掉的事件這一步就算到踹的人
  const kick = idle(w);
  kick.set(p.id, { ...emptyInput(), throw: 'smoke', aimX: win.ax, aimY: win.ay });
  w.events.length = 0;
  stepWorldMulti(w, kick);
  assert.ok(w.events.some((e) => e.type === 'tkick' && e.hit));
  assert.ok(z.dead, '直接死');
  assert.equal(p.zkills ?? 0, k0 + 1, '算踹的人的');
  assert.ok(!w.entities.includes(z), '掉進河裡（沒有屍體）');
  assert.ok(w.events.some((e) => e.type === 'tsplash' && e.kill));
  // 長橋上：不會從旁邊出，改成跳到車頂
  T.drive.spawnT = 0;
  T.drive.spawnD = 0;
  const seen = new Map(w.entities.map((e) => [e.id, null]));
  let roofEv = 0;
  for (let i = 0; i < SIM_HZ * 12; i++) {
    T.drive.done = T.drive.dist * 0.3;
    w.events.length = 0;
    stepWorldMulti(w, idle(w));
    roofEv += w.events.filter((e) => e.type === 'troof').length;
    for (const e of w.entities) if (e.horde && !seen.has(e.id)) seen.set(e.id, { x: e.x, y: e.y, st: e.zstate }); // 剛出來的那一步
  }
  assert.ok(roofEv >= 1, '有殭屍跳到車頂');
  const fresh = [...seen.values()].filter(Boolean);
  assert.ok(fresh.length >= 1);
  const drops = roofDrops(w);
  for (const q of fresh) {
    assert.equal(q.st, 'in', '從車頂下來就在車裡（沒有從旁邊出的）');
    assert.ok(drops.some((d) => Math.hypot(d.x - q.x, d.y - q.y) < 0.3), `從平車下來 ${q.x} ${q.y}`);
  }
});

test('車頂的殭屍：跳屍追到窗邊就跳上車頂，走幾秒從最近的梯口下來；有瞭望車廂多一個梯口；最多 6 隻', () => {
  const { w, T } = driveWorld(1, 2, 9, ['look']);
  T.drive.secs = [];
  T.drive.spawnT = 99;
  const drops = roofDrops(w);
  assert.equal(drops.length, 3, '平車兩個、瞭望車廂一個');
  for (const q of drops) assert.equal(w.map.getBlock(Math.floor(q.x), Math.floor(q.y)), B.NONE);
  const look = T.lay.cars[0];
  assert.ok(Math.abs(roofDropFor(w, look.x0 + 5).x - (look.x0 + 6.5)) < 0.01, '瞭望車廂上面的從梯子下來');
  assert.equal(roofDropFor(w, 12).x, 27.5, '生活車廂上面的從平車下來');
  const win = w.zm.windows[0];
  const j = spawnHordeAt(w, 'jumper', win, win.ax, win.ay - 1.5);
  steps(w, 1);
  assert.ok(j.despawn, '跳上車頂了');
  assert.equal(T.drive.roof.length, 1);
  assert.ok(w.events.some((e) => e.type === 'troof' && e.k === 1));
  steps(w, SIM_HZ * (ROOF.walk[1] + 0.5));
  assert.equal(T.drive.roof.length, 0);
  const down = w.entities.filter((e) => e.horde && e.type === 'jumper' && !e.despawn);
  assert.equal(down.length, 1);
  assert.equal(down[0].zstate === 'in' || down[0].dead, true);
  // 最多 6 隻
  for (let i = 0; i < 10; i++) roofAdd(w, 'zombie', null, null);
  assert.equal(T.drive.roof.length, ROOF.max);
  // 連線：事件收得下
  const ev = cleanEvents([{ type: 'troof', x: 12, y: TOP + 1, tx: 27.5, ty: TOP + 2.5, t: 4, k: 1 }, { type: 'troofDrop', x: 27.5, y: TOP + 2.5 }, { type: 'tsplash', x: 3, y: 4, kill: true }], 100, 100);
  assert.deepEqual(ev.map((e) => e.type), ['troof', 'troofDrop', 'tsplash']);
});
