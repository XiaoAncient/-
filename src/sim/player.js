import { passengerUse, passengerSit } from './trainpass.js';
import { startClimb, craneStart, climbTick, cancelClimb } from './trainmapfx.js';
import { manTick, manOff } from './trainbuild.js';
import { PLAYER, NOISE } from '../config.js';
import { sameTeam, hasTeam } from './entity.js';
import { ITEMS, GEAR, MEDS } from '../data/items.js';
import { B, BLOCK_INFO, FLOOR_INFO } from './tiles.js';
import { moveCircle } from './collision.js';
import { stepNoise, emitNoise } from './noise.js';
import { openDoor, closeDoor, unlockDoor } from './doors.js';
import { fire, startReload, switchWeapon, swapHolster, currentWeapon, currentMelee, startSwing, updateWeaponTimers, bleedTick, DOWNED, finishDowned, revive, FRACTURE, reviveTime, SELF_REVIVE, tmCancel } from './combat.js';
import { addItem, capacity, ammoTypes, findByUid, BASE_SLOTS, addToList, secureSlots, canSecure, sameStack, extraSlots, sortItems, makeItem, bagUsed, bagCost, bagFree, bagSlotsLeft } from './inventory.js';
import { findInteractable, searchTick, dropToGround, canReach, MAX_CONTAINER_ITEMS, putInStash } from './containers.js';
import { craftAtStation } from './reloader.js';
import { startUse, cancelUse, updateMedical, quickHealChoice } from './medical.js';
import { startGenerator } from './raid.js';
import { pullBreaker, BREAKER } from './power.js';
import { throwItem, THROW_KINDS } from './throwables.js';
import { armorSpeedMul } from './stats.js';
import { usePortal } from './portals.js';
import { zombieUse, zombieRepair, placeTurret, hooking } from './zombies.js';
import { trainKick, kickTarget } from './traindrive.js';
import { trainTurretSwitch } from './trainbuild.js';
import { TM } from '../data/train.js';
import { trainMeleeTick, tmAim, tmFrozen, tmShovePress, tmOf, tmMoveMul, tmNoSprint, tmSprintSwing, tmBusy } from './trainmelee.js';
import { heistUse, heistHold, placeDeploy, throwBag, heistSelfRevive } from './heist.js';
import { maskUp } from './stealth.js';
import { tasing } from './copspecial.js';
import { HEIST, CLIMB } from '../data/heist.js';
import { cleanPing, doPing } from './ping.js';
import { hasRoomFor, isFree, slotsLeft } from './stash.js';
import { stimMul, hasStim, isNeedle, updateStims, staminaCap } from './stims.js';

const LOOT_RANGE = 2.0; // 離容器超過這麼遠就自動關掉搜刮
const MAX_ACTIONS = 16; // 每個遊戲步最多處理幾個介面指令

const num = (v, lo, hi) => (Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : 0);

// 把輸入整理成安全的值（之後區網連線時，別人送來的輸入不能直接相信）
export function sanitizeInput(input) {
  const i = input && typeof input === 'object' ? input : {};
  return {
    moveX: num(i.moveX, -1, 1),
    moveY: num(i.moveY, -1, 1),
    aimX: Number.isFinite(i.aimX) ? i.aimX : NaN,
    aimY: Number.isFinite(i.aimY) ? i.aimY : NaN,
    sprint: i.sprint === true,
    aiming: i.aiming === true,
    crouchPressed: i.crouchPressed === true,
    interactPressed: i.interactPressed === true,
    interactHeld: i.interactHeld === true, // 按住 E（扶隊友）
    fireHeld: i.fireHeld === true,
    firePressed: i.firePressed === true,
    reloadPressed: i.reloadPressed === true,
    ammoPressed: i.ammoPressed === true,
    healPressed: i.healPressed === true,
    placePressed: i.placePressed === true, // 殭屍模式：B 放機槍塔
    maskPressed: i.maskPressed === true, // 搶劫模式：M 戴面具
    ping: cleanPing(i.ping), // 標記（滑鼠中鍵）
    throw: typeof i.throw === 'string' && THROW_KINDS.includes(i.throw) ? i.throw : null, // G 手榴彈、F 煙霧彈、V 閃光彈、X 汽油彈
    slot: i.slot === 0 || i.slot === 1 || i.slot === 2 || i.slot === 3 ? i.slot : -1, // 3：殭屍模式「多帶一把槍」和背上那把交換
    actions: Array.isArray(i.actions) ? i.actions.slice(0, MAX_ACTIONS) : [],
  };
}

// 0.93 火車模式拿著近戰：右鍵是推，不是瞄準（不會看得比較遠、走得比較慢）
export function aimIsShove(world, p) {
  return Boolean(world.zm?.train) && p.slot === 2 && Boolean(p.melee);
}

// 安全屋的靶場：只有站在這裡面可以開槍
export function inRange(world, p) {
  const r = world.range;
  return Boolean(r) && p.x >= r.x0 && p.x <= r.x1 && p.y >= r.y0 && p.y <= r.y1;
}

export function updatePlayer(world, p, rawInput, dt) {
  if (p.dead || p.result) {
    if (p.result) {
      p.blind = null;
      p.burn = null;
    }
    return;
  }
  const map = world.map;
  const input = sanitizeInput(rawInput);
  blindTick(p, dt); // 閃光彈：倒地的時候也照樣恢復
  if (input.ping) doPing(world, p, input.ping); // 倒地、被抓住也可以標記（叫人來救）
  if (p.climb && (p.downed || p.pinned)) cancelClimb(p); // 1.42.1 審查：翻到一半倒地、被抓住：回到原本那一邊
  if (p.man !== undefined && p.man !== null && (p.downed || p.pinned)) manOff(world, p); // 1.45.0 坐在手動機槍座上倒地、被抓住：下來
  if (p.downed) return updateDowned(world, p, input, dt);
  // 殭屍模式：被纏人屍抓住了（牠死了、放開了就沒事）
  if (p.pinned) {
    const g = world.byId.get(p.pinned.by);
    if (!g || g.dead || g.despawn || g.grab?.id !== p.id) p.pinned = null;
    else return updatePinned(world, p, input, dt);
  }
  if (p.climb) return climbTick(world, p, dt); // 1.42.0 翻矮牆中：不能動
  if (p.man !== undefined && p.man !== null) { // 1.45.0 坐在手動機槍座上：滑鼠瞄準、左鍵開火、不能走（B 下來）
    manTick(world, p, input, dt);
    updateMedical(world, p, dt); // 1.46.1 審查：坐著照樣流血、針劑照算
    updateStims(world, p, dt);
    bleedTick(world, p, dt);
    return;
  }

  // 背包、搜刮的操作（由介面送來的指令）。先處理，才會作用在玩家剛剛看到的狀態上
  for (const a of input.actions) applyAction(world, p, a);
  updateWeaponTimers(world, p, dt);

  const tmOn = Boolean(world.zm?.train); // 0.93 火車模式的近戰（trainmelee.js）
  const prevAngle = p.angle;
  if (Number.isFinite(input.aimX) && Number.isFinite(input.aimY)) {
    const dx = input.aimX - p.x;
    const dy = input.aimY - p.y;
    if (dx * dx + dy * dy > 0.01) p.angle = Math.atan2(dy, dx);
  }
  if (tmOn) tmAim(world, p, prevAngle, dt);
  // 準心在地圖上的位置（瞄在沙袋後面的人身上，子彈才會越過他的沙袋）
  p.aimPt = Number.isFinite(input.aimX) && Number.isFinite(input.aimY) ? { x: input.aimX, y: input.aimY } : null;
  p.aiming = input.aiming && !p.using && !aimIsShove(world, p);
  if (tmOn) {
    const T = tmOf(p);
    if (input.aiming && !T.rmb && aimIsShove(world, p)) tmShovePress(p); // 拿著近戰「按下」右鍵：推（0.93.2：按著右鍵換成近戰不算）
    T.rmb = input.aiming;
  }
  if (input.crouchPressed) p.crouching = !p.crouching;
  if (input.slot === 3) {
    if (world.zm) swapHolster(p);
  } else if (input.slot >= 0 && switchWeapon(p, input.slot)) cancelUse(p);
  if (input.reloadPressed) startReload(world, p);
  if (input.ammoPressed) cycleAmmo(world, p);
  if (p.throwCd > 0) p.throwCd -= dt;
  // 搶劫模式（0.64）：背著贓款袋的時候 G 是丟袋子。0.66：沒戴面具不能丟東西、放部署物（M 戴面具）
  const bare = Boolean(world.hs) && !p.hsMasked;
  if (world.hs && input.maskPressed) maskUp(world, p);
  if (input.throw === 'smoke' && world.zm?.train) {
    // 0.78 火車模式：F 是把扒在窗戶上的殭屍踹下車（開車的時候）；0.93 其他時候是推
    if (!(world.zm.train.phase === 'drive' && kickTarget(world, p) && trainKick(world, p))) tmShovePress(p);
  }
  else if (input.throw && world.hs && p.hsBag !== null && input.throw === 'frag') throwBag(world, p, input.aimX, input.aimY);
  else if (input.throw && !bare) throwItem(world, p, input.throw, input.aimX, input.aimY);
  if (input.placePressed && world.zm?.train) trainTurretSwitch(world, p); // 1.12.0 火車模式：B 砲塔開火、停火
  else if (input.placePressed && world.zm) placeTurret(world, p); // 殭屍模式：B 放機槍塔
  if (input.placePressed && world.hs && !bare) placeDeploy(world, p); // 搶劫模式：B 放部署物（醫療包、彈藥包、砲塔、干擾器）
  if (bare && (input.throw || input.placePressed || input.firePressed)) world.events.push({ type: 'notice', id: p.id, text: '還沒戴面具：按 M 戴上（戴了就是搶匪）' });
  if (input.healPressed) {
    const uid = quickHealChoice(p);
    if (uid !== null) startUse(world, p, uid);
    else world.events.push({ type: 'notice', id: p.id, text: healNotice(p) });
  }

  // 殭屍模式：被勾人屍勾住了（不能走，被拉過去；可以開槍、換彈）
  if (p.hooked && !(world.zm && hooking(world, p))) p.hooked = null;
  if (p.hsTased && !tasing(world, p)) p.hsTased = null; // 0.67：電擊特警倒了、被閃到、放開了
  const hooked = Boolean(p.hooked) || Boolean(p.hsTased); // 被電擊也一樣：不能走、不能扶人、不能按住 E
  const tx = Math.floor(p.x);
  const ty = Math.floor(p.y);
  const floor = map.getFloor(tx, ty);
  const block = map.getBlock(tx, ty);
  const bx = p.x;
  const by = p.y;
  const moving = tmOn && tmFrozen(p) ? false : movePlayer(world, p, input, dt, hooked); // 0.93 打中的停頓：站住

  // 腳步聲：依實際移動速度、姿勢、地面材質
  const moved = Math.hypot(p.x - bx, p.y - by);
  p.moving = moved / dt > 0.5; // 實際有在移動（推著牆走不算），散佈和準星都看這個
  if (moved / dt < 0.3) {
    p.noise = 0;
  } else {
    const base = p.sprinting ? NOISE.sprint : p.crouching ? NOISE.crouch : NOISE.walk;
    p.noise = base * FLOOR_INFO[floor].noiseMul + (block === B.BUSH ? NOISE.bushRustle : 0);
    if (p.hsClass === 'ghost') p.noise *= HEIST.quiet; // 搶劫模式的幽靈：走路聲音小一半
  }
  stepNoise(world, p, moved, p.noise);

  // 開火：全自動按住連射；每按一下至少射一發（稍微提早按也會算，快速點擊不會漏掉）
  // 近戰：按住就一直揮；奔跑中也可以砍
  if (input.firePressed) p.fireBuffer = 0.15;
  else if (p.fireBuffer > 0) p.fireBuffer -= dt;
  const cw = currentWeapon(p);
  const cm = currentMelee(p);
  if (tmOn) {
    // 0.93 火車模式的近戰：點一下輕擊、按住蓄力重擊、推（拿著槍也能推）
    if (p.using && cm && input.firePressed) cancelUse(p);
    trainMeleeTick(world, p, input, dt);
  }
  if (!(tmOn && (cm || p.tm?.act)) && (!world.safehouse || inRange(world, p)) && !bare && (cm || (cw && !p.sprinting))) { // 搶劫模式沒戴面具不能開槍、揮刀
    const want = p.fireBuffer > 0 || (input.fireHeld && (cm !== null || cw.def.auto));
    if (want) {
      if (p.using) cancelUse(p); // 開槍、揮砍會中斷治療
      if (cm ? startSwing(world, p) : fire(world, p, p.angle, p.aiming, p.moving)) p.fireBuffer = 0;
    }
  }

  // 合作模式：站著按住 E 扶起旁邊倒地的隊友（離開、放開就重來）
  const mate = hasTeam(world, p) ? downedMateNear(world, p) : null; // 合作、組隊（0.52）：只扶得了隊友
  if (mate && input.interactHeld && !moving && !p.using && !hooked) { // 被勾人屍拉著走：不能扶人
    if (!p.reviving || p.reviving.id !== mate.id) p.reviving = { id: mate.id, t: 0 };
    p.reviving.t += dt;
    mate.downed.revive = Math.min(1, p.reviving.t / reviveTime(p));
    if (p.reviving.t >= reviveTime(p)) {
      revive(world, mate, p);
      p.reviving = null;
    }
  } else if (p.reviving) {
    const m = world.byId.get(p.reviving.id);
    if (m && m.downed) m.downed.revive = 0;
    p.reviving = null;
  }

  // 殭屍模式：站在窗邊按住 E 把木板釘回去
  if (world.zm) zombieRepair(world, p, input.interactHeld && !mate && !p.using && !hooked, dt);
  // 城市下水道的電閘（0.60）：站著按住 E 拉（移動、放開、被打到就重來）；面前互動的要是電閘
  if (world.breaker) {
    const b = world.breaker;
    const held = input.interactHeld && !mate && !p.using && !hooked && !moving && Math.hypot(p.x - b.x - 0.5, p.y - b.y - 0.5) <= BREAKER.range && findInteractable(world, p)?.kind === 'breaker';
    pullBreaker(world, p, held, dt);
  }
  // 搶劫模式：按住 E 裝鑽頭、修鑽頭、打破珠寶櫃（移動、放開就重來）
  if (world.hs) heistHold(world, p, input.interactHeld && !mate && !p.using && !moving && !hooked, dt, () => findInteractable(world, p)); // 被電擊（0.67）：不能按住 E

  // 互動：E 開關門、開始／停止搜刮（旁邊有倒地的隊友時，E 是用來扶他）
  if (input.interactPressed && !mate && !p.hsTased) { // 被電擊（0.67）：不能按 E
    if (p.looting !== null) p.looting = null;
    else {
      const t = findInteractable(world, p);
      if (t && t.kind === 'door') {
        if (t.open) closeDoor(world, t.x, t.y, p);
        else openDoor(world, t.x, t.y, p);
      } else if (t && t.kind === 'locked') {
        unlockDoor(world, t.x, t.y, p);
      } else if (t && t.kind === 'container') {
        p.looting = t.c.id;
      } else if (t && t.kind === 'generator') {
        startGenerator(world, p);
      } else if (t && t.kind === 'portal') {
        usePortal(world, p, t.portal);
      } else if (t && (t.kind === 'zbuy' || t.kind === 'zdoor' || t.kind === 'zbox' || t.kind === 'zperk' || t.kind === 'zpower' || t.kind === 'zammo' || t.kind === 'zpap' || t.kind === 'zturret' || t.kind === 'zfix' || t.kind === 'zfuel' || t.kind === 'zup' || t.kind === 'ztrap' || t.kind === 'zlamp' || t.kind === 'tlever' || t.kind === 'tbench' || t.kind === 'tturret' || t.kind === 'twinup' || t.kind === 'tboilup' || t.kind === 'tbed' || t.kind === 'tammoRack' || t.kind === 'trwd' || t.kind === 'thorn' || t.kind === 'tvent')) { // 0.97 機廠；0.99 醫療床；1.8.0 獎勵關卡；1.28.0 驅屍汽笛、蒸汽噴口
        zombieUse(world, p, t);
      } else if (t && t.kind === 'tpass') {
        passengerUse(world, p, t.id); // 0.94 火車模式的乘客：帶走、叫他等
      } else if (t && t.kind === 'tsit') {
        passengerSit(world, p, t.id); // 1.38.0 換位子：坐這裡
      } else if (t && t.kind === 'tclimb') {
        startClimb(world, p, t); // 1.42.0 翻過矮牆
      } else if (t && t.kind === 'tcrane') {
        craneStart(world, p); // 1.42.0 開吊車
      } else if (t && t.kind.startsWith('hs')) {
        heistUse(world, p, t); // 搶劫模式：撿袋子、門禁卡、門禁門、醫療包、彈藥包
      } else if (t && (t.kind === 'trader' || t.kind === 'bench' || t.kind === 'exit')) {
        world.events.push({ type: 'ui', ui: t.kind, id: p.id });
      } else if (t && t.kind === 'read') {
        world.events.push({ type: 'ui', ui: 'read', what: t.what, id: p.id });
      }
    }
  }
  if (p.looting !== null) {
    const c = world.containerById.get(p.looting);
    if (!c || Math.hypot(c.x - p.x, c.y - p.y) > LOOT_RANGE || !canReach(world, p, c)) p.looting = null;
    else searchTick(world, p, c, dt);
  }

  updateMedical(world, p, dt);
  updateStims(world, p, dt);
  bleedTick(world, p, dt);
}

// 走路、跑步、體力（0.53：抽出來，連線時自己的角色先動也用同一套，走起來才會和房主算的一樣）
// hooked：被勾人屍勾住了（不能走）。回傳有沒有按方向鍵
export function movePlayer(world, p, input, dt, hooked = false) {
  const map = world.map;
  let mx = hooked ? 0 : input.moveX;
  let my = hooked ? 0 : input.moveY;
  const len = Math.hypot(mx, my);
  if (len > 1) {
    mx /= len;
    my /= len;
  }
  const moving = len > 0.01;

  // 奔跑與體力。瞄準、開槍、使用醫療品時不能跑
  const bone = hasStim(p, 'bone'); // 鎮痛針：骨折沒有影響
  const tmOn = Boolean(world.zm?.train);
  const fireStops = input.fireHeld && !(tmOn && tmSprintSwing(p)); // 0.93 火車模式：輕的近戰按著左鍵照樣跑
  const wantSprint = input.sprint && moving && !p.aiming && !fireStops && (!p.using || isNeedle(p.using.id)) && (!p.fracture?.leg || bone) && !p.hsNoSprint && !(tmOn && tmNoSprint(p)); // 腳骨折不能跑；打針可以跑；搶劫模式背著金條不能跑
  p.sprinting = wantSprint && !p.exhausted && p.stamina > 0;
  if (p.sprinting && p.crouching) p.crouching = false; // 真的跑得動才站起來
  const regenMul = p.boost ? p.boost.regen : 1;
  if (p.sprinting) {
    // 腎上腺素：跑再久都不會累
    if (!(p.boost && p.boost.free) && !hasStim(p, 'free')) p.stamina = Math.max(0, p.stamina - dt); // 腎上腺素
    p.staminaDelay = PLAYER.staminaRegenDelay * (p.staminaDelayMul ?? 1); // 殭屍模式的耐力：很快就開始回復
    if (p.stamina <= 0) p.exhausted = true;
  } else if (p.staminaDelay > 0) {
    p.staminaDelay -= dt;
  } else if (!(tmOn && tmBusy(p))) {
    p.stamina = Math.min(staminaCap(p), p.stamina + PLAYER.staminaRegen * regenMul * (p.staminaRegenMul ?? 1) * stimMul(p, 'staminaRegen') * dt); // 健身角、耐力：回復比較快；再生針的副作用：慢
    if (p.stamina >= PLAYER.staminaMinToSprint) p.exhausted = false;
  }
  if (p.stamina > staminaCap(p)) p.stamina = staminaCap(p); // 腎上腺素的副作用：體力上限減半

  const tx = Math.floor(p.x);
  const ty = Math.floor(p.y);
  const floor = map.getFloor(tx, ty);
  const block = map.getBlock(tx, ty);
  const held = currentWeapon(p);
  let speed = p.sprinting ? PLAYER.speedSprint * (p.sprintMul ?? 1) : p.crouching ? (world.zm?.train ? TM.crouch : PLAYER.speedCrouch) : PLAYER.speedWalk; // sprintMul：殭屍模式的「耐力」；1.12.0 火車模式蹲著走只比走路慢一點
  if (p.zslow > world.time) speed *= 0.6; // 殭屍模式：踩在酸液裡
  if (p.aiming) speed *= PLAYER.aimSpeedMul * (held?.def.aimMoveMul ?? 1); // 狙擊鏡：瞄準時走得更慢
  if (p.fracture?.leg && !bone) speed *= FRACTURE.legSpeed; // 腳骨折：走得慢（也不能跑）
  if (p.using && !isNeedle(p.using.id)) speed *= 0.5; // 打針：照常走路
  speed *= stimMul(p, 'speed'); // 腎上腺素（快）、護體針和續命針的副作用（慢）
  if (p.armor) speed *= armorSpeedMul(p.armor);
  if (p.hsSpeed) speed *= p.hsSpeed; // 搶劫模式：重的防彈衣、背著贓款袋
  if (p.slot === 2 && p.melee) speed *= PLAYER.meleeSpeedMul;
  if (tmOn && p.tm) speed *= tmMoveMul(p); // 0.93 揮刀、蓄力、推的時候走得慢（照武器的輕重）
  if (held && held.def.moveMul) speed *= held.def.moveMul;
  speed *= FLOOR_INFO[floor].speedMul * BLOCK_INFO[block].speedMul;
  if (block === B.WINDOW_BROKEN) speed = Math.min(speed, CLIMB.speed * (p.hsBag != null ? CLIMB.bag : 1)); // 0.70 翻過打破的窗戶：不能跑，背著袋子更慢

  const k = Math.min(1, PLAYER.accel * dt);
  p.vx += (mx * speed - p.vx) * k;
  p.vy += (my * speed - p.vy) * k;
  if (block === B.WINDOW_BROKEN) { // 翻窗戶：跑過來也要慢下來
    const v = Math.hypot(p.vx, p.vy);
    if (v > speed) {
      p.vx *= speed / v;
      p.vy *= speed / v;
    }
  }
  moveCircle(map, p, p.vx * dt, p.vy * dt, p.radius);
  return moving;
}

// 旁邊（伸手搆得到）倒地的隊友
export function downedMateNear(world, p) {
  let best = null;
  let bd = DOWNED.range;
  for (const q of world.players) {
    if (q === p || !q.downed || q.dead || !sameTeam(world, p, q)) continue;
    const d = Math.hypot(q.x - p.x, q.y - p.y);
    if (d <= bd) {
      bd = d;
      best = q;
    }
  }
  return best;
}

// 倒地：時間到（或沒有隊友能來扶了）就死；只能轉頭、慢慢爬
function updateDowned(world, p, input, dt) {
  const d = p.downed;
  d.t -= dt;
  if (d.self) {
    // 殭屍模式單人的「自救」：時間到自己站起來
    d.revive = Math.min(1, 1 - d.t / SELF_REVIVE);
    if (d.t <= 0) return revive(world, p, p);
  } else {
    const helper = world.players.some((q) => q !== p && sameTeam(world, q, p) && !q.dead && !q.result && !q.downed); // 只有敵人站著：沒人會來扶
    if (d.t <= 0 || (!helper && !world.hs)) return finishDowned(world, p);
    // 搶劫模式：沒有隊友站著（單人、大家都倒了）也不會馬上被捕：H 用急救包自己爬起來
    if (world.hs && input.healPressed && heistSelfRevive(world, p, helper)) return;
  }
  if (Number.isFinite(input.aimX) && Number.isFinite(input.aimY)) {
    const dx = input.aimX - p.x;
    const dy = input.aimY - p.y;
    if (dx * dx + dy * dy > 0.01) p.angle = Math.atan2(dy, dx);
  }
  if (world.zm || world.hs) lastStand(world, p, input, dt);
  let mx = input.moveX;
  let my = input.moveY;
  const len = Math.hypot(mx, my);
  if (len > 1) {
    mx /= len;
    my /= len;
  }
  const speed = PLAYER.speedWalk * DOWNED.crawl;
  p.vx = mx * speed;
  p.vy = my * speed;
  const bx = p.x;
  const by = p.y;
  moveCircle(world.map, p, p.vx * dt, p.vy * dt, p.radius);
  p.moving = Math.hypot(p.x - bx, p.y - by) / dt > 0.3;
  stepNoise(world, p, Math.hypot(p.x - bx, p.y - by), NOISE.crouch);
}

// 被纏人屍抓住：不能動、不能開槍、不能用東西，只能轉頭（換彈照樣換完）。要隊友把牠打死
function updatePinned(world, p, input, dt) {
  updateWeaponTimers(world, p, dt);
  if (Number.isFinite(input.aimX) && Number.isFinite(input.aimY)) {
    const dx = input.aimX - p.x;
    const dy = input.aimY - p.y;
    if (dx * dx + dy * dy > 0.01) p.angle = Math.atan2(dy, dx);
  }
  p.vx = 0;
  p.vy = 0;
  p.moving = false;
  p.sprinting = false;
  p.aiming = false;
  p.fireBuffer = 0;
  p.zrepairT = 0;
}

// 殭屍模式的最後一搏：倒地的時候還能用手上的手槍開槍、換彈（不能換武器、不能丟東西；倒地時已經換成手槍了，見 combat.js）
function lastStand(world, p, input, dt) {
  updateWeaponTimers(world, p, dt);
  if (input.reloadPressed) startReload(world, p);
  if (input.firePressed) p.fireBuffer = 0.15;
  else if (p.fireBuffer > 0) p.fireBuffer -= dt;
  const cw = currentWeapon(p);
  if (!cw) return;
  if ((p.fireBuffer > 0 || (input.fireHeld && cw.def.auto)) && fire(world, p, p.angle, false, p.moving)) p.fireBuffer = 0;
}

// H 鍵沒有東西可以用：照真正缺的東西提示
function healNotice(p) {
  const meds = p.inv.filter((s) => MEDS[s.id] && !MEDS[s.id].boost && !MEDS[s.id].stim);
  if (!meds.length) return p.inv.some((s) => MEDS[s.id]?.stim) ? '針要自己打（快捷欄 4～8 或背包）' : '沒有醫療品';
  if (p.bleeding && !meds.some((s) => MEDS[s.id].stopBleed)) return '沒有能止血的東西';
  if (p.fracture && !meds.some((s) => MEDS[s.id].fixBone)) return '沒有夾板';
  if (p.maxHp - p.hp >= 1) return '沒有能回血的東西';
  return '不需要治療';
}

// 閃光彈：慢慢恢復
function blindTick(p, dt) {
  if (!p.blind) return;
  p.blind.t -= dt;
  if (p.blind.t <= 0) p.blind = null;
}

// 切換子彈種類（T）：換成背包裡同口徑的下一種
function cycleAmmo(world, p) {
  const cw = currentWeapon(p);
  if (!cw) return;
  const types = ammoTypes(p, cw.def.caliber).filter((t) => t !== cw.inst.ammoId);
  if (!types.length) {
    world.events.push({ type: 'notice', id: p.id, text: '沒有其他種類的子彈' });
    return;
  }
  startReload(world, p, types[0]);
}

function fail(world, p, text) {
  world.events.push({ type: 'notice', id: p.id, text });
}

// 背包、搜刮的操作。每個指令都先檢查合不合法（之後區網連線時，不能相信對方送來的指令）。
// 物品一律用 uid 指定，不用格子編號：同一個遊戲步裡格子可能移動（例如換彈用完一疊子彈）
export function applyAction(world, p, a) {
  if (!a || typeof a !== 'object' || typeof a.op !== 'string') return;
  if ((world.zm && !world.zm.train) || world.hs) return; // 殭屍模式、搶劫模式沒有背包操作（槍、子彈都是帶進來的）；0.93.3 火車模式有（搜箱子、撿殭屍掉的、換裝備）
  const looting = p.looting !== null ? world.containerById.get(p.looting) : null;
  // from: 'secure' 表示指的是安全包裡的東西（不然是背包）
  const fromSecure = a.from === 'secure';
  const list = fromSecure ? (p.secure ??= []) : p.inv;
  const invIndex = Number.isInteger(a.uid) ? list.findIndex((s) => s.uid === a.uid) : -1;
  const it = invIndex >= 0 ? list[invIndex] : null;
  switch (a.op) {
    case 'craftAmmo': // 野外的裝彈台（0.57）：站在旁邊、素材夠才做（reloader.js 檢查）
      craftAtStation(world, p, a);
      return;
    case 'take': {
      if (!looting || a.c !== looting.id || !Number.isInteger(a.uid)) return;
      const i = looting.items.findIndex((s) => s.uid === a.uid);
      // n：只拿這麼多（Ctrl＋點：拿一半）；to: 'secure'：直接放進安全包
      const n = Number.isInteger(a.n) && a.n >= 1 ? a.n : 0;
      if (a.to === 'secure') takeToSecure(world, p, looting, i, n);
      else if (n) takePart(world, p, looting, i, n);
      else takeFrom(world, p, looting, i, a.to === 'bag');
      return;
    }
    case 'secure': {
      // 背包 → 安全包
      if (!it || fromSecure) return;
      if (!canSecure(it.id)) return fail(world, p, '安全包只放得下小東西（貴重品、素材、鑰匙、醫療、彈藥、投擲物、修理工具）');
      if (p.using && p.using.uid === it.uid) cancelUse(p);
      const before = it.n;
      const left = addToList(world, p.secure ??= [], secureSlots(p), it);
      if (left === before) return fail(world, p, '安全包滿了');
      if (left === 0) p.inv.splice(p.inv.indexOf(it), 1);
      world.events.push({ type: 'moved', id: p.id });
      return;
    }
    case 'unsecure': {
      // 安全包 → 背包
      if (!it || !fromSecure) return;
      const before = it.n;
      const left = addItem(world, p, it);
      if (left === before) return fail(world, p, '背包滿了');
      if (left === 0) p.secure.splice(p.secure.indexOf(it), 1);
      world.events.push({ type: 'moved', id: p.id });
      return;
    }
    case 'split': {
      // 切開一疊：分一半出來放在旁邊的空格
      if (!it || it.n < 2) return;
      if (fromSecure ? list.length >= secureSlots(p) : bagSlotsLeft(p, it.id) <= 0) return fail(world, p, fromSecure ? '安全包沒有空格了' : '背包沒有空格了'); // 1.16.0 搬運工：不佔格的另外算
      if (p.using && p.using.uid === it.uid) cancelUse(p);
      const k = Math.floor(it.n / 2);
      it.n -= k;
      list.splice(invIndex + 1, 0, { ...it, uid: world.nextUid++, n: k });
      world.events.push({ type: 'moved', id: p.id });
      return;
    }
    case 'takeAll': {
      if (!looting || a.c !== looting.id) return;
      // 背包滿了就停（不要每件都再試一次、每件都跳提示）
      // 1.16.1 審查：搬運工（只有材料佔格）：材料放不下就跳過，不佔格的照樣拿；最後只跳一次提示
      const porter = ((p.tfin ?? 0) & 8) !== 0;
      let full = false;
      for (let i = looting.revealed - 1; i >= 0; i--) {
        if (takeFrom(world, p, looting, i, false, porter)) continue;
        full = true;
        if (!porter) break;
      }
      if (full && porter) fail(world, p, '背包滿了（放不下的留在箱子裡）');
      return;
    }
    case 'store': {
      if (!looting || !it || a.c !== looting.id) return;
      if (p.using && p.using.uid === it.uid) cancelUse(p);
      // 倉庫：同種東西疊在一起（疊滿了才另外佔一格）
      if (looting.merge) {
        const max = ITEMS[it.id].stack ?? 1;
        for (const s of looting.items) {
          if (it.n <= 0) break;
          if (!sameStack(s, it) || s.n >= max || max <= 1) continue;
          const k = Math.min(max - s.n, it.n);
          s.n += k;
          it.n -= k;
        }
        if (it.n <= 0) {
          list.splice(invIndex, 1);
          world.events.push({ type: 'moved', id: p.id });
          return;
        }
      }
      if (!hasRoomFor(looting, it.id, looting.capacity ?? MAX_CONTAINER_ITEMS)) return fail(world, p, looting.kind === 'stashbox' ? '倉庫滿了' : looting.kind === 'tlocker' ? '置物櫃滿了' : looting.kind === 'tbox' ? '雜物箱滿了' : '放不下了');
      list.splice(invIndex, 1);
      looting.items.splice(looting.revealed, 0, it); // 放進去的東西不用再搜
      looting.revealed++;
      world.events.push({ type: 'moved', id: p.id });
      return;
    }
    case 'equip':
      // slot：拖到哪一個槍位（'w0' 主武器、'w1' 副武器）；沒給就自動選
      if (it && !fromSecure) equipFromInventory(world, p, invIndex, a.slot);
      return;
    case 'move': {
      // 拖曳：背包（或安全包）裡換位置；拖到同種東西上就疊起來（疊滿了就互換位置）
      if (!it) return;
      const j = Number.isInteger(a.onto) ? list.findIndex((s) => s.uid === a.onto) : -1;
      if (j === invIndex) return;
      if (j < 0) {
        list.splice(invIndex, 1); // 拖到空格：放到最後面
        list.push(it);
      } else {
        const t = list[j];
        const max = ITEMS[it.id].stack ?? 1;
        if (max > 1 && sameStack(t, it) && t.n < max) {
          const k = Math.min(max - t.n, it.n);
          t.n += k;
          it.n -= k;
          if (it.n <= 0) {
            if (p.using && p.using.uid === it.uid) cancelUse(p);
            list.splice(invIndex, 1);
          }
        } else {
          list[invIndex] = t;
          list[j] = it;
        }
      }
      world.events.push({ type: 'moved', id: p.id });
      return;
    }
    case 'sort': {
      // 整理：背包（what: 'inv'），或正在打開的倉庫（what: 'stash'，要是倉庫箱、已經全部看得到）
      let list = null;
      if (a.what === 'inv') list = p.inv;
      else if (a.what === 'stash' && looting && looting.merge && a.c === looting.id && looting.revealed >= looting.items.length) list = looting.items;
      if (!list) return;
      list.splice(0, list.length, ...sortItems(list));
      if (list !== p.inv) looting.revealed = looting.items.length;
      if (p.using && !p.inv.some((s) => s.uid === p.using.uid)) cancelUse(p);
      world.events.push({ type: 'moved', id: p.id });
      return;
    }
    case 'swapWeapons': {
      // 拖曳：主武器 ↔ 副武器。手上拿的那把還是拿在手上
      if (!p.weapons[0] && !p.weapons[1]) return;
      p.weapons.reverse();
      if (p.slot === 0 || p.slot === 1) p.slot = 1 - p.slot;
      p.reloadT = 0;
      world.events.push({ type: 'moved', id: p.id });
      return;
    }
    case 'unequip':
      unequip(world, p, a.slot);
      return;
    case 'slotTo':
      slotTo(world, p, a, looting);
      return;
    case 'equipLoot':
      // 拖曳：箱子裡的東西直接裝上裝備欄，原本裝著的放回箱子那一格（背包滿了也可以）
      if (looting && a.c === looting.id) equipFromLoot(world, p, looting, a.uid, a.slot);
      return;
    case 'swap':
      // 拖曳：背包、安全包、箱子之間，拖到別的東西上就互換（同一種就疊上去）
      swapItems(world, p, a, looting);
      return;
    case 'unload':
      // Ctrl＋點槍：退彈（身上、背包裡的槍，或正在搜的箱子裡已經搜到的槍）
      unloadWeapon(world, p, a, looting);
      return;
    case 'use':
      if (it && !fromSecure && (ITEMS[it.id].cat === 'med' || ITEMS[it.id].cat === 'repair' || ITEMS[it.id].cat === 'ttool')) startUse(world, p, it.uid); // 1.32.1 火車模式的工具
      return;
    case 'closeLoot':
      p.looting = null;
      return;
    case 'drop': {
      if (!it) return;
      // 安全屋：地上的東西不會存檔，丟東西改成放進倉庫
      if (world.safehouse) {
        if (!world.stash || !putInStash(world.stash, it)) return fail(world, p, '倉庫滿了');
      } else if (!dropToGround(world, p.x, p.y, it)) return fail(world, p, '地上放不下了');
      if (p.using && p.using.uid === it.uid) cancelUse(p);
      list.splice(invIndex, 1);
      world.events.push({ type: 'moved', id: p.id });
      return;
    }
    default:
  }
}

// 退彈：彈匣裡的子彈退到背包（安全屋：背包放不下的放倉庫）。放不下的留在槍裡，不會掉在地上
function unloadWeapon(world, p, a, looting) {
  if (!Number.isInteger(a.uid)) return;
  let gun = [p.weapons[0], p.weapons[1], ...p.inv].find((s) => s && s.uid === a.uid) ?? null;
  if (!gun && looting && a.c === looting.id) {
    const i = looting.items.findIndex((s) => s && s.uid === a.uid);
    if (i >= 0 && i < looting.revealed) gun = looting.items[i]; // 還沒搜到的碰不到
  }
  if (!gun || ITEMS[gun.id]?.cat !== 'weapon') return;
  if (!(gun.mag > 0) || !gun.ammoId || ITEMS[gun.ammoId]?.cat !== 'ammo') return fail(world, p, '槍裡沒有子彈');
  const { moved, toStash } = giveAmmo(world, p, gun.ammoId, gun.mag);
  if (!moved) return fail(world, p, world.safehouse ? '背包和倉庫都滿了，退不出子彈' : '背包滿了，退不出子彈');
  // 正在幫這把槍換彈：中斷（不然換好之後子彈又裝回去）
  if (p.reloadT > 0 && p.weapons[p.reloadSlot] === gun) p.reloadT = 0;
  gun.mag -= moved;
  if (!world.safehouse) emitNoise(world, p.x, p.y, NOISE.reload, 'reload', p.id); // 退彈和換彈一樣有聲音
  world.events.push({ type: 'moved', id: p.id });
  if (gun.mag > 0) fail(world, p, `背包放不下，還有 ${gun.mag} 發留在槍裡`);
  else if (toStash) fail(world, p, '背包放不下的子彈放進倉庫了');
}

// 把 n 發子彈放進背包（一次一疊）；安全屋裡背包放不下的放倉庫。回傳 { moved 放進去幾發, toStash 有沒有放進倉庫 }
function giveAmmo(world, p, id, n) {
  const max = ITEMS[id].stack ?? 1;
  let moved = 0;
  let toStash = false;
  while (moved < n) {
    const k = Math.min(max, n - moved);
    const part = makeItem(world, id, k);
    part.n = k;
    const left = addItem(world, p, part); // 放不下的部分留在 part.n
    let placed = k - left;
    if (left > 0 && world.safehouse && world.stash && putInStash(world.stash, part)) {
      placed = k;
      toStash = true;
    }
    moved += placed;
    if (placed < k) break;
  }
  return { moved, toStash };
}

// 回傳 true：拿到了（或這一格本來就拿不了，不用停）；false：背包滿了
// bagOnly：只放進背包，不自動裝上武器欄
// quiet：放不下的時候不跳提示（1.16.1 搬運工的全部拿：最後才說一次）
function takeFrom(world, p, c, i, bagOnly = false, quiet = false) {
  if (!Number.isInteger(i) || i < 0 || i >= c.revealed || i >= c.items.length) return true; // 還沒搜到的拿不到
  const it = c.items[i];
  const d = ITEMS[it.id];
  // 撿到武器時，武器欄有空位就直接裝上
  if (d.cat === 'melee' && !p.melee && !bagOnly) {
    p.melee = it;
    removeFromContainer(world, c, i);
    world.events.push({ type: 'pickup', id: p.id, item: it.id });
    return true;
  }
  if (d.cat === 'weapon' && !bagOnly) {
    const slot = p.weapons[0] ? (p.weapons[1] ? -1 : 1) : 0;
    if (slot >= 0) {
      p.weapons[slot] = it;
      removeFromContainer(world, c, i);
      world.events.push({ type: 'pickup', id: p.id, item: it.id });
      return true;
    }
  }
  const before = it.n;
  const left = addItem(world, p, it);
  if (left === 0) removeFromContainer(world, c, i);
  if (left < before) {
    world.events.push({ type: 'pickup', id: p.id, item: it.id });
    return true;
  }
  if (!quiet) fail(world, p, '背包滿了');
  return false;
}

// 從容器拿一部分（n 件）：剩下的留在原地
function takePart(world, p, c, i, n) {
  if (!Number.isInteger(i) || i < 0 || i >= c.revealed || i >= c.items.length) return;
  const it = c.items[i];
  if (n >= it.n) {
    takeFrom(world, p, c, i);
    return;
  }
  const part = { ...it, uid: world.nextUid++, n };
  const left = addItem(world, p, part);
  if (left === n) return fail(world, p, '背包滿了');
  it.n -= n - left;
  world.events.push({ type: 'pickup', id: p.id, item: it.id });
}

// 從容器直接放進安全包（n：只拿這麼多）
function takeToSecure(world, p, c, i, n) {
  if (!Number.isInteger(i) || i < 0 || i >= c.revealed || i >= c.items.length) return;
  const it = c.items[i];
  if (!canSecure(it.id)) return fail(world, p, '安全包只放得下小東西（貴重品、素材、鑰匙、醫療、彈藥、投擲物、修理工具）');
  const want = n && n < it.n ? n : it.n;
  const part = want === it.n ? it : { ...it, uid: world.nextUid++, n: want };
  const left = addToList(world, p.secure ??= [], secureSlots(p), part);
  if (left === want) return fail(world, p, '安全包滿了');
  if (part === it) {
    if (left === 0) removeFromContainer(world, c, i);
  } else it.n -= want - left;
  world.events.push({ type: 'pickup', id: p.id, item: it.id });
}

function removeFromContainer(world, c, i) {
  c.items.splice(i, 1);
  if (i < c.revealed) c.revealed--;
  // 地上的東西拿光了就消失
  if (c.kind === 'pile' && !c.items.length) {
    world.containers.splice(world.containers.indexOf(c), 1);
    world.containerById.delete(c.id);
  }
}

// want：指定的槍位（'w0' / 'w1'），沒給就自動選
function equipFromInventory(world, p, i, want) {
  const it = Number.isInteger(i) && i >= 0 && i < p.inv.length ? p.inv[i] : null;
  if (!it) return;
  const d = ITEMS[it.id];
  if (d.cat === 'weapon') {
    // 兩個槍位都滿：換掉手上那把；手上拿的是近戰武器就換掉主武器
    const slot = want === 'w0' ? 0 : want === 'w1' ? 1 : !p.weapons[0] ? 0 : !p.weapons[1] ? 1 : p.slot === 2 ? 0 : p.slot;
    const old = p.weapons[slot];
    p.weapons[slot] = it;
    if (old) p.inv[i] = old;
    else p.inv.splice(i, 1);
    if (slot === p.slot) {
      p.reloadT = 0;
      p.fireCd = Math.max(p.fireCd, 0.35);
    }
  } else if (d.cat === 'melee') {
    const old = p.melee;
    p.melee = it;
    if (old) p.inv[i] = old;
    else p.inv.splice(i, 1);
    if (p.slot === 2) {
      p.swing = null;
      tmCancel(p);
      p.fireCd = Math.max(p.fireCd, 0.2);
    }
  } else if (d.cat === 'armor' || d.cat === 'helmet' || d.cat === 'backpack') {
    const old = p[d.cat];
    // 換成格子比較少的背包、插袋比較少的防彈衣時，東西要放得下
    const cap = capacity(p) - extraSlots(old) + extraSlots(it);
    if (bagUsed(p) - bagCost(p, it) + bagCost(p, old) > cap) return fail(world, p, d.cat === 'armor' ? '換了之後插袋放不下這麼多東西' : '新背包放不下這麼多東西');
    p[d.cat] = it;
    if (old) p.inv[i] = old;
    else p.inv.splice(i, 1);
  } else if (d.cat === 'med' || d.cat === 'repair') {
    startUse(world, p, it.uid);
    return;
  } else {
    return;
  }
  world.events.push({ type: 'equip', id: p.id, item: it.id });
}

// 每一格裝備欄放得下的類別
const SLOT_CAT = { w0: 'weapon', w1: 'weapon', melee: 'melee', armor: 'armor', helmet: 'helmet', backpack: 'backpack' };

// 箱子裡的東西直接裝上（不經過背包）；原本裝著的放回箱子同一格
function equipFromLoot(world, p, c, uid, slot) {
  if (typeof slot !== 'string' || !Object.hasOwn(SLOT_CAT, slot) || !Number.isInteger(uid)) return;
  const i = c.items.findIndex((s) => s && s.uid === uid);
  if (i < 0 || i >= c.revealed) return; // 還沒搜到的拿不到
  const it = c.items[i];
  const cat = ITEMS[it.id].cat;
  if (cat !== SLOT_CAT[slot]) return;
  const old = slotGet(p, slot);
  // 換成格子比較少的背包、插袋比較少的防彈衣：背包裡的東西要放得下
  if (bagUsed(p) > capacity(p) - extraSlots(old) + extraSlots(it)) return fail(world, p, cat === 'armor' ? '換了之後插袋放不下這麼多東西' : '新背包放不下這麼多東西');
  if (old) {
    detachSlot(p, slot);
    c.items[i] = old;
  } else {
    removeFromContainer(world, c, i);
  }
  attachSlot(p, slot, it);
  world.events.push({ type: 'pickup', id: p.id, item: it.id });
}

// 裝上某一格（呼叫的人要先確定那一格是空的、類別對）；換的是手上拿的武器就中斷換彈、揮砍
function attachSlot(p, slot, it) {
  if (slot === 'w0' || slot === 'w1') {
    const idx = slot === 'w0' ? 0 : 1;
    p.weapons[idx] = it;
    if (p.slot === idx) {
      p.reloadT = 0;
      p.fireCd = Math.max(p.fireCd, 0.35);
    }
  } else if (slot === 'melee') {
    p.melee = it;
    if (p.slot === 2) {
      p.swing = null;
      tmCancel(p);
      p.fireCd = Math.max(p.fireCd, 0.2);
    }
  } else {
    p[slot] = it;
  }
}

// 兩個地方的東西互換：from、to 是 'inv' 背包、'secure' 安全包、'loot' 正在搜的箱子；uid 拖的那件、with 被拖到上面的那件
// 每邊的數量不變，所以不用檢查格數；放進安全包的要是安全包放得下的類別
function swapItems(world, p, a, looting) {
  const listOf = (w) => (w === 'inv' ? p.inv : w === 'secure' ? (p.secure ??= []) : w === 'loot' && looting && a.c === looting.id ? looting.items : null);
  const la = listOf(a.from);
  const lb = listOf(a.to);
  if (!la || !lb || la === lb || !Number.isInteger(a.uid) || !Number.isInteger(a.with)) return;
  const i = la.findIndex((s) => s && s.uid === a.uid);
  const j = lb.findIndex((s) => s && s.uid === a.with);
  if (i < 0 || j < 0) return;
  const box = looting ? looting.items : null;
  if ((la === box && i >= looting.revealed) || (lb === box && j >= looting.revealed)) return; // 還沒搜到的不能動
  const x = la[i];
  const y = lb[j];
  const max = ITEMS[x.id].stack ?? 1;
  if (max > 1 && sameStack(x, y)) {
    // 同一種：疊上去（疊滿了就不動）
    if (y.n >= max) return;
    const k = Math.min(max - y.n, x.n);
    y.n += k;
    x.n -= k;
    if (x.n <= 0) {
      if (p.using && p.using.uid === x.uid) cancelUse(p);
      if (la === box) removeFromContainer(world, looting, i);
      else la.splice(i, 1);
    }
  } else {
    const secure = p.secure;
    if ((lb === secure && !canSecure(x.id)) || (la === secure && !canSecure(y.id))) return fail(world, p, '安全包只放得下小東西（貴重品、素材、鑰匙、醫療、彈藥、投擲物、修理工具）');
    // 倉庫：子彈、貴重品不佔格。換進去的和換出來的一種佔格、一種不佔格時，換進去的那種要還有空位
    if (box && looting.kind === 'stashbox' && (la === box || lb === box)) {
      const into = la === box ? y : x;
      const out = la === box ? x : y;
      if (isFree(into.id) !== isFree(out.id) && slotsLeft(looting, into.id) <= 0) return fail(world, p, '倉庫滿了');
    }
    // 1.16.1 審查：搬運工（只有材料佔背包的格子）：背包和箱子互換，一種佔格、一種不佔格時，換進背包的那種要還有空位
    if ((la === p.inv) !== (lb === p.inv)) {
      const into = lb === p.inv ? x : y;
      const out = lb === p.inv ? y : x;
      if (bagFree(p, into.id) !== bagFree(p, out.id) && bagSlotsLeft(p, into.id) <= 0) return fail(world, p, '背包滿了');
    }
    if (p.using && (p.using.uid === x.uid || p.using.uid === y.uid)) cancelUse(p);
    la[i] = y;
    lb[j] = x;
  }
  world.events.push({ type: 'moved', id: p.id });
}

// 裝備欄某一格的東西（'w0' 主武器、'w1' 副武器、'melee'、'armor'、'helmet'、'backpack'）
function slotGet(p, slot) {
  if (slot === 'w0' || slot === 'w1') return p.weapons[slot === 'w0' ? 0 : 1];
  if (slot === 'melee' || slot === 'armor' || slot === 'helmet' || slot === 'backpack') return p[slot];
  return null;
}

function unequip(world, p, slot) {
  if (typeof slot !== 'string') return;
  const it = slotGet(p, slot);
  if (!it) return;
  // 卸下背包、防彈衣後，剩下的格子要放得下原本的東西加上卸下來的那件
  const cap = capacity(p) - extraSlots(it);
  if (bagUsed(p) + bagCost(p, it) > cap || (bagFree(p, it.id) && bagSlotsLeft(p, it.id) <= 0)) return fail(world, p, '背包滿了'); // 1.16.0 搬運工
  detachSlot(p, slot);
  p.inv.push(it);
  world.events.push({ type: 'equip', id: p.id, item: it.id });
}

// 拖曳：裝備欄的東西直接放進箱子（to: 'store'）或丟掉（to: 'drop'），不用先卸進背包（背包滿了也可以）
function slotTo(world, p, a, looting) {
  const it = typeof a.slot === 'string' ? slotGet(p, a.slot) : null;
  if (!it) return;
  if (bagUsed(p) > capacity(p) - extraSlots(it)) return fail(world, p, '拿掉之後背包放不下這麼多東西');
  if (a.to === 'store') {
    if (!looting || a.c !== looting.id) return;
    if (!hasRoomFor(looting, it.id, looting.capacity ?? MAX_CONTAINER_ITEMS)) return fail(world, p, looting.kind === 'stashbox' ? '倉庫滿了' : looting.kind === 'tlocker' ? '置物櫃滿了' : looting.kind === 'tbox' ? '雜物箱滿了' : '放不下了');
    detachSlot(p, a.slot);
    looting.items.splice(looting.revealed, 0, it);
    looting.revealed++;
  } else if (a.to === 'drop') {
    // 安全屋：地上的東西不會存檔，改成放進倉庫
    if (world.safehouse) {
      if (!world.stash || !putInStash(world.stash, it)) return fail(world, p, '倉庫滿了');
    } else if (!dropToGround(world, p.x, p.y, it)) return fail(world, p, '地上放不下了');
    detachSlot(p, a.slot);
  } else return;
  world.events.push({ type: 'equip', id: p.id, item: it.id });
}

// 從裝備欄拿下來（放去哪裡由呼叫的人決定）；手上拿的那把沒了就換一把
function detachSlot(p, slot) {
  if (slot === 'w0' || slot === 'w1') {
    const idx = slot === 'w0' ? 0 : 1;
    p.weapons[idx] = null;
    if (p.slot === idx) {
      p.reloadT = 0;
      if (p.weapons[1 - idx]) p.slot = 1 - idx;
      else if (p.melee) p.slot = 2;
    }
  } else if (slot === 'melee') {
    p.melee = null;
    if (p.slot === 2) {
      p.swing = null;
      tmCancel(p);
      p.slot = p.weapons[0] ? 0 : p.weapons[1] ? 1 : 0;
    }
  } else {
    p[slot] = null;
  }
}

