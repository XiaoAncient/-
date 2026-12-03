// 火車模式的加掛車廂（0.98，F 批；2026-11-20 使用者選了方案 A：火車真的變長）
//   在機廠用全隊的零件加掛（data/train.js 的 XCAR、CAR_TYPES），下一段路開始掛在車上：接在平車前面，煤水車、車頭往前移（trainLay）。
//   每多一節燃料多燒 XCAR.fuel（trainpass.js 的 fuelMul）；一種只能掛一節，最多 XCAR.max 節。
//   倉庫車廂：全隊共用的置物櫃（容器 tlocker：同種東西疊在一起，CAR_TYPES.store.slots 疊），
//     裡面的東西跟著火車走：換世界的時候 storeOut 收進 run.store，新的世界照 run.store 放回去（房主才有；加入的人搜的時候房主送）
import { WINX, carOpen, TSPEC, lupOpen } from '../data/train.js';
import { ammoCard, addStack } from './trainrun.js';
import { depotAt, XCAR, CAR_TYPES, CAR_IDS, layOf, xcarProps, TRAIN_WINDOWS, DEPOT, maxCars, LOCO_UPS, LOCO_UP_IDS, TRAIN_PROPS, TBOX } from '../data/train.js';
import { addContainer } from './containers.js';

// 有沒有掛這一種（這一個世界的火車；在機廠剛買的要下一段路才掛上）
export function hasCar(world, type) {
  return layOf(world).cars.some((c) => c.type === type);
}

// 機廠：k 是 CAR_IDS 的第幾種。不合規矩的（不在機廠、不是選路線的時候、掛過了、滿了、零件不夠、死了）不理
export function depotCar(world, id, k) {
  const T = world.zm?.train;
  const type = Number.isInteger(k) ? CAR_IDS[k] : undefined; // 0.99.1 審查：'length'、'1' 這種不算
  if (!T || world.zm.over || !type || !Object.hasOwn(CAR_TYPES, type) || !depotAt(T.station) || T.phase !== 'route') return false; // 1.17.0 終點前一站也有機廠；0.99.1 決定了（開車倒數）就不能買：燃料已經照原本的算好了
  const p = world.players.find((q) => q.id === id);
  if (!p || p.dead || p.result) return false;
  const run = T.run;
  const cars = Array.isArray(run.cars) ? run.cars : (run.cars = []);
  if (!carOpen(run, type)) return false; // 1.32.0 後面幾段才開放的
  const cost = CAR_TYPES[type].cost;
  if (cars.includes(type) || cars.length >= maxCars(run) || (run.parts ?? 0) < cost) return false; // 1.1.0 最多幾節照車頭
  run.parts -= cost;
  attachCar(run, type);
  world.events.push({ type: 'tcar', id, k });
  return true;
}

// 1.32.0 機廠：窗戶的最後一級選哪一種（WINX.kinds 的第 k 種；整列火車都一樣，這一趟不能換；第二段的機廠開始）。不合規矩的不理
export function depotWinBr(world, id, k) {
  const T = world.zm?.train;
  const br = Number.isInteger(k) ? WINX.kinds[k] : undefined;
  if (!T || world.zm.over || !br || !depotAt(T.station) || T.phase !== 'route') return false;
  const p = world.players.find((q) => q.id === id);
  if (!p || p.dead || p.result) return false;
  if ((T.run.seg ?? 1) < WINX.seg || T.run.winBr) return false;
  T.run.winBr = br;
  world.events.push({ type: 'twinbr', id, k });
  return true;
}

// 1.33.0 機廠：砲塔 Lv5 的專精選哪一種（TSPEC.kinds 的第 k 種；整列火車都一樣，這一趟不能換；第二段的機廠開始，TSPEC.cost 個零件）。不合規矩的不理
export function depotTspec(world, id, k) {
  const T = world.zm?.train;
  const sp = Number.isInteger(k) ? TSPEC.kinds[k] : undefined;
  if (!T || world.zm.over || !sp || !depotAt(T.station) || T.phase !== 'route') return false;
  const p = world.players.find((q) => q.id === id);
  if (!p || p.dead || p.result) return false;
  if ((T.run.seg ?? 1) < TSPEC.seg || T.run.tspec || (T.run.parts ?? 0) < TSPEC.cost) return false;
  T.run.parts -= TSPEC.cost;
  T.run.tspec = sp;
  world.events.push({ type: 'ttspec', id, k });
  return true;
}

// 1.7.0 機廠：車頭升級（LOCO_UP_IDS 的第 k 種；全隊的零件，一種一次）。不合規矩的不理
export function depotLup(world, id, k) {
  const T = world.zm?.train;
  const up = Number.isInteger(k) ? LOCO_UP_IDS[k] : undefined;
  if (!T || world.zm.over || !up || !Object.hasOwn(LOCO_UPS, up) || !depotAt(T.station) || T.phase !== 'route') return false; // 1.17.0
  const p = world.players.find((q) => q.id === id);
  if (!p || p.dead || p.result) return false;
  const run = T.run;
  const lups = Array.isArray(run.lups) ? run.lups : (run.lups = []);
  if (lups.includes(up) || !lupOpen(run, up) || (run.parts ?? 0) < LOCO_UPS[up].cost) return false; // 1.34.0 第三段才開放的、要先裝前一級的
  run.parts -= LOCO_UPS[up].cost;
  lups.push(up);
  world.events.push({ type: 'tlup', id, k });
  return true;
}

// 加掛一節（機廠買的、1.3.0 出發的時候加的）：接在最後面；0.99 裝甲車廂的兩扇窗直接是鋼板（窗戶的編號照加掛的順序接在後面）
export function attachCar(run, type) {
  const cars = Array.isArray(run.cars) ? run.cars : (run.cars = []);
  if (cars.includes(type) || !Object.hasOwn(CAR_TYPES, type)) return false;
  cars.push(type);
  if (type === 'armor') {
    const wl = Array.isArray(run.winLv) ? run.winLv : (run.winLv = []);
    for (let j = 0; j < XCAR.win.length; j++) wl[TRAIN_WINDOWS.length + (cars.length - 1) * XCAR.win.length + j] = DEPOT.win.tear.length - 1;
    for (let i = 0; i < wl.length; i++) wl[i] ??= 0;
  }
  return true;
}

// 0.99 醫療床的格子（這一個世界的火車）
export function isMedBed(world, x, y) {
  return layOf(world).cars.some((c) => c.type === 'med' && xcarProps(c).some((p) => p.kind === 'medbed' && x >= p.x && x < p.x + p.w && y === p.y));
}

// 0.99 醫療床：按 E 躺一下，回兩成生命。每一站每個人一次（開車的路上算前一站；名字記在 run.beds，到站清掉）
export function bedUse(world, p) {
  const T = world.zm?.train;
  if (!T || world.zm.over || p.dead || p.downed || !hasCar(world, 'med')) return false;
  const say = (text) => world.events.push({ type: 'notice', id: p.id, text });
  const beds = Array.isArray(T.run.beds) ? T.run.beds : (T.run.beds = []);
  if (beds.includes(p.name)) return say('這一站已經躺過了（到下一站再來）'), false;
  if (p.hp >= p.maxHp) return say('生命是滿的，不用躺'), false;
  const n = Math.min(p.maxHp - p.hp, Math.round(p.maxHp * CAR_TYPES.med.heal));
  p.hp += n;
  beds.push(p.name);
  world.events.push({ type: 'tbed', id: p.id, n });
  return true;
}

// 1.32.0 彈藥車廂的彈藥架（這一個世界的火車）
export function isAmmoRack(world, x, y) {
  return layOf(world).cars.some((c) => c.type === 'ammo' && xcarProps(c).some((p) => p.kind === 'ammo' && x >= p.x && x < p.x + p.w && y === p.y));
}

// 1.32.0 彈藥架：按 E 拿手上那把槍的子彈（CAR_TYPES.ammo.rack 發 9mm 換算）。每一站每個人一次（名字記在 run.racks，到站清掉，跟醫療床一樣）
// 1.47.0 any：砲塔座上的彈藥架（不用彈藥車廂）
export function rackUse(world, p, any = false) {
  const T = world.zm?.train;
  if (!T || world.zm.over || p.dead || p.downed || (!any && !hasCar(world, 'ammo'))) return false;
  const say = (text) => world.events.push({ type: 'notice', id: p.id, text });
  const racks = Array.isArray(T.run.racks) ? T.run.racks : (T.run.racks = []);
  if (racks.includes(p.name)) return say('這一站已經拿過了（到下一站再來）'), false;
  const c = ammoCard(p, CAR_TYPES.ammo.rack);
  if (!c.ammo) return say('手上拿著槍才拿得到子彈'), false;
  addStack(world, p, c.ammo, c.n);
  racks.push(p.name);
  world.events.push({ type: 'tammoRack', id: p.id, n: c.n, ammo: c.ammo });
  return true;
}

// 開局（world.js 的 createWorld，房主、加入的人都跑：容器的編號要一樣）：倉庫車廂的置物櫃
export function setupCars(world) {
  const T = world.zm?.train;
  if (!T) return;
  for (const c of layOf(world).cars) {
    if (c.type !== 'store') continue;
    const L = xcarProps(c).find((q) => q.kind === 'locker');
    const items = world.mirror ? [] : (Array.isArray(T.run.store) ? T.run.store : []).filter((it) => it && typeof it.id === 'string');
    for (const it of items) it.uid = world.nextUid++; // 東西的編號重新給（每一站是新的世界）
    const k = addContainer(world, { kind: 'tlocker', x: L.x + L.w / 2, y: L.y + 0.9, tile: L.y * world.map.w + L.x + 1, items, revealed: items.length, capacity: CAR_TYPES.store.slots, merge: true });
    for (let i = 0; i < L.w; i++) world.containerAt.set(L.y * world.map.w + L.x + i, k); // 整排櫃子都按得到（站在走道上，櫃子前面）
  }
  // 1.14.0 生活車廂的雜物箱（每一站、開車的時候都有；全隊共用，跟置物櫃一樣帶過去：run.box）
  const B = TRAIN_PROPS.find((q) => q.kind === 'crates');
  if (B) {
    const items = world.mirror ? [] : (Array.isArray(T.run.box) ? T.run.box : []).filter((it) => it && typeof it.id === 'string');
    for (const it of items) it.uid = world.nextUid++;
    const k = addContainer(world, { kind: 'tbox', x: B.x + B.w / 2, y: B.y + 0.9, tile: B.y * world.map.w + B.x, items, revealed: items.length, capacity: TBOX.slots, merge: true });
    for (let i = 0; i < B.w; i++) world.containerAt.set(B.y * world.map.w + B.x + i, k);
  }
  delete T.run.store; // 之後照置物櫃裡的（storeOut）
  delete T.run.box;
  if (T.phase !== 'drive') T.run.beds = []; // 0.99 醫療床：到了新的一站，每個人又可以躺一次
  if (T.phase !== 'drive') T.run.racks = []; // 1.32.0 彈藥架也是
  // 1.32.0 彈藥車廂：到站全隊多一箱砲塔彈藥（房主算；加入的人看快照）
  if (!world.mirror && T.phase !== 'drive' && layOf(world).cars.some((c) => c.type === 'ammo')) T.run.tammo = (T.run.tammo ?? 0) + CAR_TYPES.ammo.box;
}

// 置物櫃（沒有倉庫車廂：null）
export function lockerOf(world) {
  return world.containers?.find((c) => c.kind === 'tlocker') ?? null;
}

// 換世界的時候（trainrun.js 的 nextRun、nextWorldRun）：置物櫃裡的東西帶過去（複製一份，舊的世界不會跟著改）
export function storeOut(world) {
  const c = lockerOf(world);
  const b = boxOf(world); // 1.14.0 生活車廂的雜物箱
  return {
    ...(c ? { store: structuredClone(c.items.filter((it) => it && it.id)) } : {}),
    ...(b ? { box: structuredClone(b.items.filter((it) => it && it.id)) } : {}),
  };
}

// 1.14.0 生活車廂的雜物箱
export function boxOf(world) {
  return world.containers?.find((c) => c.kind === 'tbox') ?? null;
}
