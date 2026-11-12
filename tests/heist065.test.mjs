import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, emptyInput, addPlayer } from '../src/sim/world.js';
import { dealDamage, reviveTime, currentSpread, startReload, DOWNED } from '../src/sim/combat.js';
import { findInteractable } from '../src/sim/containers.js';
import { B } from '../src/sim/tiles.js';
import { WEAPONS, MELEE, AMMO } from '../src/data/items.js';
import { PLAYER, SIM_DT, GAME_VERSION } from '../src/config.js';
import { HEIST, BAGS, DEPLOYS, STARTER, STEALTH, SKILLS, SKILL_TREES, TIER_NEED, MAX_LEVEL, XP, HEIST_LAYOUTS, levelOf, xpNeed, cleanSkills, cleanHeistSave, heistLearn, heistRespec, skillCost, skillPoints, heistLoadout, cleanPick } from '../src/data/heist.js';
import { skillMods, heistOut, heistPen, placeDeploy, addBag, throwBag, soundAlarm, ammoNeeds, objectives } from '../src/sim/heist.js';
import { GameServer } from '../src/net/server.js';
import { createMirror, applySnapshot } from '../src/net/client.js';

// 0.65：搶劫模式的等級、技能樹（四棵樹 × 3 層 × 3 個技能，基本、精通）

// 0.66：搶劫要先戴面具才能碰東西（測試裡的人一開始就戴好）
const addP = (w, opts) => {
  const q = addPlayer(w, opts);
  q.hsMasked = true;
  return q;
};

const step = (w, n = 1, inp = emptyInput()) => {
  for (let i = 0; i < n; i++) stepWorld(w, inp);
};
const secs = (s) => Math.ceil(s / SIM_DT);
const all = (ids, lv = 2) => Object.fromEntries(ids.map((id) => [id, lv]));
// 一棵樹全部精通（18 點）
const fullTree = (tree) => all(SKILL_TREES[tree].map((s) => s.id));
const heist = (map, skills = {}, extra = {}) => {
  const w = createWorld(4242, null, { map, heist: { ...STARTER, ...extra, skills } });
  w.player.hsMasked = true;
  return w;
};
const cop = (w) => w.entities.find((e) => e.kind === 'npc');
const count = (p, id) => p.inv.filter((it) => it.id === id).reduce((n, it) => n + it.n, 0);
const put = (p, x, y, fx = x, fy = y + 1) => {
  p.x = p.px = x;
  p.y = p.py = y;
  p.angle = Math.atan2(fy - y, fx - x);
};

test('等級：經驗值 → 等級（一級 1 個技能點，最高 40 級）', () => {
  assert.deepEqual(levelOf(0), { level: 1, into: 0, need: xpNeed(1) });
  assert.equal(levelOf(xpNeed(1) - 1).level, 1);
  assert.equal(levelOf(xpNeed(1)).level, 2);
  let total = 0;
  for (let l = 1; l < MAX_LEVEL; l++) total += xpNeed(l);
  assert.equal(levelOf(total - 1).level, MAX_LEVEL - 1);
  assert.deepEqual(levelOf(total), { level: MAX_LEVEL, into: 0, need: 0 });
  assert.equal(levelOf(1e12).level, MAX_LEVEL);
  assert.equal(levelOf(-5).level, 1);
  assert.equal(levelOf('x').level, 1);
  assert.equal(Object.keys(SKILLS).length, 36, '四棵樹 × 9 個技能');
  for (const list of Object.values(SKILL_TREES)) assert.deepEqual(list.map((s) => s.tier).sort().join(''), '111222333');
});

test('技能的組合：只收認得的、1～2 級；第 2、3 層要先點夠；總點數有上限；連線送來的照樣檢查', () => {
  assert.deepEqual(cleanSkills({ m_hold: 2, nope: 2, m_aid: 3, toString: 1, __proto__: { x: 1 } }), {}, '第 2 層沒點夠、不認得、3 級都不要');
  assert.deepEqual(cleanSkills({ m_aid: 2, m_bag: 2, m_hold: 1 }), { m_aid: 2, m_bag: 2, m_hold: 1 }, '點了 4 點：第 2 層開了');
  assert.deepEqual(cleanSkills({ m_aid: 2, m_bag: 1, m_hold: 1 }), { m_aid: 2, m_bag: 1 }, '只有 3 點：第 2 層沒開');
  assert.ok(!('m_up' in cleanSkills({ m_aid: 2, m_bag: 2, m_hold: 2, m_save: 2, m_up: 2 })), '9 點：第 3 層沒開');
  assert.ok('m_up' in cleanSkills({ m_aid: 2, m_bag: 2, m_rev: 2, m_hold: 2, m_save: 2, m_up: 2 }), '10 點：第 3 層開了');
  const everything = all(Object.keys(SKILLS));
  assert.equal(skillPoints(cleanSkills(everything)), MAX_LEVEL, '最多 40 點');
  assert.equal(skillPoints(cleanSkills(everything, 5)), 5);
  assert.deepEqual(cleanPick({ skills: everything }).skills, cleanSkills(everything));
  // 存檔：照等級的點數
  const h = cleanHeistSave({ xp: 0, skills: fullTree('enforcer') });
  assert.equal(skillPoints(h.skills), 1, '1 級只有 1 點');
  assert.deepEqual(heistLoadout(h).skills, h.skills);
});

test('學技能：要技能點、要贓款、那一層要開；精通是第二級；重置技能錢全退', () => {
  const h = cleanHeistSave({ cash: 1e6 });
  assert.match(heistLearn(h, 'nope'), /沒有這個技能/);
  assert.equal(heistLearn(h, 'e_sg'), null);
  assert.equal(h.cash, 1e6 - skillCost('e_sg', 1));
  assert.match(heistLearn(h, 'e_sg'), /技能點不夠/, '1 級只有 1 點');
  h.xp = 1e9;
  assert.equal(heistLearn(h, 'e_sg'), null);
  assert.equal(h.skills.e_sg, 2);
  assert.match(heistLearn(h, 'e_sg'), /已經精通/);
  assert.match(heistLearn(h, 'e_heavy'), new RegExp(`先點 ${TIER_NEED[1]} 點`));
  heistLearn(h, 'e_mule');
  heistLearn(h, 'e_mule');
  assert.equal(heistLearn(h, 'e_heavy'), null, '4 點：第 2 層開了');
  const poor = cleanHeistSave({ cash: 100, xp: 1e9 });
  assert.match(heistLearn(poor, 'g_dodge'), /贓款不夠/);
  const spent = 1e6 - h.cash;
  assert.equal(heistRespec(h), spent, '錢全退');
  assert.equal(h.cash, 1e6);
  assert.deepEqual(h.skills, {});
});

test('指揮官的樹：急救包、醫療包、扶人快、倒地撐久、搶救（無敵、護甲）、戰術指揮、不屈、鐵人、包紮', () => {
  const w = heist('heist_bank', fullTree('mastermind'), { cls: 'mastermind' });
  const p = w.player;
  const m = skillMods(p.hsPick.skills);
  assert.equal(count(p, 'med_firstaid'), HEIST.firstAid + 2);
  assert.equal(p.maxHp, PLAYER.hp + 40);
  assert.equal(p.hp, p.maxHp);
  assert.equal(p.hsDownMax, HEIST.downs + 2);
  {
    const t = heist('heist_jewelry', fullTree('mastermind'));
    const q = t.player;
    addP(t, { name: '隊友', heist: STARTER });
    for (let i = 0; i < HEIST.downs + 2; i++) {
      dealDamage(t, q, 1e5, cop(t), WEAPONS.pistol_service);
      assert.ok(q.downed && !q.dead, `第 ${i + 1} 次倒地`);
      q.downed = null;
      q.hp = q.maxHp;
    }
    dealDamage(t, q, 1e5, cop(t), WEAPONS.pistol_service);
    assert.ok(q.dead, '包紮精通：第 6 次才被抓');
  }
  assert.equal(reviveTime(p), DOWNED.revive * HEIST.revive * 0.5);
  placeDeploy(w, p);
  assert.equal(w.hs.deps[0].uses, DEPLOYS.medbag.uses + 4);
  // 倒地撐久；被有「搶救」的人扶起來：無敵、護甲回滿
  const mate = addP(w, { name: '隊友', heist: STARTER });
  mate.hp = 1;
  dealDamage(w, mate, 999, cop(w), WEAPONS.pistol_service);
  assert.ok(mate.downed);
  assert.equal(Math.round(mate.downed.t), DOWNED.time, '隊友沒有堅定');
  p.hp = 1;
  dealDamage(w, p, 999, cop(w), WEAPONS.pistol_service);
  assert.equal(Math.round(p.downed.t), DOWNED.time + m.downTime, '堅定：多撐 30 秒');
  p.downed = null;
  p.hp = p.maxHp;
  put(p, mate.x + 1, mate.y);
  step(w, secs(reviveTime(p) + 0.1), { ...emptyInput(), interactHeld: true });
  assert.ok(!mate.downed);
  assert.equal(mate.hsArmor, mate.hsArmorMax, '精通：護甲回滿');
  dealDamage(w, mate, 999, cop(w), WEAPONS.pistol_service);
  assert.ok(!mate.downed && mate.hp > 0, '剛被扶起來：無敵');
  step(w, secs(m.saveInvuln + 0.1));
  dealDamage(w, mate, 999, cop(w), WEAPONS.pistol_service);
  assert.ok(mate.downed, '5 秒之後就沒有了');
  // 戰術指揮：身邊的人打警察 +10%
  const g = w.entities.find((e) => e.type === 'guard');
  assert.equal(heistOut(w, { ...mate, x: p.x, y: p.y }, g, WEAPONS.pistol_service, {}), 1 + m.aura);
  assert.equal(heistOut(w, { ...mate, x: p.x + 30, y: p.y }, g, WEAPONS.pistol_service, {}), 1, '離太遠沒有');
  // 不屈：倒地 3 秒後 H 自己爬起來（有隊友站著也可以），一局 2 次
  const s = heist('heist_jewelry', fullTree('mastermind'));
  const sp = s.player;
  addP(s, { name: '隊友', heist: STARTER });
  sp.hp = 1;
  dealDamage(s, sp, 999, cop(s), WEAPONS.pistol_service);
  step(s, 1, { ...emptyInput(), healPressed: true });
  assert.ok(sp.downed, '3 秒內不行');
  step(s, secs(3));
  step(s, 1, { ...emptyInput(), healPressed: true });
  assert.ok(!sp.downed, '自己爬起來了');
  assert.equal(sp.hsSelfRev, 1);
  assert.equal(count(sp, 'med_firstaid'), HEIST.firstAid + 2, '不用急救包');
});

test('執法者的樹：霰彈槍、搬運工、彈藥包、重裝、臂力、堅甲、衝撞、破甲、鋼鐵意志', () => {
  const w = heist('heist_bank', fullTree('enforcer'), { armor: 6, primary: 'shotgun_pump' });
  const p = w.player;
  const m = p.hsMods;
  assert.equal(p.hsArmorMax, Math.round(HEIST.armor[6] * HEIST.enforcer * 1.3));
  assert.equal(p.hsSpeed, 1, '重裝精通：重裝護甲走路不會變慢');
  const g = w.entities.find((e) => e.type === 'guard');
  assert.equal(heistOut(w, p, g, WEAPONS.shotgun_pump, {}), 1.3);
  const ghp = g.hp;
  dealDamage(w, g, 10, p, WEAPONS.shotgun_pump);
  assert.ok(Math.abs(ghp - g.hp - 13) < 1e-9, '實際打下去 ×1.3');
  g.hp = ghp;
  assert.equal(heistOut(w, p, { type: 'heavy' }, WEAPONS.pistol_service, {}), 2, '破甲：打重裝特警 ×2');
  assert.equal(heistOut(w, p, g, WEAPONS.shotgun_pump, { blast: true }), 1, '爆炸不算');
  const need = ammoNeeds(p);
  assert.equal(need.get('ammo_12g') + need.get('ammo_12g_ap'), Math.round(Math.max(HEIST.reserve.primary[0], WEAPONS.shotgun_pump.mag * HEIST.mags) * 1.25), '子彈 +25%');
  placeDeploy(w, p);
  assert.equal(w.hs.deps[0].uses, DEPLOYS.ammobag.uses + 4);
  // 搬運工：金條背著也能跑、變慢減半；臂力：丟遠一倍
  put(p, 40.5, 20.5); // 大廳（不在車旁邊：不然一背起來就搬上車了）
  const b = addBag(w, 'gold', p.x, p.y);
  b.carrier = p.id;
  p.hsBag = b.id;
  step(w, 1);
  assert.ok(!p.hsNoSprint);
  assert.equal(p.hsSpeed, 1 - (1 - BAGS.gold.speed) * 0.5);
  throwBag(w, p, 40.5, 0);
  assert.equal(b.fly, BAGS.gold.throw * 2);
  // 鋼鐵意志：護甲打光的那一下不扣血
  p.hsArmor = 10;
  dealDamage(w, p, 100 / HEIST.copDmg, cop(w), WEAPONS.pistol_service);
  assert.equal(p.hp, p.maxHp);
  dealDamage(w, p, 20 / HEIST.copDmg, cop(w), WEAPONS.pistol_service);
  assert.equal(p.hp, p.maxHp - 20, '護甲已經是 0：照扣');
  // 衝撞：跑步撞到警察
  soundAlarm(w);
  g.frozen = true;
  put(p, g.x - 1.2, g.y, g.x, g.y);
  p.hp = p.maxHp = 1e6;
  const hp = g.hp;
  step(w, secs(0.5), { ...emptyInput(), moveX: 1, sprint: true });
  assert.ok(g.blindT > 1, '撞暈了');
  assert.ok(g.hp < hp, '精通：扣血');
  assert.ok(m.shoveDmg > 0);
});

test('技術員的樹：鑽頭改裝、步槍、砲塔改裝、自動修復、多帶部署物、穿甲彈、炸藥、彈藥專家、哨戒大師', () => {
  const w = heist('heist_bank', fullTree('technician'), { cls: 'technician', primary: 'rifle_ar' });
  const p = w.player;
  const g = w.entities.find((e) => e.type === 'guard');
  assert.equal(heistOut(w, p, g, WEAPONS.rifle_ar, {}), 1.2);
  assert.equal(heistPen(p, WEAPONS.pistol_service), 1, '精通：所有的槍穿甲 +1');
  assert.equal(heistPen(p, WEAPONS.rifle_ar), 1);
  assert.equal(heistPen({ hsMods: { penRifle: 1 } }, WEAPONS.pistol_service), 0, '基本：只有步槍');
  {
    const n = w.bullets.length;
    step(w, 1, { ...emptyInput(), firePressed: true, aimX: p.x + 5, aimY: p.y });
    const b = w.bullets[n];
    assert.equal(b.pen, AMMO[p.weapons[0].ammoId].pen + 1, '開槍：穿甲 +1');
  }
  assert.equal(currentSpread(p, WEAPONS.rifle_ar, false, false), currentSpread({ ...p, hsSpread: 1 }, WEAPONS.rifle_ar, false, false) * 0.8);
  p.weapons[0].mag = 0;
  startReload(w, p);
  assert.ok(Math.abs(p.reloadT - WEAPONS.rifle_ar.reload * 0.7) < 1e-6, '換彈快 30%');
  assert.equal(count(p, 'throw_frag'), HEIST.grenades + 2);
  // 多帶部署物：三台砲塔；砲塔改裝、哨戒大師
  assert.equal(p.hsDepN, 3);
  for (let i = 0; i < 3; i++) placeDeploy(w, p);
  assert.equal(w.hs.deps.length, 3);
  assert.equal(p.hsDep, null);
  placeDeploy(w, p); // 0.72：放完了，站在自己的砲塔旁邊按 B 是收回來
  assert.equal(w.hs.deps.length, 2);
  assert.equal(p.hsDep, 'sentry');
  placeDeploy(w, p);
  assert.equal(w.hs.deps.length, 3);
  const k = w.hs.deps[0];
  assert.equal(k.ammo, DEPLOYS.sentry.ammo * 2);
  assert.equal(k.dmgMul, 1 + 0.3 + 0.5);
  assert.equal(k.turnMul, 2);
  assert.equal(k.rangeMul, 1.3);
  // 鑽頭：快、少卡一次、卡住 10 秒自己修好
  const d = w.hs.drills[0];
  for (const t of d.tiles) void t;
  let door = null;
  for (let y = 0; y < w.map.h && !door; y++) for (let x = 0; x < w.map.w && !door; x++) if (w.map.getBlock(x, y) === B.CARDDOOR) door = { x, y };
  // 炸藥專家：沒有門禁卡也能炸開（按住 E 1.5 秒）
  put(p, door.x + 1.5, door.y + 0.5, door.x, door.y + 0.5);
  assert.equal(findInteractable(w, p)?.kind, 'hsc4');
  step(w, secs(1.6), { ...emptyInput(), interactHeld: true });
  assert.equal(w.map.getBlock(door.x, door.y), B.DOOR_OPEN, '炸開了');
  assert.ok(w.hs.alarm);
  put(p, d.x, d.y + 0.8, d.x, d.y - 1);
  const L0 = HEIST_LAYOUTS.heist_bank;
  const int = w.hs.rng.int;
  w.hs.rng.int = (a, b) => (a === L0.drill.jams[0] && b === L0.drill.jams[1] ? b : int.call(w.hs.rng, a, b));
  step(w, secs(1.6), { ...emptyInput(), interactHeld: true });
  w.hs.rng.int = int;
  assert.ok(d.placed);
  assert.equal(d.jams.length, L0.drill.jams[1] - 1, '少卡一次');
  const L = HEIST_LAYOUTS.heist_bank;
  assert.equal(Math.round(d.need), Math.round(L.drill.time / HEIST.drill / 1.25));
  assert.ok(d.jams.length <= L.drill.jams[1] - 1, '少卡一次');
  p.hp = p.maxHp = 1e6;
  d.jams = [d.t + 0.1];
  step(w, secs(0.3));
  assert.ok(d.jam);
  step(w, secs(10.2));
  assert.ok(!d.jam, '10 秒後自己修好');
});

test('幽靈的樹：靈巧、躲藏、消音、衝刺、刀鋒、呼叫器、幻影、干擾大師、致命', () => {
  const w = heist('heist_bank', fullTree('ghost'), { cls: 'ghost', armor: 1 });
  const p = w.player;
  const g = w.entities.find((e) => e.type === 'guard');
  assert.equal(heistOut(w, p, g, WEAPONS.smg_silenced, {}), 1.4, '消音的槍');
  assert.equal(heistOut(w, p, g, WEAPONS.smg_worn, {}), 1, '不是消音的');
  assert.equal(heistOut(w, p, g, MELEE.melee_knife, { melee: true }), 3, '刀鋒 ×3');
  assert.equal(p.sprintMul, 1.2);
  assert.equal(p.staminaMax, PLAYER.staminaMax);
  assert.equal(p.detectMul, 0.5, '躲藏：被發現的速度慢一半');
  assert.equal(p.hsMods.pagerFast, 0.5, '呼叫器：回呼叫器、綁人快一半');
  assert.equal(p.hsMods.pagers, 2);
  // 閃避：幽靈 10% + 靈巧 10%
  let r = 0.19;
  w.rng.float = () => r;
  dealDamage(w, p, 10, cop(w), WEAPONS.pistol_service);
  assert.equal(p.hsArmor, p.hsArmorMax, '0.19 < 20%：閃過');
  r = 0.21;
  dealDamage(w, p, 10, cop(w), WEAPONS.pistol_service);
  assert.ok(p.hsArmor < p.hsArmorMax, '0.21：沒閃過');
  delete w.rng.float;
  // 幻影：早 1.5 秒開始回
  p.hsArmor = 0;
  p.hsHurtAt = w.time;
  step(w, secs(HEIST.regenDelay - 1.5 + 0.1));
  assert.ok(p.hsArmor > 0);
  // 干擾大師
  placeDeploy(w, p);
  const k = w.hs.deps[0];
  assert.equal(k.t, DEPLOYS.ecm.dur + 12);
  assert.equal(k.radius, DEPLOYS.ecm.radius * 1.5);
  // 致命：爆頭機率
  const before = w.bullets.length;
  step(w, 1, { ...emptyInput(), firePressed: true, aimX: p.x + 5, aimY: p.y });
  const b = w.bullets[before];
  assert.ok(b && b.hs >= 0.2, `爆頭機率 +20%：${b?.hs}`);
});

const CODE = '656565';
test('連線：帶的技能房主照樣檢查（亂送的拿掉）；部署物幾個、最多倒地幾次、自己爬起來幾次送給自己；結局送經驗值', () => {
  const srv = new GameServer({ seed: 9, code: CODE });
  const open = (first) => {
    const c = { inbox: [] };
    c.link = srv.connect((t) => c.inbox.push(JSON.parse(t)), () => {});
    c.say = (m) => srv.message(c.link, JSON.stringify(m));
    c.last = (t) => [...c.inbox].reverse().find((m) => m.t === t);
    c.say(first);
    return c;
  };
  const skills = { ...fullTree('mastermind'), ...fullTree('technician'), ...fullTree('enforcer') };
  const a = open({ t: 'hello', v: GAME_VERSION, code: CODE, name: '房長', room: 'heist_jewelry', heist: { ...STARTER, cls: 'technician', skills } });
  srv.tick();
  a.say({ t: 'start' });
  const room = srv.rooms.get('heist_jewelry');
  const pa = a.link.sess.player;
  assert.equal(skillPoints(pa.hsPick.skills), MAX_LEVEL, '最多 40 點');
  assert.deepEqual(pa.hsPick.skills, cleanSkills(skills));
  for (let i = 0; i < 2; i++) srv.tick();
  const w = a.last('w');
  const mirror = createMirror(w.seed, w.id, w.mapId);
  const snap = a.last('s');
  applySnapshot(mirror, snap);
  assert.equal(mirror.player.hsDepN, pa.hsDepN);
  assert.equal(mirror.player.hsDownMax, pa.hsDownMax);
  assert.equal(mirror.player.hsSelfRev, pa.hsSelfRev);
  applySnapshot(mirror, { ...snap, me: { ...snap.me, hdn: 99, hdm: -4, hsv: 'x', hsr: 0.01 } });
  assert.deepEqual([mirror.player.hsDepN, mirror.player.hsDownMax, mirror.player.hsSelfRev, mirror.player.hsSpread], [9, 0, 0, 0.5], '只收合理的範圍');
  // 結局：經驗值
  room.world.hs.secured.jewel = 3;
  room.world.hs.wave = 3;
  room.world.hs.survived = 2; // 第 3 波打到一半：撐過 2 波
  const z = room.world.hs.van.zone;
  Object.assign(pa, { x: z.x0 + 1.5, px: z.x0 + 1.5, y: z.y0 + 1.5, py: z.y0 + 1.5 });
  for (let i = 0; i < 160; i++) srv.tick();
  assert.equal(pa.result.xp, 3 * XP.bag + 2 * XP.wave + XP.win.heist_jewelry + STEALTH.xp, '沒響警報：多潛入的經驗');
  const end = [...a.inbox].reverse().find((m) => m.t === 's' && m.me?.res);
  applySnapshot(mirror, end);
  assert.equal(mirror.player.result.xp, pa.result.xp);
  applySnapshot(mirror, { ...end, me: { ...end.me, res: { heist: true, won: true, pay: 1, xp: 1e9 } } });
  assert.equal(mirror.player.result.xp, 1e6);
});

test('審查修正：自己爬起來不算搶救；不屈被抓回來不會補；步槍專家只有步槍類；衝撞不吃刀鋒；撐過的波數才算經驗；炸開門也算完成', () => {
  const both = { ...fullTree('mastermind'), ...fullTree('ghost') };
  const w = heist('heist_bank', cleanSkills(both));
  const p = w.player;
  assert.ok(p.hsMods.saveInvuln && p.hsSelfRev > 0);
  addP(w, { name: '隊友', heist: STARTER });
  p.hp = 1;
  dealDamage(w, p, 999, cop(w), WEAPONS.pistol_service);
  step(w, secs(3.1));
  step(w, 1, { ...emptyInput(), healPressed: true });
  assert.ok(!p.downed);
  assert.ok(!((p.hsInvuln ?? 0) > w.time), '自己爬起來：沒有無敵');
  // 被抓回來：不屈不會補
  const left = p.hsSelfRev;
  p.hsDowns = p.hsDownMax;
  dealDamage(w, p, 1e5, cop(w), WEAPONS.pistol_service);
  assert.ok(p.dead);
  soundAlarm(w);
  Object.assign(w.hs, { phase: 'assault', wave: 1, timer: 0.01 });
  step(w, 2);
  assert.ok(!p.dead);
  assert.equal(p.hsSelfRev, left, '不會補回來');
  assert.equal(w.hs.survived, 1, '撐過 1 波');
  // 步槍專家：只有步槍類
  const t = heist('heist_bank', fullTree('technician'));
  const tp = t.player;
  assert.equal(currentSpread(tp, WEAPONS.pistol_service, false, false), currentSpread({ ...tp, hsSpread: 1 }, WEAPONS.pistol_service, false, false), '手槍不算');
  assert.ok(currentSpread(tp, WEAPONS.rifle_ar, false, false) < currentSpread({ ...tp, hsSpread: 1 }, WEAPONS.rifle_ar, false, false));
  // 衝撞 + 刀鋒：照樣扣 30
  const e = heist('heist_bank', cleanSkills({ ...fullTree('enforcer'), ...fullTree('ghost') }));
  const ep = e.player;
  assert.ok(ep.hsMods.melee && ep.hsMods.shoveDmg);
  soundAlarm(e);
  const g = e.entities.find((q) => q.type === 'guard');
  g.frozen = true;
  g.hp = 1000;
  put(ep, g.x - 1.2, g.y, g.x, g.y);
  ep.hp = ep.maxHp = 1e6;
  step(e, secs(0.5), { ...emptyInput(), moveX: 1, sprint: true });
  assert.equal(g.hp, 1000 - ep.hsMods.shoveDmg, '衝撞不吃刀鋒');
  // 炸開門禁門：目標清單打勾
  const c = heist('heist_bank', fullTree('technician'));
  for (let y = 0; y < c.map.h; y++) for (let x = 0; x < c.map.w; x++) if (c.map.getBlock(x, y) === B.CARDDOOR) c.map.setBlock(x, y, B.DOOR_OPEN);
  assert.deepEqual(objectives(c)[0], ['門禁門炸開了', true]);
});

test('審查修正：加入的人看得到炸藥專家的提示；部署物的次數、子彈、範圍照技能收', () => {
  const srv = new GameServer({ seed: 9, code: CODE });
  const inbox = [];
  const link = srv.connect((t) => inbox.push(JSON.parse(t)), () => {});
  srv.message(link, JSON.stringify({ t: 'hello', v: GAME_VERSION, code: CODE, name: '房長', room: 'heist_bank', heist: { ...STARTER, cls: 'mastermind', skills: { ...fullTree('technician'), ...fullTree('mastermind') } } }));
  srv.tick();
  srv.message(link, JSON.stringify({ t: 'start' }));
  const room = srv.rooms.get('heist_bank');
  const pa = link.sess.player;
  pa.hsMasked = true;
  placeDeploy(room.world, pa);
  for (let i = 0; i < 2; i++) srv.tick();
  const w = inbox.find((m) => m.t === 'w');
  const mirror = createMirror(w.seed, w.id, w.mapId);
  applySnapshot(mirror, [...inbox].reverse().find((m) => m.t === 's'));
  assert.equal(mirror.hs.deps[0].uses, DEPLOYS.medbag.uses + 4, '醫療包 8 次');
  assert.equal(mirror.hs.deps[0].max, DEPLOYS.medbag.uses + 4);
  // 門禁門前面：加入的人的提示是炸藥
  let door = null;
  for (let y = 0; y < mirror.map.h && !door; y++) for (let x = 0; x < mirror.map.w && !door; x++) if (mirror.map.getBlock(x, y) === B.CARDDOOR) door = { x, y };
  const me = mirror.player;
  put(me, door.x + 1.5, door.y + 0.5, door.x, door.y + 0.5);
  assert.equal(findInteractable(mirror, me)?.kind, 'hsc4');
});
