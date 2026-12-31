import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createWorld, step, emptyCmd, lampOf, placeName } from '../demo/fps/fsim.js';
import { DT, FREE_KIT, SEWER_H, SHAPES, STACKS, TUNE } from '../demo/fps/fdata.js';
import { CITY_OUTFITS } from '../demo/fps/fcityfoe.js';
import { visitors } from '../demo/fps/fcity.js';
import { insideSolid } from '../demo/fps/fsolid.js';
import { floorOf, stackCity, streetPos } from '../demo/fps/fstack.js';
import { headOf, rayBody, rayWorld } from '../demo/fps/fray.js';
import { sceneOf, underground } from '../demo/fps/fambience.js';
import { BEASTS, Sfx, soundFiles, voiceFile } from '../demo/fps/faudio.js';
import { extractInfo, promptText, wayTo } from '../demo/fps/fhud.js';
import { rippleOf } from '../demo/fps/fripple.js';
import { notesOf } from '../demo/fps/fshop.js';
import { FpsHost, wants } from '../demo/fps/fhost.js';
import { Mirror } from '../demo/fps/fmirror.js';
import { cleanEvent, packEvent } from '../demo/fps/fproto.js';
import { applyMapChanges, createMirror } from '../src/net/client.js';
import { GAME_VERSION } from '../src/config.js';
import { NET } from '../demo/fps/fdata.js';
import { MAPS } from '../src/data/maps.js';
import { extractDefs, extractStatus } from '../src/sim/raid.js';
import { createWorld as createRaid } from '../src/sim/world.js';
import { inSewer, zoneOf } from '../src/sim/zones.js';
import { sewerPowered } from '../src/sim/power.js';
import { emitNoise } from '../src/sim/noise.js';
import { makeItem } from '../src/sim/inventory.js';
import { B } from '../src/sim/tiles.js';
import { BEASTS as MOVES4 } from '../demo/fps/fbeast.js';

// 第一人稱的市區（demo/fps/fcity.js、fcityfoe.js）：地圖、敵人和原版一樣；大樓、樓梯、下水道、電閘、直升機、船；十種新敵人

const city = (seed = 7331, o = {}) => createWorld(seed, { map: 'city', ...o });
const run = (w, sec, cmd = {}) => {
  const got = [];
  for (let i = 0; i < sec / DT; i++) {
    step(w, { ...emptyCmd(), ...cmd });
    got.push(...w.out.splice(0));
  }
  return got;
};
const alone = (w) => {
  w.entities = w.entities.filter((e) => e.kind !== 'npc');
  w.enemies = [];
};
const go = (w, x, y) => Object.assign(w.player, { x, y, px: x, py: y, vx: 0, vy: 0 });
// 站到門口、面向門，按一下 F
const enter = (w, p) => {
  go(w, p.ax, p.ay);
  w.player.portalT = -9;
  return run(w, DT, { yaw: Math.atan2(p.y + 0.5 - p.ay, p.x + 0.5 - p.ax), use: true });
};
// 從樓梯口走上一層樓
const upstairs = (w, W, on = run) => {
  const away = W.dir > 0 ? Math.PI / 2 : -Math.PI / 2;
  on(w, (W.run + 1.2) / 2.2, { yaw: away, fwd: 1 });
  on(w, 1.7, { yaw: 0, fwd: 1 });
  on(w, (W.run + 1.6) / 2.2, { yaw: -away, fwd: 1 });
};
const zone = (w) => zoneOf(w, w.player.x, w.player.y);

test('第一人稱市區：除了大樓，地圖和原版同一局一模一樣；箱子裡的東西、敵人、撤離點全部一樣，十種新敵人都有', () => {
  const [a, b] = [city(), createRaid(7331, null, { map: 'city', loadout: FREE_KIT })];
  // 大樓（街上的外殼、右邊那一塊的每一層）改過，其他一格都不能差
  const tower = (x, y) => [...b.zones, ...b.buildings.filter((q) => !q.inside)].some((z) => (STACKS[z.building ?? z.name]) && x >= z.x && y >= z.y && x < z.x + z.w && y < z.y + z.h);
  let off = 0;
  for (let y = 0; y < b.map.h; y++) for (let x = 0; x < b.map.w; x++) if (a.map.getBlock(x, y) !== b.map.getBlock(x, y) && !tower(x, y)) off++;
  assert.equal(off, 0);
  assert.deepEqual(a.containers.map((c) => c.items.filter((i) => i.id !== 'loot_gabenbox')), b.containers.map((c) => c.items));
  const foes = (w) => w.entities.filter((e) => e.kind === 'npc').map((e) => [e.type, e.hp]);
  assert.deepEqual(foes(a), foes(b));
  const [p, q] = [a, b].map((w) => w.entities.filter((e) => e.kind === 'npc'));
  p.forEach((e, i) => {
    const here = floorOf(a, e.x, e.y);
    const d = here && !here.f ? { x: here.stack.x, y: here.stack.y } : null;
    const was = b.zones[zoneOf(b, q[i].x, q[i].y) - 1];
    if (d) assert.deepEqual([e.x - d.x, e.y - d.y], [q[i].x - was.x, q[i].y - was.y], '1 樓的人跟著搬到街上');
    else assert.deepEqual([e.x, e.y], [q[i].x, q[i].y]);
  });
  for (const t of ['elite', 'commander', 'sniperboss', 'director', 'patient', 'mutant', 'sewerhunter', 'sewerpouncer', 'sewerlurker', 'sewerboss']) assert.ok(a.enemies.some((e) => e.type === t), t);
  assert.deepEqual(a.raid.extracts.map((x) => x.id), MAPS.city.extracts.map((x) => x.id));
  assert.ok(notesOf('city').some((t) => /人孔/.test(t)) && notesOf('city').every((t) => !t.includes('按 E')));
});

test('第一人稱市區：捷運的樓梯、下水道的鐵梯按 F 都走得過去，站的地方不會卡在東西裡面；大樓不用按 F', () => {
  const w = city();
  alone(w);
  const { player: p } = w;
  p.hp = p.maxHp = 1e6;
  let n = 0;
  for (const q of w.portals) {
    if (q.stack) {
      assert.ok(!w.portalAt.has(q.y * w.map.w + q.x), '大樓的門、樓梯用走的');
      continue;
    }
    if (q.kind === 'manhole' && q.zone === 0) continue;
    const got = enter(w, q);
    const to = w.portals[q.link];
    assert.equal(zone(w), to.zone, `${q.label} ${q.x},${q.y}`);
    assert.ok(got.some((e) => e.type === 'portal' && e.me && e.kind === q.kind), q.label);
    assert.ok(!insideSolid(w, p.x, p.y, 0.3) && !insideSolid(w, p.x, p.y, 1.2), `${q.label} 出來卡住`);
    // 背對著門：往前走得動
    const [x, y] = [p.x, p.y];
    run(w, 0.5, { yaw: Math.atan2(to.ay - to.y - 0.5, to.ax - to.x - 0.5), fwd: 1 });
    assert.ok(Math.hypot(p.x - x, p.y - y) > 0.4, `${q.label} 出來走不動 ${x},${y}`);
    n++;
  }
  assert.ok(n >= 5, String(n));
});

test('第一人稱市區：從大街一路走樓梯到公司大樓屋頂，不用按 F；撤離點的箭頭會指樓梯', () => {
  const w = city();
  alone(w);
  const { player: p } = w;
  const heli = extractDefs(w).find((e) => e.type === 'timed');
  const s = w.stacks.find((q) => q.name === 'tower');
  go(w, s.x + 14.5, s.y + s.h + 0.7);
  run(w, DT, { yaw: -Math.PI / 2, use: true }); // 打開大門
  run(w, 0.6);
  run(w, 0.8, { yaw: -Math.PI / 2, fwd: 1 });
  assert.match(placeName(w), /公司大樓 1 樓/);
  assert.equal(zone(w), 0, '一樓就在街上');
  for (let f = 0; f < 3; f++) {
    const W = s.wells[f];
    go(w, W.x + 0.5, W.edge - W.dir * 0.6);
    const way = wayTo(w, p, heli);
    assert.ok(Math.abs(p.x + way.x - W.x - 0.5) < 0.6 && Math.abs(p.y + way.y - W.edge) < W.run + 1, '指向樓梯');
    upstairs(w, W);
    assert.equal(floorOf(w, p.x, p.y).f, f + 1);
  }
  assert.equal(zone(w), zoneOf(w, heli.x, heli.y));
  assert.match(placeName(w), /屋頂|公司大樓/);
});

test('第一人稱市區：人孔要鑰匙，打開之後鑰匙用掉；進下水道時間重新算', () => {
  const w = city();
  alone(w);
  const hole = w.portals.find((q) => q.kind === 'manhole' && q.zone === 0);
  enter(w, hole);
  assert.equal(zone(w), 0, '沒有鑰匙下不去');
  w.player.inv.push(makeItem(w, 'key_sewer', 1));
  const got = enter(w, hole);
  assert.ok(inSewer(w, w.player.x, w.player.y));
  assert.ok(got.some((e) => e.type === 'unlock'));
  assert.ok(!w.player.inv.some((i) => i.id === 'key_sewer'));
  run(w, 0.2);
  assert.ok(w.raid.clockAt > 0);
});

test('第一人稱市區：按住 F 三秒拉下電閘，下水道有電、排水口開；放開要重來', () => {
  const w = city();
  alone(w);
  const { breaker: b, player: p } = w;
  const at = [[0, 1.2], [0, -1.2], [1.2, 0], [-1.2, 0]].map(([x, y]) => [b.x + 0.5 + x, b.y + 0.5 + y]).find(([x, y]) => !insideSolid(w, x, y, 0.5));
  go(w, ...at);
  const cmd = { yaw: Math.atan2(b.y + 0.5 - p.y, b.x + 0.5 - p.x), useHeld: true };
  const out = extractDefs(w).findIndex((e) => e.type === 'power');
  assert.match(extractInfo(w, out).text, /電閘/);
  run(w, 2, cmd);
  assert.ok(w.raid.pull > 1.8);
  run(w, 0.2);
  assert.equal(w.raid.pull, 0, '放開就要重來');
  const got = run(w, 3.2, cmd);
  assert.ok(sewerPowered(w) && got.some((e) => e.type === 'powerOn'));
  assert.ok(got.filter((e) => e.type === 'noise' && e.kind === 'breaker' && !e.echo).length >= 4, '很吵');
  assert.equal(extractStatus(w, out).state, 'open');
});

test('第一人稱市區：下水道很暗，夜視儀不用燈也看得和街上一樣遠', () => {
  const w = city();
  const { player: p } = w;
  const s = w.zones.find((z) => z.building === 'sewer');
  const street = lampOf(p, w).range;
  const hole = w.portals.find((q) => zoneOf(w, q.ax, q.ay) === w.zones.indexOf(s) + 1);
  go(w, hole.ax, hole.ay);
  assert.ok(lampOf(p, w).range < street * 0.3, '沒有燈');
  p.helmet = { ...makeItem(w, 'helmet_military', 1), att: { nvg: 'att_nvg' } };
  const nv = lampOf({ ...p, lamp: false }, w);
  const has = lampOf(p, w).range;
  assert.ok(has >= street * 0.95 && nv.range >= street * 0.95, `${has} ${nv.range} ${street}`);
});

test('第一人稱市區：直升機最後五分鐘、船在時間到之前開過來，走了就看不到', () => {
  const w = city();
  const defs = extractDefs(w);
  const heli = defs.findIndex((e) => e.type === 'timed');
  const boat = defs.find((e) => e.type === 'train');
  assert.equal(visitors(w, 0).length, 0, '一開始都不在');
  w.time = boat.windows[0][0] + 10;
  assert.deepEqual(visitors(w, w.time).map((v) => v.list[0][0]), ['city.boat']);
  w.time = extractStatus(w, heli).at - 8;
  const come = visitors(w, w.time).find((v) => v.heli);
  assert.ok(come.z > 6, '還在天上');
  w.time += 9;
  alone(w);
  run(w, DT);
  const here = visitors(w, w.time).find((v) => v.heli);
  assert.ok(here.z < 5 && here.list.some(([n]) => n === 'city.rope'), '停好了，放繩梯');
  assert.equal(here.zone, zoneOf(w, defs[heli].x, defs[heli].y));
});

test('第一人稱市區：新敵人看到的頭在哪裡就打得到哪裡，每一種的樣子不一樣', () => {
  assert.equal(new Set(Object.values(CITY_OUTFITS).map((o) => JSON.stringify(o, (_, v) => (typeof v === 'function' ? String(v) : v)))).size, Object.keys(CITY_OUTFITS).length);
  const w = city();
  for (const t of ['elite', 'commander', 'sniperboss', 'director', 'patient', 'mutant', 'sewerhunter', 'sewerpouncer', 'sewerlurker', 'sewerboss']) {
    const e = w.enemies.find((q) => q.type === t);
    run(w, DT);
    const h = headOf(e);
    const from = { x: h.x + Math.cos(e.yaw) * 5, y: h.y + Math.sin(e.yaw) * 5, z: h.z };
    const hit = rayBody(e, from, { x: -Math.cos(e.yaw), y: -Math.sin(e.yaw), z: 0 }, 9);
    assert.ok(hit?.head, `${t} 正面瞄頭`);
    if (SHAPES[t]?.scale) assert.ok(h.z > 0.5, t);
  }
});

test('第一人稱市區：汙水巨獸有人的 1.5 倍高，打得到的範圍一樣大；下水道夠高，人走不進牠的身體', () => {
  const w = city();
  const e = w.enemies.find((q) => q.type === 'sewerboss');
  const geo = Object.fromEntries(Object.entries(MOVES4.sewerboss[3]()).map(([k, g]) => [`sewerboss.${k}`, g]));
  const top = (strike) => {
    let m = 0;
    MOVES4.sewerboss[2]({ add: (n, J) => {
      for (let i = 0, g = geo[n]; i < g.n; i++) m = Math.max(m, J.o[1] + J.r[1] * g.f[i * 8] + J.u[1] * g.f[i * 8 + 1] + J.f[1] * g.f[i * 8 + 2]);
    } }, e, 1, MOVES4.sewerboss[0](e), strike);
    return m;
  };
  run(w, DT);
  Object.assign(e, { walk: 0, pwalk: 0, back: 0, pback: 0 });
  assert.ok(Math.abs(top(null) - 1.8 * 1.5) < 0.08, `${top(null)}`);
  let high = 0;
  for (let t = 0; t < 1.2; t += 0.02) high = Math.max(high, top(t));
  assert.ok(high < SEWER_H - 0.2, `站起來 ${high}`);
  // 天花板、牆真的有那麼高，打得到的範圍跟著大
  const up = rayWorld(w, { x: e.x, y: e.y, z: 1 }, { x: 0, y: 0, z: 1 }, 20, 'bullet');
  assert.ok(Math.abs(up.t + 1 - SEWER_H) < 1e-9);
  assert.equal(rayWorld(w, { x: e.x, y: e.y, z: 3.6 }, { x: 1, y: 0, z: 0 }, 60, 'bullet').b, B.WALL);
  const side = (z) => rayBody(e, { x: e.x - Math.sin(e.yaw) * 6, y: e.y + Math.cos(e.yaw) * 6, z }, { x: Math.sin(e.yaw), y: -Math.cos(e.yaw), z: 0 }, 9);
  assert.ok(side(2.4) && !side(2.9));
  // 從旁邊走過去會被擋在身體外面
  e.frozen = true;
  const p = w.player;
  const yaw = e.yaw - Math.PI / 2;
  Object.assign(p, { x: e.x - Math.sin(e.yaw) * 3, y: e.y + Math.cos(e.yaw) * 3 });
  Object.assign(p, { px: p.x, py: p.y });
  p.hp = p.maxHp = 1e6;
  let near = 9;
  for (let i = 0; i < 120; i++) {
    step(w, { ...emptyCmd(), fwd: 1, yaw });
    near = Math.min(near, Math.hypot(p.x - e.x, p.y - e.y));
  }
  assert.ok(near > SHAPES.sewerboss.r + 0.1, `${near}`);
});

test('第一人稱市區：每一種新敵人都有聲音；會說話的錄音都在，Boss 固定一個人', () => {
  const have = new Set(soundFiles());
  for (const [kind, line, n] of [['elite', 'spot', 2], ['elite', 'reload', 1], ['commander', 'spot', 2], ['commander', 'die', 1], ['sniperboss', 'lost', 1], ['sniperboss', 'kill', 2], ['director', 'spot', 2], ['director', 'hurt', 1]]) {
    for (let v = 0; v < n; v++) for (let id = 0; id < 4; id++) {
      const f = voiceFile(id, kind, line, v);
      assert.ok(have.has(f) && fs.existsSync(new URL(`../assets/fps-audio/${f}.mp3`, import.meta.url)), `${kind} ${line} ${f}`);
    }
  }
  for (const boss of ['commander', 'sniperboss', 'director']) assert.equal(new Set([0, 1, 2, 3].map((id) => voiceFile(id, boss, 'spot', 0))).size, 1, boss);
  assert.equal(new Set([0, 1, 2, 3].map((id) => voiceFile(id, 'elite', 'spot', 1))).size, 4);
  for (const k of ['patient', 'mutant', 'sewerhunter', 'sewerpouncer', 'sewerlurker', 'sewerboss']) for (const m of ['idle', 'alert', 'death']) assert.ok(BEASTS[k][m], `${k} ${m}`);
});

test('第一人稱市區：別的樓層的聲音從正上方、正下方傳過來，悶悶的；自己的回音不再聽一次', () => {
  const w = city();
  alone(w);
  const up = w.zones.find((z) => z.building === 'tower' && z.floor === 1);
  const foe = { id: 777, kind: 'npc', type: 'elite', gun: { id: 'rifle_556' } };
  w.byId.set(777, foe);
  const st = w.stacks.find((q) => q.name === 'tower');
  go(w, st.x + 10, st.y + 12);
  emitNoise(w, up.x + 5, up.y + 5, 60, 'gun', 777);
  const heard = run(w, DT).filter((e) => e.type === 'heard' && e.kind === 'gun');
  const here = heard.filter((e) => zoneOf(w, e.x, e.y) === zone(w));
  assert.ok(here.length === 1 && here[0].echo && here[0].r === 30, JSON.stringify(heard));
  assert.ok(Math.hypot(here[0].x - st.x - 5, here[0].y - st.y - 5) < 1e-9 && here[0].dz === st.floor, '正上方');
  assert.ok(heard.some((e) => !e.echo));
  assert.ok(rippleOf(w, here[0], 0, 80), '畫面上有提示');
  // 真正那一聲在別層：出不了聲音；傳過來的有
  const sfx = Object.assign(Object.create(Sfx.prototype), { ctx: {}, turn: {}, rooms: { in: {}, out: {} }, w, me: w.player });
  const said = [];
  for (const k of ['tone', 'noise', 'file']) sfx[k] = (...a) => said.push([k, a[0]]);
  for (const e of heard) if (zoneOf(w, e.x, e.y) === zone(w)) sfx.onEvent(e, w);
  assert.equal(said.length, 1);
  assert.match(said[0][1], /^far_/);
  sfx.onEvent({ ...here[0], me: true }, w);
  assert.equal(said.length, 1);
});

test('第一人稱市區：街上、大樓裡、捷運隧道、下水道的背景音不一樣', () => {
  const w = city();
  const at = (b) => {
    const q = w.zones.find((z) => z.building === b);
    go(w, q.x + q.w / 2, q.y + q.h / 2);
    return [underground(w), sceneOf(w, true)];
  };
  go(w, 120, 60);
  const street = sceneOf(w, false);
  const all = [at('tower'), at('subway'), at('sewer')];
  assert.deepEqual(all.map((q) => q[0]), [null, 'subway', 'sewer']);
  assert.equal(new Set([street, ...all.map((q) => q[1])].map((q) => JSON.stringify(q))).size, 4);
  for (const m of [street, ...all.map((q) => q[1])]) assert.ok(!m.crickets, '沒有林場的蟲鳴');
});

test('第一人稱市區連線：不同樓層的事不會送；電閘、走樓梯兩邊對得上', () => {
  const code = '123456';
  const host = new FpsHost({ seed: 5, code, map: 'city' });
  const f = { down: [], q: 0, sn: 0, out: [] };
  f.sess = host.connect((t) => f.down.push(JSON.parse(t)), () => {});
  host.message(f.sess, JSON.stringify({ t: 'hello', v: GAME_VERSION, fv: NET.ver, code, name: '甲' }));
  const tick = (n, cmd = {}) => {
    for (let i = 0; i < n; i++) {
      host.tick();
      for (const msg of f.down.splice(0)) {
        if (msg.t === 'w') {
          const m = stackCity(createMirror(msg.seed, msg.id, msg.mapId));
          applyMapChanges(m, msg.map, 1 << 16);
          f.m = new Mirror(m, msg.seed, { ...TUNE }, (c) => (host.message(f.sess, JSON.stringify({ t: 'in', i: c, q: f.q, a: f.sn })), f.q++));
        } else if (msg.t === 's') {
          f.sn = msg.sn;
          f.m.receive(msg);
        }
      }
      f.m?.step({ ...emptyCmd(), yaw: 0, ...cmd });
      f.out.push(...(f.m?.w.out.splice(0) ?? []));
    }
  };
  tick(12);
  const w = host.world;
  alone(w);
  const p = w.byId.get(f.sess.id);
  const mine = f.m.w;
  assert.equal(mine.mapDef.id, 'city');
  assert.equal(mine.portals.length, w.portals.length);
  // 地圖改得一模一樣，沒有多送一堆格子
  assert.equal(mine.map.block.reduce((n, b, i) => n + (b !== w.map.block[i]), 0), 0);
  // 走上公司大樓的 2 樓：不用按 F，自己這邊也在樓上，而且從頭到尾沒有跳一下
  const s = w.stacks.find((q) => q.name === 'tower');
  const W = s.wells[0];
  Object.assign(p, { x: W.x + 0.5, y: W.edge + 0.8, px: W.x + 0.5, py: W.edge + 0.8 });
  tick(30);
  let last = null;
  let jump = 0;
  upstairs(w, W, (_, sec, cmd) => {
    for (let i = 0; i < sec * 60; i++) {
      tick(1, cmd);
      const q = streetPos(mine, mine.player.x, mine.player.y);
      const at = [q.x, q.y, floorOf(mine, mine.player.x, mine.player.y).f * s.floor + mine.player.lift];
      if (last) jump = Math.max(jump, Math.hypot(...at.map((v, k) => v - last[k])));
      last = at;
    }
  });
  tick(20);
  assert.equal(floorOf(w, p.x, p.y).f, 1);
  assert.ok(Math.hypot(mine.player.x - p.x, mine.player.y - p.y) < 0.05);
  assert.ok(jump < 0.15, `最多動 ${jump}`);
  // 樓上的槍聲：不送那一聲，送傳過來的
  const up = w.zones.find((z) => z.building === 'tower' && z.floor === 2);
  const shot = { type: 'shot', id: 9, x: up.x + 4, y: up.y + 4, noise: 60 };
  assert.ok(!wants(shot, p, p, w) && wants({ ...shot, x: p.x - 4, y: p.y }, p, p, w));
  assert.ok(!wants({ type: 'step', id: p.id, x: p.x, y: p.y, r: 9, echo: true }, p, p, w), '自己的回音');
  const ev = cleanEvent(JSON.parse(JSON.stringify(packEvent({ type: 'noise', id: 3, kind: 'breaker', x: 40, y: 50, r: 26, echo: true, dz: 4.2 }))), mine);
  assert.deepEqual(ev, { type: 'noise', id: 3, kind: 'breaker', x: 40, y: 50, r: 26, echo: true, dz: 4.2 });
  // 拉電閘：拉了多久、來電了都看得到
  const { breaker: b } = w;
  const at = [[0, 1.2], [0, -1.2], [1.2, 0], [-1.2, 0]].map(([x, y]) => [b.x + 0.5 + x, b.y + 0.5 + y]).find(([x, y]) => !insideSolid(w, x, y, 0.5));
  Object.assign(p, { x: at[0], y: at[1], px: at[0], py: at[1] });
  const yaw = Math.atan2(b.y + 0.5 - at[1], b.x + 0.5 - at[0]);
  tick(110, { yaw, useHeld: true });
  assert.ok(mine.raid.pull > 0.8 && mine.raid.pullId === p.id, String(mine.raid.pull));
  tick(120, { yaw, useHeld: true });
  assert.ok(sewerPowered(mine) && sewerPowered(w));
  assert.ok(f.out.some((e) => e.type === 'powerOn'));
  assert.equal(mine.map.getBlock(b.x, b.y), w.map.getBlock(b.x, b.y));
  assert.equal(promptText({ kind: 'breaker', on: true }).includes('有電'), true);
});
