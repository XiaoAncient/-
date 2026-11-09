import { EXTRACTS, RAID_TIME, EXTRACT_HOLD, GENERATOR_WARMUP } from '../data/raid.js';
import { carries } from './inventory.js';
import { useUpKey } from './doors.js';
import { ITEMS } from '../data/items.js';
import { B, BLOCK_INFO } from './tiles.js';
import { lineClear } from './visibility.js';

// 撤離範圍會被什麼隔開：牆、岩壁、門（樹、石頭不算：撤離點本來就在樹林邊）
const EXTRACT_WALL = Uint8Array.from(BLOCK_INFO, (_, i) => (i === B.WALL || i === B.CAVE || i === B.LOCKED || i === B.DOOR || i === B.ROOF || i === B.VOID || i === B.ENTRANCE ? 1 : 0));
import { Rng } from './rng.js';
import { emitNoise } from './noise.js';
import { mapDef } from '../data/maps.js';
import { breakerHint } from './power.js';
import { inSewer } from './zones.js';

// 一局的時間與撤離點（純邏輯）。
// 撤離點有六種：always 常駐、random 每局隨機開放、train 火車到站的時段才開、generator 要先啟動發電機、key 要帶著鑰匙、
// power 要先拉電閘（城市下水道，power.js）。
// 撤離點、一局多久看這張地圖（world.mapDef，資料在 data/maps.js）；測試用的小地圖沒有就用霧嵐林場的。
// 走進開著的撤離點範圍、站滿 EXTRACT_HOLD 秒就撤離成功；時間到還沒撤離就算失蹤。
// 0.62：每個人第一次進城市下水道，自己的時間重新計算（再一整局的時間，p.deadline）；之後出去再進來不會再算。

// 這張地圖的撤離點、一局多久
export function extractDefs(world) {
  return world.mapDef ? world.mapDef.extracts : EXTRACTS;
}

export function raidTime(world) {
  return world.mapDef ? world.mapDef.raidTime : RAID_TIME;
}

// 隨機的撤離點這一局開不開：只看種子（情報桌在出發前就算得出來，見 previewExtracts）
function rollExtracts(seed, defs) {
  const rng = new Rng((seed + 555) >>> 0);
  return defs.map((e) => e.type !== 'random' || rng.chance(e.chance));
}

// 情報桌：用下一局的種子先算好這張地圖隨機的撤離點開不開 → [{ id, name, open }]
export function previewExtracts(seed, mapId) {
  const defs = mapDef(mapId).extracts;
  const on = rollExtracts(seed, defs);
  return defs.map((e, i) => ({ id: e.id, name: e.name, open: on[i], random: e.type === 'random' })).filter((e) => e.random);
}

export function setupRaid(world) {
  const on = rollExtracts(world.seed, extractDefs(world));
  world.raid = {
    // 每個撤離點的狀態，順序和 EXTRACTS 一樣。enabled：這一局有沒有開（隨機的撤離點開局就決定）
    extracts: extractDefs(world).map((e, i) => ({ id: e.id, enabled: on[i], open: false })),
    generatorAt: -1, // 發電機啟動的時間（-1 是還沒啟動）
    powerAt: -1, // 下水道來電的時間（0.60，-1 是還沒拉電閘）
    pullId: null, // 正在拉電閘的人、拉了幾秒
    pull: 0,
    humT: 0,
    lateOut: 0, // 第一次進下水道重新計時的人最晚什麼時候撤離（0.62，raidEndAt）
  };
}

// timed 撤離點（直升機）：最後幾秒才開
export const TIMED_OPEN = 300;

export function timeLeft(world) {
  return Math.max(0, raidTime(world) - world.time);
}

// 這個人的時間什麼時候到（0.62：第一次進下水道的人重新計算過，其他人照一局的時間）
export function deadlineOf(world, p) {
  return p && p.deadline !== undefined ? p.deadline : raidTime(world);
}

// 這個人還剩多久（畫面右上角的時間）
export function timeLeftFor(world, p) {
  return Math.max(0, deadlineOf(world, p) - world.time);
}

// 這一局什麼時候結束（開房的換局用）：一局的時間到；有人第一次進下水道重新計時（0.62），等他撤離、死掉或他的時間到
export function raidEndAt(world) {
  let end = Math.max(raidTime(world), world.raid?.lateOut ?? 0); // 撤離的人會從這一局拿掉：他撤離的時間記在 lateOut
  for (const p of world.players) {
    if (p.deadline === undefined) continue;
    const done = p.dead ? (p.deathTime ?? 0) : p.result ? (p.result.time ?? 0) : p.deadline; // 撤離、死掉的：到那時候為止
    end = Math.max(end, Math.min(p.deadline, done));
  }
  return end;
}

export function generatorPos(world) {
  const e = extractDefs(world).find((x) => x.generator);
  return e ? e.generator : null;
}

function isOpen(world, def, st) {
  switch (def.type) {
    case 'always':
    case 'key':
      return true;
    case 'random':
      return st.enabled;
    case 'train':
      return def.windows.some(([a, b]) => world.time >= a && world.time < b);
    case 'generator':
      return world.raid.generatorAt >= 0 && world.time - world.raid.generatorAt >= GENERATOR_WARMUP;
    case 'power':
      return (world.raid.powerAt ?? -1) >= 0;
    case 'timed':
      return timeLeft(world) <= TIMED_OPEN && timeLeft(world) > 0; // 一局的時間到了直升機就飛走（0.62：下水道重新計時的人還在）
    default:
      return false;
  }
}

// 撤離點現在的狀態（給介面、小地圖用）：open 開著、soon 快開了、wait 等條件、closed 這局不開
export function extractStatus(world, i) {
  const def = extractDefs(world)[i];
  const st = world.raid.extracts[i];
  // 要鑰匙的撤離點：自己身上沒有鑰匙就當成還不能用（畫面用）
  if (st.open && def.type === 'key' && world.player && !carries(world.player, def.key)) return { state: 'wait', needKey: true };
  if (st.open) {
    const w = def.type === 'train' ? def.windows.find(([a, b]) => world.time >= a && world.time < b) : null;
    return { state: 'open', left: w ? w[1] - world.time : null };
  }
  if (!st.enabled) return { state: 'closed' };
  if (def.type === 'train') {
    const next = def.windows.find(([a]) => a > world.time);
    if (!next) return { state: 'closed' };
    return { state: next[0] - world.time <= 60 ? 'soon' : 'wait', at: next[0] };
  }
  if (def.type === 'timed') {
    if (timeLeft(world) <= 0) return { state: 'closed' }; // 直升機飛走了
    const at = raidTime(world) - TIMED_OPEN;
    return { state: at - world.time <= 60 ? 'soon' : 'wait', at };
  }
  if (def.type === 'power') return { state: 'wait' };
  if (def.type === 'generator') {
    if (world.raid.generatorAt < 0) return { state: 'wait' };
    return { state: 'soon', left: GENERATOR_WARMUP - (world.time - world.raid.generatorAt) };
  }
  return { state: 'closed' };
}

// 按 E 啟動發電機：很吵，暖機完流籠才能用
export function startGenerator(world, p) {
  if (world.raid.generatorAt >= 0) {
    world.events.push({ type: 'notice', id: p.id, text: '發電機已經在運轉了' });
    return;
  }
  world.raid.generatorAt = world.time;
  world.raid.humT = 0;
  world.events.push({ type: 'generatorStart', id: p.id });
  world.events.push({ type: 'notice', id: p.id, text: `發電機啟動了，${GENERATOR_WARMUP} 秒後流籠可以用` });
}

export function updateRaid(world, dt) {
  const raid = world.raid;
  if (!raid) return;
  extractDefs(world).forEach((def, i) => {
    const st = raid.extracts[i];
    const open = isOpen(world, def, st);
    if (open === st.open) return;
    st.open = open;
    world.events.push({ type: open ? 'extractOpen' : 'extractClose', extract: def.id, kind: def.type, x: def.x, y: def.y });
    // 火車進站：汽笛聲很大，附近的拾荒者也會被引過去
    if (open && def.type === 'train') emitNoise(world, def.x, def.y, 60, 'whistle', -1);
    if (open && def.type === 'timed') emitNoise(world, def.x, def.y, 40, 'whistle', -1); // 直升機來了
  });
  // 發電機運轉中：一直發出聲音（暖機時最吵）
  const g = generatorPos(world);
  if (g && raid.generatorAt >= 0) {
    raid.humT -= dt;
    if (raid.humT <= 0) {
      raid.humT = 2;
      emitNoise(world, g.x + 0.5, g.y + 0.5, world.time - raid.generatorAt < GENERATOR_WARMUP ? 32 : 18, 'generator', -1);
    }
  }

  for (const p of world.players) updatePlayerRaid(world, raid, p, dt);
}

function updatePlayerRaid(world, raid, p, dt) {
  if (p.dead || p.result) return;
  // 第一次進下水道（0.62）：自己的時間重新計算（再一整局），之後出去再進來不會再算
  if (p.deadline === undefined && world.zones && inSewer(world, p.x, p.y) && world.time < raidTime(world)) {
    p.deadline = world.time + raidTime(world);
  }
  if (p.downed) {
    p.extractT = 0; // 倒地時不能撤離
    if (world.time >= deadlineOf(world, p)) timeOut(world, p); // 倒地的人時間到也算失蹤
    return;
  }
  // 撤離：站在開著的撤離點裡，離開範圍就重來
  let inside = null;
  extractDefs(world).forEach((def, i) => {
    if (Math.hypot(p.x - def.x, p.y - def.y) > def.radius || !lineClear(world.map, EXTRACT_WALL, def.x, def.y, p.x, p.y)) return;
    if (!raid.extracts[i].open) {
      // 下水道的排水口（0.60）：還沒有電，提醒一次要去拉電閘
      if (def.type === 'power' && raid.extracts[i].enabled && p.keyNotice !== def.id) {
        p.keyNotice = def.id;
        world.events.push({ type: 'notice', id: p.id, text: `排水口的閘門沒有電：要先到抽水站拉電閘（在下水道的${breakerHint(world)}）` });
      }
      return;
    }
    // 要鑰匙的撤離點：身上沒有就不能用（提醒一次）
    if (def.type === 'key' && !carries(p, def.key)) {
      if (p.keyNotice !== def.id) {
        p.keyNotice = def.id;
        world.events.push({ type: 'notice', id: p.id, text: `鎖住了，要「${ITEMS[def.key]?.name ?? '鑰匙'}」才能從這裡撤離` });
      }
      return;
    }
    inside = def;
  });
  if (!inside && p.keyNotice && !extractDefs(world).some((d) => d.id === p.keyNotice && Math.hypot(p.x - d.x, p.y - d.y) <= d.radius)) p.keyNotice = null;
  if (inside) {
    if (p.extractId !== inside.id) {
      p.extractId = inside.id;
      p.extractT = 0;
    }
    p.extractT += dt;
    if (p.extractT >= EXTRACT_HOLD) {
      // 要鑰匙的撤離點：鑰匙用掉（0.51：鑰匙用一次就沒了）
      if (inside.type === 'key') {
        const key = [...p.inv, ...(p.secure ?? [])].find((s) => s.id === inside.key);
        if (key) useUpKey(world, p, key);
      }
      p.result = { extracted: true, extract: inside.name, extractId: inside.id, time: world.time };
      if (p.deadline !== undefined) raid.lateOut = Math.max(raid.lateOut ?? 0, world.time); // 重新計時的人撤離了：開房的再等幾秒才換局（raidEndAt）
      p.blind = null; // 撤離之後畫面不會一直白著、身上不會一直有火
      p.burn = null;
      p.using = null;
      world.events.push({ type: 'extracted', id: p.id, extract: inside.id });
    }
  } else {
    p.extractT = 0;
    p.extractId = null;
  }
  // 時間到還沒撤離：迷失在霧裡（身上的東西全部失去）。第一次進下水道的人照自己重新算過的時間
  if (world.time >= deadlineOf(world, p) && !p.result) timeOut(world, p);
}

// 失蹤：沒有屍體（別人搜不到他身上的東西；連線時保了險的全部送回來，見 host.js 的 claimInsurance）
function timeOut(world, p) {
  p.hp = 0;
  p.downed = null;
  p.dead = true;
  p.bleeding = false;
  p.fracture = null;
  p.blind = null;
  p.burn = null;
  p.using = null;
  p.deathTime = world.time;
  p.deathAngle = p.angle + Math.PI;
  p.result = { killer: '', weapon: '', rarity: 'common', title: '你失蹤了', reason: '時間到了，你迷失在霧裡。身上的東西都沒了。' };
  world.events.push({ type: 'death', id: p.id, by: -1, x: p.x, y: p.y, angle: p.deathAngle, gibbed: false });
}
