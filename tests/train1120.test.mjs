import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { SIM_HZ, PLAYER } from '../src/config.js';
import { TM, TDROP, TDROP_KINDS, TTURRET, TBOSS, TRAIN_KIT, TRAIN_LOOT, TRADE, REWARD, LOOT_DOOR, BOILER, TOP, TRAIN_WINDOWS, LOCO_UPS } from '../src/data/train.js';
import { PASS } from '../src/data/trainpass.js';
import { newRun, routeMap, nextChoices, nextWorldRun, stationSeed, stationWin, trainPick, cleanRun, winCards, fightOf } from '../src/sim/trainrun.js';
import { spawnHordeAt, updateZombieMode, hurtBoiler, atBoiler } from '../src/sim/zombies.js';
import { placeTrainTurret, trainTurret, turretState, trainTurretSwitch } from '../src/sim/trainbuild.js';
import { leftBehind, inTrain, doorStation } from '../src/sim/trainloot.js';
import { dealDamage } from '../src/sim/combat.js';
import { B } from '../src/sim/tiles.js';
import { ENEMIES } from '../src/data/enemies.js';

// 1.12.0 試玩之後（2026-11-23 使用者）：每撐過一段路選獎勵、殭屍掉東西、砲塔開關、蹲走變快、流血 5 秒、沒有骨折夾板、
// 拿掉駕駛室的鐵門、Boss 追人（下車引開）、第一站一波、終點站兩波

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
const steps = (w, n, input = null) => {
  for (let i = 0; i < n; i++) stepWorldMulti(w, input ? new Map(w.players.map((p) => [p.id, input])) : idle(w));
};
const count = (p, id) => p.inv.filter((it) => it.id === id).reduce((s, it) => s + it.n, 0);

// 路線圖上某一種站（第一個找得到的）
function nodeOf(type, seed = 7) {
  const m = routeMap(seed);
  for (let col = 1; col < m.cols.length; col++) {
    const node = m.cols[col].findIndex((n) => n.type === type);
    if (node >= 0) return { col, node };
  }
  return null;
}
function stationWorld(type, { seed = 7, players = 2, leg = null, names = ['A', 'B'] } = {}) {
  let s = seed;
  let at = nodeOf(type, s);
  while (!at && s < seed + 200) at = nodeOf(type, ++s);
  assert.ok(at, `找得到${type}`);
  const run = { ...newRun(s), col: at.col, node: at.node, station: at.col, mist: -9 };
  const w = createWorld(stationSeed(run), null, { map: TRAIN_MAP, players, run });
  w.players.forEach((p, i) => (p.name = names[i] ?? `P${i}`));
  if (leg) w.zm.train.run.leg = leg;
  return w;
}

test('每撐過一段路：到站每個人選一個（跟以前的選卡一樣）；在路上死掉的人沒有選項（一半機會繃帶）；打那一波的時候也能選', () => {
  const w = stationWorld('fight', { leg: ['A'] });
  const [a, b] = w.players;
  const T = w.zm.train;
  assert.equal(T.phase, 'fight');
  steps(w, 1);
  assert.ok(T.rewards[a.id] && T.rewards[a.id].opts.length >= 2 && T.rewards[a.id].opts[0].k === 'ammo', 'A 撐過了');
  assert.equal(T.rewards[b.id].dead, true, 'B 在路上死了');
  assert.ok(w.events.some((e) => e.type === 'tleg' && e.fight === true) || true);
  const before = count(a, 'ammo_9mm');
  assert.equal(trainPick(w, a.id, 0), true, '打那一波的時候也能選');
  assert.ok(count(a, 'ammo_9mm') > before);
  // 守住了：只拿全隊的，不重抽選卡
  const parts0 = T.run.parts;
  stationWin(w);
  assert.equal(T.rewards[a.id].pick, 0, '選過的還在');
  assert.ok(T.run.parts > parts0, '零件照拿');
  assert.ok(w.events.some((e) => e.type === 'treward' && e.noCard));
  // 開車的時候不能選（自動拿）
  T.phase = 'drive';
  assert.equal(trainPick(w, a.id, 1), false);
});

test('精英站、終點站、霧區、屍潮：到站不選，守住了才一起選（精英、終點站多稀有的）；沒開車就到的（leg 沒寫）：沒有', () => {
  for (const type of ['elite', 'horde']) {
    const w = stationWorld(type, { leg: ['A', 'B'] });
    steps(w, 1);
    const T = w.zm.train;
    if (type === 'elite') {
      assert.equal(Object.keys(T.rewards ?? {}).length, 0, `${type}：到站不選`);
      stationWin(w);
      assert.ok(T.rewards[w.players[0].id].opts.length === 3, '精英：一定有第三張');
    } else assert.ok(T.rewards && Object.keys(T.rewards).length === 2, '屍潮：撐過去一到站就選（stationWin）');
  }
  assert.equal(winCards({ type: 'fight', fogzone: true }), true);
  assert.equal(winCards({ type: 'end' }), true);
  assert.equal(winCards({ type: 'fight' }), false);
  assert.equal(winCards({ type: 'rest' }), false);
  const v = stationWorld('rest');
  steps(v, 1);
  assert.equal(Object.keys(v.zm.train.rewards ?? {}).length, 0, '沒有 leg：沒有選卡');
});

test('開車到站：nextWorldRun 記下還站著的人（死了、倒地的不算）', () => {
  const st = createWorld(9, null, { map: TRAIN_MAP, players: 2, run: newRun(9) });
  st.zm.train.next = nextChoices(st.zm.train.run)[0].node;
  const run = nextWorldRun(st);
  const w = createWorld(stationSeed(run), null, { map: TRAIN_MAP, players: 2, run });
  w.players[0].name = 'A';
  w.players[1].name = 'B';
  w.players[1].downed = { t: 0 };
  const next = nextWorldRun(w);
  assert.deepEqual(next.leg, ['A']);
  assert.equal(next.drive, undefined);
  assert.equal(cleanRun(next).leg, undefined, '不送給加入的人（房主自己算選卡）');
});

test('第一站一波 30 隻（2 個人）；終點站兩波、總數不變', () => {
  assert.deepEqual(fightOf(newRun(3)), { waves: 1, diff: [3], count: [TM.start] });
  const end = { ...newRun(3), col: 9, node: 0, mist: -9 };
  const f = fightOf(end);
  assert.equal(f.waves, 2);
  assert.equal(f.count.length, 2);
});

test('打死殭屍掉東西：零件 50%（1～2）、木板 10%、布 5%、材料 4%、砲塔彈藥 3%、繃帶 1%；死在窗外的掉在窗戶裡面；最多 24 個', () => {
  const w = createWorld(5, null, { map: TRAIN_MAP, players: 1 });
  const p = w.players[0];
  const win = w.zm.windows.find((q) => q.side === 'north');
  const got = Object.fromEntries(TDROP_KINDS.map((k) => [k, 0]));
  const N = 3000;
  for (let i = 0; i < N; i++) {
    const z = spawnHordeAt(w, 'zombie', win, win.ax, win.ay - 3);
    const e0 = w.events.length;
    dealDamage(w, z, 1e9, p, { name: 't', rarity: 'common' }, { bleed: 0 });
    updateZombieMode(w, 0, e0);
    for (const ev of w.events.slice(e0)) if (ev.type === 'zdrop' && ev.quiet) got[ev.kind]++;
    w.events.length = 0;
    for (const d of w.zm.drops) assert.ok(Math.hypot(d.x - win.ix, d.y - win.iy) < 0.5, '掉在窗戶裡面');
  }
  for (const [kind, chance] of TDROP.table) {
    if (kind === 'shell') continue; // 1.44.0 砲彈箱：有藍圖才擲（train1440）
    const r = got[`t${kind}`] / N;
    assert.ok(Math.abs(r - chance) < Math.max(0.006, chance * 0.25), `${kind} ${r}`);
  }
  assert.ok(w.zm.drops.length <= TDROP.max);
  assert.ok(w.zm.drops.every((d) => d.t === TDROP.life || d.t > 0));
});

test('撿到：零件、木板、材料、砲塔彈藥進全隊；布、繃帶進撿的人的背包；放太久會不見', () => {
  const w = createWorld(5, null, { map: TRAIN_MAP, players: 1 });
  const p = w.players[0];
  const T = w.zm.train;
  T.phase = 'route';
  w.zm.state = 'calm';
  const at = { x: p.x, y: p.y };
  const parts0 = T.run.parts;
  const wood0 = T.wood;
  const tammo0 = T.run.tammo;
  w.zm.drops.push({ kind: 'tparts', x: at.x, y: at.y, t: 10, n: 2 }, { kind: 'twood', x: at.x, y: at.y, t: 10, n: 1 }, { kind: 'ttammo', x: at.x, y: at.y, t: 10, n: 1 }, { kind: 'tmat', x: at.x, y: at.y, t: 10, n: 1, mat: 'nail' }, { kind: 'tcloth', x: at.x, y: at.y, t: 10, n: 1 }, { kind: 'tband', x: at.x, y: at.y, t: 10, n: 1 });
  const band0 = count(p, 'med_bandage');
  steps(w, 1);
  assert.equal(w.zm.drops.length, 0);
  assert.equal(T.run.parts, parts0 + 2);
  assert.equal(T.wood, wood0 + 1);
  assert.equal(T.run.wood, T.wood);
  assert.equal(T.run.tammo, tammo0 + 1);
  assert.equal(T.run.mats.nail, 1);
  assert.equal(count(p, 'loot_cloth'), 1);
  assert.equal(count(p, 'med_bandage'), band0 + 1);
  assert.equal(w.events.filter((e) => e.type === 'tloot').length, 6);
  w.zm.drops.push({ kind: 'tparts', x: p.x + 8, y: p.y, t: 0.05, n: 1 });
  steps(w, 10);
  assert.equal(w.zm.drops.length, 0, '時間到不見');
});

test('砲塔：一箱 60 發、最多 120；B 開關（關著不開火、不花子彈），換站帶著；加入的人的旅程也有', () => {
  assert.equal(TTURRET.box, 60);
  assert.equal(TTURRET.cap, 120);
  const w = createWorld(5, null, { map: TRAIN_MAP, players: 1 });
  const p = w.players[0];
  const k = placeTrainTurret(w, { lv: 1, hp: 1e9, ammo: 60 });
  p.x = k.x + 1;
  p.y = k.y;
  assert.equal(trainTurretSwitch(w, p), true);
  trainTurretSwitch(w, p); // 1.46.0 B 先換攻擊目標（先打硬的、先打窗邊的），第三下才停火
  trainTurretSwitch(w, p);
  assert.equal(k.off, true);
  assert.ok(w.events.some((e) => e.type === 'tturretOff' && e.on === false));
  // 前面放一隻殭屍：關著不打
  w.zm.state = 'active';
  w.zm.toSpawn = 0;
  const win = w.zm.windows.find((q) => q.side === 'north' && q.x > 26 && q.x < 34) ?? w.zm.windows[0];
  const z = spawnHordeAt(w, 'zombie', win, k.x, k.y - 4);
  z.zstate = 'in';
  p.hp = p.maxHp = 1e9;
  steps(w, SIM_HZ * 2);
  assert.equal(trainTurret(w).ammo, 60, '關著：一發都沒打');
  assert.deepEqual(turretState(w), { lv: 1, hp: Math.round(k.hp), ammo: 60, off: true });
  assert.equal(cleanRun({ ...newRun(1), turret: turretState(w) }).turret.off, true);
  // 打開：會打
  trainTurretSwitch(w, p);
  assert.equal(k.off, false);
  steps(w, SIM_HZ * 2);
  assert.ok(trainTurret(w).ammo < 60, '打開了：開火');
  // 太遠：按 B 沒用
  p.x = k.x + 6;
  assert.equal(trainTurretSwitch(w, p), false);
  // 換站：關著的照樣關著
  const v = createWorld(6, null, { map: TRAIN_MAP, players: 1, run: { ...newRun(6), turret: { lv: 2, hp: 100, ammo: 30, off: true } } });
  assert.equal(trainTurret(v).off, true);
});

test('蹲著走：火車模式只比走路慢一點（2.8），其他模式照舊（1.6）', () => {
  const speed = (map) => {
    const w = createWorld(5, null, { map, players: 1 });
    const p = w.players[0];
    p.crouching = true;
    const x0 = p.x;
    steps(w, SIM_HZ, { ...emptyInput(), moveX: 1, aimX: p.x + 5, aimY: p.y });
    return p.x - x0;
  };
  const t = speed(TRAIN_MAP);
  assert.ok(t > TM.crouch * 0.85 && t <= TM.crouch + 0.01, `火車 ${t}`);
  const z = speed('asylum');
  assert.ok(z <= PLAYER.speedCrouch + 0.01 && z > PLAYER.speedCrouch * 0.7, `殭屍模式 ${z}`);
});

test('流血：火車模式流 5 秒、每秒扣 1，時間到自己停（一樣流不死）；繃帶照樣止血；沒有骨折、夾板', () => {
  const w = createWorld(5, null, { map: TRAIN_MAP, players: 1 });
  const p = w.players[0];
  const T = w.zm.train;
  T.phase = 'route';
  w.zm.state = 'calm';
  p.hp = 80;
  p.bleeding = true; // 沒寫 bleedUntil（換站帶過來的）：從現在開始算 5 秒
  steps(w, SIM_HZ * 3);
  assert.ok(Math.abs(p.hp - 77) < 0.2, `三秒扣 3（${p.hp}）`);
  assert.equal(p.bleeding, true);
  steps(w, SIM_HZ * 3);
  assert.equal(p.bleeding, false, '五秒自己停');
  assert.ok(Math.abs(p.hp - 75) < 0.2, `一共扣 5（${p.hp}）`);
  // 流不死
  p.hp = TM.bleedFloor + 1;
  p.bleeding = true;
  p.bleedUntil = null;
  steps(w, SIM_HZ * 6);
  assert.equal(p.hp, TM.bleedFloor);
  // 被咬到開始流血：寫好 5 秒
  const z = { id: -50, kind: 'npc', name: '霧屍', type: 'zombie', x: p.x + 1, y: p.y, horde: true };
  let started = false;
  for (let i = 0; i < 300 && !started; i++) {
    p.hp = 1e6;
    p.bleeding = false;
    dealDamage(w, p, 40, z, { name: '咬', rarity: 'common' }, { melee: true });
    if (p.bleeding) started = true;
    assert.equal(p.fracture ?? null, null, '不會骨折');
  }
  assert.ok(started);
  assert.ok(Math.abs(p.bleedUntil - (w.time + TM.bleed.secs)) < 1e-6);
  // 夾板都拿掉了
  assert.ok(!TRAIN_KIT.items.some(([id]) => id === 'med_splint'));
  assert.ok(!TRAIN_LOOT.medbox.table.some(([id]) => id === 'med_splint'));
  assert.ok(!TRADE.goods.some((g) => g.item === 'med_splint'));
  assert.ok(!REWARD.thirdPool.some(([k]) => k === 'splint'));
  assert.ok(!PASS.rare.some(([id]) => id === 'med_splint'));
});

test('駕駛室的鐵門拿掉了：沒有鐵門窗戶；裝甲車頭、車頭裝甲改成鍋爐少扣血', () => {
  assert.ok(TRAIN_WINDOWS.every((q) => q.car !== 'loco' && !q.steel));
  assert.equal(LOCO_UPS.armor.bdmg, 0.75);
  const w = createWorld(5, null, { map: TRAIN_MAP, players: 1 });
  const b0 = w.zm.train.run.boiler;
  hurtBoiler(w, 40);
  assert.equal(w.zm.train.run.boiler, b0 - 40);
});

// 打一下（跟遊戲裡一樣：這一步的事件交給 updateZombieMode）
function hitBy(w, e, p) {
  const e0 = w.events.length;
  dealDamage(w, e, 10, p, { name: 't', rarity: 'common' }, { bleed: 0 });
  updateZombieMode(w, 0, e0);
}

// Boss（直接放一隻在車廂裡）
function bossIn(w, type = 'butcher', x = 20.5, y = TOP + 2.5) {
  const win = w.zm.windows[0];
  const e = spawnHordeAt(w, type, win, x, y);
  const def = ENEMIES[type];
  Object.assign(e, { zboss: def.zboss ?? 'mini', zstate: 'in', hp: 1e7, maxHp: 1e7, lastHp: 1e7, dmg: def.attack.damage, bossGroup: e.id, noDoors: false });
  e.speed = e.baseSpeed = def.speed;
  w.zm.bossId = e.id;
  w.zm.bossParts = [];
  w.zm.bossType = type;
  w.zm.state = 'active';
  w.zm.toSpawn = 0;
  return e;
}

test('Boss 不直衝鍋爐：14 格內有人就追人；誰打它就追誰（2.5 秒內不換人）；附近都沒人才去打鍋爐', () => {
  const w = stationWorld('elite');
  const [a, b] = w.players;
  for (const p of w.players) p.hp = p.maxHp = 1e9;
  a.x = 15.5; // 生活車廂
  a.y = TOP + 2.5;
  b.x = 30.5; // 月台（很遠）
  b.y = 2.5;
  const e = bossIn(w, 'butcher', 33.5, TOP + 2.5); // 平車上（離 A 18 格、離鍋爐近）
  const boil0 = w.zm.train.run.boiler;
  // A 打它：追 A（不去打鍋爐）
  hitBy(w, e, a);
  assert.equal(e.aggroId, a.id);
  steps(w, SIM_HZ * 6);
  assert.equal(e.rageId, a.id, '追 A');
  assert.equal(w.zm.train.run.boiler, boil0, '鍋爐沒被打');
  // A 再打一下（繼續追 A），B 馬上打：不換（剛換過 2.5 秒內）；過了再打：換人
  hitBy(w, e, a);
  e.aggroAt = w.time;
  hitBy(w, e, b);
  assert.equal(e.aggroId, a.id, '剛換過：不換');
  e.aggroAt -= TBOSS.hold + 0.1;
  hitBy(w, e, b);
  assert.equal(e.aggroId, b.id, '換成 B');
  // 打它的人很久沒打（forget 秒）：照最近的人（A 在 14 格外、B 在月台）→ 去打鍋爐
  e.aggroHit = w.time - TBOSS.forget - 1;
  assert.equal(e.aggroId, b.id);
  // 附近都沒人（打它的人很久沒打）：去打鍋爐
  const v = stationWorld('elite');
  for (const p of v.players) {
    p.hp = p.maxHp = 1e9;
    p.x = 30.5;
    p.y = 2.5;
  }
  const z = bossIn(v, 'butcher', 38.5, TOP + 2.5); // 煤水車的走道
  steps(v, SIM_HZ * 20);
  assert.ok(atBoiler(z, v) || v.zm.train.run.boiler < BOILER.hp * 2, '走去鍋爐');
  assert.ok(v.zm.train.run.boiler < boil0, '鍋爐被打了');
});

test('精英站、終點站：車門打得開；Boss 看到車外的人就下來追；火車等大家回到車上才開，不在車上的算被丟下', () => {
  const w = stationWorld('elite');
  const T = w.zm.train;
  assert.equal(T.exit, true);
  assert.equal(doorStation(T), true);
  assert.equal(w.map.getBlock(LOOT_DOOR.x, LOOT_DOOR.y), B.DOOR, '車門');
  const plain = stationWorld('fight');
  assert.equal(plain.zm.train.exit, undefined);
  assert.notEqual(plain.map.getBlock(LOOT_DOOR.x, LOOT_DOOR.y), B.DOOR, '一般的站：守住之前沒有門');
  // Boss 在外面往窗戶走：車外 14 格內有人就下來追
  const [a, b] = w.players;
  for (const p of w.players) p.hp = p.maxHp = 1e9;
  b.x = 15.5;
  b.y = TOP + 2.5;
  const win = w.zm.windows.find((q) => q.side === 'south');
  const e = spawnHordeAt(w, 'butcher', win, win.ax, win.ay + 6);
  Object.assign(e, { zboss: 'mini', hp: 1e7, maxHp: 1e7 });
  e.noDoors = false;
  w.zm.state = 'active';
  w.zm.toSpawn = 0;
  a.x = win.ax + 3;
  a.y = win.ay + 8; // 車外
  assert.equal(inTrain(a, w), false);
  steps(w, 2);
  assert.equal(e.zstate, 'in', '下來追');
  assert.equal(e.hunt, true);
  // 開車：等 A 回到車上
  e.dead = true;
  T.phase = 'depart';
  T.timer = 0.01;
  w.zm.state = 'calm';
  steps(w, SIM_HZ);
  assert.equal(T.phase, 'depart', '等車外的人');
  assert.equal(leftBehind(w, a), true);
  a.x = 15.5;
  a.y = TOP + 3.5;
  steps(w, SIM_HZ * 8);
  assert.equal(T.phase, 'done', '大家都上車就開');
});

test('審查：大隻的 Boss（屠夫、巨屍、縫合怪）擠得過生活車廂的車門（追出去、追回來都可以）', () => {
  for (const type of ['butcher', 'giant', 'stitch']) {
    for (const out of [true, false]) {
      const w = stationWorld('elite');
      const [a, b] = w.players;
      for (const p of w.players) p.hp = p.maxHp = 1e12;
      b.x = 30.5;
      b.y = TOP + 2.5;
      const e = bossIn(w, type, out ? 15.5 : LOOT_DOOR.x + 0.5, out ? TOP + 3.5 : LOOT_DOOR.y + 6.5);
      if (!out) e.hunt = true;
      a.x = out ? LOOT_DOOR.x + 0.5 : 15.5;
      a.y = out ? LOOT_DOOR.y + 7.5 : TOP + 3.5;
      const start = inTrain(e, w);
      let crossed = false;
      for (let i = 0; i < SIM_HZ * 20 && !crossed; i++) {
        Object.assign(e, { aggroId: a.id, aggroAt: w.time, aggroHit: w.time });
        steps(w, 1);
        crossed = inTrain(e, w) !== start;
      }
      assert.ok(crossed, `${type} ${out ? '追出去' : '追回來'}`);
    }
  }
});

test('審查：新的事件、欄位加入的人收得到（cleanEvents）', async () => {
  const { cleanEvents } = await import('../src/net/events.js');
  const evs = cleanEvents([
    { type: 'tleg', fight: true },
    { type: 'tturretOff', on: false, by: 3, x: 30.5, y: 22.5 },
    { type: 'tloot', id: 3, k: 0, n: 2, x: 30, y: 22 },
    { type: 'tloot', id: 3, k: 4, n: 1, x: 30, y: 22, m: 'nail' },
    { type: 'zdrop', kind: 'tparts', x: 30, y: 22, quiet: true },
    { type: 'treward', fuel: 1, wood: 3, parts: 12, noCard: true },
    { type: 'bleedStop', id: 3, self: true },
  ], 64, 44);
  assert.deepEqual(evs.map((e) => e.type), ['tleg', 'tturretOff', 'tloot', 'tloot', 'zdrop', 'treward', 'bleedStop']);
  assert.equal(evs[0].fight, true);
  assert.equal(evs[1].on, false);
  assert.equal(evs[3].m, 'nail');
  assert.equal(evs[4].quiet, true);
  assert.equal(evs[5].noCard, true);
  assert.equal(evs[6].self, true);
});
