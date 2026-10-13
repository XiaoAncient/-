import test from 'node:test';
import assert from 'node:assert/strict';
import { Sound, sceneOf, indoorAt } from '../src/audio.js';
import { createWorld, stepWorld, emptyInput } from '../src/sim/world.js';
import { createSafehouse } from '../src/sim/safehouse.js';
import { newProfile } from '../src/sim/profile.js';
import { skipToRound } from '../src/sim/zombies.js';
import { WEAPONS } from '../src/data/items.js';
import { ASYLUM_SPAWNS } from '../src/data/asylum.js';

// 音效：用假的 Web Audio 跑過每一種事件、每一套背景音。瀏覽器遇到 NaN、無限大、0 的指數漸變、
// 超出範圍的播放位置會丟例外（那一幀的聲音就全部沒了），這裡照樣檢查

function fakeCtx() {
  const bad = (v) => typeof v !== 'number' || !Number.isFinite(v);
  const param = (v = 0) => {
    let value = v;
    return {
      get value() {
        return value;
      },
      set value(x) {
        if (bad(x)) throw new TypeError(`參數不是有限的數字：${x}`);
        value = x;
      },
      setValueAtTime(x, t) {
        if (bad(x) || bad(t)) throw new TypeError(`setValueAtTime(${x}, ${t})`);
      },
      linearRampToValueAtTime(x, t) {
        if (bad(x) || bad(t)) throw new TypeError(`linearRamp(${x}, ${t})`);
      },
      exponentialRampToValueAtTime(x, t) {
        if (bad(x) || bad(t) || x <= 0) throw new RangeError(`exponentialRamp(${x}, ${t})`);
      },
      setTargetAtTime(x, t, k) {
        if (bad(x) || bad(t) || bad(k)) throw new TypeError(`setTarget(${x}, ${t}, ${k})`);
      },
      cancelScheduledValues() {},
    };
  };
  const ctx = { currentTime: 0, sampleRate: 8000, started: 0, destination: {} };
  const node = (extra = {}) => ({ connect: (n) => n, disconnect() {}, ...extra });
  const source = (extra) => node({
    started: false,
    start(t = 0, offset = 0) {
      if (bad(t) || bad(offset) || offset < 0) throw new RangeError(`start(${t}, ${offset})`);
      if (this.buffer && offset > this.buffer.duration) throw new RangeError(`播放位置超出長度：${offset} > ${this.buffer.duration}`);
      this.started = true;
      this.t0 = t;
      this.offset = offset;
      ctx.started++;
    },
    stop(t = 0) {
      if (bad(t)) throw new RangeError(`stop(${t})`);
      // 不循環的素材：播到結尾就斷了，比排好的停止時間早結束（聲音突然斷掉）
      if (this.buffer && !this.loop && this.playbackRate) {
        const end = this.offset + (t - this.t0) * this.playbackRate.value;
        if (end > this.buffer.duration + 0.06) throw new RangeError(`素材不夠長：要播到 ${end.toFixed(2)} 秒，素材只有 ${this.buffer.duration} 秒`);
      }
    },
    ...extra,
  });
  Object.assign(ctx, {
    createGain: () => node({ gain: param(1) }),
    createBiquadFilter: () => node({ type: 'lowpass', frequency: param(350), Q: param(1) }),
    createStereoPanner: () => node({ pan: param(0) }),
    createConvolver: () => node({ buffer: null }),
    createDynamicsCompressor: () => node({ threshold: param(-24), ratio: param(12) }),
    createOscillator: () => source({ type: 'sine', frequency: param(440), detune: param(0) }),
    createBufferSource: () => source({ buffer: null, loop: false, playbackRate: param(1) }),
    createBuffer: (ch, len, sr) => {
      const data = Array.from({ length: ch }, () => new Float32Array(len));
      return { numberOfChannels: ch, length: len, duration: len / sr, getChannelData: (c) => data[c] };
    },
  });
  return ctx;
}

function setup(world) {
  const s = new Sound();
  const ctx = fakeCtx();
  s.start(ctx);
  return { s, ctx };
}

test('每一種事件都播得出來（數字都是正常的）', () => {
  const world = createWorld(5, null, { map: 'asylum' });
  const { s, ctx } = setup(world);
  const p = world.player;
  const at = { x: p.x + 3, y: p.y + 1 };
  const events = [
    ...Object.keys(WEAPONS).map((weapon) => ({ type: 'muzzle', id: p.id, weapon, sx: p.x, sy: p.y, x: p.x, y: p.y })),
    ...Object.keys(WEAPONS).map((weapon) => ({ type: 'muzzle', id: 999, weapon, sx: at.x, sy: at.y, x: at.x, y: at.y, noise: 40 })),
    { type: 'muzzle', id: 999, weapon: 'rifle_ar', sx: p.x + 30, sy: p.y, x: p.x + 30, y: p.y },
    { type: 'muzzle', id: p.id, weapon: 'pistol_old', sx: p.x, sy: p.y, x: p.x, y: p.y, sup: true },
    { type: 'slash', id: p.id, weapon: 'melee_knife', x: p.x, y: p.y },
    { type: 'explode', ...at, radius: 3 }, { type: 'stun', id: 3, ...at }, { type: 'throw', id: 3, ...at, kind: 'frag' },
    { type: 'land', ...at, kind: 'molotov' }, { type: 'land', ...at, kind: 'frag' }, { type: 'flash', ...at, radius: 6 }, { type: 'ignite', ...at, radius: 2 },
    { type: 'blinded', id: p.id, k: 0.7 }, { type: 'fracture', id: p.id, limb: 'leg' }, { type: 'smoke', ...at },
    ...['zombie', 'runner', 'crawler', 'bloater', 'spitter', 'armored', 'screamer', 'dog', 'mistman', 'bear', 'patient', 'mutant', 'director'].flatMap((beast) => [
      { type: 'lunge', id: 5, beast, ...at, angle: 0 }, { type: 'bite', id: 5, beast, ...at, angle: 0, hit: true }, { type: 'bite', id: 5, beast, ...at, angle: 0, hit: false },
    ]),
    { type: 'extractOpen', extract: 'E1', kind: 'train', ...at }, { type: 'extracted', id: p.id },
    { type: 'zround', round: 3 }, { type: 'zround', round: 6, dogs: true }, { type: 'zroundEnd', round: 3 },
    { type: 'zboard', ...at, n: 3 }, { type: 'zboard', ...at, n: 4, fix: true },
    { type: 'zbox', ...at, open: true }, { type: 'zbox', ...at, leave: true }, { type: 'zbox', ...at, arrive: true },
    { type: 'zgun', id: p.id, weapon: 'rifle_ar' }, { type: 'zbuy', id: p.id, ...at }, { type: 'zdoor', door: 'A', ...at, area: '病房區', by: p.id },
    { type: 'zperk', id: p.id, perk: 'jug' }, { type: 'zpower', by: p.id },
    ...['ammo', 'insta', 'double', 'nuke', 'carpenter'].flatMap((kind) => [{ type: 'zdrop', kind, ...at }, { type: 'zpickup', kind, by: p.id }]),
    { type: 'zdog', ...at }, { type: 'zspit', id: 4, ...at }, { type: 'zacid', ...at }, { type: 'zscream', id: 4, ...at }, { type: 'zover', won: 1, round: 50 },
    { type: 'hit', id: 7, by: p.id, damage: 20, headshot: true, ...at }, { type: 'hit', id: p.id, by: 7, damage: 20, melee: true, ...at }, { type: 'hit', id: 7, by: p.id, bounced: true, ...at },
    { type: 'dryfire', id: p.id }, { type: 'reloaded', id: p.id }, { type: 'reveal', id: p.id, rarity: 'legendary' }, { type: 'pickup', id: p.id },
    { type: 'useStart', id: p.id }, { type: 'healed', id: p.id }, { type: 'bleedStart', id: p.id },
    ...['step', 'door', 'reload', 'impact', 'shout', 'generator', 'bark', 'groan', 'shriek', 'roar', 'thud', 'search'].flatMap((kind) => [
      { type: 'noise', noise: { id: 1, ...at, radius: 20, kind, sourceId: 9 } }, { type: 'noise', noise: { id: 2, x: p.x, y: p.y, radius: 8, kind, sourceId: p.id } },
    ]),
    { type: 'noise', noise: { id: 3, ...at, radius: 20, kind: 'groan', sourceId: -1 } },
  ];
  s.handle(events, world);
  assert.ok(ctx.started > 500, `播了 ${ctx.started} 個聲音`);
  // 死掉的聲音：看是誰死的（殭屍模式的殭屍）
  world.zm.timer = 0;
  p.hp = p.maxHp = 1e9;
  skipToRound(world, 10);
  for (let i = 0; i < 60 * 20; i++) stepWorld(world, emptyInput());
  const zs = world.entities.filter((e) => e.horde && !e.dead);
  assert.ok(zs.length);
  s.handle(zs.map((e) => ({ type: 'death', id: e.id, by: p.id, x: p.x + 2, y: p.y })), world);
});

test('真的玩一段殭屍模式（有人開槍、殭屍拆窗戶、咬人、死掉），每一步的事件都播得出來', () => {
  const world = createWorld(17, null, { map: 'asylum' });
  const { s, ctx } = setup(world);
  const p = world.player;
  p.hp = p.maxHp = 1e9;
  world.zm.timer = 0;
  skipToRound(world, 9);
  for (let i = 0; i < 60 * 40; i++) {
    const z = world.entities.find((e) => e.horde && !e.dead && e.zstate === 'in');
    const inp = { ...emptyInput(), aimX: z ? z.x : p.x + 1, aimY: z ? z.y : p.y, fireHeld: Boolean(z), firePressed: i % 10 === 0, reloadPressed: p.weapons[1]?.mag === 0 };
    stepWorld(world, inp);
    s.handle(world.events.splice(0), world);
    ctx.currentTime += 1 / 60;
    s.update(world, 1 / 60, true);
  }
  assert.ok(ctx.started > 200);
});

test('背景音：每張地圖、安全屋、殭屍模式都有一套，換地圖會換；標題畫面淡出', () => {
  for (const map of ['forest', 'mine', 'city', 'asylum']) {
    const world = createWorld(3, null, { map });
    const { s, ctx } = setup(world);
    for (let i = 0; i < 20 * 120; i++) {
      ctx.currentTime += 0.05;
      s.update(world, 0.05, true);
    }
    assert.equal(s.scene.name, sceneOf(world));
    // 生命很低：心跳
    world.player.hp = 10;
    const before = ctx.started;
    for (let i = 0; i < 40; i++) {
      ctx.currentTime += 0.05;
      s.update(world, 0.05, true);
    }
    assert.ok(ctx.started > before, '有心跳');
    s.update(world, 0.05, false);
    assert.equal(s.scene, null, '標題畫面：背景音停掉');
  }
  const home = createSafehouse(newProfile(), 1);
  assert.equal(sceneOf(home), 'safe');
  assert.equal(indoorAt(home, home.player), true);
});

test('在屋子裡、在外面（殘響不一樣）', () => {
  const world = createWorld(3, null, { map: 'asylum' });
  const p = world.player;
  const s0 = ASYLUM_SPAWNS[0];
  p.x = s0.x + 0.5;
  p.y = s0.y + 0.5;
  assert.equal(indoorAt(world, p), true, '大廳裡');
  p.x = 5.5;
  p.y = 40.5;
  assert.equal(indoorAt(world, p), false, '外面的樹林');
});
