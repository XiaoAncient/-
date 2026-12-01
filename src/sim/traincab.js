// 1.31.5 使用者（2026-11-26）：鍋爐房（駕駛室）前面可以用零件加一個安全門，殭屍不會馬上衝進去打鍋爐
//   位置：煤水車的走道接駕駛室的地方（gapC 那一欄的走道，兩格）
//   有門的時候那兩格是擋路的鐵柵（B.FENCE：看得穿、打得到後面）：人走到門前（CABDOOR.near 格內）自己打開，走開了、門口沒東西就關上
//   殭屍（爬進來要去打鍋爐的）要先把門打爛（打的是門，不是鍋爐）；打爛了就是通的
//   站在門前按 B 用全隊的零件裝（沒有、打爛了：一樣的價錢）；被打了按住 E 用零件修（跟鍋爐一樣）
//   跟著火車走：run.cabDoor = 還剩多少（0、沒有：沒裝）；加入的人照快照（tn[29]，幾成）
//   門開關只在房主（單人）那邊算（地圖的格子照樣送給加入的人）
import { CABDOOR, AISLE, TOP, layOf } from '../data/train.js';
import { B } from './tiles.js';

const live = (p) => !p.dead && !p.result;

// 門的兩格
export function cabDoorCells(world) {
  const x = layOf(world).gapC;
  return AISLE.map((y) => ({ x, y }));
}

export function cabDoorHp(world) {
  return Math.max(0, world.zm?.train?.run?.cabDoor ?? 0);
}

// 門現在關著（有門、殭屍過不去）
export function cabDoorShut(world) {
  const c = cabDoorCells(world)[0];
  return cabDoorHp(world) > 0 && world.map.getBlock(c.x, c.y) === B.FENCE;
}

// 每一步：有門的時候人靠近就打開、走開了（門口沒有人、沒有殭屍卡在中間）就關上；沒有門、打爛了：通的
export function cabDoorTick(world) {
  if (!world.zm?.train || world.mirror) return;
  const cells = cabDoorCells(world);
  const cx = cells[0].x + 0.5;
  const y0 = cells[0].y;
  const y1 = cells[cells.length - 1].y + 1;
  let open = cabDoorHp(world) <= 0;
  if (!open) open = world.players.some((p) => live(p) && Math.abs(p.x - cx) < CABDOOR.near && p.y > y0 - 0.6 && p.y < y1 + 0.6);
  if (!open) open = world.entities.some((e) => e.tpass && !e.dead && e.x < cx + 0.5 + e.radius && cx - e.x < CABDOOR.near && e.y > y0 - 0.6 && e.y < y1 + 0.6); // 1.39.1 乘客也是人：從煤水車那一邊走過來會開（司爐要進駕駛室），身體完全進去了才關；坐在駕駛室裡的不會讓門一直開著
  if (!open) open = world.entities.some((e) => !e.dead && !e.despawn && Math.abs(e.x - cx) < 0.5 && e.y > y0 && e.y < y1); // 有東西卡在門口（身體的中間在門那一格）：不關（不會夾住）；貼在門外打門的不算
  const want = open ? B.NONE : B.FENCE;
  for (const c of cells) if (world.map.getBlock(c.x, c.y) !== want) world.map.setBlock(c.x, c.y, want);
}

// 殭屍要去打鍋爐、門關著、牠在門外（煤水車那一邊）：要先打門。回傳門前要站的地方（不用打門：null）
export function cabDoorFront(world, e) {
  if (!cabDoorShut(world)) return null;
  const gx = layOf(world).gapC;
  if (e.x >= gx) return null;
  return { x: gx - 0.5, y: TOP + 2.5 + (Math.abs(e.id) % 2) };
}

// 站在門前（打得到門）
export function atCabDoor(world, e) {
  const gx = layOf(world).gapC;
  return e.x > gx - 1.25 && e.x < gx && e.y > TOP + 1.6 && e.y < TOP + 4.4;
}

// 門被殭屍打：扣血（被打的提示每幾秒一次）；打爛了就是通的
export function hurtCabDoor(world, d) {
  const T = world.zm?.train;
  if (!T || !(d > 0) || cabDoorHp(world) <= 0) return;
  T.run.cabDoor = Math.max(0, cabDoorHp(world) - d);
  const c = cabDoorCells(world)[0];
  if (T.run.cabDoor <= 0) {
    T.run.cabDoor = 0;
    world.events.push({ type: 'tcabdoor', what: 2, by: -1, hp: 0, x: c.x + 0.5, y: TOP + 3 });
    cabDoorTick(world);
    return;
  }
  if (world.time - (T.cabWarn ?? -99) >= CABDOOR.warn) {
    T.cabWarn = world.time;
    world.events.push({ type: 'tcabdoor', what: 1, by: -1, hp: Math.round((T.run.cabDoor / CABDOOR.hp) * 100), x: c.x + 0.5, y: TOP + 3 });
  }
}

// 按 B（站在門前）：沒有門、打爛了：用零件裝一個
export function cabDoorBuild(world, p) {
  const T = world.zm?.train;
  if (!T || !p || !live(p)) return false;
  const say = (text) => world.events.push({ type: 'notice', id: p.id, text });
  const hp = cabDoorHp(world);
  if (hp > 0) return say(hp >= CABDOOR.hp ? '安全門好好的' : `安全門還沒壞（${Math.round(hp)}/${CABDOOR.hp}）：按住 E 用零件修`), false;
  if ((T.run.parts ?? 0) < CABDOOR.cost) return say(`安全門要 ${CABDOOR.cost} 個零件（全隊有 ${T.run.parts ?? 0} 個）`), false;
  T.run.parts -= CABDOOR.cost;
  T.run.cabDoor = CABDOOR.hp;
  const c = cabDoorCells(world)[0];
  world.events.push({ type: 'tcabdoor', what: 0, by: p.id, hp: 100, x: c.x + 0.5, y: TOP + 3 });
  return true;
}

// 按住 E（站在門前）：用零件修，每 every 秒花 parts 個零件修 hp
export function cabDoorRepair(world, p, dt) {
  const T = world.zm?.train;
  const R = CABDOOR.repair;
  const hp = cabDoorHp(world);
  if (!T || hp <= 0 || hp >= CABDOOR.hp) {
    p.zrepairT = 0;
    return;
  }
  if ((T.run.parts ?? 0) < R.parts) {
    p.zrepairT = 0;
    if (world.time - (p.zwoodWarn ?? -9) > 2) {
      p.zwoodWarn = world.time;
      world.events.push({ type: 'notice', id: p.id, text: '零件不夠：修不了安全門' });
    }
    return;
  }
  p.zrepairT = (p.zrepairT ?? 0) + dt;
  if (p.zrepairT < R.every) return;
  p.zrepairT = 0;
  T.run.parts -= R.parts;
  T.run.cabDoor = Math.min(CABDOOR.hp, hp + R.hp);
  world.events.push({ type: 'tcabdoor', what: 3, by: p.id, hp: Math.round((T.run.cabDoor / CABDOOR.hp) * 100), x: cabDoorCells(world)[0].x + 0.5, y: TOP + 3 });
}
