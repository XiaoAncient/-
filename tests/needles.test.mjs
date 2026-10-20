import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, emptyInput, addPlayer } from '../src/sim/world.js';
import { GameMap } from '../src/sim/map.js';
import { makeItem } from '../src/sim/inventory.js';
import { dealDamage, currentSpread, startReload, currentWeapon } from '../src/sim/combat.js';
import { startUse, quickHealChoice } from '../src/sim/medical.js';
import { stimMul, hasStim, inject, stimText, OVERDOSE, NPC_STIMS, INJECT_TIME, isNeedle } from '../src/sim/stims.js';
import { newProfile, sanitizeProfile, cleanQuickbar, DEFAULT_QUICKBAR } from '../src/sim/profile.js';
import { MEDS, ITEMS, REMOVED_ITEMS, WEAPONS } from '../src/data/items.js';
import { NEEDLE_DROPS, NEEDLE_MIX } from '../src/data/loot.js';
import { MED_RECIPES } from '../src/data/workbench.js';
import { STOCK_TABLE } from '../src/sim/trader.js';
import { ENEMIES } from '../src/data/enemies.js';
import { GameHost } from '../src/net/host.js';
import { createMirror, applySnapshot } from '../src/net/client.js';
import { cleanEvents } from '../src/net/events.js';
import { PLAYER, GAME_VERSION, SIM_HZ } from '../src/config.js';

// 0.48：針劑（取代止痛藥、止血帶）：打一針 0.5 秒，一段時間的效果、結束後的副作用；敵人也會打；傭兵、Boss 身上有

function arena(npcType = 'scav') {
  const map = new GameMap(60, 40);
  const world = createWorld(1, { map, spawn: { x: 10.5, y: 20.5 }, npcSpawns: [{ x: 40.5, y: 20.5, angle: Math.PI, type: npcType }] });
  world.player.angle = 0;
  return world;
}
const step = (world, input = {}, n = 1) => {
  for (let i = 0; i < n; i++) stepWorld(world, { ...emptyInput(), ...input });
};
const give = (world, id, n = 1) => {
  const it = makeItem(world, id, n);
  it.n = n;
  world.player.inv.push(it);
  return it;
};
// 打一針（等 0.5 秒打完）
function shot(world, id) {
  const it = give(world, id);
  assert.equal(startUse(world, world.player, it.uid), true, id);
  step(world, {}, Math.ceil(MEDS[id].use * SIM_HZ) + 1);
  return it;
}
const HIT = { name: '測試', rarity: 'common' };
const NEEDLES = ['med_regen', 'med_morphine', 'med_adrenaline', 'med_guard', 'med_focus', 'med_undying'];

test('針劑：6 種（強心針拿掉了）；止痛藥、止血帶拿掉了，舊存檔照原價換成錢、快捷欄換成再生針', () => {
  assert.deepEqual(Object.keys(MEDS).filter((id) => MEDS[id].stim), NEEDLES);
  for (const id of NEEDLES) {
    const m = MEDS[id];
    assert.ok(m.noPool && m.use === 0.5 && m.stim.time > 0 && m.side?.time > 0 && m.side.name, id);
    assert.ok(isNeedle(id));
  }
  assert.equal(MEDS.med_regen.rarity, 'uncommon');
  assert.equal(MEDS.med_morphine.rarity, 'uncommon');
  assert.equal(MEDS.med_undying.rarity, 'epic');
  assert.ok(!isNeedle('__proto__') && !isNeedle('med_bandage'));
  assert.ok(!ITEMS.med_painkiller && !ITEMS.med_tourniquet);
  assert.deepEqual(REMOVED_ITEMS, { med_painkiller: 250, med_tourniquet: 220 });
  const old = newProfile();
  old.money = 1000;
  old.stash.push({ id: 'med_painkiller', n: 3 }, { id: 'med_tourniquet', n: 2 });
  old.loadout.inv = [{ id: 'med_painkiller', n: 1 }];
  old.insReturn = [{ id: 'med_tourniquet', n: 1 }];
  old.quickbar = ['med_bandage', 'med_painkiller', 'med_tourniquet', null, 'med_surgery'];
  const p = sanitizeProfile(JSON.parse(JSON.stringify(old)));
  assert.equal(p.money, 1000 + 250 * 4 + 220 * 3, '換成錢');
  assert.ok(!JSON.stringify([p.stash, p.loadout, p.insReturn]).includes('med_painkiller'));
  assert.deepEqual(p.quickbar, ['med_bandage', 'med_regen', null, null, 'med_surgery'], '換成再生針（同一種只放一格）');
  assert.ok(DEFAULT_QUICKBAR.includes('med_regen'));
  assert.equal(sanitizeProfile(JSON.parse(JSON.stringify(p))).money, p.money, '只換一次');
  // 說明寫得出來
  for (const id of NEEDLES) {
    const t = stimText(MEDS[id]);
    assert.match(t.effect, /秒內：/);
    assert.match(t.side, /副作用/);
  }
});

test('打針：0.5 秒，照常走路（不會減速、可以跑），開槍會中斷；H 不會拿針去用', () => {
  const w1 = arena();
  const w2 = arena();
  const it = give(w1, 'med_regen');
  give(w2, 'med_bandage');
  startUse(w1, w1.player, it.uid);
  startUse(w2, w2.player, w2.player.inv.at(-1).uid);
  step(w1, { moveX: 1 }, 20);
  step(w2, { moveX: 1 }, 20);
  assert.ok(w1.player.x - 10.5 > (w2.player.x - 10.5) * 1.6, '打針照常走路（繃帶走得慢）');
  const w3 = arena();
  const it3 = give(w3, 'med_regen');
  startUse(w3, w3.player, it3.uid);
  step(w3, { moveX: 1, sprint: true }, 5);
  assert.ok(w3.player.sprinting, '打針的時候可以跑');
  // 開槍中斷：針沒用掉
  const w4 = arena();
  const p4 = w4.player;
  p4.weapons[0] = makeItem(w4, 'pistol_old');
  p4.weapons[0].mag = 8;
  p4.slot = 0;
  const it4 = give(w4, 'med_regen');
  startUse(w4, p4, it4.uid);
  step(w4, { firePressed: true, fireHeld: true }, 1);
  assert.equal(p4.using, null, '開槍中斷');
  assert.equal(it4.n, 1, '沒用掉');
  // H：只有針劑時不會用
  const w5 = arena();
  w5.player.inv = [];
  give(w5, 'med_regen');
  w5.player.hp = 50;
  w5.player.bleeding = true;
  assert.equal(quickHealChoice(w5.player), null);
});

test('再生針：馬上止血，60 秒內每秒回 1 生命、不會流血；藥效過了 30 秒體力回得慢（同一種再打：時間重算、副作用累加）', () => {
  const world = arena();
  const p = world.player;
  const npc = world.entities.find((e) => e.kind === 'npc');
  p.hp = 20;
  p.bleeding = true;
  shot(world, 'med_regen');
  assert.equal(p.bleeding, false, '止血');
  p.hp = 80;
  for (let i = 0; i < 200; i++) {
    dealDamage(world, p, 25, npc, WEAPONS.rifle_ar);
    p.hp = 80;
  }
  assert.equal(p.bleeding, false, '不會流血');
  p.hp = 20;
  step(world, {}, SIM_HZ * 30);
  assert.ok(Math.abs(p.hp - 50) < 1.5, `30 秒回 30（${p.hp.toFixed(1)}）`);
  step(world, {}, SIM_HZ * 31);
  assert.ok(!hasStim(p, 'noBleed'));
  assert.ok(p.sides.some((s) => s.id === 'med_regen'));
  assert.equal(stimMul(p, 'staminaRegen'), 0.5);
  assert.ok(world.events.some((e) => e.type === 'stimEnd' && e.item === 'med_regen'));
  // 同一種再打：時間重算
  inject(world, p, 'med_regen');
  p.stims[0].t = 5;
  inject(world, p, 'med_regen');
  assert.equal(p.stims.length, 1);
  assert.equal(p.stims[0].t, MEDS.med_regen.stim.time);
});

test('鎮痛針：骨折沒有影響（腳斷了也能跑、手斷了不會抖），受到的傷害 −10%；藥效過了手抖', () => {
  const world = arena();
  const p = world.player;
  const def = WEAPONS.rifle_ar;
  p.fracture = { leg: true, arm: true };
  const before = currentSpread(p, def, false, false);
  shot(world, 'med_morphine');
  step(world, { moveX: 1, sprint: true }, 10);
  assert.ok(p.sprinting, '腳斷了也能跑');
  assert.ok(currentSpread(p, def, false, false) < before, '手斷了不會抖');
  const hp = (p.hp = 100);
  dealDamage(world, p, 50, world.entities.find((e) => e.kind === 'npc'), def);
  assert.ok(Math.abs(hp - p.hp - 45) < 1e-6, '傷害 −10%');
  p.stims[0].t = 0.01;
  step(world, {}, 2);
  assert.equal(stimMul(p, 'spread'), MEDS.med_morphine.side.spread, '手抖');
});

test('腎上腺素：回 20 血、體力回滿，20 秒內跑不會累、跑得比較快；藥效過了體力上限減半', () => {
  const w1 = arena();
  const w2 = arena();
  w1.player.hp = 50;
  w1.player.stamina = 0.5;
  shot(w1, 'med_adrenaline');
  assert.equal(w1.player.hp, 70);
  assert.equal(w1.player.stamina, PLAYER.staminaMax);
  step(w1, { moveX: 1, sprint: true }, SIM_HZ);
  step(w2, { moveX: 1, sprint: true }, SIM_HZ + Math.ceil(0.5 * SIM_HZ) + 1);
  assert.ok(w1.player.vx > w2.player.vx * 1.05, `跑得比較快（${w1.player.vx.toFixed(2)} / ${w2.player.vx.toFixed(2)}）`);
  w1.player.stims[0].t = 0.01;
  step(w1, {}, SIM_HZ * 3);
  assert.ok(w1.player.stamina <= PLAYER.staminaMax * 0.5 + 1e-9, '體力上限減半');
});

test('護體針：15 秒內受到的傷害 −35%；藥效過了走得慢 15%', () => {
  const world = arena();
  const p = world.player;
  shot(world, 'med_guard');
  p.hp = 100;
  dealDamage(world, p, 40, world.entities.find((e) => e.kind === 'npc'), WEAPONS.rifle_ar);
  assert.ok(Math.abs(100 - p.hp - 26) < 1e-6, `扣 ${100 - p.hp}`);
  step(world, {}, SIM_HZ * 16);
  assert.equal(stimMul(p, 'dmg'), 1);
  assert.equal(stimMul(p, 'speed'), 0.85);
});

test('專注針：散佈 −30%、換彈快 25%；藥效過了看得到的範圍變小', () => {
  const world = arena();
  const p = world.player;
  p.weapons[0] = makeItem(world, 'rifle_ar');
  p.weapons[0].mag = 0;
  p.inv.push(makeItem(world, p.weapons[0].ammoId, 60));
  p.slot = 0;
  const def = currentWeapon(p).def;
  const s0 = currentSpread(p, def, false, false);
  shot(world, 'med_focus');
  assert.ok(Math.abs(currentSpread(p, def, false, false) / s0 - 0.7) < 1e-9);
  startReload(world, p);
  assert.ok(Math.abs(p.reloadT - def.reload * 0.75) < 1e-9);
  p.stims[0].t = 0.01;
  step(world, {}, 2);
  assert.equal(stimMul(p, 'view'), 0.75);
});

test('續命針：30 秒內打不死（生命最少 1、合作不會倒地），馬上止血；藥效過了這一局生命上限 −30、走得慢', () => {
  const world = arena();
  world.coop = true;
  const p = world.player;
  addPlayer(world, { name: '小華' });
  const npc = world.entities.find((e) => e.kind === 'npc');
  p.bleeding = true;
  shot(world, 'med_undying');
  assert.equal(p.bleeding, false);
  for (let i = 0; i < 10; i++) dealDamage(world, p, 500, npc, WEAPONS.rifle_ar);
  assert.equal(p.hp, 1);
  assert.ok(!p.dead && !p.downed, '不會死、不會倒地');
  step(world, {}, SIM_HZ * 31);
  assert.equal(p.maxHp, PLAYER.hp - 30);
  assert.ok(p.hp <= p.maxHp);
  assert.equal(stimMul(p, 'speed'), 0.9);
  step(world, {}, SIM_HZ * 61);
  assert.equal(p.maxHp, PLAYER.hp - 30, '這一局剩下的時間都是');
  dealDamage(world, p, 500, npc, WEAPONS.rifle_ar);
  assert.ok(p.downed || p.dead, '效果過了就打得死');
});

test('審查後補的：打太多針扣死了不會出錯（結算寫清楚）；同一種連打，每一針的副作用都算；敵人被閃到時針的時間照樣在走；H 的提示', () => {
  // 打太多針扣死（副作用排在後面）：不會出錯
  const w1 = arena();
  const p1 = w1.player;
  inject(w1, p1, 'med_adrenaline');
  p1.stims[0].t = 0.01;
  stepWorld(w1, emptyInput());
  assert.equal(p1.sides[0].id, 'med_adrenaline');
  for (const id of ['med_morphine', 'med_focus', 'med_guard']) inject(w1, p1, id);
  assert.equal(p1.sides[1].id, 'overdose');
  p1.hp = 0.5;
  assert.doesNotThrow(() => step(w1, {}, SIM_HZ * 2));
  assert.ok(p1.dead);
  assert.equal(p1.result.title, '打太多針');
  // 同一種連打：副作用時間累加、續命針每一針都扣生命上限
  const w2 = arena();
  const p2 = w2.player;
  inject(w2, p2, 'med_guard');
  inject(w2, p2, 'med_guard');
  p2.stims[0].t = 0.01;
  stepWorld(w2, emptyInput());
  assert.equal(p2.sides.find((s) => s.id === 'med_guard').t, MEDS.med_guard.side.time * 2 - 1 / SIM_HZ);
  inject(w2, p2, 'med_undying');
  inject(w2, p2, 'med_undying');
  p2.stims.find((s) => s.id === 'med_undying').t = 0.01;
  stepWorld(w2, emptyInput());
  assert.equal(p2.maxHp, PLAYER.hp - 60);
  // 敵人被閃光彈閃到：針的時間照樣在走
  const w3 = arena('elite');
  const e = w3.entities.find((q) => q.kind === 'npc');
  inject(w3, e, 'med_guard');
  e.blindT = 5;
  step(w3, {}, SIM_HZ * 2);
  assert.ok(e.stims[0].t < MEDS.med_guard.stim.time - 1.5);
  // H：只有針劑
  const w4 = arena();
  w4.player.inv = [];
  give(w4, 'med_regen');
  w4.player.bleeding = true;
  step(w4, { healPressed: true }, 1);
  assert.ok(w4.events.some((ev) => ev.type === 'notice' && /針要自己打/.test(ev.text)));
});

test('打太多針：同時 3 種以上在作用，20 秒內每秒扣 1 生命', () => {
  const world = arena();
  const p = world.player;
  shot(world, 'med_regen');
  shot(world, 'med_morphine');
  assert.ok(!p.sides.some((s) => s.id === 'overdose'));
  shot(world, 'med_focus');
  assert.ok(p.sides.some((s) => s.id === 'overdose'), '打太多針');
  assert.ok(world.events.some((e) => e.type === 'notice' && /打太多針/.test(e.text)));
  // 回血的針也在：扣的比回的多
  p.stims = p.stims.filter((s) => s.id !== 'med_regen');
  p.hp = 80;
  step(world, {}, SIM_HZ * 5);
  assert.ok(Math.abs(p.hp - 75) <= 1.01, `5 秒扣 5（${p.hp}）`);
  step(world, {}, SIM_HZ * 16);
  assert.ok(!p.sides.some((s) => s.id === 'overdose'), '20 秒後結束');
});

test('敵人打針：傭兵血掉到一半以下打一針（0.5 秒不開槍、聽得到），打了身上的針不會少；精英傭兵、人類 Boss 打兩次；拾荒者不打', () => {
  const world = arena('merc');
  const m = world.entities.find((e) => e.kind === 'npc');
  m.carry = [makeItem(world, 'med_regen', 1)];
  m.state = 'combat';
  m.hp = m.maxHp * 0.4;
  const hp = m.hp;
  step(world, {}, 1);
  assert.ok(m.injectT > 0, '開始打針');
  assert.ok(world.events.some((e) => e.type === 'inject' && e.id === m.id));
  step(world, {}, Math.ceil(INJECT_TIME * SIM_HZ) + 1);
  assert.ok(m.stims.some((s) => s.id === 'med_regen'), '打好了');
  step(world, {}, SIM_HZ * 5);
  assert.ok(m.hp > hp + 4, '回血');
  assert.equal(m.carry.filter((it) => it.id === 'med_regen').length, 1, '身上的針沒有少');
  step(world, {}, SIM_HZ * 3);
  assert.equal(m.injected, 1, '傭兵只打一次');
  assert.equal(NPC_STIMS.elite.length, 2);
  assert.equal(NPC_STIMS.boss.length, 2);
  // 拾荒者不打針
  const w2 = arena('scav');
  const s = w2.entities.find((e) => e.kind === 'npc');
  s.state = 'combat';
  s.hp = 5;
  step(w2, {}, 3);
  assert.ok(!(s.injectT > 0) && !s.stims?.length);
});

test('掉落：傭兵通常有針、精英傭兵幾乎都有、Boss 一定有 1～2 支（續命針主要從 Boss 來）；同一個種子一樣', () => {
  for (const type of ['boss', 'foreman', 'commander', 'director', 'mutant', 'bear', 'mistman']) {
    assert.ok(ENEMIES[type].boss, type);
    assert.equal(NEEDLE_DROPS[type].chance, 1, `${type} 一定有`);
  }
  assert.ok(NEEDLE_DROPS.merc.chance >= 0.5 && NEEDLE_DROPS.elite.chance >= 0.8);
  const share = (mix, id) => NEEDLE_MIX[mix][id] / Object.values(NEEDLE_MIX[mix]).reduce((a, b) => a + b, 0);
  assert.ok(share('boss', 'med_undying') > share('good', 'med_undying') * 3);
  assert.ok(!NEEDLE_MIX.common.med_undying);
  const count = { merc: [0, 0], boss: [0, 0] };
  for (const map of ['forest', 'mine', 'city']) {
    for (const seed of [3, 17, 99]) {
      const a = createWorld(seed, null, { players: 0, map });
      const b = createWorld(seed, null, { players: 0, map });
      const sig = (w) => w.entities.map((e) => (e.carry ?? []).filter((it) => isNeedle(it.id)).map((it) => `${it.id}${it.n}`).join(',')).join('|');
      assert.equal(sig(a), sig(b), '同一個種子一樣');
      for (const e of a.entities) {
        if (e.kind !== 'npc') continue;
        const k = e.type === 'merc' ? 'merc' : ENEMIES[e.type]?.boss ? 'boss' : null;
        if (!k) continue;
        count[k][0]++;
        if ((e.carry ?? []).some((it) => isNeedle(it.id))) count[k][1]++;
      }
    }
  }
  assert.ok(count.merc[0] > 10 && count.merc[1] / count.merc[0] > 0.4, `傭兵 ${count.merc}`);
  assert.ok(count.boss[0] > 3 && count.boss[1] === count.boss[0], `Boss 都有 ${count.boss}`);
});

test('哪裡拿得到：商人賣再生針、鎮痛針（腎上腺素偶爾），其他的不賣；醫療站 2 級做再生針、鎮痛針，3 級做護體針、專注針，續命針做不出來', () => {
  const sold = new Set(STOCK_TABLE.map((s) => s.id));
  for (const id of ['med_regen', 'med_morphine', 'med_adrenaline']) assert.ok(sold.has(id), id);
  for (const id of ['med_guard', 'med_focus', 'med_undying']) assert.ok(!sold.has(id), id);
  assert.equal(MED_RECIPES.med_regen.lv, 2);
  assert.equal(MED_RECIPES.med_morphine.lv, 2);
  assert.equal(MED_RECIPES.med_guard.lv, 3);
  assert.equal(MED_RECIPES.med_focus.lv, 3);
  assert.ok(!MED_RECIPES.med_undying);
  assert.ok(!MED_RECIPES.med_painkiller && !MED_RECIPES.med_tourniquet);
});

test('快捷欄：只能放醫療品、同一種只放一格；拿掉的換成再生針；亂的資料不會出錯', () => {
  assert.deepEqual(cleanQuickbar(['med_guard', 'med_guard', 'nope', '__proto__', 'med_undying']), ['med_guard', null, null, null, 'med_undying']);
  assert.deepEqual(cleanQuickbar('x'), DEFAULT_QUICKBAR);
  assert.deepEqual(cleanQuickbar([1, {}, null]), [null, null, null, null, null]);
});

test('連線：自己身上的針劑、副作用送給自己（亂的不收）；敵人打針、藥效過了的事件檢查過才用', () => {
  const h = new GameHost({ seed: 81, code: '123456', map: 'forest' });
  const msgs = [];
  const sess = h.connect((t) => msgs.push(JSON.parse(t)), () => {});
  h.message(sess, JSON.stringify({ t: 'hello', v: GAME_VERSION, code: '123456', name: '小明' }));
  const w = msgs.find((m) => m.t === 'w');
  const me = h.world.byId.get(w.id);
  const mirror = createMirror(w.seed, w.id, w.mapId);
  inject(h.world, me, 'med_focus');
  me.sides.push({ id: 'med_guard', t: 12 }, { id: 'overdose', t: 9, tick: 0 });
  h.tick();
  applySnapshot(mirror, msgs.at(-1));
  assert.deepEqual(mirror.player.stims.map((s) => s.id), ['med_focus']);
  assert.deepEqual(mirror.player.sides.map((s) => s.id), ['med_guard', 'overdose']);
  assert.equal(stimMul(mirror.player, 'spread'), 0.7, '準星照這個算');
  applySnapshot(mirror, { t: 's', k: 1, tm: 2, e: [], b: [], c: [], ev: [], me: { ...msgs.at(-1).me, inv: undefined, fx: [['__proto__', 5], ['med_bandage', 5], ['med_regen', 'x'], ['med_regen', 1e9], 'junk'], fs: [['overdose', 3], ['nope', 3]] } });
  assert.deepEqual(mirror.player.stims, [{ id: 'med_regen', t: 600 }]);
  assert.deepEqual(mirror.player.sides.map((s) => s.id), ['overdose']);
  const ev = cleanEvents([{ type: 'inject', id: 3, x: 1, y: 2 }, { type: 'inject', id: 3, x: 'a', y: 2 }, { type: 'stimEnd', id: 1, item: 'med_regen' }, { type: 'stimEnd', id: 1, item: 'nope' }], 96, 76);
  assert.deepEqual(ev.map((e) => [e.type, e.item ?? null]), [['inject', null], ['stimEnd', 'med_regen'], ['stimEnd', null]]);
});
