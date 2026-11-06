import { B } from './tiles.js';
import { emitNoise } from './noise.js';
import { SPECIALS } from '../data/specials.js';

// 城市下水道的電閘（0.60）：在抽水站裡（每一局抽水站的位置不一樣，小地圖不標，撤離點的清單只說在哪一邊）。
// 站著按住 E 拉 3 秒（移動、放開、被打到就重來），拉的時候很大聲，附近的怪物會撲過來。
// 拉下來之後這一局下水道有電：唯一的撤離點（排水口 E7）才會開，沒有燈也看得到和關燈回合一樣遠（視野外照樣全黑）

// time 要拉幾秒　range 要站多近　noise 拉的時候每 every 秒一聲多大　done 拉下來那一聲多大
export const BREAKER = { time: 3, range: 1.7, noise: 26, every: 0.8, done: 50 };

// 下水道看得到多遠（乘在平常的視野上；燈再乘自己的 ×1.2）：沒電的時候沒有燈只剩 2 成、有燈和關燈回合一樣；
// 來電之後沒有燈也和關燈回合一樣；夜視儀一直和平常一樣遠
const VIEW_DARK = { dark: 0.2, lamp: SPECIALS.blackout.view, nvg: 1 };
const VIEW_LIT = { dark: SPECIALS.blackout.view, lamp: SPECIALS.blackout.view, nvg: 1 };

export function sewerPowered(world) {
  return (world.raid?.powerAt ?? -1) >= 0;
}

// light：light.js 的 lightOf（'dark'／'lamp'／'nvg'）
export function sewerView(world, light) {
  return (sewerPowered(world) ? VIEW_LIT : VIEW_DARK)[light] ?? VIEW_DARK.dark;
}

// 提示電閘在下水道的哪一邊：「西北邊」「中間偏南」…
export function breakerHint(world) {
  const b = world.breaker;
  const z = world.zones?.find((q) => q.building === 'sewer');
  if (!b || !z) return '';
  const fx = (b.x + 0.5 - z.x) / z.w;
  const fy = (b.y + 0.5 - z.y) / z.h;
  const h = fx < 1 / 3 ? '西' : fx > 2 / 3 ? '東' : '';
  const v = fy < 0.5 ? '北' : '南';
  return h ? `${h}${v}邊` : `中間偏${v}`;
}

function stopPull(raid) {
  raid.pullId = null;
  raid.pull = 0;
}

const nearBreaker = (b, q) => Math.hypot(q.x - (b.x + 0.5), q.y - (b.y + 0.5)) <= BREAKER.range;

// 每一步每個玩家呼叫一次（player.js）。held：站著按住 E、手上沒在做別的事、面前互動的是電閘
export function pullBreaker(world, p, held, dt) {
  const raid = world.raid;
  const b = world.breaker;
  if (!raid || !b || sewerPowered(world)) return;
  const near = held && !p.dead && !p.downed && nearBreaker(b, p);
  if (!near) {
    if (raid.pullId === p.id) stopPull(raid);
    return;
  }
  // 一次只有一個人拉：別人還站在旁邊按著就等他
  const other = raid.pullId !== null && raid.pullId !== p.id ? world.byId.get(raid.pullId) : null;
  if (other && !other.dead && !other.downed && nearBreaker(b, other)) return;
  if (raid.pullId !== p.id) {
    raid.pullId = p.id;
    raid.pull = 0;
    raid.pullAt = world.time;
    raid.pullNoise = 0;
  }
  if ((p.lastHitTime ?? -1) >= raid.pullAt) {
    stopPull(raid);
    world.events.push({ type: 'notice', id: p.id, text: '被打到了，電閘鬆開了' });
    return;
  }
  raid.pull += dt;
  raid.pullNoise -= dt;
  if (raid.pullNoise <= 0) {
    raid.pullNoise = BREAKER.every;
    emitNoise(world, b.x + 0.5, b.y + 0.5, BREAKER.noise, 'breaker', p.id);
  }
  if (raid.pull >= BREAKER.time) powerOn(world, p);
}

// 下水道來電：電閘換成拉下來的樣子（連線時跟著地圖的改動送出去），很大一聲
export function powerOn(world, p = null) {
  const raid = world.raid;
  if (!raid || sewerPowered(world)) return;
  raid.powerAt = world.time;
  stopPull(raid);
  const b = world.breaker;
  if (b) {
    world.map.setBlock(b.x, b.y, B.BREAKER_ON);
    emitNoise(world, b.x + 0.5, b.y + 0.5, BREAKER.done, 'breaker', p ? p.id : -1);
  }
  world.events.push({ type: 'powerOn', id: p ? p.id : -1 });
}
