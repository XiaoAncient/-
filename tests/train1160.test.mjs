import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { PLAYER, SIM_HZ, GAME_VERSION } from '../src/config.js';
import { TALENTS, TALENT_IDS, TALENT_MAX, TALENT_COST, TAL_FINAL, talentStats } from '../src/data/trainmeta.js';
import { newRun, stationSeed } from '../src/sim/trainrun.js';
import { talentTick, talentKill, hasFinal } from '../src/sim/traintalent.js';
import { spawnHordeAt, updateZombieMode } from '../src/sim/zombies.js';
import { dealDamage } from '../src/sim/combat.js';
import { addContainer, searchTick } from '../src/sim/containers.js';
import { emptyBoxIds, boxLooksEmpty } from '../src/sim/trainloot.js';
import { makeItem, addItem, capacity, bagUsed, bagSlotsLeft, BASE_SLOTS } from '../src/sim/inventory.js';
import { applyAction } from '../src/sim/player.js';
import { GameServer } from '../src/net/server.js';
import { NetClient } from '../src/net/client.js';

// 1.16.0（2026-11-24 使用者）：天賦的第 4 級是最終升級（120 里程）：生命「自癒」、耐力「越打越有力」、搜刮「眼尖」、背包「搬運工」

const trainWorld = (tal, players = 1) => createWorld(stationSeed(newRun(5)), null, { map: TRAIN_MAP, players, run: newRun(5), tal });
const ALL = { hp: 4, stam: 4, loot: 4, bag: 4 };
const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));

test('第 4 級是最終升級：120 里程，不再加數字（照第 3 級），多一個能力', () => {
  assert.equal(TALENT_MAX, 4);
  assert.deepEqual(TALENT_COST, [15, 30, 60, 120]);
  const s = talentStats(ALL);
  assert.equal(s.hp, 15);
  assert.equal(s.stam, 1.3);
  assert.equal(s.search, 1.3);
  assert.equal(s.slots, 3);
  assert.equal(s.fin, 15);
  assert.equal(talentStats({ hp: 4, stam: 3 }).fin, 1);
  assert.equal(talentStats({ hp: 3, stam: 3, loot: 3, bag: 3 }).fin, 0);
  for (const id of TALENT_IDS) assert.match(TALENTS[id].text(4), new RegExp(TALENTS[id].final));
  const p = trainWorld(ALL).player;
  assert.equal(p.maxHp, PLAYER.hp + 15);
  for (const id of TALENT_IDS) assert.ok(hasFinal(p, id), id);
});

test('自癒：沒在流血、3 秒沒被打，每 3 秒回 1 生命，回到滿；流血、倒地不回；沒學的不回', () => {
  const w = trainWorld({ hp: 4 });
  const p = w.player;
  const run = (secs) => {
    for (let i = 0; i < Math.round(secs * SIM_HZ); i++) {
      w.time += 1 / SIM_HZ;
      talentTick(w, 1 / SIM_HZ);
    }
  };
  p.hp = 50;
  p.lastHitTime = w.time;
  run(2.9);
  assert.equal(p.hp, 50, '剛被打：3 秒內不回');
  run(3.2);
  assert.equal(p.hp, 51, '再 3 秒回 1');
  run(30);
  assert.ok(p.hp >= 60 && p.hp <= 61, `一分鐘 20 的速度（${p.hp}）`);
  p.lastHitTime = w.time;
  run(5);
  assert.ok(p.hp <= 61, '又被打：重新等');
  p.bleeding = true;
  const hb = p.hp;
  run(20);
  assert.equal(p.hp, hb, '流血不回');
  p.bleeding = false;
  p.hp = p.maxHp - 0.5;
  run(10);
  assert.equal(p.hp, p.maxHp, '回到滿為止');
  const none = trainWorld({ hp: 3 });
  none.player.hp = 50;
  for (let i = 0; i < 60 * SIM_HZ; i++) {
    none.time += 1 / SIM_HZ;
    talentTick(none, 1 / SIM_HZ);
  }
  assert.equal(none.player.hp, 50, '第 3 級沒有');
});

test('自癒：遊戲裡照樣會回（每一步跑 talentTick）', () => {
  const w = trainWorld({ hp: 4 });
  const p = w.player;
  p.hp = 40;
  p.lastHitTime = -99;
  w.zm.state = 'calm';
  for (let i = 0; i < SIM_HZ * 10; i++) stepWorldMulti(w, idle(w));
  assert.ok(p.hp >= 42 && p.hp <= 44, `${p.hp}`);
});

test('越打越有力：自己打死一隻殭屍，體力回一成（沒力的也恢復）；砲塔打死的、沒學的不算', () => {
  const kill = (tal, src = 'player') => {
    const w = trainWorld(tal);
    const p = w.player;
    p.stamina = 1;
    p.exhausted = true;
    const win = w.zm.windows[0];
    const z = spawnHordeAt(w, 'zombie', win, win.ax, win.ay);
    const e0 = w.events.length;
    const by = src === 'player' ? p : { id: -1, kind: 'player', name: '砲塔', turret: true, x: 0, y: 0 };
    dealDamage(w, z, 1e6, by, { name: '刀', rarity: 'common' }, { melee: true });
    assert.ok(z.dead);
    updateZombieMode(w, 0, e0);
    return p;
  };
  const p = kill({ stam: 4 });
  const max = p.staminaMax;
  assert.ok(Math.abs(p.stamina - (1 + max * TAL_FINAL.stam)) < 1e-6, `${p.stamina}`);
  assert.equal(p.exhausted, false, '回到跑得動（1.5 以上）');
  assert.equal(kill({ stam: 3 }).stamina, 1, '第 3 級沒有');
  assert.equal(kill({ stam: 4 }, 'turret').stamina, 1, '砲塔打死的不算');
  const q = trainWorld({ stam: 4 }).player;
  q.stamina = q.staminaMax - 0.1;
  talentKill(q);
  assert.equal(q.stamina, q.staminaMax, '不會超過上限');
});

test('眼尖：箱子一打開馬上全部看到；空的箱子看得出來（加入的人照房主送的）', () => {
  const w = trainWorld({ loot: 4 });
  const items = [makeItem(w, 'loot_cloth', 1), makeItem(w, 'shotgun_pump', 1), makeItem(w, 'train_coal', 1)];
  const c = addContainer(w, { kind: 'crate', x: 30.5, y: 12.5, items });
  w.tick++;
  searchTick(w, w.player, c, 1 / SIM_HZ);
  assert.equal(c.revealed, 3, '一下子全部');
  const slow = trainWorld({ loot: 3 });
  const c2 = addContainer(slow, { kind: 'crate', x: 30.5, y: 12.5, items: [makeItem(slow, 'loot_cloth', 1), makeItem(slow, 'loot_cloth', 1)] });
  slow.tick++;
  searchTick(slow, slow.player, c2, 1 / SIM_HZ);
  assert.equal(c2.revealed, 0, '第 3 級照舊一件一件搜');
  // 空的箱子：搜刮站、車站地上的箱子（照 lootMap 的格子）
  const T = w.zm.train;
  const full = addContainer(w, { kind: 'crate', x: 10.5, y: 3.5, tile: 3 * w.map.w + 10, items: [makeItem(w, 'loot_cloth', 1)] });
  const empty = addContainer(w, { kind: 'cabinet', x: 12.5, y: 3.5, tile: 3 * w.map.w + 12, items: [] });
  T.lootMap = { boxes: [[10, 3, 'crate'], [12, 3, 'cabinet']] };
  assert.deepEqual(emptyBoxIds(w), [empty.id]);
  assert.equal(boxLooksEmpty(w, empty), true);
  assert.equal(boxLooksEmpty(w, full), false);
  // 加入的人：照房主送的
  w.mirror = true;
  T.emptyBoxes = new Set([full.id]);
  assert.equal(boxLooksEmpty(w, full), true);
  assert.equal(boxLooksEmpty(w, empty), false);
});

test('搬運工：只有材料佔背包的格子；子彈、藥、武器、手榴彈不佔（最多 24 疊）；沒學的照舊', () => {
  const w = trainWorld({ bag: 4 });
  const p = w.player;
  p.inv.length = 0;
  const cap = capacity(p);
  assert.equal(cap, BASE_SLOTS + 3);
  for (let i = 0; i < cap; i++) assert.equal(addItem(w, p, makeItem(w, 'train_coal', 1)), 0);
  assert.equal(bagUsed(p), cap);
  assert.equal(addItem(w, p, makeItem(w, 'train_planks', 1)), 1, '材料滿了');
  for (const id of ['ammo_9mm', 'med_bandage', 'throw_frag', 'shotgun_pump', 'melee_axe']) assert.equal(addItem(w, p, makeItem(w, id, 1)), 0, `${id} 不佔格`);
  assert.equal(bagUsed(p), cap, '材料的格子沒變');
  assert.ok(p.inv.length > cap);
  // 最多 24 疊
  while (bagSlotsLeft(p, 'pistol_old') > 0) addItem(w, p, makeItem(w, 'pistol_old', 1));
  assert.equal(p.inv.length - bagUsed(p), TAL_FINAL.freeBag);
  assert.equal(addItem(w, p, makeItem(w, 'pistol_old', 1)), 1, '不佔格的也有上限');
  // 沒學的：子彈照樣佔格
  const v = trainWorld({ bag: 3 });
  const q = v.player;
  q.inv.length = 0;
  for (let i = 0; i < capacity(q); i++) addItem(v, q, makeItem(v, 'train_coal', 1));
  assert.equal(addItem(v, q, makeItem(v, 'ammo_9mm', 10)), 10);
});

test('搬運工：材料滿了也拿得起子彈、換背包照材料算格子、不佔格的可以分疊', () => {
  const w = trainWorld({ bag: 4 });
  const p = w.player;
  p.inv.length = 0;
  for (let i = 0; i < capacity(p); i++) addItem(w, p, makeItem(w, 'train_coal', 1));
  // 換上登山背包（背包放在背包裡不佔格）
  const bag = makeItem(w, 'bag_hiking', 1);
  assert.equal(addItem(w, p, bag), 0);
  applyAction(w, p, { op: 'equip', uid: bag.uid });
  assert.equal(p.backpack?.id, 'bag_hiking');
  // 材料剛好放滿原本的格子：拿下來，背包本身不佔格 → 可以
  applyAction(w, p, { op: 'unequip', slot: 'backpack' });
  assert.equal(p.backpack, null, '背包放回背包裡不佔格');
  const again = p.inv.find((it) => it.id === 'bag_hiking');
  applyAction(w, p, { op: 'equip', uid: again.uid });
  assert.equal(p.backpack?.id, 'bag_hiking');
  // 多放幾個材料（用到背包的格子）：拿下來材料放不下 → 不行
  for (let i = 0; i < 3; i++) addItem(w, p, makeItem(w, 'train_planks', 1));
  applyAction(w, p, { op: 'unequip', slot: 'backpack' });
  assert.equal(p.backpack?.id, 'bag_hiking', '材料會放不下：拿不下來');
  // 分疊：子彈不佔格，材料滿了也分得開
  const ammo = makeItem(w, 'ammo_9mm', 20);
  addItem(w, p, ammo);
  const n0 = p.inv.length;
  applyAction(w, p, { op: 'split', uid: ammo.uid });
  assert.equal(p.inv.length, n0 + 1);
});

test('連線：加入的人收到自己的最終升級（背包的格子）和空箱子', () => {
  const code = '116001';
  const srv = new GameServer({ seed: 77, code });
  const ks = [ALL, undefined].map((tal, i) => {
    const k = { inbox: [] };
    k.link = srv.connect((t) => k.inbox.push(JSON.parse(t)), () => {});
    k.say = (m) => srv.message(k.link, JSON.stringify(m));
    k.say({ t: 'hello', v: GAME_VERSION, code, name: 'AB'[i], room: TRAIN_MAP, ...(tal !== undefined ? { tal } : {}) });
    return k;
  });
  srv.tick();
  ks[1].say({ t: 'ready', on: true });
  srv.tick();
  ks[0].say({ t: 'start' });
  srv.tick();
  const host = srv.rooms.get(TRAIN_MAP);
  const hw = host.world;
  const A = hw.players.find((p) => p.name === 'A');
  assert.equal(A.tfin, 15);
  // 地上的箱子：一個空的
  const box = addContainer(hw, { kind: 'crate', x: 10.5, y: 3.5, tile: 3 * hw.map.w + 10, items: [] });
  hw.zm.train.lootMap = { ...(hw.zm.train.lootMap ?? {}), boxes: [[10, 3, 'crate']] };
  const mir = new NetClient({ host: 'x', port: 1, code: '0', name: 'A' });
  const k = ks[0];
  mir.handle(k.inbox.find((m) => m.t === 'w'));
  for (let i = 0; i < 40; i++) {
    srv.tick();
    for (const m of k.inbox.splice(0)) if (m.t === 's' || m.t === 'w') mir.handle(m);
  }
  assert.equal(mir.world.player.tfin, 15);
  assert.ok(mir.world.zm.train.emptyBoxes?.has(box.id), '空箱子的清單');
  srv.stop?.();
});

// 1.16.1 審查找到的
test('搬運工：背包和箱子互換（拖到別的東西上），換進來的材料要有空位；全部拿：材料放不下就跳過，子彈、藥照樣拿', () => {
  const w = trainWorld({ bag: 4 });
  const p = w.player;
  p.inv.length = 0;
  const cap = capacity(p);
  for (let i = 0; i < cap; i++) addItem(w, p, makeItem(w, 'train_coal', 1));
  const ammo = makeItem(w, 'ammo_9mm', 30);
  addItem(w, p, ammo);
  const coal = makeItem(w, 'train_coal', 1);
  const c = addContainer(w, { kind: 'crate', x: p.x, y: p.y, items: [coal] });
  c.revealed = 1;
  p.looting = c.id;
  applyAction(w, p, { op: 'swap', from: 'inv', to: 'loot', uid: ammo.uid, with: coal.uid, c: c.id });
  assert.equal(bagUsed(p), cap, '材料滿了：換不進來');
  assert.ok(p.inv.includes(ammo));
  // 材料換材料（格子不變）：照樣換
  const planks = makeItem(w, 'train_planks', 1);
  c.items.push(planks);
  c.revealed = c.items.length;
  const myCoal = p.inv.find((it) => it.id === 'train_coal');
  applyAction(w, p, { op: 'swap', from: 'inv', to: 'loot', uid: myCoal.uid, with: planks.uid, c: c.id });
  assert.ok(p.inv.includes(planks));
  // 全部拿
  const v = trainWorld({ bag: 4 });
  const q = v.player;
  q.inv.length = 0;
  for (let i = 0; i < capacity(q); i++) addItem(v, q, makeItem(v, 'train_coal', 1));
  const box = addContainer(v, { kind: 'crate', x: q.x, y: q.y, items: [makeItem(v, 'ammo_9mm', 20), makeItem(v, 'train_planks', 1), makeItem(v, 'med_bandage', 1)] });
  box.revealed = 3;
  q.looting = box.id;
  applyAction(v, q, { op: 'takeAll', c: box.id });
  assert.deepEqual(box.items.map((it) => it.id), ['train_planks'], '只留下放不下的材料');
  // 沒學的：照舊滿了就停
  const u = trainWorld({ bag: 3 });
  const r = u.player;
  r.inv.length = 0;
  for (let i = 0; i < capacity(r); i++) addItem(u, r, makeItem(u, 'train_coal', 1));
  const b2 = addContainer(u, { kind: 'crate', x: r.x, y: r.y, items: [makeItem(u, 'ammo_9mm', 20), makeItem(u, 'med_bandage', 1)] });
  b2.revealed = 2;
  r.looting = b2.id;
  applyAction(u, r, { op: 'takeAll', c: b2.id });
  assert.equal(b2.items.length, 2);
});

test('眼尖：加入的人還沒收到空箱子的清單，不畫叉（他那邊箱子的東西是清空的）', () => {
  const w = trainWorld({ loot: 4 });
  const c = addContainer(w, { kind: 'crate', x: 10.5, y: 3.5, tile: 3 * w.map.w + 10, items: [] });
  w.mirror = true;
  delete w.zm.train.emptyBoxes;
  assert.equal(boxLooksEmpty(w, c), false);
});
