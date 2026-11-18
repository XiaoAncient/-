// 火車模式的事件（0.82）：「事件 ？」站到站跳出事件卡（data/trainevents.js），大家投票選一個（trainrun.js 的 trainPhaseTick 用跟休息站一樣的投票）。
//   哪一個事件：照這一站的種子挑（這一趟已經遇過的不會再遇到，run.evs；房主、加入的人一樣）
//   結果：fx 照順序做；有 fight 的：先打（T.eventFight，打完沒有守住一站的獎勵），其他的 fx 打完才拿（T.afterFight）
import { TRAIN_EVENTS } from '../data/trainevents.js';
import { TM, ROUTE } from '../data/train.js';
import { Rng } from './rng.js';
import { fightOf, giveAmmo, giveItem } from './trainrun.js';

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
  const ev = TRAIN_EVENTS[T.event?.e];
  const o = ev?.opts[c];
  if (!o) return false;
  return !o.req?.parts || (T.run.parts ?? 0) >= o.req.parts;
}

// 投票決定了：照選的做（same：大家都一樣）
export function eventChoice(world, c, same) {
  const T = world.zm.train;
  const ev = TRAIN_EVENTS[T.event.e];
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
  T.run.evs = [...(T.run.evs ?? []), T.event.e];
  const fight = fx.find((f) => f[0] === 'fight');
  world.events.push({ type: 'tevent', e: T.event.e, c, r: Math.max(0, r), u: same });
  if (fight) {
    // 先打：這一站的屍群，fight[1] 波（打完再拿其他的）
    const F = fightOf(T.run);
    const n = Math.max(1, Math.min(F.waves, fight[1]));
    T.fight = { waves: n, diff: F.diff.slice(0, n), count: F.count.slice(0, n) };
    T.waves = n;
    T.wave = 0;
    T.eventFight = true;
    T.afterFight = fx.filter((f) => f[0] !== 'fight');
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
  applyFx(world, T.afterFight ?? []);
  T.afterFight = null;
  T.eventFight = false;
}

export function applyFx(world, fx) {
  const T = world.zm.train;
  const run = T.run;
  const live = world.players.filter((p) => !p.dead && !p.result);
  for (const [k, v] of fx) {
    if (k === 'fuel') run.fuel = v > 0 ? Math.min(ROUTE.fuelCap, Math.round((run.fuel + v) * 10) / 10) : Math.max(0, Math.round((run.fuel + v) * 10) / 10);
    else if (k === 'wood') {
      T.wood = Math.max(0, T.wood + v);
      run.wood = T.wood;
    } else if (k === 'parts') run.parts = Math.max(0, (run.parts ?? 0) + v);
    else if (k === 'tammo') run.tammo = Math.max(0, (run.tammo ?? 0) + v);
    else if (k === 'mist') run.mist = Math.min(run.col + 1, run.mist + v);
    else if (k === 'heal') for (const p of live) p.hp = Math.min(p.maxHp, p.hp + p.maxHp * v);
    else if (k === 'hurt') for (const p of live) if (!p.downed) p.hp = Math.max(Math.min(p.hp, TM.bleedFloor), p.hp - v);
    else if (k === 'ammo') for (const p of live) giveAmmo(world, p, v);
    else if (k === 'item') for (const p of live) giveItem(world, p, v, 1);
  }
}
