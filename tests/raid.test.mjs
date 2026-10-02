import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, emptyInput } from '../src/sim/world.js';
import { EXTRACTS, RAID_TIME, EXTRACT_HOLD, GENERATOR_WARMUP } from '../src/data/raid.js';
import { extractStatus, timeLeft, setupRaid } from '../src/sim/raid.js';
import { findInteractable } from '../src/sim/containers.js';
import { DEFAULT_SEED } from '../src/config.js';

// 真正的地圖，但把拾荒者拿掉（不要在測試中被打死）
function world(seed = DEFAULT_SEED) {
  const w = createWorld(seed);
  w.entities = w.entities.filter((e) => e.kind !== 'npc');
  return w;
}

function step(w, n, input = {}) {
  for (let i = 0; i < n; i++) stepWorld(w, { ...emptyInput(), ...input });
}

const idx = (id) => EXTRACTS.findIndex((e) => e.id === id);

test('站在常駐的撤離點裡 8 秒就撤離成功，這一局就停下來', () => {
  const w = world();
  const e1 = EXTRACTS[idx('E1')];
  const p = w.player;
  p.x = p.px = e1.x;
  p.y = p.py = e1.y;
  step(w, Math.round((EXTRACT_HOLD - 1) * 60));
  assert.equal(w.over, null);
  step(w, 70);
  assert.equal(w.over.extracted, true);
  assert.equal(w.over.extract, e1.name);
  const t = w.time;
  step(w, 30);
  assert.equal(w.time, t, '撤離後遊戲邏輯不再前進');
});

test('中途離開撤離範圍，進度歸零', () => {
  const w = world();
  const e1 = EXTRACTS[idx('E1')];
  const p = w.player;
  p.x = p.px = e1.x;
  p.y = p.py = e1.y;
  step(w, 5 * 60);
  assert.ok(p.extractT > 4.9);
  p.x = p.px = e1.x;
  p.y = p.py = e1.y - e1.radius - 2;
  step(w, 1);
  assert.equal(p.extractT, 0);
});

test('火車只在第 10、20 分鐘停靠 60 秒', () => {
  const w = world();
  const i = idx('E3');
  const at = (t) => {
    w.time = t;
    step(w, 1);
    return extractStatus(w, i).state;
  };
  assert.equal(at(100), 'wait');
  assert.equal(at(560), 'soon');
  assert.equal(at(605), 'open');
  assert.equal(at(665), 'wait');
  assert.equal(at(1230), 'open');
  assert.equal(at(1300), 'closed');
});

test('火車進站時發出全圖的汽笛事件', () => {
  const w = world();
  w.time = 599.99;
  step(w, 2);
  assert.ok(w.events.some((e) => e.type === 'extractOpen' && e.kind === 'train'));
  assert.ok(w.noises.some((n) => n.kind === 'whistle'));
});

test('隨機的撤離點：大約一半的局有開，同一個種子結果一樣', () => {
  const i = idx('E2');
  let open = 0;
  // 只需要撤離點的狀態，不用生成整張地圖
  const roll = (seed) => {
    const w = { seed };
    setupRaid(w);
    return w.raid.extracts[i].enabled;
  };
  for (let s = 1; s <= 400; s++) if (roll(s)) open++;
  assert.ok(open > 150 && open < 250, `400 局開了 ${open} 局`);
  assert.equal(roll(42), roll(42));
});

test('流籠：走到發電機旁按 E 啟動，暖機 30 秒後才能撤離，運轉中一直發出聲音', () => {
  const w = world();
  const e4 = EXTRACTS[idx('E4')];
  const i = idx('E4');
  const p = w.player;
  p.x = p.px = e4.generator.x + 0.5;
  p.y = p.py = e4.generator.y + 1.5;
  p.angle = -Math.PI / 2;
  assert.equal(findInteractable(w, p)?.kind, 'generator');
  assert.equal(extractStatus(w, i).state, 'wait');
  step(w, 1, { interactPressed: true });
  assert.ok(w.raid.generatorAt >= 0);
  assert.equal(extractStatus(w, i).state, 'soon');
  step(w, 60);
  assert.ok(w.noises.some((n) => n.kind === 'generator') || w.events.some((e) => e.type === 'noise' && e.noise.kind === 'generator'));
  step(w, (GENERATOR_WARMUP - 1) * 60 + 10);
  assert.equal(extractStatus(w, i).state, 'open');
});

test('時間到還沒撤離：失蹤（算死亡）', () => {
  const w = world();
  w.time = RAID_TIME - 0.05;
  step(w, 5);
  assert.equal(timeLeft(w), 0);
  assert.equal(w.player.dead, true);
  assert.ok(w.over.reason.includes('迷失'));
});
