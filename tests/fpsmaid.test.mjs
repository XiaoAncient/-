// 第一人稱：安全屋的女僕吳小刻（模型 fmaid.js、台詞 fmaidtalk.js、規則 fsim.js、存檔 fcamp.js）
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createSafe, createWorld, emptyCmd, facingThing, step } from '../demo/fps/fsim.js';
import { MAID } from '../demo/fps/fdata.js';
import { Maid, readMaid } from '../demo/fps/fmaid.js';
import { BOW, BYE, CHAT, CHECKS, HELLO, MaidTalk, READY, cleanMaid } from '../demo/fps/fmaidtalk.js';
import { promptText } from '../demo/fps/fhud.js';
import { newProfile } from '../src/sim/profile.js';
import { blockedBy } from '../demo/fps/fsolid.js';

const json = JSON.parse(fs.readFileSync(new URL('../assets/fps/maid.json', import.meta.url), 'utf8'));
const raw = Buffer.from(typeof json === 'string' ? json : json.data, 'base64');
const model = readMaid(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
const STILL = { dx: 1.5, dy: 0, high: 1.6, see: true };
const len = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const run = (m, sec, o, each) => {
  const out = [];
  for (let t = 0; t < sec; t += 1 / 60) {
    const r = m.update(1 / 60, { ...STILL, ...o });
    if (r) out.push(r);
    each?.(m);
  }
  return out;
};
const calm = () => new Maid(model, () => 0.5);

test('吳小刻的模型：點、三角形、骨頭都對得上，面數在安全屋放得下', () => {
  assert.ok(model.m / 3 > 25000 && model.m / 3 < 34000, `${model.m / 3} 面`);
  assert.ok(model.bones.length <= 64);
  for (const i of model.index) assert.ok(i < model.n);
  for (let i = 0; i < model.n; i++) {
    const at = i * model.stride;
    let sum = 0;
    for (let k = 0; k < 4; k++) {
      assert.ok(model.verts[at + 16 + k] < model.bones.length);
      sum += model.verts[at + 20 + k];
    }
    assert.equal(sum, 255, `第 ${i} 點的權重`);
  }
  for (const k of ['blink', 'a', ...MAID.moods]) assert.ok(model.morphs[k] || k === 'glad', `表情 ${k}`);
  for (const { ids } of Object.values(model.morphs)) for (const i of ids) assert.ok(i < model.face);
});

test('吳小刻的動作：每種手勢、鞠躬、轉身，手不會變長、手肘手腕不會折壞，裙子頭髮不會飛走', () => {
  const m = calm();
  const { rig } = m;
  const N = rig.names;
  const check = () => {
    for (const v of rig.out) assert.ok(Number.isFinite(v));
    for (const s of 'LR') {
      const [a, b, c] = ['arm', 'elbow', 'hand'].map((n) => rig.O[N[n + s]]);
      assert.ok(Math.abs(len(a, b) - rig.arm[s].up) < 1e-3, '上臂');
      assert.ok(Math.abs(len(b, c) - rig.arm[s].low) < 1e-3, '前臂');
      // 手掌和前臂差幾度
      const [E, H] = [rig.R[N[`elbow${s}`]], rig.R[N[`hand${s}`]]];
      const cos = ([0, 1, 2, 3, 4, 5, 6, 7, 8].reduce((q, i) => q + E[i] * H[i], 0) - 1) / 2;
      assert.ok(cos > Math.cos(1), '手腕彎太多');
    }
    for (const c of rig.chains) c.at.forEach((p, k) => {
      if (k) assert.ok(Math.abs(len(p, c.at[k - 1]) - c.long[k - 1]) < 1e-3, '布變長了');
      const o = rig.O[c.from + Math.min(k, c.n - 1)];
      assert.ok(len(p, c.pts[k]) < 0.6, `${c.kind} 飛走了 ${o}`);
    });
  };
  for (const pose of Object.keys(MAID.poses)) run(m, 1, { talk: true, loud: true, pose }, () => (rig.pack(), check()));
  m.bow = 0;
  run(m, 1.7, {}, () => (rig.pack(), check()));
  run(m, 2.5, { dx: -1.5 }, () => (rig.pack(), check())); // 走到她背後
});

test('吳小刻站著不動的時候，裙子和頭髮只有輕輕飄，不會抖', () => {
  const m = calm();
  run(m, 3, {});
  const ends = () => m.rig.chains.map((c) => [...c.at.at(-1)]);
  let [was, v] = [ends(), null];
  let [fast, jerk] = [0, 0];
  run(m, 4, {}, () => {
    const now = ends();
    const nv = now.map((p, i) => p.map((q, a) => (q - was[i][a]) * 60));
    nv.forEach((q, i) => {
      fast = Math.max(fast, Math.hypot(...q));
      if (v) jerk = Math.max(jerk, Math.hypot(...q.map((x, a) => x - v[i][a])));
    });
    [was, v] = [now, nv];
  });
  assert.ok(fast < 0.06, `一秒動 ${fast.toFixed(3)} 公尺`);
  assert.ok(jerk < 0.01, `抖 ${jerk.toFixed(4)}`);
});

test('吳小刻：走近看得到才鞠躬，一次就好；會轉過來看你；會眨眼；說話嘴巴會動', () => {
  const m = calm();
  assert.deepEqual(run(m, 1, { dx: 5 }), []); // 還太遠
  assert.deepEqual(run(m, 1, { dx: 2, see: false }), []); // 隔著牆
  assert.deepEqual(run(m, 6, { dx: 2 }), ['bow']);
  assert.deepEqual(run(m, 4, { dx: 7 }), []); // 走開一下又回來：不會一直鞠躬
  assert.deepEqual(run(m, 3, { dx: 2 }), []);
  run(m, MAID.again, { dx: 9 });
  assert.deepEqual(run(m, 3, { dx: 2 }), ['bow']);
  run(m, 3, { dx: 0, dy: -2 });
  assert.ok(Math.abs(m.yaw + Math.PI / 2) < 0.6, `臉朝 ${m.yaw}`);
  run(m, 8, { dx: 9 });
  assert.ok(Math.abs(m.yaw) < 0.1, '你走了就轉回去');
  let shut = 0;
  let mouth = 0;
  run(m, 8, {}, () => (shut = Math.max(shut, m.faceNow.blink)));
  assert.ok(shut > 0.9);
  run(m, 1, { talk: true, loud: true }, () => (mouth = Math.max(mouth, m.faceNow.a)));
  assert.ok(mouth > 0.4);
  run(m, 1, { talk: true });
  assert.ok(m.faceNow.a < 0.02, '說完嘴巴要閉起來');
  // 表情只改臉，閉上就回到原本的樣子
  const first = m.face.bytes.slice();
  m.face.set({ smile: 1 });
  assert.notDeepEqual(m.face.bytes, first);
  m.face.set({});
  m.face.set({ blink: 1 });
  m.face.set({});
  assert.deepEqual(new Uint16Array(m.face.bytes.buffer), m.face.base);
});

test('安全屋：站的地方沒有東西，走近按 F 可以跟她說話，走不進她身體裡，其他家具照舊按得到', () => {
  const w = createSafe(newProfile());
  const p = w.player;
  const { maid } = w;
  assert.ok(!blockedBy(w, maid.x, maid.y, 0.35));
  const stand = (d, a = 0) => Object.assign(p, { x: maid.x + d, px: maid.x + d, y: maid.y, py: maid.y, angle: Math.PI + a, pangle: Math.PI + a });
  stand(1.5);
  assert.equal(facingThing(w, p).kind, 'maid');
  assert.equal(promptText(facingThing(w, p)), 'F　和吳小刻說話');
  stand(1.5, 1.6); // 沒有看她
  assert.notEqual(facingThing(w, p)?.kind, 'maid');
  stand(MAID.talk + 0.5);
  assert.notEqual(facingThing(w, p)?.kind, 'maid');
  stand(1.5);
  const said = [];
  step(w, { ...emptyCmd(), yaw: Math.PI, use: true });
  said.push(...w.out.splice(0));
  assert.ok(said.some((e) => e.type === 'ui' && e.ui === 'maid' && e.to === p.id));
  for (let i = 0; i < 180; i++) {
    step(w, { ...emptyCmd(), yaw: Math.PI, fwd: 1 });
    assert.ok(Math.hypot(p.x - maid.x, p.y - maid.y) >= MAID.r - 1e-6, '走進她身體裡了');
  }
  assert.equal(createWorld(3).maid, undefined); // 出發到地圖就沒有她
});

const moods = new Set(MAID.moods);
const line = ([mood, pose, text], where) => {
  assert.ok(moods.has(mood), `${where} 表情 ${mood}`);
  assert.ok(MAID.poses[pose], `${where} 手勢 ${pose}`);
  assert.ok(text.length > 3 && text.length <= 78, `${where} 太長或太短：${text.length} ${text}`);
  assert.ok(!/<|undefined|NaN|\{/.test(text), text);
};

test('吳小刻的台詞：表情手勢都有、放得進對話框、沒有重複的', () => {
  const all = [];
  for (const h of HELLO) for (const s of h.say) {
    line([s[0], s[1], s[2].replace(/\{\w+\}/g, '3')], '打招呼');
    all.push(s[2]);
  }
  for (const c of CHAT) {
    for (const s of [c.say, ...c.back]) line(s, '閒聊');
    assert.equal(c.me.length, c.back.length);
    for (const m of c.me) assert.ok(m.length <= 9, `選項太長：${m}`);
    all.push(c.say[2], ...c.back.map((b) => b[2]));
  }
  for (const s of READY) line(s, '可以出門');
  all.push(...READY.map((s) => s[2]), ...BYE, ...Object.values(BOW).flat());
  assert.equal(new Set(all).size, all.length);
  assert.ok(CHAT.length >= 15);
});

test('吳小刻：打招呼看你上一局怎麼了，同一局只說一次；閒聊全部聊完才會重複', () => {
  const t = new MaidTalk(() => 0);
  const p = newProfile();
  p.money = 20000;
  const from = (h) => HELLO.findIndex((q) => q.say.some((s) => s[2].slice(0, 5) === h[2].slice(0, 5) || s[2].replace(/\{\w+\}/, '\u0000').split('\u0000').at(-1) === h[2].slice(-s[2].replace(/\{\w+\}/, '\u0000').split('\u0000').at(-1).length)));
  assert.equal(from(t.hello(p)), 0); // 第一次見面
  assert.equal(p.maid.met, true);
  const usual = from(t.hello(p));
  assert.equal(usual, HELLO.length - 1);
  t.raid(false, 0);
  assert.equal(from(t.hello(p)), 2);
  assert.equal(from(t.hello(p)), usual);
  t.raid(false, 0);
  t.raid(false, 0);
  assert.match(t.hello(p)[2], /3 次/);
  t.raid(true, 8);
  assert.match(t.hello(p)[2], /8 個/);
  t.raid(true, 1);
  assert.equal(from(t.hello(p)), 4);
  p.money = 100;
  assert.equal(from(t.hello(p)), 5);
  const seen = new Set(CHAT.map(() => t.chat(p).say[2]));
  assert.equal(seen.size, CHAT.length);
  assert.equal(p.maid.talks, CHAT.length);
});

test('吳小刻：「我這樣可以出門嗎？」照身上真的有的東西挑毛病', () => {
  const t = new MaidTalk(() => 0);
  const gun = { id: 'pistol_old' };
  const L = { weapons: [], melee: null, armor: null, helmet: null, backpack: null, inv: [], secure: [] };
  const p = { loadout: L };
  const at = () => CHECKS.findIndex((c) => c.bad(L));
  const says = [];
  const say = () => says.push(t.check(p)[2]);
  assert.equal(at(), 0); say();
  L.melee = { id: 'melee_knife' };
  assert.equal(at(), 1); say();
  L.weapons = [null, gun];
  assert.equal(at(), 2); say();
  assert.match(says.at(-1), /老舊手槍/);
  L.inv = [{ id: 'ammo_9mm', n: 16 }];
  assert.equal(at(), 3); say();
  L.secure = [{ id: 'med_bandage', n: 2 }];
  assert.equal(at(), 4); say();
  L.armor = { id: 'armor_police', dur: 10, max: 60 };
  assert.equal(at(), 5); say();
  L.armor.dur = 50;
  assert.equal(at(), 6); say();
  L.inv.push({ id: 'med_splint', n: 1 });
  assert.equal(at(), 7); say();
  L.helmet = { id: 'helmet_police', dur: 30, max: 30 };
  assert.equal(at(), -1); say();
  says.forEach((s) => line(['stare', 'fold', s], '檢查'));
  assert.equal(new Set(says).size, 9);
});

test('存檔：吳小刻的資料跟著存，舊存檔、被亂改的都讀得進來', () => {
  assert.deepEqual(cleanMaid(undefined), { met: false, talks: 0, like: 0 });
  assert.deepEqual(cleanMaid({ met: 'yes', talks: -3, like: 1e9 }), { met: false, talks: 0, like: 100 });
  assert.deepEqual(cleanMaid({ met: true, talks: 12, like: 3.5, x: 1 }), { met: true, talks: 12, like: 3.5 });
  assert.deepEqual(cleanMaid({ talks: 1.5, like: NaN }), { met: false, talks: 0, like: 0 });
});
