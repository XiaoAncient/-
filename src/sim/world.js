import { PLAYER, NPC, SIM_DT } from '../config.js';
import { tickMarks } from './ping.js';
import { WEAPONS, defaultAmmo, GEAR } from '../data/items.js';
import { generateFor } from './mapgen.js';
import { Rng } from './rng.js';
import { updateBullets } from './combat.js';
import { makeItem } from './inventory.js';
import { setupContainers, setupSewerContainers, rollMapFinds, rollGoldFinds, rollNpcCarry, pickWeighted, rollCraftLoot, rollAttachments, rollExtraGear, rollNewFinds, rollMedMats, rollNeedles, rollExtras } from './containers.js';
import { NPC_THROW_MIX } from '../data/loot.js';
import { pruneNoises } from './noise.js';
import { updatePlayer } from './player.js';
import { updateNpc } from './ai.js';
import { setupSniper, sniperLasers } from './sniper.js';
import { makeBeast, updateBeast } from './beasts.js';
import { ENEMIES } from '../data/enemies.js';
import { CARRY } from '../data/loot.js';
import { setupRaid, updateRaid } from './raid.js';
import { updateThrowables } from './throwables.js';
import { STARTER_LOADOUT, sanitizeLoadout, buildLoadout } from './loadout.js';
import { mapDef, cleanMapId } from '../data/maps.js';
import { perksOf, cleanUpgrades } from '../data/upgrades.js';
import { buildZoneGrid, zoneOf } from './zones.js';
import { lineClear } from './visibility.js';
import { SOLID } from './tiles.js';
import { combatant, addEntity, sameTeam } from './entity.js';
import { setupZombies, updateZombieMode, updateZombie, zombieKit, zombieSpawn, ZM, trainLeave, trainRejoin } from './zombies.js';
import { setupTrainLoot } from './trainloot.js';
import { setupCars } from './traincars.js';
import { setupPassengers, updatePassenger } from './trainpass.js';
import { allyTick } from './trainfaction.js';
import { setupMapFx } from './trainmapfx.js';
import { tmWorld } from './trainmelee.js';
import { applyTalents } from './traintalent.js';
import { cleanUps } from '../data/trainmeta.js';
import { setupHeist, updateHeistMode, heistKit, heistSpawn, heistPlayer, heistRejoin, heistLeave, heistNpcs } from './heist.js';
import { updateCivilian } from './stealth.js';
import { freeColor } from '../data/players.js';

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
    interactHeld: false, // 按住 E（扶倒地的隊友）
    fireHeld: false,
    firePressed: false,
    reloadPressed: false,
    ammoPressed: false, // 切換子彈種類
    healPressed: false, // 快速治療
    placePressed: false, // 殭屍模式：按 B 放機槍塔
    maskPressed: false, // 搶劫模式（0.66）：按 M 戴面具
    ping: null, // 標記（滑鼠中鍵）：{ k 哪一種, x, y }
    throw: null, // 丟投擲物：'frag' 手榴彈、'smoke' 煙霧彈
    slot: -1, // 切換武器（0 = 主武器，1 = 副武器，2 = 近戰武器）
    actions: [], // 背包、搜刮的操作：{ op: 'take' | 'takeAll' | 'store' | 'equip' | 'unequip' | 'use' | 'drop' | 'unload', ... }
  };
}

// custom：測試用，直接給 { map, spawn, npcSpawns }，不跑地圖生成
// opts.players：開局時放幾個玩家（單人遊戲 1 個；區網開房是 0 個，有人加入時再用 addPlayer 加）
// opts.map：哪一張地圖（data/maps.js 的 id，沒給就是霧嵐林場）
// opts.def：不在地圖清單裡的地圖（測試房間，src/sim/testroom.js；配 custom 用）。連線收到的 id 永遠變不成它
export function createWorld(seed, custom, opts = {}) {
  const mapId = opts.def ? opts.def.id : cleanMapId(opts.map);
  const gen = custom ?? generateFor(mapId, seed, { run: opts.run ?? null });
  gen.map.trackChanges = true;
  const world = {
    seed,
    mapId,
    mapDef: opts.def ?? mapDef(mapId), // 名字、出生點、撤離點、一局多久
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
    fires: [], // 汽油彈燒起來的火：{ x, y, t, dur, radius, tick, ... }
    lasers: [], // 狙擊手的紅外線（0.56，sniper.js 的 sniperLasers）：畫面、連線用
    nextThrowId: 1,
    locks: new Map((gen.locks ?? []).map((l) => [l.y * gen.map.w + l.x, l.lock])), // 上鎖的門：地圖格子 → 哪一把鑰匙開的
    // 大樓的室內（市區）：每一層是一個 zone，大門、樓梯是傳送點（zones.js、portals.js）
    regions: gen.regions ?? {}, // 特定的區域（例如林場的黑沼：霧中人的地盤）：區域名稱 → 每一格在不在裡面
    zones: gen.zones ?? [],
    portals: gen.portals ?? [],
    portalAt: new Map((gen.portals ?? []).map((p) => [p.y * gen.map.w + p.x, p])),
    zoneGrid: buildZoneGrid(gen.map, gen.zones),
    breaker: gen.breaker ?? null, // 城市下水道的電閘（0.60，power.js）
  };

  // 殭屍模式（和主遊戲完全分開）：回合、窗戶、分數（zombies.js）
  if (world.mapDef.zombies) setupZombies(world, gen, opts.run ?? null); // 0.76：火車模式的窗戶在 gen 裡；0.77：opts.run 一趟旅程的第幾站
  // 搶劫模式（0.64，和主遊戲完全分開）：警報、警察、鑽頭、贓款袋（heist.js）
  if (world.mapDef.heist) setupHeist(world, gen);
  const count = opts.players ?? 1;
  for (let i = 0; i < count; i++) {
    const p = addPlayer(world, { spawn: i === 0 ? gen.spawn : undefined, name: '你', loadout: i === 0 ? opts.loadout : undefined, upgrades: i === 0 ? opts.upgrades : undefined, heist: i === 0 ? opts.heist : undefined, tal: i === 0 ? opts.tal : undefined });
    if (i === 0) world.player = p;
  }
  // 殭屍模式：沒有一開始就在的敵人、沒有東西可以搜（0.79 火車模式的搜刮站有箱子）
  if (world.zm) {
    if (world.zm.train) {
      setupTrainLoot(world, gen);
      setupPassengers(world); // 0.94 車上的乘客、車站裡躲著的人
      setupMapFx(world, seed); // 1.42.0 地圖機制（汽車警報、吊車、漲潮）
      setupCars(world); // 0.98 加掛的車廂（倉庫車廂的置物櫃）
    }
    setupRaid(world);
    return world;
  }

  const loot = new Rng((seed + 77) >>> 0);
  const throwRng = new Rng((seed + 8181) >>> 0); // 敵人身上的投擲物是哪一種（獨立的亂數，原本的東西不會變）
  for (const sp of gen.npcSpawns) {
    const type = sp.type ?? 'scav';
    const def = ENEMIES[type];
    if (def.beast) {
      const e = addEntity(world, combatant(makeBeast(type, sp, loot)));
      e.carry = rollDrops(world, loot, def, null, sp);
    } else {
      const e = addEntity(world, combatant(makeHuman(world, loot, sp, type, throwRng)));
      if (def.sniper) setupSniper(world, e, sp); // 0.56：狙擊點（不用亂數）
      if (sp.extra) Object.assign(e, sp.extra); // 0.74 搶劫模式的保全：巡邏路線、看監視器的
    }
  }
  // 搶劫模式：只有保全，沒有東西可以搜
  if (world.hs) {
    heistNpcs(world); // 0.68：警察局值班的是警察
    setupRaid(world);
    return world;
  }
  setupContainers(world, new Rng((seed + 4242) >>> 0));
  rollAttachments(world, new Rng((seed + 6161) >>> 0)); // 武器配件（獨立的亂數）
  rollCraftLoot(world, new Rng((seed + 5151) >>> 0)); // 做子彈的素材（獨立的亂數）
  rollExtraGear(world, new Rng((seed + 7171) >>> 0)); // 夾板、閃光彈、汽油彈（獨立的亂數）
  rollNewFinds(world, new Rng((seed + 9191) >>> 0)); // 0.25 的新槍、榴彈發射器、40mm、新貴重品（獨立的亂數）
  rollMedMats(world, new Rng((seed + 3737) >>> 0)); // 0.39 做醫療品的素材（獨立的亂數）
  rollNeedles(world, new Rng((seed + 6363) >>> 0)); // 0.48 針劑（獨立的亂數）
  rollMapFinds(world, new Rng((seed + 2929) >>> 0)); // 0.57 只有這張地圖才有的（市區保險箱的下水道鑰匙；獨立的亂數）
  rollGoldFinds(world, new Rng((seed + 8383) >>> 0)); // 0.60 金色的子彈、金色背包、頭燈、夜視儀（獨立的亂數）
  setupSewerContainers(world, new Rng((seed + 4343) >>> 0), new Rng((seed + 9191) >>> 0)); // 0.57 城市下水道的箱子：最後才加（額外的掉落另外擲，原本的東西都不變）
  setupRaid(world);
  return world;
}

// 位置決定的 0～1 亂數（不用遊戲的亂數，原本的東西不會變）
function posRoll(x, y) {
  const v = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
  return v - Math.floor(v);
}

// 裝備的權重表只留 max 級以下的（0 = 不限）；全部都超過就用 fallback
function capGear(table, max, fallback) {
  if (!max) return table;
  const out = {};
  for (const [id, w] of Object.entries(table)) if (id === 'none' || (GEAR[id]?.cls ?? 0) <= max) out[id] = w;
  return Object.keys(out).some((k) => k !== 'none') ? out : { ...out, [fallback]: 1 };
}

// 用槍的敵人：拾荒者、傭兵、Boss（種類在 data/enemies.js）
function makeHuman(world, loot, s, type, throwRng) {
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
    // 有的地圖（霧嵐林場）Boss 以外的敵人護甲有上限
    const cap = def.boss ? 0 : world.mapDef?.gearMax ?? 0;
    const mg = type === 'merc' ? world.mapDef?.mercGear : null; // 市區的傭兵護甲比較好
    armor = pickWeighted(loot, capGear(mg?.armor ?? def.armor, cap, 'armor_police'));
    helmet = pickWeighted(loot, capGear(mg?.helmet ?? def.helmet, cap, 'helmet_police'));
    if (armor === 'none') armor = null;
    if (helmet === 'none') helmet = null;
    const tier = Number(pickWeighted(loot, def.ammoTier));
    ammoId = defaultAmmo(WEAPONS[weapon].caliber, tier) ?? defaultAmmo(WEAPONS[weapon].caliber, 1);
    skill = s.skill ?? def.skill;
  }
  const gun = item(weapon);
  gun.ammoId = ammoId;
  if (def.att) gun.att = { ...def.att }; // 槍上一定裝的配件（狙擊手的狙擊鏡）
  // 投擲物：放在身上（沒丟完死了會留在屍體上）。帶幾個照以前的手榴彈（拾荒者一成的人有 1 個），
  // 每一個是手榴彈、閃光彈還是汽油彈另外擲（獨立的亂數，不動到原本的亂數）
  const nades = def.grenades ?? (type === 'scav' && posRoll(s.x, s.y) < 0.1 ? 1 : 0);
  const inv = [];
  for (let i = 0; i < nades; i++) {
    let r = throwRng.float();
    const id = Object.keys(NPC_THROW_MIX).find((k) => (r -= NPC_THROW_MIX[k]) < 0) ?? 'throw_frag';
    const have = inv.find((g) => g.id === id);
    if (have) have.n++;
    else {
      const g = item(id, 1);
      g.n = 1;
      inv.push(g);
    }
  }
  // 一定帶的投擲物（0.56 狙擊手的煙霧彈、閃光彈；不用亂數）
  for (const [id, n] of Object.entries(def.kit ?? {})) {
    const g = item(id, n);
    g.n = n;
    inv.push(g);
  }
  return {
    kind: 'npc',
    inv,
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
  // ammoDrop：身上帶的子彈改成這一種（0.56 狙擊手的 .308 穿甲彈、高穿甲彈），不是用槍的子彈
  const items = def.carry ? rollNpcCarry(world, loot, def.ammoDrop ? null : ammoId, CARRY[def.carry]) : [];
  if (def.ammoDrop) items.unshift(makeItem(world, def.ammoDrop.id, loot.int(def.ammoDrop.n[0], def.ammoDrop.n[1])));
  for (const d of [...(def.drops ?? []), ...(spawn.drops ?? [])]) if (loot.float() < d.chance) items.push(makeItem(world, d.id, d.n ? loot.int(d.n[0], d.n[1]) : 1));
  for (const id of def.sure ?? []) items.push(makeItem(world, id, 1)); // 0.57 傭兵指揮官的下水道鑰匙
  // 拾荒者：很少數身上有某個上鎖房間的鑰匙（不知道從哪撿來的）
  const keys = world.mapDef?.scavKeys ?? SCAV_KEYS;
  if (def === ENEMIES.scav && loot.chance(SCAV_KEY_CHANCE) && keys.length) items.push(makeItem(world, keys[loot.int(0, keys.length - 1)], 1)); // 市區還沒有鑰匙
  return items;
}
const SCAV_KEY_CHANCE = 0.03;

// 測試房間、搶劫模式的警察（heist.js）：在 (x, y) 叫一個敵人出來（主遊戲的敵人；殭屍模式的殭屍用 zombies.js 的 testZombie）。
// 身上的東西照平常擲（開局時的額外掉落也是；用測試房間自己的亂數，不動到 world.rng）
export function spawnEnemy(world, type, x, y, angle = 0) {
  if (!Object.hasOwn(ENEMIES, type) || ENEMIES[type].horde || ENEMIES[type].civ) return null;
  const def = ENEMIES[type];
  world.testRng ??= new Rng((world.seed + 2468) >>> 0);
  const rng = world.testRng;
  const sp = { x, y, angle, type };
  let e;
  if (def.beast) {
    e = addEntity(world, combatant(makeBeast(type, sp, rng)));
    e.carry = rollDrops(world, rng, def, null, sp);
  } else {
    e = addEntity(world, combatant(makeHuman(world, rng, sp, type, rng)));
    if (def.sniper) setupSniper(world, e, sp);
    if (def.special) Object.assign(e, { hsSpec: def.special, moveMul: def.moveMul ?? 1, radius: def.radius ?? e.radius, quietMul: def.silent ? 0.35 : 1 }); // 0.67 特殊警察（copspecial.js）
  }
  rollExtras(world, rng, { entities: [e] });
  return e;
}
export const SCAV_KEYS = ['key_radar', 'key_bunker', 'key_sanatorium', 'key_magazine', 'key_tunnel'];

// 加入一個玩家（開局時，或區網連線中途加入）。loadout：帶進來的裝備（會先檢查過）
// upgrades：安全屋升級的等級（口袋、體力、生命；也會先檢查過，超過最高級就當最高級）
// spawn 沒給就挑一個離其他玩家最遠的出生點
// 殭屍模式：帶來的裝備、升級都不算（一律老舊手槍、小刀、手榴彈開始，見 zombies.js）
// 搶劫模式（0.64）：帶的是搶劫武器庫選的（opts.heist：{ primary, secondary, armor, cls }，heist.js 會檢查），身上的裝備、升級都不算
export function addPlayer(world, opts = {}) {
  const zm = Boolean(world.zm);
  const hs = Boolean(world.hs);
  const perks = perksOf(cleanUpgrades(zm || hs ? undefined : opts.upgrades));
  const kit = zm ? zombieKit(world) : hs ? heistKit(world, opts.heist) : buildLoadout(world, sanitizeLoadout(opts.loadout ?? STARTER_LOADOUT, perks.pockets, perks.secure));
  const team = Number.isInteger(opts.team) && opts.team > 0 ? opts.team : null; // 伺服器的組隊（0.52）：同一隊的人一起出生、是隊友
  const spawn = opts.spawn ?? (zm ? zombieSpawn(world) : hs ? heistSpawn(world) : pickSpawn(world, opts.spawnKey ?? opts.name, team));
  const color = freeColor(world.entities.filter((e) => e.kind === 'player')); // 多人：每個人不一樣的顏色（data/players.js；離開的人留下的屍體也算）
  const p = addEntity(world, combatant({
    kind: 'player',
    team,
    color,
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
    staminaRegenMul: 1 + perks.staminaRegen, // 健身角：體力回復快幾成（殭屍模式：耐力飲料）
    staminaDelayMul: 1, // 停下來到開始回復體力的時間倍率（殭屍模式：耐力飲料）
    ...kit,
    canBleed: !zm || Boolean(world.zm.train), // 殭屍模式沒有流血、骨折（0.76 火車模式有：繃帶、夾板用得到）
    bleeding: false,
    fracture: null, // 骨折：{ leg, arm }（腳：不能跑、走得慢；手：開槍不準）。用夾板治好
    blind: null, // 被閃光彈閃到：{ t 還剩幾秒, max }
    burn: null, // 身上著火（汽油彈）：{ t 還剩幾秒, ... }
    using: null, // 正在使用的醫療品
    regen: null, // 慢慢回血（繃帶）
    stims: [], // 作用中的針劑 [{ id, t }]（src/sim/stims.js）
    sides: [], // 針劑的副作用 [{ id, t }]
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
  if (zm) Object.assign(p, { pts: world.zm.train ? 0 : ZM.startPoints, zkills: 0, zrepair: 0, zrepairT: 0, perks: [], zturret: 0, pinned: null }); // 分數、殺了幾隻、這一回合修窗戶拿了多少分、這一片釘了多久
  if (world.zm?.train) {
    p.noSecure = true; // 1.1.1 火車模式沒有安全包
    p.ups = cleanUps(opts.ups); // 1.3.0 出發升級（四選一）
    applyTalents(p, opts.tal); // 1.0.0 機務段的天賦（生命、體力上限、搜刮、背包）：要在 trainRejoin 之前（帶過來的生命照新的上限算）
    trainRejoin(world, p, opts.trainRec ?? null); // 0.76 火車模式：離開又回來照舊（殺了幾隻也接著算）；0.77 換站：opts.trainRec 這個人的樣子
  }
  if (hs) {
    heistPlayer(p, opts.heist); // 職業、護甲條、部署物
    heistRejoin(world, p); // 離開又回來的：倒地次數、部署物、被抓了照舊
    if (world.hs.alarm) p.hsMasked = true; // 警報響了才進來：直接戴著面具
  }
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
// 合作的隊友欄：這一局的每個人（還在的、撤離了的）：名字、顏色、剩幾成血、狀態（0 好好的 1 倒地 2 死了 3 撤離了）
// of：只列這個人的隊友（組隊，0.52；合作模式整間都是）
export function teamList(world, of = null) {
  const out = world.players.filter((o) => !of || sameTeam(world, of, o)).map((o) => ({ id: o.id, name: o.name, color: o.color ?? 0, hp: Math.max(0, Math.min(1, Math.max(0, o.hp) / Math.max(1, o.maxHp))), state: o.result?.extracted ? 3 : o.dead ? 2 : o.downed ? 1 : 0 }));
  for (const g of world.gone ?? []) if (!out.some((o) => o.id === g.id) && (!of || world.coop || (of.team !== null && g.team === of.team))) out.push({ ...g, hp: 0, state: 3 });
  return out.slice(0, 8);
}

export function removePlayer(world, id) {
  const p = world.byId.get(id);
  if (!p || p.kind !== 'player') return;
  const i = world.players.indexOf(p);
  if (i < 0) return;
  if (world.hs) heistLeave(world, p); // 搶劫模式：記下來（又回來的時候照舊）
  if (world.zm?.train) trainLeave(world, p); // 0.76 火車模式：一樣（死了回來還是死的）
  world.players.splice(i, 1);
  if (p.result?.extracted) (world.gone ??= []).push({ id, name: p.name, color: p.color ?? 0, team: p.team ?? null }); // 撤離了：合作的隊友欄還要列出來
  if (p.dead && !world.zm && !world.hs) return; // 殭屍模式、搶劫模式沒有屍體可以搜：死掉的人離開就整個拿掉
  world.entities.splice(world.entities.indexOf(p), 1);
  world.byId.delete(id);
  world.events.push({ type: 'leave', id }); // 1.48.2 全面審查：不送位置（各自為戰的時候會洩漏他在哪裡；加入的人也沒用到）
}

// 中途加入：挑離其他活著的玩家最遠的出生點（開局時彼此看不到）
// 出生點：每個出生點機率一樣。已經有人在這一局時，只從「離所有活著的人夠遠」的出生點裡隨機挑
//（最遠的那幾個：至少是最遠距離的 70%），不會一出生就貼著別人，也不會每次都是同一個
// 合作模式：這一局的第一批人在同一個「隊伍出生點」出生（彼此錯開一點）
// 同一個人（名字）在同一局死掉、撤離後又進來：換一個這一局還沒用過的出生點
// 組隊（0.52）：同一隊的人在同一個出生點（離其他活著的人最遠的那幾個裡挑），彼此錯開一點
function pickSpawn(world, key, team = null) {
  const used = spawnsUsed(world, key);
  const spot = team !== null ? squadSpawn(world, used, team) : world.coop ? coopSpawn(world, used) : farSpawn(world, used);
  if (spot.i !== undefined) used.add(spot.i);
  return spot;
}

// 這個人這一局用過哪些出生點（編號）
function spawnsUsed(world, key) {
  world.spawnsUsed ??= new Map();
  const k = typeof key === 'string' ? key : '';
  if (!world.spawnsUsed.has(k)) world.spawnsUsed.set(k, new Set());
  return world.spawnsUsed.get(k);
}

// 能用的出生點（走得過去的；這個人用過的先不要，全部都用過了才重複）
function openSpawns(world, used) {
  const map = world.map;
  const all = [];
  world.mapDef.spawns.forEach((s, i) => {
    if (map.inBounds(s.x, s.y) && !map.isSolid(Math.floor(s.x), Math.floor(s.y))) all.push({ s, i });
  });
  const fresh = all.filter((c) => !used.has(c.i));
  return fresh.length ? fresh : all;
}

// 各自為戰：每個出生點機率一樣；已經有人在這一局時，只從「離所有活著的人夠遠」的出生點裡挑
//（最遠的那幾個：至少是最遠距離的 70%），不會一出生就貼著別人
function farSpawn(world, used) {
  const others = world.players.filter((q) => !q.dead);
  const list = openSpawns(world, used).map((c) => ({ ...c, d: others.length ? Math.min(...others.map((q) => Math.hypot(q.x - c.s.x, q.y - c.s.y))) : Infinity }));
  if (!list.length) return { x: world.spawn.x, y: world.spawn.y };
  const far = Math.max(...list.map((c) => c.d));
  const pool = others.length ? list.filter((c) => c.d >= far * 0.7) : list;
  const pick = pool[world.rng.int(0, pool.length - 1)];
  return { x: pick.s.x + 0.5, y: pick.s.y + 0.5, i: pick.i };
}

// 合作模式：第一次進來的人在隊伍出生點；重新進來的人（用過隊伍出生點了）挑沒用過、離活著的隊友最近的出生點
function coopSpawn(world, used) {
  const list = openSpawns(world, used);
  if (!list.length) return { x: world.spawn.x, y: world.spawn.y };
  if (!world.teamSpawn) {
    const c = list[world.rng.int(0, list.length - 1)];
    world.teamSpawn = { x: c.s.x + 0.5, y: c.s.y + 0.5, i: c.i };
  }
  if (!used.has(world.teamSpawn.i)) return { ...nearFree(world, world.teamSpawn), i: world.teamSpawn.i };
  const mates = world.players.filter((q) => !q.dead && !q.result);
  let best = list[world.rng.int(0, list.length - 1)];
  if (mates.length) {
    const dist = (c) => Math.min(...mates.map((q) => Math.hypot(q.x - c.s.x, q.y - c.s.y)));
    best = list.reduce((a, b) => (dist(b) < dist(a) ? b : a));
  }
  return { ...nearFree(world, { x: best.s.x + 0.5, y: best.s.y + 0.5 }), i: best.i };
}

function squadSpawn(world, used, team) {
  world.teamSpawns ??= new Map();
  if (!world.teamSpawns.has(team)) world.teamSpawns.set(team, farSpawn(world, used));
  const base = world.teamSpawns.get(team);
  return { ...nearFree(world, base), i: base.i };
}

// 組隊死掉的人回到這一局（0.63）：出生在活著的隊友旁邊（同一個 zone、直直走得到隊友，不會隔著牆、圍欄）
export function spawnNear(world, mate) {
  const z = zoneOf(world, mate.x, mate.y);
  const base = { x: Math.floor(mate.x) + 0.5, y: Math.floor(mate.y) + 0.5 };
  return nearFree(world, base, (x, y) => zoneOf(world, x, y) === z && lineClear(world.map, SOLID, base.x, base.y, x, y));
}

// 出生點附近一圈一圈找：走得過去、沒有別的玩家站著的位置（ok：另外的條件）
function nearFree(world, base, ok = null) {
  const map = world.map;
  for (let r = 0; r <= 3; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const x = base.x + dx;
        const y = base.y + dy;
        if (!map.inBounds(x, y) || map.isSolid(Math.floor(x), Math.floor(y))) continue;
        if (world.players.some((q) => !q.dead && Math.hypot(q.x - x, q.y - y) < 0.9)) continue;
        if (ok && !ok(x, y)) continue;
        return { x, y };
      }
    }
  }
  return { x: base.x, y: base.y };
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
  const ev0 = world.events.length; // 這一步的事件從這裡開始（殭屍模式算分數用）
  tickMarks(world); // 0.72 標記敵人：時間到了、死了就拿掉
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
  // 這一步活著的用槍的人、下水道的怪物（0.58：怪物會咬傭兵、傭兵會打怪物）
  world.humans = world.entities.filter((e) => e.kind === 'npc' && !e.beast && !e.dead);
  world.ferals = world.entities.filter((e) => e.feral && !e.dead);
  for (const e of world.entities) {
    if (e.kind === 'npc' && !e.frozen) { // frozen：測試房間叫出來「站著不動」的敵人
      if (e.horde) updateZombie(world, e, SIM_DT);
      else if (e.tpass) updatePassenger(world, e, SIM_DT); // 0.94 火車模式的乘客（trainpass.js）
      else if (e.tally) allyTick(world, e, SIM_DT); // 1.39.0 來幫忙守一波的盟友（trainfaction.js）
      else if (e.civ) updateCivilian(world, e, SIM_DT); // 搶劫模式的平民（stealth.js）
      else if (e.beast) updateBeast(world, e, SIM_DT);
      else updateNpc(world, e, SIM_DT);
    }
  }
  if (world.zm?.train) tmWorld(world, SIM_DT); // 0.93 火車模式的近戰：打死的屍體往外滑一下
  world.lasers = sniperLasers(world); // 狙擊手的紅外線
  if (world.zm) updateZombieMode(world, SIM_DT, ev0);
  if (world.hs) updateHeistMode(world, SIM_DT, ev0);
  // 撤離成功的玩家離開這一局
  for (const p of world.players.slice()) if (p.result && p.result.extracted) removePlayer(world, p.id);
  // 沒人取用時（例如自動測試）不讓事件無限累積
  if (world.events.length > 2000) world.events.splice(0, world.events.length - 2000);
}
