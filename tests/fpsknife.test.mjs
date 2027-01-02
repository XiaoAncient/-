// 第一人稱的近戰武器：拿出來的花招、按 Y 檢視、越稀有越花
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GLOW, HANG, bladeBits, meleeGeo } from '../demo/fps/fblades.js';
import { TRICKS, trickBeats, trickPose } from '../demo/fps/ftricks.js';
import { lookAct } from '../demo/fps/flook.js';
import { Hands, inHurry, raiseKind } from '../demo/fps/fhold.js';
import { Parts, drawViewMelee } from '../demo/fps/fmodel.js';
import { createWorld, emptyCmd, step } from '../demo/fps/fsim.js';
import { DRAW, DT } from '../demo/fps/fdata.js';
import { ITEMS, MELEE, RARITY } from '../src/data/items.js';
import { makeItem } from '../src/sim/inventory.js';

const KNIVES = Object.keys(MELEE).filter((id) => /^melee_/.test(id) && !MELEE[id].trainOnly && !MELEE[id].zombieOnly);
const ORDER = Object.keys(RARITY);
const OLD = KNIVES.filter((id) => !MELEE[id].cased); // 原版的七把（1.49.1 多了獵刀、武士刀）
OLD.sort((a, b) => Object.keys(RARITY).indexOf(MELEE[a].rarity) - Object.keys(RARITY).indexOf(MELEE[b].rarity));
KNIVES.sort((a, b) => ORDER.indexOf(MELEE[a].rarity) - ORDER.indexOf(MELEE[b].rarity));
const BASE = { aim: 0, kick: 0, kickYaw: 0, push: 0, bob: 0, move: 0, lower: 0, run: 0, lean: 0, sway: [0, 0], strafe: 0, breath: 0, raise: null };
const show = (id, act, b, w = 1, swing = null) => {
  const out = new Parts();
  const { M } = drawViewMelee(out, id, { ...BASE, raise: act ? { kind: raiseKind({ kind: 'melee', id }), act, a: 1, b, w, len: 1.5 } : null }, swing);
  return { M, list: out.list, K: out.list.find(([n]) => n === `melee.${id}`)[1], palms: out.list.filter(([n]) => n === 'hand.palm').map(([, H]) => H) };
};
const gap = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));

test('第一人稱的刀：原版的七把都有拿出來和檢視的花招，越稀有轉越多圈、做越久、模型越細', () => {
  assert.deepEqual(OLD, ['melee_knife', 'melee_machete', 'melee_hunting', 'melee_axe', 'melee_wrench', 'melee_katana', 'melee_ritual']);
  const geo = meleeGeo();
  const turns = (id, act) => TRICKS[id][act].spin.reduce((t, s) => t + Math.abs(s[3]), 0) + (TRICKS[id][act].fly?.length ?? 0) * 2;
  for (const [k, act] of ['draw', 'look'].entries()) {
    const n = OLD.map((id) => turns(id, act));
    const t = OLD.map((id) => DRAW.melee[id][k]);
    for (let i = 1; i < OLD.length; i++) assert.ok(n[i] >= n[i - 1] && t[i] >= t[i - 1], `${act} ${OLD[i]} ${n} ${t}`);
    assert.ok(n.at(-1) > n[0] * 3 && t.at(-1) > t[0] * 2);
  }
  for (let i = 1; i < OLD.length; i++) assert.ok(geo[OLD[i]].n >= geo[OLD[i - 1]].n, OLD[i]);
  const bits = bladeBits();
  for (const id of OLD) {
    if (GLOW[id]) assert.ok(bits[GLOW[id]].n > 100);
    for (const [name, len] of HANG[id]?.parts ?? []) assert.ok(bits[name].n > 0 && len > 0.005, name);
  }
  assert.ok(GLOW.melee_ritual);
});

test('第一人稱的刀：花招每一格接得起來；離手的時候手是張開的，頭尾都握在手裡', () => {
  for (const id of KNIVES) for (const [k, act] of [[0, 'draw'], [1, 'look']]) {
    const rest = show(id, null, 0);
    const whip = act === 'draw' && DRAW.whip.includes(id); // 甩著拿出來的：開頭就在轉
    const steps = Math.round(DRAW.melee[id][k] * 60);
    let old = whip ? show(id, act, 0) : rest;
    for (let i = 0; i <= steps; i++) {
      const b = i / steps;
      const q = show(id, act, b);
      for (const [n, M] of q.list) assert.ok([...M.o, ...M.r, ...M.u, ...M.f].every(Number.isFinite), `${id} ${act} ${n}`);
      const T = trickPose(id, act, b);
      const pivot = q.K.o.map((v, a) => v + q.K.f[a] * 0.028);
      const was = old.K.o.map((v, a) => v + old.K.f[a] * 0.028);
      assert.ok(gap(pivot, was) < 0.09, `${id} ${act} ${b.toFixed(2)} 刀跳了 ${gap(pivot, was).toFixed(3)}`);
      const dot = Math.min(1, q.K.f.reduce((t, v, a) => t + v * old.K.f[a], 0));
      assert.ok(Math.acos(dot) < 1.15, `${id} ${act} ${b.toFixed(2)} 一格轉了 ${Math.acos(dot).toFixed(2)}`);
      q.palms.forEach((H, n) => old.palms[n] && assert.ok(gap(H.o, old.palms[n].o) < 0.1, `${id} ${act} ${b.toFixed(2)} 第 ${n} 隻手跳了 ${gap(H.o, old.palms[n].o).toFixed(3)}`));
      if (T.fly > 0.01 || Math.abs(T.spin[0]) + Math.abs(T.spin[1]) > 0.35) assert.ok(T.open > 0.4, `${id} ${act} ${b.toFixed(2)} 手還握著刀就在轉`);
      if (q.palms[1] && (T.fly > 0.02 || Math.abs(T.spin[1]) > 0.2)) assert.ok(T.left < 0.2, `${id} ${act} 左手要放開`);
      old = q;
    }
    assert.ok(gap(old.K.o, rest.K.o) < 1e-6 && gap(old.K.f, rest.K.f) < 1e-6, `${id} ${act} 做完回到平常的樣子`);
  }
});

test('第一人稱的刀：花招做到一半揮刀，很快回到手上，中間不會倒轉好幾圈', () => {
  for (const id of KNIVES) for (const b of [0.2, 0.45, 0.6, 0.72, 0.8]) {
    const rest = show(id, null, 0);
    let old = show(id, 'look', b, 1);
    let turned = 0;
    for (let w = 1; w >= 0; w -= 1 / 8) {
      const q = show(id, 'look', b, w);
      turned += Math.acos(Math.min(1, q.K.f.reduce((t, v, a) => t + v * old.K.f[a], 0)));
      old = q;
    }
    assert.ok(turned < Math.PI + 1.6, `${id} ${b} 收回來轉了 ${turned.toFixed(1)}`);
    assert.ok(gap(old.K.o, rest.K.o) < 1e-6);
  }
});

test('第一人稱的刀：真的按鍵拿刀會做花招、按 Y 檢視、揮刀就停；0.2 秒後就能揮，和原版一樣', () => {
  const w = createWorld(7331);
  w.enemies = [];
  w.entities = [w.player];
  const p = w.player;
  for (const id of KNIVES) {
    p.weapons = [makeItem(w, 'smg_compact'), null];
    p.melee = makeItem(w, id);
    Object.assign(p, { slot: 0, swing: null, fireCd: 0 });
    const h = new Hands();
    const item = () => (p.slot === 2 ? { kind: 'melee', id: p.melee.id, it: p.melee } : { kind: 'gun', id: p.gun.id, it: p.gun });
    for (let i = 0; i < 60; i++) step(w, emptyCmd());
    h.pose(item());
    const run = (n, cmd = () => ({}), each = () => {}) => {
      for (let i = 0; i < n; i++) {
        step(w, { ...emptyCmd(), ...cmd(i) });
        h.swap(item(), DT);
        each(h.raise(DT, inHurry(p, false)), i);
      }
    };
    let most = 0;
    let last = 0;
    run(200, (i) => (i ? {} : { slot: 2 }), (r, i) => {
      if (r?.act === 'draw') most = Math.max(most, r.b);
      if (r) last = i;
    });
    assert.ok(most > 0.95, `${id} 花招只做到 ${most}`);
    assert.ok(last * DT > DRAW.melee[id][0], `${id} ${last * DT}`);
    // 按 Y
    h.look();
    let starts = 0;
    most = last = 0;
    run(Math.round(DRAW.melee[id][1] * 60) + 20, undefined, (r, i) => {
      if (r?.start) starts += r.look ? 1 : 9;
      if (r?.act === 'look') most = Math.max(most, r.b);
      if (r) last = i;
    });
    assert.ok(starts === 1 && most > 0.95 && Math.abs(last * DT - DRAW.melee[id][1]) < 0.1, `${id} ${starts} ${most} ${last * DT}`);
    // 檢視到一半揮刀
    h.look();
    run(50);
    run(20, (i) => ({ fire: i < 2, firePressed: i === 0 }), (r, i) => {
      if (i === 1) assert.ok(p.swing, `${id} 馬上就揮`);
      if (i > 12) assert.equal(r, null, `${id} 揮刀的時候花招要停`);
    });
    run(120, undefined, (r) => assert.equal(r, null, '揮完不會接著轉'));
  }
  // 槍按 Y：再檢查一次；換彈、瞄準的時候不行
  p.slot = 0;
  const h = new Hands();
  const gun = { kind: 'gun', id: p.gun.id, it: p.gun };
  h.pose(gun);
  h.look();
  assert.equal(h.raise(DT, true), null);
  assert.equal(h.raise(DT, false), null, '急著用槍的時候按 Y 不算');
  h.look();
  const r = h.raise(DT, false);
  assert.ok(r.start && r.look && r.act === lookAct('smg_compact'));
});

test('第一人稱的刀：花招的聲音對得上動作，說明寫了 Y', () => {
  for (const id of KNIVES) for (const act of ['draw', 'look']) {
    const beats = trickBeats(id, act);
    assert.ok(beats.length >= 1 && beats.every(([t]) => t > 0 && t < 1), id);
    for (const [t, what] of beats) if (what === 'catch') assert.ok(trickPose(id, act, Math.min(1, t + 0.02)).fly < 0.03, `${id} ${act} 接住的時候刀要在手上`);
    if (id === 'melee_ritual') assert.ok(beats.some(([, k]) => k === 'flick'));
  }
  const html = fs.readFileSync(new URL('../demo/fps.html', import.meta.url), 'utf8');
  assert.ok(html.includes('<kbd>Y</kbd> 檢視'));
  assert.ok(KNIVES.every((id) => ITEMS[id].cat === 'melee'));
});

test('第一人稱：手腕不會折過頭。每一把刀拿著、拿出來、檢視、揮，手掌和前臂都接得順', () => {
  const bend = (list) => {
    const [palm, arm] = ['hand.palm', 'sleeve'].map((k) => list.filter(([n]) => n === k).map(([, M]) => M.f));
    return palm.map((f, i) => (Math.acos(Math.min(1, f.reduce((t, v, a) => t + v * arm[i][a], 0) / Math.hypot(...arm[i]))) * 180) / Math.PI);
  };
  const ok = (list, max, what) => bend(list).forEach((d, i) => assert.ok(d < max, `${what} 第 ${i} 隻手折了 ${d.toFixed(0)} 度`));
  for (const id of KNIVES) {
    ok(show(id, null, 0).list, 40, `${id} 平常`);
    for (let i = 0; i <= 80; i++) {
      for (const act of ['draw', 'look']) ok(show(id, act, i / 80).list, 50, `${id} ${act} ${i / 80}`);
      ok(show(id, null, 0, 1, { t: (i / 80) * 0.5, windup: 0.15, recover: 0.35 }).list, 50, `${id} 揮 ${i / 80}`);
      const out = new Parts();
      drawViewMelee(out, id, { ...BASE, raise: { kind: raiseKind({ kind: 'melee', id }), act: 'draw', a: i / 80, b: 0, w: 1, len: 1 } });
      ok(out.list, 50, `${id} 拿起來 ${i / 80}`);
    }
  }
});

test('稀有的刀是甩著拿出來的：從畫面外面就開始轉，進畫面的時候還在轉；急著揮的時候不會快轉、馬上回到手上', () => {
  const RARE = KNIVES.filter((id) => id === 'melee_ritual' || ITEMS[id].rarity === 'legendary');
  assert.deepEqual([...DRAW.whip].sort(), RARE.sort());
  const item = (id) => ({ kind: 'melee', id, it: { uid: 7, id } });
  const pose = (id, r) => {
    const out = new Parts();
    drawViewMelee(out, id, { ...BASE, raise: r });
    const of = (n) => out.list.find(([k]) => k === n)?.[1];
    return { K: of(`melee.${id}`), blade: of('melee.fly_blade') ?? of(`melee.${id}`), list: out.list };
  };
  // 轉了多少：往前翻看刀尖，繞著柄轉（暗影雙匕）看刀背
  const turn = (a, b) => Math.max(...['f', 'u'].map((x) => Math.acos(Math.max(-1, Math.min(1, a[x].reduce((t, v, k) => t + v * b[x][k], 0) / (Math.hypot(...a[x]) * Math.hypot(...b[x])))))));
  for (const id of KNIVES) {
    const h = new Hands();
    h.swap(item(id), DT);
    let r = h.raise(DT, false);
    let old = pose(id, r);
    let spun = 0;
    let frames = 0;
    while (r.a < 1) {
      r = h.raise(DT, false);
      const q = pose(id, r);
      spun += turn(q.blade, old.blade);
      assert.ok(turn(q.K, old.K) < 1.25, `${id} 一格轉太多 ${turn(q.K, old.K).toFixed(2)}`);
      if (r.b > 0) frames++;
      old = q;
    }
    if (RARE.includes(id)) assert.ok(frames >= 24 && spun > Math.PI * 1.5, `${id} 拿起來的時候只轉了 ${spun.toFixed(1)}`);
    else assert.ok(frames < 6, id);
  }
  // 甩到一半揮刀
  for (const id of RARE) for (const n of [4, 9, 16, 22]) {
    const h = new Hands();
    h.swap(item(id), DT);
    for (let i = 0; i < n; i++) h.raise(DT, false);
    let r = h.raise(DT, true);
    let old = pose(id, r);
    let i = 0;
    for (; i < 60; i++) {
      r = h.raise(DT, true);
      const q = pose(id, r);
      assert.ok(turn(q.K, old.K) < 1.25, `${id} ${n} 收回來一格轉了 ${turn(q.K, old.K).toFixed(2)}`);
      old = q;
      if (!r) break;
    }
    assert.ok(i < 16, `${id} ${n} 收了 ${i} 格`);
  }
});
