// 第一人稱版的新手教學：地圖走得通、每一步怎麼算做完、死了重來、搜到的東西帶得回去
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSchool, emptyCmd, schoolRetry, step } from '../demo/fps/fsim.js';
import { AREAS, LESSONS, generateSchool, graduate, lessonOf, mood, needSchool, skipSchool } from '../demo/fps/fschool.js';
import { load } from '../demo/fps/fcamp.js';
import { promptText } from '../demo/fps/fhud.js';
import { Watch, marks } from '../demo/fps/fwatch.js';
import { AWARE, SCHOOL } from '../demo/fps/fdata.js';
import { ITEMS } from '../src/data/items.js';
import { B } from '../src/sim/tiles.js';

const run = (w, n, cmd = {}) => {
  for (let i = 0; i < n; i++) step(w, { ...emptyCmd(), ...(typeof cmd === 'function' ? cmd(i) : cmd) });
};
const face = (w, q) => Math.atan2(q.y - w.player.y, q.x - w.player.x);
const at = (w, x, y) => Object.assign(w.player, { x, y, px: x, py: y });
const foe = (w) => w.byId.get(w.school.foe);
const id = (w) => lessonOf(w)?.id;
const shoot = (w, q) => (i) => ({ yaw: face(w, q()), pitch: -0.02, aiming: true, fire: i % 30 === 0, firePressed: i % 30 === 0 });
// 直接到某一步：中間的用捷徑
function until(w, want) {
  for (let k = 0; k < 40 && id(w) !== want; k++) {
    if (id(w) === 'shoot') run(w, 60, shoot(w, () => w.targets[0]));
    else if (id(w) === 'reload') run(w, 200, (i) => ({ reload: i === 0 }));
    else if (id(w) === 'sneak') {
      at(w, 50.5, 17.5);
      run(w, 5);
    } else if (id(w) === 'fight') {
      foe(w).dead = true;
      run(w, 1);
    } else if (id(w) === 'loot') {
      const c = w.containerById.get(w.school.boxes.find((b) => !w.school.opened.includes(b)));
      const [dx, dy] = [[0, 1.1], [0, -1.1]].find(([, d]) => !w.map.isSolid(Math.floor(c.x), Math.floor(c.y + d)));
      at(w, c.x + dx, c.y + dy);
      run(w, 260, (i) => ({ yaw: face(w, c), use: i === 0 }));
      run(w, 3, (i) => ({ actions: i ? [] : [{ op: 'takeAll', c: c.id }] }));
      run(w, 2, (i) => ({ actions: i ? [] : [{ op: 'closeLoot' }] }));
    } else if (id(w) === 'heal') run(w, 330, (i) => ({ heal: i === 0 }));
  }
  assert.equal(id(w), want);
}

test('教學地圖：每一段都是隔開的，做完才開的那扇門連到下一段', () => {
  const { map, locks } = generateSchool();
  const reach = ([x, y], open = []) => {
    const seen = new Set([`${Math.floor(x)},${Math.floor(y)}`]);
    for (const k of seen) {
      const [a, b] = k.split(',').map(Number);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const X = a + dx, Y = b + dy;
        if (!map.isSolid(X, Y) || open.some(([ox, oy]) => ox === X && oy === Y)) seen.add(`${X},${Y}`);
      }
    }
    return seen;
  };
  const areas = Object.values(AREAS);
  assert.equal(locks.length, areas.length - 1);
  areas.forEach((a, i) => {
    const next = areas[i + 1];
    if (!next) return;
    const cell = `${Math.floor(next.at[0])},${Math.floor(next.at[1])}`;
    assert.ok(!reach(a.at).has(cell), `${a.name}沒開門就走得到${next.name}`);
    assert.ok(reach(a.at, [a.door]).has(cell), `${a.name}開了門還是走不到${next.name}`);
    if (next.foe) assert.ok(reach(next.at).has(`${Math.floor(next.foe[0])},${Math.floor(next.foe[1])}`));
  });
});

test('教學：打靶、換彈、潛行、打倒敵人、搜刮、包紮、撤離，照順序做得完', () => {
  const w = createSchool(7);
  assert.equal(id(w), 'shoot');
  assert.equal(w.map.getBlock(...AREAS.range.door), B.LOCKED);
  assert.match(promptText({ kind: 'locked', lock: SCHOOL.lock, key: null }), /做完/);
  assert.ok(!w.player.inv.some((it) => ITEMS[it.id].cat === 'med'), '一開始沒有繃帶，後面教搜的時候拿');
  until(w, 'sneak');
  assert.equal(w.map.getBlock(...AREAS.range.door), B.DOOR);
  assert.equal(foe(w).weapons[0].id, SCHOOL.foe.gun);
  assert.equal(mood(foe(w)), 'calm');
  until(w, 'fight');
  assert.equal(w.enemies.filter((e) => !e.dead).length, 1, '樹林的那個收掉了，只剩空地的');
  until(w, 'heal');
  assert.ok(w.player.bleeding, '練習包紮：流血了');
  assert.equal(w.raid.extracts[0].enabled, false);
  until(w, 'leave');
  assert.ok(!w.player.bleeding);
  assert.equal(w.raid.extracts[0].enabled, true);
  at(w, 8.5, 29.5);
  run(w, 60 * 9);
  assert.ok(w.player.result?.extracted);
  assert.equal(w.school.n, LESSONS.length);
});

test('教學：被發現的白、黃、紅一個一個慢慢介紹，介紹完才開打', () => {
  const w = createSchool(7);
  until(w, 'fight');
  assert.equal(w.school.brief, null, '還沒進門不會開始');
  at(w, 51.5, 23); // 沒有東西擋的地方
  run(w, 1);
  w.out.length = 0;
  const e = foe(w);
  const seen = []; // [標題, 幾秒, 弧線最少, 最多]
  let shots = 0;
  const arcs = new Watch(null);
  const all = SCHOOL.brief.reduce((n, q) => n + q[1], 0);
  run(w, Math.round(all * 60) - 2, () => {
    const [title, text] = lessonOf(w).say(w);
    if (seen.at(-1)?.[0] !== title) seen.push([title, 0, 1, 0]);
    const q = seen.at(-1);
    q[1] += 1 / 60;
    q[2] = Math.min(q[2], e.heed);
    q[3] = Math.max(q[3], e.heed);
    assert.ok(text.length < 60, '一句話看得完');
    shots += w.out.splice(0).filter((v) => v.type === 'shot').length;
    arcs.update(w, 0, 1 / 60);
    if (title.includes('紅色') && q[1] > 0.1) assert.equal(marks(w, 0, arcs.red)[0]?.level, 2, '紅色的弧線整段都看得到');
    return { fire: true, firePressed: true, yaw: face(w, e), aiming: true };
  });
  assert.equal(shots, 0, '介紹的時候誰都不開槍');
  assert.equal(w.player.hp, 100);
  const names = seen.filter(([t]) => /白色|黃色|紅色/.test(t));
  assert.deepEqual(names.map(([t]) => t.match(/白色|黃色|紅色/)[0]), ['白色', '黃色', '紅色']);
  for (const [t, sec] of names) assert.ok(sec >= 5.5, `${t}只停了 ${sec.toFixed(1)} 秒`);
  const [white, yellow] = names;
  assert.ok(white[3] < AWARE.look && white[3] > 0.2, '白色的弧線慢慢變滿');
  assert.ok(yellow[2] < AWARE.look + 0.1 && yellow[3] > 0.8 && yellow[3] < 1);
  assert.ok(e.hot && e.frozen, '紅色：已經發現你，還站在原地');
  // 介紹完：他會開槍
  run(w, 60 * 8, () => {
    shots += w.out.splice(0).filter((v) => v.type === 'shot' && v.id === e.id).length;
    return {};
  });
  assert.ok(!e.frozen && shots > 0);
  assert.equal(w.school.briefed, true);
});

test('教學：打起來的時候也照他的樣子換', () => {
  const w = createSchool(7);
  until(w, 'fight');
  w.school.briefed = true;
  run(w, 60 * 5, () => { at(w, ...AREAS.yard.at.slice(0, 2)); return {}; });
  assert.equal(mood(foe(w)), 'calm', '剛進門（和重來的地方）有石頭擋著，不會馬上被看到');
  at(w, 51.5, 23);
  const seen = new Set();
  run(w, 60 * 12, () => {
    const [title, text] = lessonOf(w).say(w);
    assert.ok(title && text);
    if (!w.player.dead) seen.add(title.split('：')[0]);
    return {};
  });
  for (const k of ['白色', '黃色', '紅色']) assert.ok(seen.has(k), `${k}：${[...seen]}`);
});

test('教學：聚光燈指的地方都有位置和高度', () => {
  const w = createSchool(7);
  for (const q of LESSONS) {
    until(w, q.id);
    const t = q.at?.(w);
    if (t) for (const k of ['x', 'y', 'h', 'r']) assert.ok(Number.isFinite(t[k]), `${q.id} 的 ${k}`);
  }
});

test('教學裡死了：從這一段的開頭重來，槍和子彈都還在，敵人也回到原位', () => {
  const w = createSchool(7);
  until(w, 'fight');
  const e = foe(w);
  at(w, 51.5, 23);
  w.player.hp = 1;
  run(w, 60 * 40, { fwd: 0 });
  assert.ok(w.player.dead, '站著不動會被打倒');
  const p = schoolRetry(w);
  run(w, 2);
  assert.equal(w.player, p);
  assert.deepEqual([p.x, p.y].map(Math.round), AREAS.yard.at.slice(0, 2).map(Math.round));
  assert.ok(p.weapons.some(Boolean) && p.inv.length && p.hp === 100);
  assert.ok(!w.containers.some((c) => c.kind === 'corpse' && w.pals.some((q) => q.id === c.entityId)), '不會叫你搜自己的屍體');
  assert.equal(id(w), 'fight');
  run(w, 60, () => ({}));
  assert.equal(w.school.brief, null, '介紹看過了，重來不用再看一次');
  assert.notEqual(foe(w), e);
  assert.equal(w.enemies.filter((q) => !q.dead).length, 1);
  // 在倉庫裡重來：箱子也重新裝滿，不會卡住
  const v = createSchool(7);
  until(v, 'heal');
  v.player.dead = true;
  schoolRetry(v);
  assert.equal(id(v), 'loot');
  until(v, 'leave');
});

test('教學：子彈、繃帶沒了會再給，不會卡住', () => {
  const w = createSchool(7);
  w.player.inv.length = 0;
  w.player.weapons.find(Boolean).mag = 0;
  run(w, 2);
  assert.ok(w.player.inv.some((it) => it.id === 'ammo_9mm' && it.n === SCHOOL.ammo));
  until(w, 'heal');
  w.player.inv = w.player.inv.filter((it) => !ITEMS[it.id].stopBleed);
  run(w, 2);
  assert.ok(w.player.inv.some((it) => ITEMS[it.id].stopBleed));
  w.player.hp = 1;
  run(w, 60 * 20);
  assert.ok(!w.player.dead && w.player.hp > 0, '慢慢找繃帶不會流血流到死');
});

test('教學搜到的東西放進倉庫，每個存檔只有一次；借的槍不會帶回來', () => {
  const profile = load(null);
  const before = JSON.stringify(profile.loadout);
  const w = createSchool(7);
  assert.deepEqual(graduate(profile, w), [], '還沒撤離');
  until(w, 'leave');
  at(w, 8.5, 29.5);
  run(w, 60 * 9);
  const count = (k) => profile.stash.reduce((n, it) => n + (it.id === k ? it.n ?? 1 : 0), 0);
  const had = Object.fromEntries(Object.values(SCHOOL.loot).flat().map(([k]) => [k, count(k)]));
  const got = graduate(profile, w);
  assert.ok(got.length >= 5);
  for (const { id: k, n } of got) assert.equal(count(k), had[k] + n, k);
  for (const [k, most] of Object.values(SCHOOL.loot).flat()) assert.ok((got.find((g) => g.id === k)?.n ?? 0) <= most, k);
  assert.equal(JSON.stringify(profile.loadout), before, '身上的裝備沒有動');
  assert.deepEqual(graduate(profile, w), []);
  assert.equal(needSchool(load(JSON.parse(JSON.stringify(profile)))), false, '存檔記得玩過了');
});

test('沒玩過教學的存檔（之前就在玩的也算）都要玩一次，可以跳過', () => {
  const old = JSON.parse(JSON.stringify(load(null)));
  assert.ok(needSchool(load(old)));
  assert.ok(needSchool(load({ ...old, school: 'hack' })), '看不懂的當作沒玩過');
  const p = load(old);
  skipSchool(p);
  assert.ok(!needSchool(p));
  assert.ok(!needSchool(load(JSON.parse(JSON.stringify(p)))));
});
