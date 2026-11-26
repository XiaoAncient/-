import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { TILE } from '../src/config.js';
import { TOP, CARS } from '../src/data/train.js';
import { PASS } from '../src/data/trainpass.js';
import { DRIVE_EVENTS } from '../src/data/trainevents.js';
import { newRun, nextChoices, nextWorldRun, stationSeed, trainVote } from '../src/sim/trainrun.js';
import { spawnHordeAt } from '../src/sim/zombies.js';
import { Effects } from '../src/render/effects.js';
import { wrapText, TIP_W } from '../src/render/routemap.js';

// 1.31.4（2026-11-26 使用者）：開車的時候血跡黏在畫面上、尖刺護欄做細緻、事件和獎勵的視窗容易漏選、路線圖的說明超出畫面、遇到乘客的機率高一點

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
const steps = (w, n) => {
  for (let i = 0; i < n; i++) stepWorldMulti(w, idle(w));
};
function driveWorld(players = 2, seed = 9) {
  const st = createWorld(seed, null, { map: TRAIN_MAP, players, run: newRun(seed) });
  st.zm.train.next = nextChoices(st.zm.train.run)[0].node;
  const run = nextWorldRun(st);
  const w = createWorld(stationSeed(run), null, { map: TRAIN_MAP, players, run });
  w.zm.train.drive.secs = [];
  w.zm.train.drive.spawnT = 999;
  return w;
}

test('開車：火車外面的血跡跟著地面往後捲，捲出地圖就拿掉；車上的不動；停在站上照舊', () => {
  const fx = new Effects();
  const onTrain = (x, y) => x >= CARS.living.x0 && x < CARS.loco.x1 && y >= TOP && y < TOP + 6;
  const ground = { x: 20, y: TOP + 9, r: 2, a: 0.5 };
  const car = { x: 16.5, y: TOP + 2.5, r: 2, a: 0.5 };
  fx.decals.push(ground, car);
  const drawn = [];
  const ctx = { beginPath() {}, fill() {}, ellipse: (x, y) => drawn.push([x, y]) };
  fx.drawDecals(ctx, 0, 0, { scroll: 100, onTrain });
  assert.equal(ground.s0, 100, '噴出來的時候地面捲到哪裡');
  assert.equal(car.s0, null, '車上的不捲');
  assert.deepEqual(drawn, [[20 * TILE, (TOP + 9) * TILE], [16.5 * TILE, (TOP + 2.5) * TILE]]);
  drawn.length = 0;
  fx.drawDecals(ctx, 0, 0, { scroll: 148, onTrain });
  assert.deepEqual(drawn[0], [20 * TILE - 48, (TOP + 9) * TILE], '往後捲了 48 像素');
  assert.deepEqual(drawn[1], [16.5 * TILE, (TOP + 2.5) * TILE], '車上的不動');
  fx.drawDecals(ctx, 0, 0, { scroll: 100 + 20 * TILE + 10, onTrain });
  assert.deepEqual(fx.decals, [car], '捲出地圖就拿掉');
  // 停在站上（沒有開車）：照舊
  const still = { x: 5, y: 5, r: 2, a: 0.5 };
  fx.decals = [still];
  drawn.length = 0;
  fx.drawDecals(ctx, 0, 0);
  assert.deepEqual(drawn, [[5 * TILE, 5 * TILE]]);
  assert.equal(still.s0, undefined);
});

test('尖刺護欄：四個方向都畫得出來；磨損越多血越多，剩不到一半斷一根', async () => {
  const old = globalThis.document;
  const imgs = [];
  globalThis.document = {
    createElement: () => ({
      getContext: () => ({ createImageData: (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }), putImageData: (img) => imgs.push(img) }),
    }),
  };
  try {
    const { spikeSprite } = await import('../src/render/trainart.js');
    const red = (img) => {
      let n = 0;
      for (let i = 0; i < img.data.length; i += 4) if (img.data[i + 3] > 0 && img.data[i] > img.data[i + 1] * 2.2 && img.data[i] > 60) n++;
      return n;
    };
    const solid = (img) => {
      let n = 0;
      for (let i = 0; i < img.data.length; i += 4) if (img.data[i + 3] === 255) n++;
      return n;
    };
    for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
      const reds = [];
      const solids = [];
      for (let wear = 0; wear <= 3; wear++) {
        const s = spikeSprite(dx, dy, wear);
        const img = imgs.at(-1);
        assert.ok(s.ax >= 0 && s.ay >= 0 && s.ax < img.width && s.ay < img.height, '牆外緣在圖裡面');
        // 往外長（不會長進車廂裡）：牆那一邊沒有東西
        const back = (k) => [s.ax - dx * k, s.ay - dy * k];
        for (const k of [3, 4]) {
          const [x, y] = back(k);
          if (x >= 0 && y >= 0 && x < img.width && y < img.height) assert.equal(img.data[(y * img.width + x) * 4 + 3], 0, `牆裡面沒有畫東西 ${dx},${dy}`);
        }
        reds.push(red(img));
        solids.push(solid(img));
      }
      assert.equal(reds[0], 0, '新的沒有血');
      assert.ok(reds[1] > 0 && reds[2] > reds[1] && reds[3] >= reds[2], `磨損越多血越多 ${reds}`);
      assert.ok(solids[2] < solids[1] && solids[3] < solids[2], `斷了木樁 ${solids}`);
    }
  } finally {
    globalThis.document = old;
  }
});

test('路線圖的說明：太長的一行折成好幾行，每一行都放得下，字一個都沒少', () => {
  const ctx = { measureText: (s) => ({ width: [...s].length * 10 }) };
  const long = '＋機廠：鍋爐修好、窗戶的木板補滿；升級窗戶、加固鍋爐、加掛車廂、車頭升級（零件）';
  const rows = wrapText(ctx, long, TIP_W);
  assert.ok(rows.length >= 2);
  for (const r of rows) assert.ok(ctx.measureText(r).width <= TIP_W, r);
  assert.equal(rows.map((r, i) => (i ? r.replace(/^　/, '') : r)).join(''), long);
  assert.ok(rows.slice(0, -1).every((r) => '、，；：。）)　 '.includes(r.at(-1))), '折在標點後面');
  assert.deepEqual(wrapText(ctx, '短的', TIP_W), ['短的']);
});

test('遇到乘客：一半的車站（之前三成）', () => {
  assert.equal(PASS.chance, 0.5);
});

// 很小的 DOM（只有 TrainUi 用得到的）
class E {
  constructor(t) { Object.assign(this, { tagName: t, children: [], listeners: {}, style: {}, hidden: false, textContent: '', className: '', disabled: false }); }
  addEventListener(k, f) { (this.listeners[k] ??= []).push(f); }
  append(...c) { this.children.push(...c); }
  replaceChildren(...c) { this.children = c; }
  getContext() { return new Proxy({}, { get: () => () => ({}) }); }
  getBoundingClientRect() { return { left: 0, top: 0, width: 1, height: 1 }; }
  click() { for (const f of this.listeners.click ?? []) f({}); }
}

test('漏選：路上的狀況身邊沒有殭屍就自動打開一次（自己關掉的不再跳，提示一直閃）；有殭屍、開著別的面板不打開', async () => {
  const old = globalThis.document;
  globalThis.document = { createElement: (t) => new E(t) };
  try {
    const { TrainUi } = await import('../src/ui/trainui.js');
    const w = driveWorld();
    const T = w.zm.train;
    w.player = w.players[0];
    const ui = new TrainUi(new E('div'), {});
    ui.update(w);
    assert.equal(ui.open, false, '開車：不自動打開');
    assert.equal(ui.nag.hidden, true, '沒事：沒有提示');
    // 開到事件那裡
    T.drive.ev = { e: 0, at: 0.3 };
    T.drive.done = T.drive.dist * 0.31;
    steps(w, 1);
    assert.equal(T.drive.evOpen, true);
    // 旁邊有殭屍：不打開，提示閃
    const z = spawnHordeAt(w, 'zombie', w.zm.windows[0], w.player.x + 2, w.player.y);
    ui.update(w);
    assert.equal(ui.open, false, '身邊有殭屍：不自動打開');
    assert.equal(ui.nag.hidden, false);
    assert.ok(ui.nag.textContent.includes(DRIVE_EVENTS[0].title) && ui.nag.textContent.includes('按 M'), ui.nag.textContent);
    // 開著背包：不打開、不閃
    z.dead = true;
    ui.update(w, true);
    assert.equal(ui.open, false);
    assert.equal(ui.nag.hidden, true, '開著別的面板不閃');
    // 沒事了：自動打開一次
    ui.update(w);
    assert.equal(ui.open, true, '身邊沒有殭屍：自動打開');
    assert.equal(ui.nag.hidden, true, '打開了就不閃');
    ui.close();
    ui.update(w);
    assert.equal(ui.open, false, '自己關掉的不再跳');
    assert.equal(ui.nag.hidden, false, '提示照樣閃');
    // 玩法說明、工作台蓋上來（不是自己關的）：之後再打開
    ui.update(w);
    ui.open = true;
    ui.update(w);
    ui.close(true);
    ui.update(w);
    assert.equal(ui.open, true, '不是自己關的：再打開');
    // 投了：沒有提示
    ui.close();
    assert.equal(trainVote(w, w.player.id, 1), true);
    ui.update(w);
    assert.equal(ui.nag.hidden, true, '投了就不閃');
  } finally {
    globalThis.document = old;
  }
});

test('漏選：撐過這段路的獎勵，打那一波的時候不打開（提示閃），兩波中間、打完了自動打開；倒地的時候不算，扶起來再打開', async () => {
  const old = globalThis.document;
  globalThis.document = { createElement: (t) => new E(t) };
  try {
    const { TrainUi } = await import('../src/ui/trainui.js');
    const w = createWorld(31, null, { map: TRAIN_MAP, players: 2, run: { ...newRun(31), col: 1, node: 0, path: [0, 0], station: 1 } });
    const T = w.zm.train;
    w.player = w.players[0];
    T.phase = 'fight';
    w.zm.state = 'active';
    T.rewards = { [w.player.id]: { opts: [{ k: 'ammo', n: 30 }, { k: 'bandage', n: 1 }], pick: null } };
    const ui = new TrainUi(new E('div'), {});
    ui.update(w);
    assert.equal(ui.open, false, '打那一波的時候不自動打開');
    assert.equal(ui.nag.hidden, false);
    assert.ok(ui.nag.textContent.includes('還沒選獎勵'), ui.nag.textContent);
    // 倒地：不算（沒有提示、不打開）
    w.player.downed = true;
    w.zm.state = 'break';
    ui.update(w);
    assert.equal(ui.open, false);
    assert.equal(ui.nag.hidden, true, '倒地：沒有提示');
    // 扶起來（兩波中間）：自動打開，看獎勵
    w.player.downed = false;
    ui.update(w);
    assert.equal(ui.open, true, '兩波中間：自動打開');
    assert.equal(ui.view, 'reward');
  } finally {
    globalThis.document = old;
  }
});
