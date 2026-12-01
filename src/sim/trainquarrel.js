// 火車模式（1.39.0，第 11 批的第三步）：乘客吵架（2026-11-26 使用者定的）
//   到站的時候車上有兩個不同陣營的乘客：五成會吵起來（AFF.quarrel.chance）；車上有搗蛋乘客、還有別的乘客：一定吵
//   跳一張事件卡（QUARREL_EVENT，跟事件一樣大家投票）：挺 A（A 的陣營 +15、B 的陣營 −15，B 有一半的機會提早下車、只給一半的報酬）、
//   挺 B（反過來）、花零件調解（不加不減）。搗蛋乘客趕不走（挺別人的時候他不會下車）
//   投完回到原本的階段（戰鬥站：接著倒數第一波）；只在房主那邊算
import { PASS_TYPES } from '../data/trainpass.js';
import { AFF, FAC_NAME } from '../data/trainfaction.js';
import { QUARREL_EVENT } from '../data/trainevents.js';
import { Rng } from './rng.js';
import { stationSeed } from './trainrun.js';
import { passSay, passLeave } from './trainpass.js';
import { addAff } from './trainfaction.js';

const isTrouble = (t) => Boolean(PASS_TYPES[t]?.trouble);
const nameOf = (t) => PASS_TYPES[t]?.name ?? '乘客';
const facOf = (t) => PASS_TYPES[t]?.fac ?? null;

// 到站（trainpass.js 的 passArrive 最後）：要不要吵架
export function quarrelCheck(world) {
  const T = world.zm.train;
  if (!T || T.event || T.intro || (T.run.station ?? 0) <= 0 || !['fight', 'route', 'rest', 'supply', 'depot', 'horde'].includes(T.phase)) return false;
  const on = world.entities.filter((o) => o.tpass && !o.dead && o.tpass.s === 'aboard');
  if (on.length < 2) return false;
  const rng = new Rng((stationSeed(T.run) + 9333) >>> 0);
  const tr = on.find((o) => isTrouble(o.tpass.t));
  let pair = null;
  if (tr) {
    const others = on.filter((o) => o !== tr);
    pair = [others[rng.int(0, others.length - 1)], tr]; // 搗蛋乘客一定吵（放在 B）
  } else {
    const pairs = [];
    for (let i = 0; i < on.length; i++) for (let j = i + 1; j < on.length; j++) if (facOf(on[i].tpass.t) !== facOf(on[j].tpass.t)) pairs.push([on[i], on[j]]);
    if (!pairs.length || rng.float() >= AFF.quarrel.chance) return false;
    pair = pairs[rng.int(0, pairs.length - 1)];
  }
  const [a, b] = pair;
  T.quarrel = { a: a.id, b: b.id, back: T.phase };
  T.event = { e: QUARREL_EVENT, c: null, r: -1, pick: [a.tpass.t, b.tpass.t] };
  T.votes = {};
  T.phase = 'event';
  world.events.push({ type: 'tquarrel', a: a.tpass.t, b: b.tpass.t });
  passSay(world, a, 'quarrel', true);
  passSay(world, b, 'quarrel', true);
  return true;
}

// 事件卡（trainevent.js 的 eventDef；房主、加入的人都照 pick 算）
export function quarrelDef(pick) {
  const [a, b] = Array.isArray(pick) ? pick : [];
  const side = (x, y) => {
    const fx = facOf(x);
    const fy = facOf(y);
    const parts = [fx ? `${FAC_NAME[fx]}好感 +${AFF.quarrel.side}` : '', fy ? `${FAC_NAME[fy]}好感 −${AFF.quarrel.side}` : ''].filter(Boolean).join('、');
    const leave = isTrouble(y) ? `${nameOf(y)}趕不走，只會更不爽` : `${nameOf(y)}一半的機會氣得提早下車（只給一半的報酬）`;
    return { label: `挺${nameOf(x)}`, desc: `${parts ? `${parts}；` : ''}${leave}` };
  };
  return {
    id: 'quarrel',
    title: '乘客吵架',
    text: `${nameOf(a)}和${nameOf(b)}在車廂裡吵起來了，越吵越大聲，大家都看著你們。${isTrouble(b) ? `（${nameOf(b)}跟誰都吵得起來）` : ''}`,
    opts: [side(a, b), side(b, a), { label: '花零件調解', desc: `零件 −${AFF.quarrel.mediate}：請大家冷靜一下，誰的好感都不變`, req: { parts: AFF.quarrel.mediate } }],
  };
}

// 投票決定了（trainevent.js 的 eventChoice）
export function quarrelChoice(world, c, same) {
  const T = world.zm.train;
  const Q = T.quarrel;
  const [ta, tb] = T.event?.pick ?? [];
  world.events.push({ type: 'tevent', e: QUARREL_EVENT, c, r: 0, u: same });
  let off = -1;
  if (c === 0 || c === 1) {
    const win = c === 0 ? ta : tb;
    const lose = c === 0 ? tb : ta;
    if (facOf(win)) addAff(world, facOf(win), AFF.quarrel.side);
    if (facOf(lose)) addAff(world, facOf(lose), -AFF.quarrel.side);
    const e = world.byId.get(c === 0 ? Q?.b : Q?.a);
    if (e && !e.dead && !isTrouble(lose) && new Rng((stationSeed(T.run) + 9341) >>> 0).float() < AFF.quarrel.leave) {
      passLeave(world, e, new Rng((stationSeed(T.run) + 9343) >>> 0), 0.5);
      off = lose;
    }
  } else T.run.parts = Math.max(0, (T.run.parts ?? 0) - AFF.quarrel.mediate);
  world.events.push({ type: 'tquarrelEnd', c, a: ta ?? 0, b: tb ?? 0, off });
  T.phase = Q?.back ?? 'route';
  T.event = null;
  T.quarrel = null;
  T.votes = {};
}
