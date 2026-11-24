// 火車模式的事件（0.82）：「事件 ？」站到站跳出事件卡（data/trainevents.js），大家投票選一個（trainrun.js 的 trainPhaseTick 用跟休息站一樣的投票）。
//   哪一個事件：照這一站的種子挑（這一趟已經遇過的不會再遇到，run.evs；房主、加入的人一樣）
//   結果：fx 照順序做；有 fight 的：先打（T.eventFight，打完沒有守住一站的獎勵），其他的 fx 打完才拿（T.afterFight）
//   1.19.0 raid：打一場人類敵人（sim/trainraid.js；跟 fight 一樣先打，打完才拿其他的）
import { fuelCap } from '../data/train.js'; // 1.7.0 煤水車擴充
import { TRAIN_EVENTS, START_EVENT, START_BONUS } from '../data/trainevents.js';
import { TM, ROUTE, TTURRET } from '../data/train.js';
import { pendingRaid } from './trainraid.js';
import { LOOT_DOOR, CULT } from '../data/train.js';
import { B } from './tiles.js';
import { PASS, PASS_IDS } from '../data/trainpass.js';
import { Rng } from './rng.js';
import { fightOf, giveAmmo, giveItem } from './trainrun.js';
import { placeTrainTurret } from './trainbuild.js';
import { spawnPassenger } from './trainpass.js';

// 這一站的事件卡（0.95：出發獎勵是 START_EVENT，選項是照種子抽的 pick 個）
export function eventDef(T) {
  const ev = T?.event;
  if (!ev) return null;
  if (ev.e === START_EVENT) return { id: 'start', title: START_BONUS.title, text: START_BONUS.text, opts: (ev.pick ?? []).map((i) => START_BONUS.pool[i]).filter(Boolean) };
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

// 這一站是哪一個事件（第幾個）
export function pickEvent(seed, run) {
  const rng = new Rng((seed + 8117) >>> 0);
  const seen = new Set(run.evs ?? []);
  const pool = TRAIN_EVENTS.map((_, i) => i).filter((i) => !seen.has(i));
  const list = pool.length ? pool : TRAIN_EVENTS.map((_, i) => i);
  return list[rng.int(0, list.length - 1)];
}

// 這個選項選得了嗎（全隊的零件夠不夠）
export function optionOk(T, c) {
  const ev = eventDef(T);
  const o = ev?.opts[c];
  if (!o) return false;
  return !o.req?.parts || (T.run.parts ?? 0) >= o.req.parts;
}

// 投票決定了：照選的做（same：大家都一樣）
export function eventChoice(world, c, same) {
  const T = world.zm.train;
  const ev = eventDef(T);
  const o = ev.opts[c] ?? ev.opts[ev.opts.length - 1];
  let fx = o.fx;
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
    T.afterFight = fx.filter((f) => f[0] !== 'fight' && f[0] !== 'raid');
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
  if (!T.raid?.fled) applyFx(world, T.afterFight ?? []); // 1.20.1 審查：打太久、剩下的帶著東西撤退了：事件說的東西不給
  T.afterFight = null;
  T.eventFight = false;
  // 1.20.1 審查：事件站打完人類敵人（屍體在車外）：生活車廂的車門打開，下車搜屍體（開車要等大家回到車上：doorStation）
  if (T.raid?.on && !T.exit && !T.loot && world.entities.some((e) => e.traid && e.dead)) {
    world.map.setBlock(LOOT_DOOR.x, LOOT_DOOR.y, B.DOOR);
    T.exit = true;
  }
}

export function applyFx(world, fx) {
  const T = world.zm.train;
  const run = T.run;
  const live = world.players.filter((p) => !p.dead && !p.result);
  for (const [k, v, n] of fx) {
    if (k === 'fuelHalf') run.fuel = Math.floor(run.fuel * 5) / 10; // 1.19.0 搶匪的路障：燃料交出一半（小數一位，捨去）
    else if (k === 'fuel') run.fuel = v > 0 ? Math.min(fuelCap(run), Math.round((run.fuel + v) * 10) / 10) : Math.max(0, Math.round((run.fuel + v) * 10) / 10);
    else if (k === 'wood') {
      T.wood = Math.max(0, T.wood + v);
      run.wood = T.wood;
    } else if (k === 'parts') run.parts = Math.max(0, (run.parts ?? 0) + v);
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
      const onboard = new Set(world.entities.filter((o) => o.tpass && !o.dead).map((o) => o.tpass.t));
      const free = PASS_IDS.map((_, i) => i).filter((i) => !onboard.has(i));
      const t = v ? PASS_IDS.indexOf(v) : free.length ? free[world.zm.rng.int(0, free.length - 1)] : -1;
      const taken = new Set(world.entities.filter((o) => o.tpass && !o.dead && o.tpass.s === 'aboard').map((o) => o.tpass.seat));
      const seat = PASS.seats.findIndex((_, i) => !taken.has(i));
      if (!v && (t < 0 || seat < 0)) run.parts = (run.parts ?? 0) + 10;
      if (t >= 0 && seat >= 0) spawnPassenger(world, { t, dest: Math.min(run.station + (ROUTE.cols - 1 - run.col), run.station + (n ?? 2)) }, PASS.seats[seat].x, PASS.seats[seat].y, 'aboard').tpass.seat = seat;
    }
  }
}
