import { NPC } from '../config.js';
import { TASER, CLOAKER, SHIELD } from '../data/heist.js';
import { OPAQUE, REACH_BLOCK } from './tiles.js';
import { lineClear, angleDiff } from './visibility.js';
import { moveCircle } from './collision.js';
import { dealDamage } from './combat.js';
import { followPath, setGoal, turnToward } from './ai.js';

// 搶劫模式的特殊警察（0.67，像 Payday；數值在 data/heist.js 的 SHIELD、TASER、CLOAKER）。ai.js 的 updateNpc 先問這裡，回傳 true 就是這一步處理完了
//   盾牌特警（shield）：combat.js 的子彈先問 shieldBlocks（正面打來的擋掉），走路照平常（慢一點）
//   電擊特警（taser）：看得到你就舉槍（windup），電到之後你不能走、護甲一直掉，hold 秒後倒地；他被打倒、被閃到、看不到你、離太遠就放開
//   隱形人（cloaker）：有目標就悄悄靠近、不開槍；夠近就衝過去一腳踢倒（不管護甲、生命），踢完跑開一下，冷卻的時候照平常開槍
//   推土機（dozer）：只有數值（很多血、5 級甲、走得慢），照平常打

const ZAP = { name: '電擊槍', rarity: 'common' };
const KICK = { name: '隱形人的飛踢', rarity: 'common' };

// 站著的玩家（電、踢的對象）
const standing = (q) => Boolean(q) && q.kind === 'player' && !q.dead && !q.downed && !q.result;

export function copSpecial(world, e, p, sees, dt) {
  if (e.hsSpec === 'taser') return taserTick(world, e, p, sees, dt);
  if (e.hsSpec === 'cloaker') return cloakerTick(world, e, p, sees, dt);
  return false;
}

// 被閃光彈閃到、干擾器暈眩（ai.js）：放開電擊、停下衝刺
export function copStunned(world, e) {
  if (e.tase) releaseTase(world, e);
  if (e.cloak?.phase === 'dash') endDash(world, e, e.cloak);
}

// 正面打來的子彈：盾牌擋掉（穿甲 SHIELD.pen 以上打得穿）
export function shieldBlocks(e, b) {
  if ((b.pen ?? 0) >= SHIELD.pen) return false;
  return Math.abs(angleDiff(Math.atan2(-b.dy, -b.dx), e.angle)) <= (SHIELD.arc * Math.PI) / 360;
}

// 直接倒地（電滿、被踢）：護甲先歸零（鋼鐵意志擋不住），再扣很多血（倒地；剛被扶起來的無敵照樣沒事）
function knockDown(world, t, e, def) {
  if (t.hsArmorMax) t.hsArmor = 0;
  dealDamage(world, t, 9999, e, def, { melee: true, bleed: 0 });
}

// ---------- 電擊特警 ----------

function taserTick(world, e, p, sees, dt) {
  const k = e.tase;
  if (k) {
    k.t += dt;
    const t = world.byId.get(k.id);
    const d = t ? Math.hypot(t.x - e.x, t.y - e.y) : Infinity;
    if (!standing(t) || d > (k.phase === 'aim' ? TASER.range + 1 : TASER.keep) || !lineClear(world.map, OPAQUE, e.x, e.y, t.x, t.y)) {
      releaseTase(world, e);
      return false;
    }
    turnToward(e, Math.atan2(t.y - e.y, t.x - e.x), NPC.turnRate * 2 * dt);
    if (k.phase === 'aim') {
      if (k.t >= TASER.windup) {
        if (t.hsTased && t.hsTased.by !== e.id && tasing(world, t)) { // 已經被別的電擊特警電著：放棄
          releaseTase(world, e);
          return false;
        }
        Object.assign(k, { phase: 'zap', t: 0 });
        t.hsTased = { by: e.id };
        t.sprinting = false;
        t.hsHold = null; // 按住 E 的進度重來
        world.events.push({ type: 'hsTase', id: t.id, by: e.id, x: t.x, y: t.y });
      }
      return true;
    }
    // 電著：護甲一直掉（不會回），電滿 hold 秒倒地
    if (t.hsArmorMax) t.hsArmor = Math.max(0, t.hsArmor - (t.hsArmorMax / (TASER.hold * 0.6)) * dt);
    t.hsHurtAt = world.time;
    if (k.t >= TASER.hold) {
      releaseTase(world, e);
      knockDown(world, t, e, ZAP);
    }
    return true;
  }
  if (!sees || !standing(p) || p.hsTased || world.time < (e.taseReady ?? 0)) return false;
  if (Math.hypot(p.x - e.x, p.y - e.y) > TASER.range || !lineClear(world.map, OPAQUE, e.x, e.y, p.x, p.y)) return false;
  e.tase = { phase: 'aim', t: 0, id: p.id };
  e.path = null;
  e.goal = null;
  world.events.push({ type: 'hsTaseW', id: e.id, x: e.x, y: e.y });
  return true;
}

export function releaseTase(world, e) {
  const k = e.tase;
  const t = k ? world.byId.get(k.id) : null;
  if (t && t.hsTased?.by === e.id) t.hsTased = null;
  e.tase = null;
  e.taseReady = world.time + TASER.cooldown;
}

// 他被哪一個電擊特警電著（沒有：null；player.js 每一步檢查，電擊特警倒了、被閃到就放開）
export function tasing(world, p) {
  const g = p.hsTased ? world.byId.get(p.hsTased.by) : null;
  return g && !g.dead && !(g.blindT > 0) && g.tase?.phase === 'zap' && g.tase.id === p.id ? g : null;
}

// ---------- 隱形人 ----------

function cloakerTick(world, e, p, sees, dt) {
  const c = (e.cloak ??= { phase: 'stalk', t: 0, ready: 0, repath: 0, id: null });
  c.t += dt;
  if (c.phase === 'dash') {
    const t = world.byId.get(c.id);
    if (!standing(t) || c.t > CLOAKER.dashT) {
      endDash(world, e, c);
      return true;
    }
    const dx = t.x - e.x;
    const dy = t.y - e.y;
    const d = Math.hypot(dx, dy);
    turnToward(e, Math.atan2(dy, dx), NPC.turnRate * 3 * dt);
    const reach = e.radius + t.radius + 0.3;
    if (d <= reach) {
      world.events.push({ type: 'hsKick', id: t.id, by: e.id, x: t.x, y: t.y });
      knockDown(world, t, e, KICK);
      Object.assign(c, { phase: 'flee', t: 0, id: null, ready: world.time + CLOAKER.cooldown });
      runAway(world, e, t);
      return true;
    }
    const step = Math.min(d - reach + 0.05, CLOAKER.dash * dt);
    const ox = e.x;
    const oy = e.y;
    moveCircle(world.map, e, (dx / d) * step, (dy / d) * step, e.radius);
    if (Math.hypot(e.x - ox, e.y - oy) < step * 0.2) endDash(world, e, c); // 撞到東西：停下來
    return true;
  }
  if (c.phase === 'flee') {
    if (c.t > CLOAKER.flee) {
      Object.assign(c, { phase: 'stalk', t: 0 });
      e.goal = null;
      return false;
    }
    if (e.goal && followPath(world, e, NPC.speedJog, dt, true) !== 'moving') e.goal = null;
    return true;
  }
  // 悄悄靠近（不開槍）：看得到、夠近、冷卻好了就衝；冷卻的時候照平常打
  if (!standing(p) || world.time < c.ready) return false;
  const d = Math.hypot(p.x - e.x, p.y - e.y);
  if (sees && d <= CLOAKER.charge && lineClear(world.map, REACH_BLOCK, e.x, e.y, p.x, p.y)) {
    Object.assign(c, { phase: 'dash', t: 0, id: p.id });
    e.path = null;
    e.goal = null;
    world.events.push({ type: 'hsCloak', id: e.id, x: e.x, y: e.y });
    return true;
  }
  c.repath -= dt;
  if (!e.goal || c.repath <= 0) {
    setGoal(e, p.x, p.y, 'chase', false);
    c.repath = 0.5;
  }
  if (followPath(world, e, NPC.speedJog, dt, true) === 'failed') e.goal = null;
  return true;
}

function endDash(world, e, c) {
  Object.assign(c, { phase: 'stalk', t: 0, id: null, ready: Math.max(c.ready, world.time + 2) });
  e.path = null;
}

// 踢完：往踢的人的反方向跑開
function runAway(world, e, t) {
  const a = Math.atan2(e.y - t.y, e.x - t.x);
  for (const r of [7, 5, 3]) {
    const x = e.x + Math.cos(a) * r;
    const y = e.y + Math.sin(a) * r;
    if (world.map.inBounds(Math.floor(x), Math.floor(y)) && !world.map.isSolid(Math.floor(x), Math.floor(y))) return setGoal(e, x, y, 'chase', true);
  }
  e.goal = null;
}
