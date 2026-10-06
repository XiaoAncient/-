import { GameMap } from './map.js';
import { B } from './tiles.js';
import { TEMPLATES, stampTemplate } from './templates.js';
import { createWorld, addMerchant, addTarget } from './world.js';
import { addContainer } from './containers.js';
import { buildStash, dumpItems, dumpLoadout, stashSlots, RANGE_ARMORS } from './profile.js';
import { makeItem } from './inventory.js';
import { upgradeBonus } from '../data/upgrades.js';

// 安全屋：每一局前後回到這裡。可以走動的小地圖，沒有敵人、沒有時間限制。
//   倉庫箱：存放東西（用搜刮介面拿取、放入）　商人：買賣　工作檯：修理護甲　出發的門：選擇要去哪裡
//   靶場（南邊）：只有這裡可以開槍，不耗子彈；三個靶：沒有護甲、3 級、5 級防彈衣（打不壞）
// 安全屋是這台電腦自己跑的（不連線），裡面的東西每隔一下存回存檔。

export function createSafehouse(profile, seed = 1) {
  const map = new GameMap(30, 18);
  const fp = stampTemplate(map, TEMPLATES.safehouse, 2, 1);
  const world = createWorld(seed, { map, spawn: { x: fp.x + 4.5, y: fp.y + 8.5 }, npcSpawns: [] }, { loadout: profile.loadout, upgrades: profile.upgrades });
  world.raid = null; // 沒有時間限制、沒有撤離點
  world.safehouse = true;
  world.player.name = '你';
  world.player.angle = world.player.pangle = 0;
  // 倉庫箱、商人的位置照模板
  for (let i = 0; i < map.block.length; i++) {
    const x = i % map.w;
    const y = Math.floor(i / map.w);
    if (map.block[i] === B.STASHBOX) {
      const items = buildStash(world, profile.stash);
      world.stash = addContainer(world, { kind: 'stashbox', x: x + 0.5, y: y + 0.5, tile: i, items, revealed: items.length, capacity: stashSlots(profile), merge: true });
    }
  }
  // 商人站在櫃台後面（櫃台北邊）
  const counter = [...map.block.keys()].filter((i) => map.block[i] === B.COUNTER);
  const mid = counter[Math.floor(counter.length / 2)];
  world.merchant = addMerchant(world, (mid % map.w) + 0.5, Math.floor(mid / map.w) - 0.5);
  // 靶場
  const r = TEMPLATES.safehouse.range;
  world.range = { x0: fp.x + r.x, y0: fp.y + r.y, x1: fp.x + r.x + r.w, y1: fp.y + r.y + r.h };
  world.targets = TEMPLATES.safehouse.targets.map((t, i) => addTarget(world, fp.x + t.x, fp.y + t.y, profile.rangeArmor ? profile.rangeArmor[i] : t.armor));
  return world;
}

// 靶場升級：換這個靶子的防彈衣（沒有 → 1 級 → … → 6 級 → 沒有）。回傳提示文字
export function cycleTargetArmor(world, profile, targetId) {
  if (upgradeBonus(profile.upgrades, 'range') < 1) return { err: '要先在工作檯的「升級安全屋」做靶場升級，才能換靶子的護甲' };
  const i = (world.targets ?? []).findIndex((t) => t.id === targetId);
  if (i < 0) return { err: '找不到這個靶子' };
  const t = world.targets[i];
  const next = RANGE_ARMORS[(RANGE_ARMORS.indexOf(t.armor ? t.armor.id : null) + 1) % RANGE_ARMORS.length];
  t.armor = next ? makeItem(world, next) : null;
  t.name = t.armor ? `靶（${t.armor.cls} 級防彈衣）` : '靶（沒有護甲）';
  profile.rangeArmor = world.targets.map((x) => (x.armor ? x.armor.id : null));
  return { name: t.name };
}

// 安全屋裡的東西 → 存檔（倉庫、身上的裝備）
export function syncProfile(world, profile) {
  profile.loadout = dumpLoadout(world.player);
  profile.stash = dumpItems(world.stash.items);
  return profile;
}
