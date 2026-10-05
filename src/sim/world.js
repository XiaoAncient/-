import { PLAYER, NPC, SIM_DT } from '../config.js';
import { WEAPONS, defaultAmmo } from '../data/items.js';
import { generateFor } from './mapgen.js';
import { Rng } from './rng.js';
import { updateBullets } from './combat.js';
import { makeItem } from './inventory.js';
import { setupContainers, rollNpcCarry, pickWeighted, rollCraftLoot } from './containers.js';
import { pruneNoises } from './noise.js';
import { updatePlayer } from './player.js';
import { updateNpc } from './ai.js';
import { makeBeast, updateBeast } from './beasts.js';
import { ENEMIES } from '../data/enemies.js';
import { CARRY } from '../data/loot.js';
import { setupRaid, updateRaid } from './raid.js';
import { updateThrowables } from './throwables.js';
import { STARTER_LOADOUT, sanitizeLoadout, buildLoadout } from './loadout.js';
import { mapDef, cleanMapId } from '../data/maps.js';
import { perksOf, cleanUpgrades } from '../data/upgrades.js';

// 遊戲世界（純邏輯）：只吃「輸入指令」，不碰畫面和鍵盤。
// 之後做區網連線時，這一層可以原封不動搬到開房的那台電腦上跑。
// 所有隨機都用 world.rng（固定種子），同樣的輸入一定得到同樣的結果。

export function emptyInput() {
  return {
    moveX: 0,
    moveY: 0,
    aimX: NaN,
    aimY: NaN,
    sprint: false,
    aiming: false,
    crouchPressed: false,
    interactPressed: false,
    fireHeld: false,
    firePressed: false,
    reloadPressed: false,
    ammoPressed: false, // 切換子彈種類
    healPressed: false, // 快速治療
    throw: null, // 丟投擲物：'frag' 手榴彈、'smoke' 煙霧彈
    slot: -1, // 切換武器（0 = 主武器，1 = 副武器，2 = 近戰武器）
    actions: [], // 背包、搜刮的操作：{ op: 'take' | 'takeAll' | 'store' | 'equip' | 'unequip' | 'use' | 'drop', ... }
  };
}

function combatant(fields) {
  return {
    vx: 0,
    vy: 0,
    dead: false,
    slot: 0,
    fireCd: 0,
    reloadT: 0,
    bloom: 0,
    aimError: 0,
    armor: null,
    helmet: null,
    melee: null, // 近戰武器（slot 2）
    swing: null, // 揮砍中：{ weapon, t, struck }
    lastHitBy: -1,
    lastHitTime: -1,
    lastHitFrom: null,
    recentDmg: 0,
    recentT: -1,
    deathAngle: 0,
    gibbed: false,
    stepAcc: 0,
    ...fields,
  };
}

// custom：測試用，直接給 { map, spawn, npcSpawns }，不跑地圖生成
// opts.players：開局時放幾個玩家（單人遊戲 1 個；區網開房是 0 個，有人加入時再用 addPlayer 加）
// opts.map：哪一張地圖（data/maps.js 的 id，沒給就是霧嵐林場）
export function createWorld(seed, custom, opts = {}) {
  const mapId = cleanMapId(opts.map);
  const gen = custom ?? generateFor(mapId, seed);
  gen.map.trackChanges = true;
  const world = {
    seed,
    mapId,
    mapDef: mapDef(mapId), // 名字、出生點、撤離點、一局多久
    tick: 0,
    time: 0,
    map: gen.map,
    spawn: gen.spawn,
    buildings: gen.buildings ?? [],
    landmarks: gen.landmarks ?? [],
    entities: [],
    byId: new Map(),
    nextId: 1,
    player: null, // 這台電腦的玩家（單人遊戲用；畫面、介面都跟著他）
    players: [], // 這一局所有的玩家
    rng: new Rng((seed ^ 0x5bd1e995) >>> 0),
    noises: [],
    noiseSeq: 0,
    bullets: [],
    events: [], // 給畫面、音效、介面用的事件（槍口火光、命中…），由它們取走
    // 這台電腦的玩家的結局（死亡、失蹤、撤離）
    get over() {
      return this.player ? this.player.result : null;
    },
    nextUid: 1, // 物品編號
    containers: [],
    containerById: new Map(),
    containerAt: new Map(), // 地圖格子 → 容器
    nextContainerId: 1,
    throwables: [], // 飛行中、地上還沒爆的投擲物
    smokes: [], // 煙霧
    nextThrowId: 1,
    locks: new Map((gen.locks ?? []).map((l) => [l.y * gen.map.w + l.x, l.lock])), // 上鎖的門：地圖格子 → 哪一把鑰匙開的
  };

  const count = opts.players ?? 1;
  for (let i = 0; i < count; i++) {
    const p = addPlayer(world, { spawn: i === 0 ? gen.spawn : undefined, name: '你', loadout: i === 0 ? opts.loadout : undefined, upgrades: i === 0 ? opts.upgrades : undefined });
    if (i === 0) world.player = p;
  }

  const loot = new Rng((seed + 77) >>> 0);
  for (const sp of gen.npcSpawns) {
    const type = sp.type ?? 'scav';
    const def = ENEMIES[type];
    if (def.beast) {
      const e = addEntity(world, combatant(makeBeast(type, sp, loot)));
      e.carry = rollDrops(world, loot, def, null, sp);
    } else {
      addEntity(world, combatant(makeHuman(world, loot, sp, type)));
    }
  }
  setupContainers(world, new Rng((seed + 4242) >>> 0));
  rollCraftLoot(world, new Rng((seed + 5151) >>> 0)); // 做子彈的素材（獨立的亂數）
  setupRaid(world);
  return world;
}

// 用槍的敵人：拾荒者、傭兵、Boss（種類在 data/enemies.js）
function makeHuman(world, loot, s, type) {
  const def = ENEMIES[type];
  const item = (id, n) => makeItem(world, id, n);
  let weapon;
  let armor;
  let helmet;
  let ammoId;
  let skill;
  if (type === 'scav') {
    const r = loot.float();
    weapon = s.weapon ?? (r < 0.4 ? 'pistol_old' : r < 0.62 ? 'smg_worn' : r < 0.82 ? 'shotgun_pump' : 'shotgun_double');
    // 基礎小怪：護甲最多 2 級；兩成機率帶穿甲彈
    const armorRoll = s.noArmor ? 1 : loot.float();
    armor = armorRoll < 0.35 ? 'armor_cloth' : armorRoll < 0.5 ? 'armor_police' : null;
    helmet = !s.noArmor && loot.chance(0.25) ? 'helmet_hard' : null;
    const ap = loot.chance(0.2);
    ammoId = defaultAmmo(WEAPONS[weapon].caliber, ap ? 2 : 1);
    // 強弱看裝備：沒護甲、拿老舊手槍的最弱（最不準），穿防彈衣、帶穿甲彈的比較強
    const power = (armor === 'armor_police' ? 2 : armor ? 1 : 0) + (helmet ? 0.5 : 0) + (weapon === 'pistol_old' ? 0 : 1) + (ap ? 1 : 0);
    skill = s.skill ?? (power <= 1 ? 'weak' : power <= 2.5 ? 'normal' : 'strong');
  } else {
    weapon = s.weapon ?? pickWeighted(loot, def.weapons);
    armor = pickWeighted(loot, def.armor);
    helmet = pickWeighted(loot, def.helmet);
    if (armor === 'none') armor = null;
    if (helmet === 'none') helmet = null;
    const tier = Number(pickWeighted(loot, def.ammoTier));
    ammoId = defaultAmmo(WEAPONS[weapon].caliber, tier) ?? defaultAmmo(WEAPONS[weapon].caliber, 1);
    skill = s.skill ?? def.skill;
  }
  const gun = item(weapon);
  gun.ammoId = ammoId;
  return {
    kind: 'npc',
    type,
    name: def.name,
    boss: Boolean(def.boss),
    skill, // 準度分級（config.js 的 NPC_SKILL）
    guard: Boolean(s.guard), // 哨兵：固守崗位，不巡邏、不離開去查看聲音
    post: s.angle, // 哨兵盯著的方向
    aimAt: null, // 瞄準點：慢慢追上目標的位置
    targetId: null, // 正在對付的玩家
    x: s.x,
    y: s.y,
    angle: s.angle,
    radius: NPC.radius,
    hp: def.hp,
    maxHp: def.hp,
    weapons: [gun],
    infiniteAmmo: true,
    carry: rollDrops(world, loot, def, ammoId, s), // 死後可以從屍體搜到的東西
    armor: armor ? item(armor) : null,
    helmet: helmet ? item(helmet) : null,
    home: { x: s.x, y: s.y },
    state: 'idle',
    stateT: loot.range(1, 6),
    goal: null,
    path: null,
    repathT: 0,
    stuckT: 0,
    stuckCount: 0,
    pathFailT: 0,
    awareness: 0,
    look: s.angle,
    lookT: 0,
    lastNoise: 0,
    handledHit: -1,
    lastSeen: null,
    lastVel: null,
    lostT: 0,
    reactT: 0,
    combatStart: 0,
    burstLeft: 0,
    burstCd: 0,
    strafeDir: 1,
    strafeT: 0,
    strafeHold: false,
    shouted: false,
    jogging: false,
    moveSpeed: 0,
  };
}

// 身上的東西：子彈、雜物（掉落表），再加上這種敵人一定（或有機率）會有的東西，和這個位置的敵人才有的東西（例如鑰匙）
function rollDrops(world, loot, def, ammoId, spawn) {
  const items = def.carry ? rollNpcCarry(world, loot, ammoId, CARRY[def.carry]) : [];
  for (const d of [...(def.drops ?? []), ...(spawn.drops ?? [])]) if (loot.float() < d.chance) items.push(makeItem(world, d.id, 1));
  // 拾荒者：很少數身上有某個上鎖房間的鑰匙（不知道從哪撿來的）
  const keys = world.mapDef?.scavKeys ?? SCAV_KEYS;
  if (def === ENEMIES.scav && loot.chance(SCAV_KEY_CHANCE)) items.push(makeItem(world, keys[loot.int(0, keys.length - 1)], 1));
  return items;
}
const SCAV_KEY_CHANCE = 0.03;
export const SCAV_KEYS = ['key_radar', 'key_bunker', 'key_sanatorium', 'key_magazine', 'key_tunnel'];

// 加入一個玩家（開局時，或區網連線中途加入）。loadout：帶進來的裝備（會先檢查過）
// upgrades：安全屋升級的等級（口袋、體力、生命；也會先檢查過，超過最高級就當最高級）
// spawn 沒給就挑一個離其他玩家最遠的出生點
export function addPlayer(world, opts = {}) {
  const perks = perksOf(cleanUpgrades(opts.upgrades));
  const kit = buildLoadout(world, sanitizeLoadout(opts.loadout ?? STARTER_LOADOUT, perks.pockets, perks.secure));
  const spawn = opts.spawn ?? pickSpawn(world);
  const p = addEntity(world, combatant({
    kind: 'player',
    name: typeof opts.name === 'string' && opts.name ? opts.name.slice(0, 12) : '玩家',
    x: spawn.x,
    y: spawn.y,
    angle: -Math.PI / 2,
    radius: PLAYER.radius,
    hp: PLAYER.hp + perks.health,
    maxHp: PLAYER.hp + perks.health,
    pocketBonus: perks.pockets,
    secureBonus: perks.secure, // 安全包多幾格
    staminaMax: PLAYER.staminaMax + perks.stamina,
    ...kit,
    canBleed: true,
    bleeding: false,
    using: null, // 正在使用的醫療品
    regen: null, // 慢慢回血（止痛藥）
    looting: null, // 正在搜的容器 id
    extractT: 0, // 在撤離點裡站了幾秒
    extractId: null,
    result: null, // 這一局的結局：{ extracted, ... } 或死亡資訊
    stamina: PLAYER.staminaMax + perks.stamina,
    staminaDelay: 0,
    exhausted: false,
    crouching: false,
    sprinting: false,
    aiming: false,
    noise: 0,
    fireBuffer: 0,
    throwCd: 0,
    boost: null, // 提神中：{ t, free, regen }（腎上腺素、能量飲料）
  }));
  if (!p.weapons[0]) p.slot = p.weapons[1] ? 1 : p.melee ? 2 : 0;
  world.players.push(p);
  world.events.push({ type: 'join', id: p.id, name: p.name });
  return p;
}

// 安全屋的商人：站著不動、不會被打死（沒有生命值，子彈直接穿過）
export function addMerchant(world, x, y, angle = Math.PI / 2) {
  return addEntity(world, {
    kind: 'merchant', name: '商人', x, y, angle, radius: PLAYER.radius, slot: 0, weapons: [null, null], melee: null,
    dead: false, swing: null,
  });
}

// 安全屋靶場的靶：打不死（每一發之後血量、護甲耐久都回滿），只用來看傷害
export function addTarget(world, x, y, armorId) {
  const armor = armorId ? makeItem(world, armorId) : null;
  return addEntity(world, {
    kind: 'target', name: armor ? `靶（${armor.cls} 級防彈衣）` : '靶（沒有護甲）', x, y, angle: Math.PI, radius: PLAYER.radius,
    hp: 100, maxHp: 100, armor, helmet: null, slot: 0, weapons: [null, null], melee: null, dead: false, swing: null,
    recentT: -1, recentDmg: 0, lastHitTime: -99, noHead: true, // 只算打在身上（看護甲擋多少）
  });
}

// 玩家離開這一局（撤離成功、斷線）。屍體不會因為這樣消失：死掉的人留在原地給人搜
export function removePlayer(world, id) {
  const p = world.byId.get(id);
  if (!p || p.kind !== 'player') return;
  const i = world.players.indexOf(p);
  if (i < 0) return;
  world.players.splice(i, 1);
  if (p.dead) return;
  world.entities.splice(world.entities.indexOf(p), 1);
  world.byId.delete(id);
  world.events.push({ type: 'leave', id, x: p.x, y: p.y });
}

// 中途加入：挑離其他活著的玩家最遠的出生點（開局時彼此看不到）
// 出生點：每個出生點機率一樣。已經有人在這一局時，只從「離所有活著的人夠遠」的出生點裡隨機挑
//（最遠的那幾個：至少是最遠距離的 70%），不會一出生就貼著別人，也不會每次都是同一個
// 合作模式：這一局的第一個人隨機抽一個「隊伍出生點」，之後的人（中途加入也是）都在那裡出生，彼此錯開一點
function pickSpawn(world) {
  if (world.coop) return teamSpawn(world);
  const map = world.map;
  const others = world.players.filter((q) => !q.dead);
  const list = [];
  for (const s of world.mapDef.spawns) {
    if (!map.inBounds(s.x, s.y) || map.isSolid(Math.floor(s.x), Math.floor(s.y))) continue;
    const d = others.length ? Math.min(...others.map((q) => Math.hypot(q.x - s.x, q.y - s.y))) : Infinity;
    list.push({ s, d });
  }
  if (!list.length) return { x: world.spawn.x, y: world.spawn.y };
  const far = Math.max(...list.map((c) => c.d));
  const pool = others.length ? list.filter((c) => c.d >= far * 0.7) : list;
  const pick = pool[world.rng.int(0, pool.length - 1)].s;
  return { x: pick.x + 0.5, y: pick.y + 0.5 };
}

function teamSpawn(world) {
  const map = world.map;
  if (!world.teamSpawn) {
    const ok = world.mapDef.spawns.filter((sp) => map.inBounds(sp.x, sp.y) && !map.isSolid(Math.floor(sp.x), Math.floor(sp.y)));
    const sp = ok.length ? ok[world.rng.int(0, ok.length - 1)] : { x: Math.floor(world.spawn.x), y: Math.floor(world.spawn.y) };
    world.teamSpawn = { x: sp.x + 0.5, y: sp.y + 0.5 };
  }
  const base = world.teamSpawn;
  // 從出生點往外一圈一圈找：走得過去、沒有別的玩家站著的位置
  for (let r = 0; r <= 3; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const x = base.x + dx;
        const y = base.y + dy;
        if (!map.inBounds(x, y) || map.isSolid(Math.floor(x), Math.floor(y))) continue;
        if (world.players.some((q) => !q.dead && Math.hypot(q.x - x, q.y - y) < 0.9)) continue;
        return { x, y };
      }
    }
  }
  return { x: base.x, y: base.y };
}

function addEntity(world, e) {
  e.id = world.nextId++;
  e.px = e.x;
  e.py = e.y;
  e.pangle = e.angle;
  world.entities.push(e);
  world.byId.set(e.id, e);
  return e;
}

// 單人遊戲：只有這台電腦的玩家的輸入
export function stepWorld(world, input) {
  const inputs = new Map();
  if (world.player) inputs.set(world.player.id, input);
  stepWorldMulti(world, inputs);
}

// inputs：玩家 id → 這一步的輸入（沒有輸入的玩家就站著不動）
export function stepWorldMulti(world, inputs) {
  if (world.player && world.player.result && world.player.result.extracted && !world.players.length) return; // 單人撤離成功：這一局結束
  world.tick++;
  world.time += SIM_DT;
  for (const e of world.entities) {
    e.px = e.x;
    e.py = e.y;
    e.pangle = e.angle;
  }
  pruneNoises(world);
  updateBullets(world, SIM_DT);
  updateThrowables(world, SIM_DT);
  for (const p of world.players) updatePlayer(world, p, inputs.get(p.id), SIM_DT);
  updateRaid(world, SIM_DT);
  for (const e of world.entities) {
    if (e.kind === 'npc') {
      if (e.beast) updateBeast(world, e, SIM_DT);
      else updateNpc(world, e, SIM_DT);
    }
  }
  // 撤離成功的玩家離開這一局
  for (const p of world.players.slice()) if (p.result && p.result.extracted) removePlayer(world, p.id);
  // 沒人取用時（例如自動測試）不讓事件無限累積
  if (world.events.length > 2000) world.events.splice(0, world.events.length - 2000);
}
