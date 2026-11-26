import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { LOOT_STATION, LOOT_DOOR, TRAIN_LOOT, TOP, CARS, LOOT_MAP, LOOT_SITES, TVAL_IDS } from '../src/data/train.js';
import { trainCraftItem } from '../src/sim/traincraft.js';
import { TMATS } from '../src/data/trainmelee.js';
import { FOUND_GUNS, trainDoors } from '../src/data/train.js';
import { MELEE } from '../src/data/items.js';
import { newRun, routeMap, stationSeed, nextChoices, trainVote } from '../src/sim/trainrun.js';
import { inTrain, lootBoxes, trainDeposit, leftBehind, lootZombie } from '../src/sim/trainloot.js';
import { spawnHordeAt } from '../src/sim/zombies.js';
import { startUse, updateMedical } from '../src/sim/medical.js';
import { makeItem } from '../src/sim/inventory.js';
import { B } from '../src/sim/tiles.js';
import { cleanEvents } from '../src/net/events.js';
import { SIM_HZ } from '../src/config.js';

// 0.79 火車模式（第 4 批）：搜刮站（下車搜，汽笛響了要回到車上）、煤袋和木板帶回車上、工作台做簡易繃帶、簡易繃帶最多回到 50

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
const count = (p, id) => p.inv.filter((it) => it.id === id).reduce((s, it) => s + it.n, 0);

// 一個搜刮站（第 2 欄）
function lootRun() {
  for (let seed = 1; seed < 999; seed++) {
    const m = routeMap(seed);
    const c1 = m.links[0][0][0][0];
    const hit = m.links[1][c1].find(([j]) => m.cols[2][j].type === 'loot');
    if (hit) return { ...newRun(seed), col: 2, node: hit[0], path: [0, c1, hit[0]], station: 2, mist: -1 };
  }
  return null;
}
function lootWorld(players = 2) {
  const run = lootRun();
  return createWorld(stationSeed(run), null, { map: TRAIN_MAP, players, run });
}

test('搜刮站：第 2 欄開始才有；到站就可以投票（不用打）；有小屋、箱子、生活車廂的門；箱子裡是火車模式的東西，房主、加入的人擲出來一樣', () => {
  let loot = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const m = routeMap(seed);
    assert.ok(m.cols[1].every((n) => n.type !== 'loot'));
    loot += m.cols.flat().filter((n) => n.type === 'loot').length;
  }
  assert.ok(loot > 10, `有搜刮站（${loot}）`);
  const w = lootWorld();
  const T = w.zm.train;
  assert.equal(T.station.type, 'loot');
  assert.equal(T.phase, 'route');
  assert.equal(T.fight, null);
  assert.equal(T.loot.left, LOOT_STATION.time);
  assert.equal(w.map.getBlock(LOOT_DOOR.x, LOOT_DOOR.y), B.DOOR, '生活車廂的門');
  const L = w.zm.train.lootMap;
  assert.ok(L && L.buildings.length > 0, '有房子');
  const S = L.buildings[0];
  assert.equal(w.map.getBlock(S.x0, S.y0), B.WALL);
  for (const [x, y] of L.doors) assert.equal(w.map.getBlock(x, y), B.NONE, '門口');
  assert.ok(L.props.length > 0, '有擺設（家具、機器、貨架…）');
  assert.equal(w.containers.filter((c) => c.kind !== 'tbox').length, lootBoxes(w).length); // 1.14.0 生活車廂的雜物箱不算
  assert.equal(w.map.w, LOOT_MAP.w, '搜刮站的地圖比較大');
  const allowed = new Set(['train_coal', 'train_planks', 'train_parts', 'train_tammo', 'loot_cloth', 'med_bandage', 'med_splint', 'med_firstaid', 'med_adrenaline', 'ammo_9mm', 'ammo_12g', 'ammo_556', 'melee_machete', 'melee_axe', 'melee_wrench', 'shotgun_pump', 'smg_worn', 'throw_frag', ...Object.keys(MELEE).filter((id) => MELEE[id].train), ...TMATS.map((m) => m.item), 'ammo_bolt', ...Object.values(FOUND_GUNS).flat().map(([id]) => id), 'bag_hiking', 'bag_military', 'vest_work', 'vest_tactical', 'train_steel', ...TVAL_IDS]); // 1.25.0 鐵板、貴重品 // 1.9.0 背心 // 0.90 照搜刮站的槍、弩箭 // 0.89 材料、手榴彈、新的近戰武器 // 1.0.0 大背包
  const items = w.containers.flatMap((c) => c.items);
  assert.ok(items.length > 5);
  for (const it of items) assert.ok(allowed.has(it.id), `${it.id} 不是火車模式的東西`);
  const mirror = createWorld(w.seed, null, { map: TRAIN_MAP, players: 0, run: T.run });
  assert.deepEqual(mirror.containers.map((c) => c.items.map((it) => [it.id, it.n])), w.containers.map((c) => c.items.map((it) => [it.id, it.n])), '加入的人擲出來一樣');
  // 一般的站沒有門、沒有箱子
  const st = createWorld(9, null, { map: TRAIN_MAP, players: 1 });
  assert.equal(st.map.getBlock(LOOT_DOOR.x, LOOT_DOOR.y), B.WALL);
  assert.deepEqual(st.containers.map((c) => c.kind), ['tbox'], '只有生活車廂的雜物箱（1.14.0）');
  assert.ok(TRAIN_LOOT.crate.table.length > 0);
});

test('時間：剩 30 秒汽笛響；時間到了沒人投也會走（隨便一站），倒數比一般的站久；決定的時候汽笛長鳴', () => {
  const w = lootWorld(1);
  const T = w.zm.train;
  T.loot.started = true; // 0.91 有人下車了才開始倒數
  T.loot.left = LOOT_STATION.whistle + 0.05;
  for (let i = 0; i < 10; i++) stepWorldMulti(w, idle(w));
  assert.equal(T.loot.whistled, true);
  assert.ok(w.events.some((e) => e.type === 'twhistle' && !e.go));
  T.loot.left = 0.01;
  for (let i = 0; i < 3; i++) stepWorldMulti(w, idle(w));
  assert.equal(T.phase, 'depart', '沒人投也走了');
  assert.ok(nextChoices(T.run).some((o) => o.node === T.next));
  assert.ok(Math.abs(T.timer - LOOT_STATION.depart) < 0.2);
  assert.ok(w.events.some((e) => e.type === 'twhistle' && e.go === true));
  // 0.93.3 要先下車搜：一到站投不了；有人下過車、大家都回到車上才能投（大家都投了：提早走）
  const v = lootWorld(1);
  const c = nextChoices(v.zm.train.run)[0].node;
  assert.equal(trainVote(v, v.players[0].id, c), false, '一到站還不能投');
  v.zm.train.loot.started = true; // 有人下過車（現在大家都在車上）
  stepWorldMulti(v, idle(v));
  assert.equal(v.zm.train.loot.voteOpen, true, '大家都回到車上：可以投了');
  assert.ok(v.events.some((e) => e.type === 'tvoteopen'));
  assert.equal(trainVote(v, v.players[0].id, c), true);
  stepWorldMulti(v, idle(v));
  assert.equal(v.zm.train.phase, 'depart');
});

test('殭屍：到站一陣子之後從地圖邊上過來；車外附近有人就追他，大家都上車了就去拆窗戶', () => {
  const w = lootWorld(1);
  const p = w.players[0];
  p.hp = p.maxHp = 1e6;
  for (let i = 0; i < SIM_HZ * (LOOT_STATION.first + 10); i++) stepWorldMulti(w, idle(w));
  assert.ok(w.entities.some((e) => e.horde && !e.dead), '有殭屍過來');
  const win = w.zm.windows[0];
  const z = spawnHordeAt(w, 'zombie', win, 30.5, 30.5);
  p.x = 32.5;
  p.y = 31.5;
  assert.equal(inTrain(p), false);
  lootZombie(w, z);
  assert.equal(z.zstate, 'in', '追車外的人');
  p.x = 15.5;
  p.y = TOP + 2.5;
  assert.equal(inTrain(p), true);
  lootZombie(w, z);
  assert.equal(z.zstate, 'out', '大家都上車了：去拆窗戶');
});

test('煤袋、一捆木板：走進車廂就放下（全隊燃料 +1、木板 +2）；在車外不會', () => {
  const w = lootWorld(1);
  const T = w.zm.train;
  const p = w.players[0];
  p.inv.push(makeItem(w, 'train_coal'), makeItem(w, 'train_coal'), makeItem(w, 'train_planks'));
  p.x = 30.5;
  p.y = 30.5;
  const f0 = T.run.fuel;
  const w0 = T.wood;
  trainDeposit(w);
  assert.equal(count(p, 'train_coal'), 2, '在車外不會放下');
  p.x = CARS.living.x0 + 4.5;
  p.y = TOP + 2.5;
  stepWorldMulti(w, idle(w));
  assert.equal(count(p, 'train_coal'), 0);
  assert.equal(count(p, 'train_planks'), 0);
  assert.equal(T.run.fuel, f0 + 2);
  assert.equal(T.wood, w0 + 2);
  assert.ok(w.events.some((e) => e.type === 'tdeposit' && e.fuel === 2 && e.wood === 2));
});

test('被丟在站上：搜刮站開車的時候不在車上的人（一般的站不會）', () => {
  const w = lootWorld(1);
  const p = w.players[0];
  p.x = 30.5;
  p.y = 32.5;
  assert.equal(leftBehind(w, p), true);
  p.x = 15.5;
  p.y = TOP + 2.5;
  assert.equal(leftBehind(w, p), false);
  const st = createWorld(9, null, { map: TRAIN_MAP, players: 1 });
  const q = st.players[0];
  q.x = 30.5;
  q.y = 32.5;
  assert.equal(leftBehind(st, q), false);
});

test('工作台：乾淨的布 2 塊做一個簡易繃帶；不夠就做不出來；簡易繃帶止血、最多回到 50（本來就比較多就不回）', () => {
  const w = lootWorld(1);
  const p = w.players[0];
  p.inv = p.inv.filter((it) => it.id !== 'loot_cloth');
  p.x = 17; // 0.89：站在工作台旁邊，在製作畫面點「簡易繃帶」（第 0 個配方）
  p.y = TOP + 3.5;
  assert.equal(trainCraftItem(w, p.id, 0), false);
  const cloth = makeItem(w, 'loot_cloth', 3);
  cloth.n = 3;
  p.inv.push(cloth);
  assert.equal(trainCraftItem(w, p.id, 0), true);
  assert.equal(count(p, 'loot_cloth'), 3 - 2);
  assert.equal(count(p, 'med_bandage_rough'), 1);
  // 用：止血、最多回到 50
  p.hp = 30;
  p.bleeding = true;
  const band = p.inv.find((it) => it.id === 'med_bandage_rough');
  startUse(w, p, band.uid);
  for (let i = 0; i < SIM_HZ * 15; i++) updateMedical(w, p, 1 / SIM_HZ);
  assert.equal(p.bleeding, false, '止血');
  assert.ok(Math.abs(p.hp - 45) < 0.5, `回 15（${p.hp}）`);
  const b2 = makeItem(w, 'med_bandage_rough', 1);
  p.inv.push(b2);
  p.hp = 44;
  startUse(w, p, b2.uid);
  for (let i = 0; i < SIM_HZ * 15; i++) updateMedical(w, p, 1 / SIM_HZ);
  assert.ok(Math.abs(p.hp - 50) < 0.01, `最多回到 50（${p.hp}）`);
  const b3 = makeItem(w, 'med_bandage_rough', 1);
  p.inv.push(b3);
  p.hp = 70;
  startUse(w, p, b3.uid);
  for (let i = 0; i < SIM_HZ * 15; i++) updateMedical(w, p, 1 / SIM_HZ);
  assert.equal(Math.round(p.hp), 70, '本來就比較多：不回、也不扣');
});

test('事件：汽笛、放下、做繃帶、被丟下的欄位過得了檢查', () => {
  const ev = cleanEvents([
    { type: 'twhistle', go: true },
    { type: 'tdeposit', id: 2, fuel: 1, wood: 2 },
    { type: 'tcraft', id: 2 },
    { type: 'tleft', id: 3 },
  ], 64, 44);
  assert.equal(ev.length, 4);
  assert.equal(ev[0].go, true);
  assert.equal(ev[1].wood, 2);
});

// ---------- 審查後（0.84） ----------
import { nextWorldRun } from '../src/sim/trainrun.js';
import { findInteractable } from '../src/sim/containers.js';

test('審查後：大家都被丟在搜刮站：開車的那一段跳過（不會一開車就全滅）；跳過開車到屍潮的站不給獎勵', () => {
  const w = lootWorld(2);
  const T = w.zm.train;
  for (const p of w.players) {
    p.x = 30.5;
    p.y = 32.5;
  }
  T.next = nextChoices(T.run)[0].node;
  const run = nextWorldRun(w);
  assert.equal(run.drive, undefined, '直接到下一站');
  assert.equal(run.skipped, true);
  // 有人在車上：照樣開車
  w.players[0].x = 15.5;
  w.players[0].y = TOP + 2.5;
  assert.ok(nextWorldRun(w).drive);
});

test('審查後：搜刮站的殭屍不會開門、只追車外的人；決定了路線圖也不會自己跳出來', () => {
  const w = lootWorld(2);
  const [a, b] = w.players;
  a.x = 15.5;
  a.y = TOP + 2.5;
  b.x = 40.5;
  b.y = 30.5;
  for (let i = 0; i < SIM_HZ * (LOOT_STATION.first + 6); i++) stepWorldMulti(w, idle(w));
  const z = w.entities.find((e) => e.horde && !e.dead);
  if (z) assert.equal(z.noDoors, true);
  const win = w.zm.windows[0];
  const h = spawnHordeAt(w, 'zombie', win, 34.5, 29.5); // 離車外的 B 近、離車上的 A 也不遠
  h.noDoors = true;
  lootZombie(w, h);
  assert.equal(h.zstate, 'in');
  for (let i = 0; i < 3; i++) stepWorldMulti(w, idle(w));
  assert.equal(h.rageId, b.id, '追車外的 B，不是車上的 A');
  assert.equal(w.map.getBlock(LOOT_DOOR.x, LOOT_DOOR.y), B.DOOR, '門還關著');
});

test('審查後：火車的砲塔不會出現殭屍模式用分數修、升級的提示', () => {
  const w = lootWorld(1);
  w.zm.turrets.push({ id: 99, owner: -1, train: true, kind: 'mg', x: 30.5, y: TOP + 3, angle: 0, hp: 0, broken: true, level: 1, ammo: 0 });
  const p = w.players[0];
  p.x = 31.6;
  p.y = TOP + 3;
  p.angle = Math.PI;
  const t = findInteractable(w, p);
  assert.ok(!t || (t.kind !== 'zfix' && t.kind !== 'zup'));
});

// ---------- 0.85 時間到了屍潮；活著的人都上車才開 ----------
test('0.85：時間到了屍潮來（強兩級、出得很快），一直出到開車', () => {
  const w = lootWorld(1);
  const T = w.zm.train;
  w.players[0].hp = w.players[0].maxHp = 1e6;
  const r0 = w.zm.round;
  T.loot.t = 100;
  T.loot.started = true; // 0.91 有人下車了才開始倒數
  T.loot.left = 0.01;
  stepWorldMulti(w, idle(w));
  assert.equal(T.loot.horde, true);
  assert.equal(w.zm.round, r0 + LOOT_STATION.horde.diff);
  assert.ok(w.events.some((e) => e.type === 'thorde'));
  const n0 = w.entities.filter((e) => e.horde).length;
  T.votes = {}; // 不要讓它馬上開車：玩家站到車外
  w.players[0].x = 30.5;
  w.players[0].y = 32.5;
  for (let i = 0; i < SIM_HZ * 5; i++) stepWorldMulti(w, idle(w));
  assert.ok(w.entities.filter((e) => e.horde).length - n0 >= 5, '五秒出好幾隻');
});

test('0.85：決定好了，活著的人都在車上才開；有人在車外就一直等，車外的人死了就開；全部死掉就結束', () => {
  const w = lootWorld(2);
  const T = w.zm.train;
  const [a, b] = w.players;
  for (const p of w.players) p.hp = p.maxHp = 1e6;
  a.x = 15.5;
  a.y = TOP + 2.5;
  b.x = 30.5;
  b.y = 32.5;
  const ch = nextChoices(T.run)[0].node;
  T.loot.started = true; // 0.93.3 搜過了、大家回到車上投過票（B 又下車了）
  T.loot.voteOpen = true;
  trainVote(w, a.id, ch);
  trainVote(w, b.id, ch);
  for (let i = 0; i < SIM_HZ * 10; i++) stepWorldMulti(w, idle(w));
  assert.equal(T.phase, 'depart');
  assert.equal(T.loot.waiting, 1, '等 B 上車');
  assert.equal(T.swap, false);
  b.dead = true; // B 死在車外
  for (let i = 0; i < SIM_HZ * (LOOT_STATION.depart + 1); i++) stepWorldMulti(w, idle(w));
  assert.equal(T.swap, true, '車外的人死了：火車開了');
  // 全部死掉
  const v = lootWorld(2);
  for (const p of v.players) p.dead = true;
  stepWorldMulti(v, idle(v));
  assert.ok(v.zm.over);
  assert.match(v.players[0].result.title, /搜刮的時候/);
});

// ---------- 0.86 四種搜刮站、比較大的地圖 ----------
import { generateLootStation, lootSiteOf } from '../src/sim/mapgen_loot.js';
test('0.86：四種搜刮站（村子、工廠、煤場、倉庫區）照種子抽；地圖比較大、箱子很多（搜不完）；每個箱子都走得到；火車、車站的位置跟一般的站一樣', () => {
  const seen = new Set();
  for (let seed = 1; seed <= 80; seed++) {
    const g = generateLootStation(seed);
    seen.add(g.loot.site);
    assert.equal(g.loot.site, lootSiteOf(seed).id);
    assert.equal(g.map.w, LOOT_MAP.w);
    assert.ok(g.loot.boxes.length >= 22, g.loot.site + ' 的箱子：' + g.loot.boxes.length);
    assert.equal(g.map.getBlock(LOOT_DOOR.x, LOOT_DOOR.y), B.DOOR);
    // 從車門外走得到每一個箱子
    const m = g.map;
    const ok = new Uint8Array(m.w * m.h);
    const q = [[LOOT_DOOR.x, LOOT_DOOR.y + 1]];
    ok[(LOOT_DOOR.y + 1) * m.w + LOOT_DOOR.x] = 1;
    while (q.length) {
      const [x, y] = q.pop();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= m.w || ny >= m.h || ok[ny * m.w + nx] || m.isSolid(nx, ny)) continue;
        ok[ny * m.w + nx] = 1;
        q.push([nx, ny]);
      }
    }
    for (const [x, y] of g.loot.boxes) assert.ok([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => ok[(y + dy) * m.w + x + dx]), g.loot.site + ' ' + x + ',' + y + ' 走得到');
  }
  assert.deepEqual([...seen].sort(), LOOT_SITES.filter((s) => (s.seg ?? [1, 2, 3]).includes(1)).map((s) => s.id).sort(), '四種都抽得到（1.30.0 第一段的）');
  // 火車的格子跟一般的站一樣
  const st = createWorld(9, null, { map: TRAIN_MAP, players: 1 });
  const g = generateLootStation(5);
  for (let y = TOP; y <= TOP + 5; y++) for (let x = CARS.living.x0; x <= CARS.loco.x1; x++) {
    if (trainDoors().some((d) => d.x === x && d.y === y)) { // 1.31.5 每一節車廂上下各一扇車門
      assert.equal(g.map.getBlock(x, y), B.DOOR);
      continue;
    }
    assert.equal(g.map.getBlock(x, y), st.map.getBlock(x, y));
  }
});

// ---------- 0.88 燃料上限、煤場變少 ----------
import { ROUTE } from '../src/data/train.js';
import { addFuel } from '../src/sim/trainrun.js';
test('0.88：燃料最多 12（煤水車就這麼大）；滿了煤袋留在身上，用掉了再放；一開始 6、補給站 +3', () => {
  assert.equal(ROUTE.fuelCap, 12);
  assert.equal(newRun(1).fuel, 6);
  assert.equal(ROUTE.supply.fuel, 3);
  const r = { fuel: 11 };
  assert.equal(addFuel(r, 3), 1);
  assert.equal(r.fuel, 12);
  const w = lootWorld(1);
  const T = w.zm.train;
  const p = w.players[0];
  T.run.fuel = 10;
  for (let i = 0; i < 4; i++) p.inv.push(makeItem(w, 'train_coal'));
  p.x = CARS.living.x0 + 4.5;
  p.y = TOP + 2.5;
  trainDeposit(w);
  assert.equal(T.run.fuel, 12, '只放得下 2 袋');
  assert.equal(count(p, 'train_coal'), 2, '另外 2 袋留在身上');
  T.run.fuel = 11;
  trainDeposit(w);
  assert.equal(T.run.fuel, 12);
  assert.equal(count(p, 'train_coal'), 1, '燃料用掉了再放');
  // 煤場：整張地圖大約 15～25 袋
  let bags = 0;
  let maps = 0;
  for (let seed = 1; maps < 15; seed++) {
    if (lootSiteOf(seed).id !== 'coal') continue;
    const g = createWorld(seed, null, { map: TRAIN_MAP, players: 0, run: T.run });
    bags += g.containers.flatMap((c) => c.items).filter((it) => it.id === 'train_coal').length;
    maps++;
  }
  assert.ok(bags / maps >= 10 && bags / maps <= 28, `煤場平均 ${bags / maps} 袋`);
});
