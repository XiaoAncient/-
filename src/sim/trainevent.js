// 火車模式的事件（0.82）：「事件 ？」站到站跳出事件卡（data/trainevents.js），大家投票選一個（trainrun.js 的 trainPhaseTick 用跟休息站一樣的投票）。
//   哪一個事件：照這一站的種子挑（這一趟已經遇過的不會再遇到，run.evs；房主、加入的人一樣）
//   結果：fx 照順序做；有 fight 的：先打（T.eventFight，打完沒有守住一站的獎勵），其他的 fx 打完才拿（T.afterFight）
//   1.19.0 raid：打一場人類敵人（sim/trainraid.js；跟 fight 一樣先打，打完才拿其他的）
import { fuelCap, TSUPPORT } from '../data/train.js'; // 1.7.0 煤水車擴充
import { TRAIN_EVENTS, START_EVENT, START_BONUS, QUARREL_EVENT } from '../data/trainevents.js';
import { quarrelDef, quarrelChoice } from './trainquarrel.js';
import { TM, ROUTE, TTURRET } from '../data/train.js';
import { pendingRaid } from './trainraid.js';
import { CULT, boilerMax, boilerUps, trainDoors, layOf } from '../data/train.js';
import { boardsAt } from './tiles.js';
import { B } from './tiles.js';
import { PASS, PASS_IDS, PASS_TYPES } from '../data/trainpass.js';
import { Rng } from './rng.js';
import { fightOf, giveAmmo, giveItem, stationOf } from './trainrun.js';
import { CAR_IDS, DEPOT, CURSE, ELITE, TRAIN_WINDOWS, XCAR, maxCars, carOpen } from '../data/train.js';
import { attachCar } from './traincars.js';
import { trainTurret } from './trainbuild.js';
import { turretLevel, TURRET, FLAME } from './zombies.js';
import { TURRET_MAX_LV } from '../data/asylum.js';
import { placeTrainTurret, ammoOf } from './trainbuild.js';
import { addAboard, seatsLeft, freePassType } from './trainpass.js';
import { OT_TRAIN } from '../data/overtime.js';
import { friendlyTo, priceMul, tierFor } from '../data/trainfaction.js';
import { addAff } from './trainfaction.js';

// 這一站的事件卡（0.95：出發獎勵是 START_EVENT，選項是照種子抽的 pick 個）
export function eventDef(T) {
  const ev = T?.event;
  if (!ev) return null;
  if (ev.e === START_EVENT) return { id: 'start', title: START_BONUS.title, text: START_BONUS.text, opts: (ev.pick ?? []).map((i) => START_BONUS.pool[i]).filter(Boolean) };
  if (ev.e === QUARREL_EVENT) return quarrelDef(ev.pick); // 1.39.0 乘客吵架
  return TRAIN_EVENTS[ev.e] ?? null;
}

// 0.95 出發獎勵：照這一趟的種子抽 pick 個（不重複，照原本的順序）
export function startBonusPick(seed, n = START_BONUS.pick) {
  const rng = new Rng(((seed >>> 0) + 8221) >>> 0);
  const list = START_BONUS.pool.map((_, i) => i);
  for (let i = list.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list.slice(0, Math.max(1, Math.min(START_BONUS.pickMax, n))).sort((a, b) => a - b);
}

// 0.95 玩法介紹看完了（trainrun.js 的 trainIntroTick）：大家投票選一個出發獎勵，選完才開始第一波倒數
export function startBonusVote(world) {
  const T = world.zm?.train;
  if (!T || T.phase !== 'fight' || (T.run.station ?? 0) !== 0) return false;
  const four = world.players.some((p) => !p.result && p.ups?.includes('pick4')); // 1.3.0 出發升級：房間裡有人解鎖就抽 4 張
  T.event = { e: START_EVENT, c: null, r: -1, pick: startBonusPick(T.run.seed, four ? START_BONUS.pickMax : START_BONUS.pick) };
  T.votes = {};
  T.phase = 'event';
  return true;
}

// 這一站是哪一個事件（第幾個）。1.21.0 照這一段的比重（w）挑；這一趟遇過的不會再遇到（都遇過了才重來）
export function eventWeight(i, run) {
  const w = TRAIN_EVENTS[i]?.w;
  return Array.isArray(w) ? Math.max(0, w[Math.max(0, Math.min(2, (run.seg ?? 1) - 1))] ?? 1) : 1;
}
// 1.22.0 要這樣才會遇到（照旅程算：房主、加入的人、瞭望車廂一樣）
export function eventCond(i, run) {
  const c = TRAIN_EVENTS[i]?.cond;
  if (!c) return true;
  if (c === 'pass') return (run.pass ?? []).some((r) => r.dest > (run.station ?? 0) && !PASS_TYPES[r.t]?.trouble); // 車上有乘客（1.23.1 審查：這一站下車的不算；1.39.1 審查：搗蛋乘客不算，跟瞭望車廂的預測一樣）
  if (c === 'night') return Boolean(stationOf(run).night); // 晚上的站
  if (c === 'swap') return swapPair(run.cars ?? [], 0, run.seg) !== null; // 有倉庫車廂以外的加掛車廂，還有沒掛過的種類
  return false;
}
// 1.22.0 換車廂：[第幾節, 換成哪一種]（倉庫車廂不換；換成還沒掛的、不是倉庫車廂的）；r：0～1 的亂數
export function swapPair(cars, r, seg = 1) {
  const from = cars.map((t, i) => [t, i]).filter(([t]) => t !== 'store');
  const to = CAR_IDS.filter((t) => t !== 'store' && !cars.includes(t) && carOpen({ seg }, t)); // 1.32.0 後面幾段才開放的
  if (!from.length || !to.length) return null;
  const k = Math.min(from.length * to.length - 1, Math.floor(r * from.length * to.length));
  return [from[Math.floor(k / to.length)][1], to[k % to.length]];
}
export function pickEvent(seed, run) {
  const rng = new Rng((seed + 8117) >>> 0);
  const seen = new Set(run.evs ?? []);
  const all = TRAIN_EVENTS.map((_, i) => i).filter((i) => eventWeight(i, run) > 0 && eventCond(i, run));
  const pool = all.filter((i) => !seen.has(i));
  const list = pool.length ? pool : all;
  let x = rng.float() * list.reduce((s, i) => s + eventWeight(i, run), 0);
  for (const i of list) if ((x -= eventWeight(i, run)) < 0) return i;
  return list[list.length - 1];
}

// 這個選項選得了嗎（全隊的零件夠不夠）
export function optionOk(T, c) {
  const ev = eventDef(T);
  const o = ev?.opts[c];
  if (!o) return false;
  if (o.fr && !friendlyTo(T.run, ev.fac)) return false; // 1.37.0 這個陣營友好才選得了
  if (hostileOnly(T.run, ev) && !fightOpt(o)) return false; // 1.39.0 敵對的陣營：一看到你們就開打（只能選要打的）
  if (o.req?.fuel && (T.run.fuel ?? 0) < o.req.fuel) return false; // 1.21.0 燃料
  return !o.req?.parts || (T.run.parts ?? 0) >= reqParts(T.run, ev, o);
}
// 1.39.0 敵對的陣營：這個事件有要打的選項就只能選那些（沒有要打的選項：照常）
export const fightOpt = (o) => o.fx.some((f) => f[0] === 'raid' || f[0] === 'fight');
export function hostileOnly(run, ev) {
  return Boolean(ev?.fac) && tierFor(run, ev.fac) === 'hostile' && ev.opts.some(fightOpt);
}
// 1.37.0 事件裡付零件的選項：照那個事件的陣營的好感度（冷淡貴兩成、友好九折）
export function reqParts(run, ev, o) {
  return Math.round((o.req?.parts ?? 0) * priceMul(run, ev?.fac));
}
export function costFx(fx, mul) {
  if (mul === 1) return fx;
  return fx.map((f) => (f[0] === 'parts' && f[1] < 0 ? ['parts', -Math.round(-f[1] * mul)] : f[0] === 'chance' ? [f[0], f[1], costFx(f[2], mul), costFx(f[3], mul)] : f));
}

// 投票決定了：照選的做（same：大家都一樣）
export function eventChoice(world, c, same) {
  const T = world.zm.train;
  const ev = eventDef(T);
  if (T.event.e === QUARREL_EVENT) return quarrelChoice(world, c, same); // 1.39.0 乘客吵架
  const o = ev.opts[c] ?? ev.opts[ev.opts.length - 1];
  let fx = costFx(o.fx, priceMul(T.run, ev.fac)); // 1.37.0 照陣營的好感度：付的零件貴兩成、九折
  let r = -1;
  // 機率：擲一次決定走哪一邊
  const ch = fx.find((f) => f[0] === 'chance');
  if (ch) {
    r = world.zm.rng.float() < ch[1] ? 0 : 1;
    fx = [...fx.filter((f) => f[0] !== 'chance'), ...ch[2 + r]];
  }
  T.event.c = c;
  T.event.r = r;
  if (T.event.e === START_EVENT) {
    // 0.95 出發獎勵：拿了就開始這一站（第一波倒數）
    world.events.push({ type: 'tevent', e: T.event.e, c: T.event.pick?.[c] ?? 0, r: 0, u: same });
    applyFx(world, fx);
    T.event = null;
    T.phase = 'fight';
    world.zm.state = 'pre';
    world.zm.timer = TM.first;
    return;
  }
  T.run.evs = [...(T.run.evs ?? []), T.event.e];
  const fight = fx.find((f) => f[0] === 'fight');
  const raid = fx.find((f) => f[0] === 'raid'); // 1.19.0 人類敵人
  world.events.push({ type: 'tevent', e: T.event.e, c, r: Math.max(0, r), u: same });
  if (fight || raid) {
    // 先打：這一站的屍群，fight[1] 波（打完再拿其他的）；人類敵人：一場（不出殭屍）
    const F = fightOf(T.run);
    const n = raid ? 1 : Math.max(1, Math.min(F.waves, fight[1]));
    T.fight = { waves: n, diff: F.diff.slice(0, n), count: F.count.slice(0, n), ...(raid ? { raid: { k: raid[1] } } : {}) };
    if (fx.some((f) => f[0] === 'boss')) T.fight.boss = ELITE.types[world.zm.rng.int(0, ELITE.types.length - 1)]; // 1.23.0 奇怪的鐘聲：最後一波多一隻精英 Boss
    if (fx.some((f) => f[0] === 'ot')) {
      // 1.24.0 加班列車：最後一波 AI wang 帶同事來加班（殭屍少一點）
      T.fight.ot = true;
      T.fight.count = T.fight.count.map((v) => Math.max(1, Math.round(v * OT_TRAIN.count)));
    }
    if (!raid && T.run.bless) {
      // 1.20.1 審查：霧的祝福也用在事件的屍群（下一個有殭屍的站）
      T.fight.count = T.fight.count.map((v) => Math.max(1, Math.round(v * CULT.bless)));
      T.fight.blessed = true;
      T.run.bless = false;
    }
    if (raid) T.raid = pendingRaid(raid[1]);
    T.waves = n;
    T.wave = 0;
    T.eventFight = true;
    const cost = (f) => (['parts', 'fuel', 'wood', 'tammo', 'boiler'].includes(f[0]) && f[1] < 0) || (f[0] === 'mist' && f[1] > 0) || ['losePass', 'hurt', 'boards', 'curse', 'fuelHalf', 'aff'].includes(f[0]); // 1.37.0 好感度：選了就算（不用打完） // 1.23.1 審查：霧、受傷、窗戶、詛咒也是代價（人類敵人撤退了照樣扣） // 1.21.0 代價（零件、燃料、木板）先付，好處打完才拿；1.22.0 屍變的乘客先沒了
    applyFx(world, fx.filter(cost));
    T.afterFight = fx.filter((f) => f[0] !== 'fight' && f[0] !== 'raid' && f[0] !== 'boss' && f[0] !== 'ot' && !cost(f));
    T.phase = 'fight';
    world.zm.state = 'pre';
    world.zm.timer = 8;
    return;
  }
  applyFx(world, fx);
  T.phase = 'route';
}

// 事件的打完了（zombies.js 的 endRound）：拿事件說的東西，接著投票
export function eventFightWon(world) {
  const T = world.zm.train;
  const unpaid = world.zm.ot && world.zm.ot.end !== 'pay'; // 1.24.0 加班列車：撐到 00:00 AI wang 下班了，加班費沒有（責任制）
  if (!T.raid?.fled && !unpaid) applyFx(world, T.afterFight ?? []); // 1.20.1 審查：打太久、剩下的帶著東西撤退了：事件說的東西不給
  T.afterFight = null;
  T.eventFight = false;
  // 1.20.1 審查：事件站打完人類敵人（屍體在車外）：生活車廂的車門打開，下車搜屍體（開車要等大家回到車上：doorStation）
  if (T.raid?.on && !T.exit && !T.loot && world.entities.some((e) => e.traid && e.dead)) {
    for (const d of trainDoors(layOf(world))) world.map.setBlock(d.x, d.y, B.DOOR); // 1.31.5 每一節車廂上下各一扇
    T.exit = true;
  }
}

// 1.22.0 少一個車上的乘客（隨機）：拿掉（下車了、屍變了）
function losePass(world) {
  const list = world.entities.filter((o) => o.tpass && !o.dead && o.tpass.s === 'aboard' && !PASS_TYPES[o.tpass.t]?.trouble); // 1.39.1 審查：搗蛋乘客趕不走
  if (!list.length) return;
  const e = list[world.zm.rng.int(0, list.length - 1)];
  world.entities = world.entities.filter((o) => o !== e);
  world.byId.delete(e.id);
  world.passCache = null;
  world.events.push({ type: 'tpassGone', t: e.tpass.t });
}
// 1.22.0 n 扇窗戶升一級（還沒到鋼板的、鐵皮車廂以外；隨機）
function winUp(world, n) {
  const run = world.zm.train.run;
  const top = DEPOT.win.tear.length - 1;
  const wis = [...new Set(world.zm.windows.filter((w) => !w.steel).map((w) => w.wi))].filter((wi) => (run.winLv?.[wi] ?? 0) < top);
  run.winLv = [...(run.winLv ?? [])];
  for (let k = 0; k < n && wis.length; k++) {
    const wi = wis.splice(world.zm.rng.int(0, wis.length - 1), 1)[0];
    while (run.winLv.length <= wi) run.winLv.push(0);
    run.winLv[wi] += 1;
  }
}
// 1.22.0 一節加掛的車廂換成另一種（下一段路才掛上：這一站的火車不變）
function swapCar(world) {
  const run = world.zm.train.run;
  const s = swapPair(run.cars ?? [], world.zm.rng.float(), run.seg);
  if (!s) return;
  const from = run.cars[s[0]];
  run.cars = run.cars.map((t, i) => (i === s[0] ? s[1] : t));
  // 1.23.0 審查（自己看到的）：裝甲車廂的兩扇窗是鋼板：換成裝甲車廂的變鋼板，換掉裝甲車廂的變回木板（跟 traincars.js 的 attachCar 一樣的編號）
  if (from === 'armor' || s[1] === 'armor') {
    run.winLv = [...(run.winLv ?? [])];
    for (let j = 0; j < XCAR.win.length; j++) {
      const i = TRAIN_WINDOWS.length + s[0] * XCAR.win.length + j;
      while (run.winLv.length <= i) run.winLv.push(0);
      run.winLv[i] = s[1] === 'armor' ? DEPOT.win.tear.length - 1 : 0;
    }
  }
  run.fuel = Math.min(run.fuel ?? 0, fuelCap(run)); // 1.36.1 審查：換掉油罐車廂，燃料不能超過新的上限
  world.events.push({ type: 'tswap', a: CAR_IDS.indexOf(from), b: CAR_IDS.indexOf(s[1]) });
}

// 1.23.0 多一節沒掛過的車廂（下一段路才掛上）；掛滿了：零件 +30
function addCar(world) {
  const run = world.zm.train.run;
  const cars = run.cars ?? [];
  const free = CAR_IDS.filter((t) => !cars.includes(t) && carOpen(run, t)); // 1.32.0
  if (cars.length >= maxCars(run) || !free.length) {
    run.parts = (run.parts ?? 0) + 30;
    world.events.push({ type: 'tcarNew', b: CAR_IDS.length }); // 1.23.1 審查：掛滿了（-1 連線會被夾成 0，加入的人看到「倉庫車廂」）
    return;
  }
  const t = free[world.zm.rng.int(0, free.length - 1)];
  attachCar(run, t);
  world.events.push({ type: 'tcarNew', b: CAR_IDS.indexOf(t) });
}
// 1.23.0 平車的砲塔升一級（滿級：裝一箱子彈）；還沒蓋：蓋一座 Lv1（裝好一箱子彈）
function turretUp(world) {
  const k = trainTurret(world);
  if (!k) {
    placeTrainTurret(world, { lv: 1, ammo: TTURRET.box });
    return;
  }
  if (TSUPPORT.includes(k.kind)) world.zm.train.run.parts = (world.zm.train.run.parts ?? 0) + TTURRET.up[0]; // 1.47.0 誘餌喇叭、彈藥架也是 // 1.27.1 審查：探照燈不能升級：換成零件（升到 Lv2 的錢）
  else if (turretLevel(k) < TURRET_MAX_LV) k.level = turretLevel(k) + 1;
  else if (k.kind === 'flame') k.fuel = FLAME.fuel; // 1.26.0 火焰塔：燃料加滿
  else if (ammoOf(k.kind)) k.ammo = Math.min(ammoOf(k.kind).cap, (k.ammo ?? 0) + ammoOf(k.kind).box); // 1.44.0 榴彈塔、迫擊砲：一箱砲彈
  if (k.broken || !(k.hp > 0)) k.hp = TURRET.hp; // 1.23.1 審查：壞掉的修好（血補滿：換站照血算壞了沒）
  k.broken = false;
}

// 1.21.0 n 扇有木板的窗戶（隨機），每一扇掉 v 片
function loseBoards(world, v, n) {
  const list = world.zm.windows.filter((w) => boardsAt(world.map.getBlock(w.x, w.y)) > 0);
  for (let k = 0; k < n && list.length; k++) {
    const w = list.splice(world.zm.rng.int(0, list.length - 1), 1)[0];
    const left = Math.max(0, boardsAt(world.map.getBlock(w.x, w.y)) - v);
    world.map.setBlock(w.x, w.y, B.BOARDS_0 + left);
    world.events.push({ type: 'zboard', x: w.x + 0.5, y: w.y + 0.5, n: left });
  }
}

export function applyFx(world, fx) {
  const T = world.zm.train;
  const run = T.run;
  const live = world.players.filter((p) => !p.dead && !p.result);
  let one = null; // 1.22.0 one：同一個選項裡的都給同一個人
  for (const [k, v, n] of fx) {
    if (k === 'aff') addAff(world, v, n); // 1.37.0 陣營的好感度
    else if (k === 'fuelHalf') run.fuel = Math.floor(run.fuel * 5) / 10; // 1.19.0 搶匪的路障：燃料交出一半（小數一位，捨去）
    else if (k === 'fuel') run.fuel = v > 0 ? Math.min(fuelCap(run), Math.round((run.fuel + v) * 10) / 10) : Math.max(0, Math.round((run.fuel + v) * 10) / 10);
    else if (k === 'wood') {
      T.wood = Math.max(0, T.wood + v);
      run.wood = T.wood;
    } else if (k === 'parts') run.parts = Math.max(0, (run.parts ?? 0) + v);
    else if (k === 'boiler') run.boiler = v < 0 ? Math.max(Math.min(run.boiler ?? 1, 1), (run.boiler ?? 0) + v) : Math.min(boilerMax(run), (run.boiler ?? 0) + v); // 1.21.0 鍋爐：扣不到 0、修到滿
    else if (k === 'boards') loseBoards(world, v, n ?? 1); // 1.21.0 窗戶掉木板
    else if (k === 'losePass') losePass(world); // 1.22.0
    else if (k === 'one') {
      one ??= live.length ? live[world.zm.rng.int(0, live.length - 1)] : null;
      if (one) giveItem(world, one, v, n ?? 1);
    } else if (k === 'winUp') winUp(world, v);
    else if (k === 'swapCar') swapCar(world);
    else if (k === 'car') addCar(world); // 1.23.0
    else if (k === 'turretUp') turretUp(world);
    else if (k === 'boilerUp') {
      if ((run.boilerUp ?? 0) < boilerUps(run)) { // 1.36.1 審查：第三段可以加固 5 次（跟機廠的一樣）
        run.boilerUp = (run.boilerUp ?? 0) + 1;
        run.boiler = Math.min(boilerMax(run), (run.boiler ?? 0) + DEPOT.boiler.hp); // 跟機廠的一樣
      } else run.boiler = boilerMax(run); // 1.23.1 審查：加固滿了就是修好
    } else if (k === 'curse') run.curse = Math.min(9, (run.curse ?? 0) + v);
    else if (k === 'bless') run.bless = true; // 1.20.0 霧的祝福：下一個有殭屍的站少一些（zombies.js 的 trainState）
    else if (k === 'cult') run.cult = (run.station ?? 0) + v; // 1.20.0 霧之教團記住你們了：第幾站以後的第一個戰鬥站來報復
    else if (k === 'tammo') run.tammo = Math.max(0, (run.tammo ?? 0) + v);
    else if (k === 'mist') run.mist = Math.min(run.col + 1, run.mist + v);
    else if (k === 'heal') for (const p of live) p.hp = Math.min(p.maxHp, p.hp + p.maxHp * v);
    else if (k === 'hurt') {
      for (const p of live) if (!p.downed) p.hp = Math.max(Math.min(p.hp, TM.bleedFloor), p.hp - v); // 0.95：要大括號（不然後面的 else 接到這個 if，給子彈、給東西都沒作用）
    } else if (k === 'ammo') for (const p of live) giveAmmo(world, p, v);
    else if (k === 'item') for (const p of live) giveItem(world, p, v, n ?? 1); // 0.95：第三個數字是幾個
    else if (k === 'turret') placeTrainTurret(world, { lv: v, ammo: TTURRET.box }); // 0.95 出發獎勵：平車上的砲塔（已經有就不放）
    else if (k === 'passenger') { // 0.95 出發獎勵：車上多一個乘客（坐 n 站）；1.19.0 沒寫種類：車上沒有的隨機一種（坐滿了：零件 +10）
      // 1.38.0 不會是搗蛋乘客；位子照 assignSeat（司爐去駕駛室…）
      const t = v ? PASS_IDS.indexOf(v) : freePassType(world, world.zm.rng);
      if (t < 0 || seatsLeft(world) <= 0) run.parts = (run.parts ?? 0) + 10;
      else addAboard(world, { t, dest: Math.min(run.station + (ROUTE.cols - 1 - run.col), run.station + (n ?? 2)), from: run.station });
    }
  }
}
