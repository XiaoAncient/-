import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { ITEMS } from '../src/data/items.js';
import { TBOX, TOP, TRAIN_PROPS, TRAIN_LOOT, STATION_LOOT, PARTS } from '../src/data/train.js';
import { newRun, nextChoices, nextWorldRun, stationSeed } from '../src/sim/trainrun.js';
import { boxOf } from '../src/sim/traincars.js';
import { findInteractable } from '../src/sim/containers.js';
import { makeItem, addItem } from '../src/sim/inventory.js';

// 1.14.0（2026-11-24 使用者）：一袋零件疊 3 個；乾淨的布多一點；生活車廂的雜物箱（10 格，全隊共用，換站不會丟）

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
const weight = (table, id) => table.find(([k]) => k === id)?.[1] ?? 0;

test('一袋零件疊 3 個（一格）；帶回車上照袋數算零件', () => {
  assert.equal(ITEMS.train_parts.stack, 3);
  const w = createWorld(5, null, { map: TRAIN_MAP, players: 1 });
  const p = w.players[0];
  const n0 = p.inv.length;
  for (let i = 0; i < 3; i++) addItem(w, p, makeItem(w, 'train_parts', 1));
  assert.equal(p.inv.length, n0 + 1, '三袋一格');
  assert.equal(p.inv.find((it) => it.id === 'train_parts').n, 3);
  addItem(w, p, makeItem(w, 'train_parts', 1));
  assert.equal(p.inv.length, n0 + 2, '第四袋另外一格');
  const parts0 = w.zm.train.run.parts;
  w.zm.train.phase = 'route';
  w.zm.state = 'calm';
  stepWorldMulti(w, idle(w)); // 在車上：放下
  assert.equal(w.zm.train.run.parts, parts0 + 4 * PARTS.bag);
  assert.ok(!p.inv.some((it) => it.id === 'train_parts'));
});

test('乾淨的布多一點（大約五成）', () => {
  assert.equal(weight(TRAIN_LOOT.crate.table, 'loot_cloth'), 8);
  assert.equal(weight(TRAIN_LOOT.cabinet.table, 'loot_cloth'), 15);
  assert.equal(weight(TRAIN_LOOT.toolbox.table, 'loot_cloth'), 6);
  assert.equal(weight(STATION_LOOT.crate.table, 'loot_cloth'), 9);
  assert.equal(weight(STATION_LOOT.cabinet.table, 'loot_cloth'), 18);
});

test('生活車廂的雜物箱：工作台那一節的木箱，10 格，按 E 打得開；車站、開車的時候都有；換站帶著走', () => {
  const st = createWorld(9, null, { map: TRAIN_MAP, players: 1, run: newRun(9) });
  const b = boxOf(st);
  assert.ok(b, '有雜物箱');
  assert.equal(b.capacity, TBOX.slots);
  assert.equal(b.merge, true);
  const B = TRAIN_PROPS.find((q) => q.kind === 'crates');
  const p = st.players[0];
  Object.assign(p, { x: B.x + 1, y: TOP + 2.5, angle: -Math.PI / 2 });
  const t = findInteractable(st, p);
  assert.ok(t && t.kind === 'container' && t.c === b, `E 打得開（${JSON.stringify(t && { kind: t.kind })}）`);
  // 放東西進去：帶到開車的世界、再帶到下一站
  b.items.push(makeItem(st, 'loot_cloth', 3), makeItem(st, 'shotgun_pump'));
  b.revealed = b.items.length;
  st.zm.train.next = nextChoices(st.zm.train.run)[0].node;
  const run = nextWorldRun(st);
  assert.equal(run.box.length, 2);
  const dw = createWorld(stationSeed(run), null, { map: TRAIN_MAP, players: 1, run });
  const db = boxOf(dw);
  assert.deepEqual(db.items.map((it) => [it.id, it.n ?? 1]), [['loot_cloth', 3], ['shotgun_pump', 1]], '開車的時候也在');
  assert.ok(db.items.every((it) => Number.isInteger(it.uid)));
  const next = nextWorldRun(dw);
  const w2 = createWorld(stationSeed(next), null, { map: TRAIN_MAP, players: 1, run: next });
  assert.equal(boxOf(w2).items.length, 2, '到下一站還在');
  // 加入的人：箱子在（東西房主送）
  const m = createWorld(stationSeed(next), null, { map: TRAIN_MAP, players: 0, run: next, mirror: true });
  assert.ok(boxOf(m));
});
