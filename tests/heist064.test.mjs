import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, emptyInput, addPlayer } from '../src/sim/world.js';
import { dealDamage, finishDowned, reviveTime, DOWNED } from '../src/sim/combat.js';
import { findPath } from '../src/sim/pathfind.js';
import { findInteractable } from '../src/sim/containers.js';
import { B } from '../src/sim/tiles.js';
import { WEAPONS, ITEMS } from '../src/data/items.js';
import { HEIST, BAGS, ARMORY, STARTER, DEPLOYS, HEIST_LAYOUTS, HEIST_MAPS, STEALTH, cleanPick, cleanHeistSave, heistBuy, heistEquip } from '../src/data/heist.js';
import { soundAlarm, ammoNeeds, refillAmmo, addBag, throwBag, placeDeploy, securedCount, securedValue, inZone, heistPay, policeCap, objectives } from '../src/sim/heist.js';
import { newProfile, sanitizeProfile } from '../src/sim/profile.js';
import { GameServer } from '../src/net/server.js';
import { createMirror, applySnapshot, cleanRooms } from '../src/net/client.js';
import { cleanEvents } from '../src/net/events.js';
import { GAME_VERSION, SIM_DT, SIM_HZ } from '../src/config.js';

// 0.64：搶劫模式（像 Payday）：銀樓、銀行，職業、武器庫、護甲條、倒地被捕、警察一波一波、鑽頭、贓款袋、逃亡車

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
const heist = (map = 'heist_bank', pick = {}, seed = 4242) => {
  const w = createWorld(seed, null, { map, heist: { ...STARTER, ...pick } });
  w.player.hsMasked = true;
  return w;
};
const cop = (w) => w.entities.find((e) => e.kind === 'npc') ?? { id: -5, kind: 'npc', name: '警察', x: 0, y: 0 };
// dmg：打到玩家的傷害（警察的子彈先 × copDmg，這裡先除回去）
const shoot = (w, p, dmg) => dealDamage(w, p, dmg / HEIST.copDmg, cop(w), WEAPONS.pistol_service);
// 站到 (x, y)，面向 (fx, fy)
const put = (p, x, y, fx = x, fy = y + 1) => {
  p.x = p.px = x;
  p.y = p.py = y;
  p.angle = Math.atan2(fy - y, fx - x);
};
const hold = (w, n) => step(w, n, { ...emptyInput(), interactHeld: true });
const press = (w) => step(w, 1, { ...emptyInput(), interactPressed: true, interactHeld: true });

test('兩張地圖：出生在逃亡車旁邊；車走得到大門、警察進來的地方；金庫、保險櫃要鑽開才進得去', () => {
  for (const id of HEIST_MAPS) {
    for (const seed of [1, 2, 3, 77]) {
      const w = heist(id, {}, seed);
      const p = w.player;
      const L = HEIST_LAYOUTS[id];
      assert.ok(!w.map.isSolid(Math.floor(p.x), Math.floor(p.y)), `${id} 出生點空著`);
      assert.ok(inZone(w.hs, p.x, p.y), '出生在車旁邊（上車的範圍裡）');
      const from = [Math.floor(p.x), Math.floor(p.y)];
      for (const [x, y] of L.police) assert.ok(findPath(w.map, Math.floor(x), Math.floor(y), ...from, 40000), `${id} 警察從 ${x},${y} 走得到車`);
      const d = w.hs.drills[0];
      assert.ok(findPath(w.map, ...from, Math.floor(d.x), Math.floor(d.y), 40000) || Boolean(w.hs.card), '銀樓：走得到保險櫃前面');
      if (w.hs.card && !L.lockers) { // 銀行、公司大樓（0.67）：門禁門後面的金庫、資料室（警察局的門禁門後面是證物室：heist068）
        assert.equal(findPath(w.map, ...from, Math.floor(d.x), Math.floor(d.y), 40000), null, '銀行：金庫走廊要門禁卡');
        const k = w.hs.card;
        assert.ok(findPath(w.map, ...from, Math.floor(k.x), Math.floor(k.y), 40000), '走得到門禁卡');
        if (L.money) assert.ok(w.hs.bags.length >= L.money[0] + L.gold[0] && w.hs.bags.length <= L.money[1] + L.gold[1], '金庫裡的袋子');
        if (L.data) assert.ok(w.hs.bags.length >= L.data[0] && w.hs.bags.length <= L.data[1] && w.hs.bags.every((b) => b.kind === 'data'), '資料室裡的硬碟');
        const bag = w.hs.bags[0];
        assert.equal(findPath(w.map, ...from, Math.floor(bag.x), Math.floor(bag.y), 40000), null, '金庫關著');
        // 打開門禁門、鑽開金庫：每一袋都搬得到車上
        for (let y = 0; y < w.map.h; y++) for (let x = 0; x < w.map.w; x++) if (w.map.getBlock(x, y) === B.CARDDOOR) w.map.setBlock(x, y, B.DOOR_OPEN);
        for (const t of d.tiles) w.map.setBlock(t.x, t.y, B.NONE);
        for (const b of w.hs.bags) assert.ok(findPath(w.map, Math.floor(b.x), Math.floor(b.y), ...from, 40000), '袋子搬得到車上');
      }
    }
  }
});

test('存檔：搶劫的贓款、武器庫分開存；壞掉的資料、沒買的東西換回一開始的', () => {
  const p = newProfile();
  assert.equal(p.heist.cash, 0);
  assert.deepEqual(p.heist.pick, STARTER);
  assert.ok(p.heist.guns.includes(STARTER.primary) && p.heist.guns.includes(STARTER.secondary), '一開始就有免費的槍');
  const bad = cleanHeistSave({ cash: -5, guns: ['rifle_mil', 'nope', 7], armor: [6, 9, 'x'], pick: { primary: 'rifle_dmr', secondary: 'zw_raygun', armor: 5, cls: '__proto__' }, runs: 2.5 });
  assert.equal(bad.cash, 0);
  assert.ok(bad.guns.includes('rifle_mil') && !bad.guns.includes('nope'));
  assert.deepEqual(bad.armor, [1, 2, 6]);
  assert.deepEqual(bad.pick, { primary: STARTER.primary, secondary: STARTER.secondary, armor: STARTER.armor, cls: STARTER.cls, throw: '' }, '沒買的不能帶');
  const back = sanitizeProfile(JSON.parse(JSON.stringify({ ...p, heist: { ...p.heist, cash: 12345 } })));
  assert.equal(back.heist.cash, 12345, '存檔讀回來');
  // 買、帶
  const h = cleanHeistSave({ cash: 30000 });
  assert.match(heistBuy(h, 'primary', 'rifle_ar'), /要 10 級/, '0.65：武器庫要等級');
  h.xp = 1e6; // 滿級
  assert.match(heistBuy(h, 'primary', 'rifle_mil'), /贓款不夠/);
  assert.equal(heistBuy(h, 'primary', 'rifle_ar'), null);
  assert.equal(h.cash, 30000 - ARMORY.primary.rifle_ar);
  assert.equal(h.pick.primary, 'rifle_ar', '買了就帶著');
  assert.match(heistBuy(h, 'primary', 'rifle_ar'), /已經有了/);
  assert.match(heistEquip(h, 'primary', 'rifle_battle'), /還沒有/);
  assert.match(heistEquip(h, 'secondary', 'rifle_ar'), /還沒有這把槍/, '主武器不能放副武器');
  assert.equal(heistEquip(h, 'armor', 0), null, '可以不穿');
  assert.match(heistEquip(h, 'armor', 5), /還沒有/);
  assert.equal(heistEquip(h, 'cls', 'ghost'), null);
  assert.match(heistEquip(h, 'cls', 'toString'), /沒有這個職業/);
});

test('帶進去的：武器庫選的兩把槍、任務給的穿甲彈（霰彈槍鹿彈＋獨頭彈）、急救包、手榴彈；職業、護甲條、走路的速度', () => {
  assert.deepEqual(cleanPick({ primary: 'zw_raygun', armor: 9, cls: 1 }), { ...STARTER, skills: {} });
  const w = heist('heist_jewelry', { primary: 'shotgun_police', secondary: 'pistol_45', armor: 4, cls: 'enforcer' });
  const p = w.player;
  assert.deepEqual(p.weapons.map((g) => g.id), ['shotgun_police', 'pistol_45']);
  const need = ammoNeeds(p);
  assert.ok(need.get('ammo_12g') > 0 && need.get('ammo_12g_ap') > 0, '鹿彈、獨頭彈各一半');
  assert.equal(p.weapons[1].ammoId, 'ammo_45_ap', '手槍用穿甲彈');
  for (const [id, n] of need) assert.equal(p.inv.filter((it) => it.id === id).reduce((s, it) => s + it.n, 0), n, `${id} 補滿`);
  assert.equal(p.inv.find((it) => it.id === 'med_firstaid').n, HEIST.firstAid);
  assert.equal(p.inv.find((it) => it.id === 'throw_frag').n, HEIST.grenades);
  assert.equal(p.hsArmorMax, Math.round(HEIST.armor[4] * HEIST.enforcer), '執法者的護甲條多 20%');
  assert.equal(p.hsDep, 'ammobag');
  assert.ok(p.hsSpeed < 1, '4 級防彈衣比較重');
  assert.equal(p.armor, null, '防彈衣不是物品（護甲條）');
  assert.equal(p.canBleed, false);
  assert.equal(refillAmmo(w, p, 1), 0, '滿的不會再加');
  p.inv = p.inv.filter((it) => it.id !== 'ammo_45_ap');
  assert.equal(refillAmmo(w, p, HEIST.pickupFrac), Math.ceil(need.get('ammo_45_ap') * HEIST.pickupFrac), '子彈盒補 25%');
  assert.equal(reviveTime({ hsClass: 'mastermind' }), DOWNED.revive * HEIST.revive, '指揮官扶人快一倍');
});

test('護甲條：先扣護甲、3 秒沒被打到回滿；血不會回；沒有流血、骨折、爆頭；隊友打不到；幽靈有機會閃過', () => {
  const w = heist();
  const p = w.player;
  const max = p.hsArmorMax;
  shoot(w, p, max - 5);
  assert.equal(p.hp, p.maxHp, '護甲擋住');
  shoot(w, p, 25);
  assert.equal(p.hp, p.maxHp - 20, '護甲打光了才扣血');
  assert.ok(!p.bleeding && !p.fracture);
  step(w, secs(HEIST.regenDelay - 0.2));
  assert.equal(p.hsArmor, 0, '還沒回');
  step(w, secs(HEIST.regenTime + 0.4));
  assert.equal(p.hsArmor, max, '回滿');
  assert.equal(p.hp, p.maxHp - 20, '血不會回');
  assert.equal(p.noHead, true, '沒有爆頭');
  const mate = addP(w, { name: '隊友', heist: STARTER });
  const raw = p.hsArmor;
  dealDamage(w, p, 10, cop(w), WEAPONS.pistol_service);
  assert.equal(p.hsArmor, raw - 10 * HEIST.copDmg, '警察打玩家的傷害 × copDmg');
  const before = p.hsArmor;
  dealDamage(w, p, 50, mate, WEAPONS.pistol_service);
  assert.equal(p.hsArmor, before, '隊友打不到');
  const g = heist('heist_bank', { cls: 'ghost' });
  const gp = g.player;
  g.rng.float = () => 0;
  shoot(g, gp, 30);
  assert.equal(gp.hsArmor, gp.hsArmorMax, '幽靈閃過');
  assert.ok(g.events.some((e) => e.type === 'hsDodge'));
});

test('倒地 3 次之後再倒就被捕；醫療包補滿生命、倒地次數歸零；單人倒地用急救包自己爬起來；倒地的人打不到', () => {
  const w = heist();
  const p = w.player;
  const mate = addP(w, { name: '隊友', heist: { ...STARTER, cls: 'mastermind' } });
  for (let i = 1; i <= HEIST.downs; i++) {
    shoot(w, p, 999);
    assert.ok(p.downed && !p.dead, `第 ${i} 次倒地`);
    assert.equal(p.hsDowns, i);
    shoot(w, p, 999);
    assert.ok(p.downed && !p.dead, '倒地的人打不到');
    p.downed = null;
    p.hp = p.maxHp;
  }
  shoot(w, p, 999);
  assert.ok(p.dead && !p.downed, '第 4 次直接被捕');
  assert.equal(p.result, null, '被捕不是結束（等喘息回來）');
  // 醫療包
  put(mate, w.hs.spawns[0].x, w.hs.spawns[0].y);
  w.player = mate;
  mate.hsDowns = 2;
  mate.hp = 40;
  placeDeploy(w, mate);
  assert.equal(w.hs.deps.length, 1);
  assert.equal(mate.hsDep, null, '一局一個');
  placeDeploy(w, mate);
  assert.equal(w.hs.deps.length, 1);
  press(w);
  assert.equal(mate.hp, mate.maxHp);
  assert.equal(mate.hsDowns, 0);
  assert.equal(w.hs.deps[0].uses, DEPLOYS.medbag.uses - 1);
  // 單人：倒地、沒有人會來扶也不會馬上被捕；H 用急救包站起來
  const s = heist('heist_jewelry');
  const sp = s.player;
  shoot(s, sp, 999);
  step(s, 30);
  assert.ok(sp.downed && !sp.dead, '單人倒地不會馬上被捕');
  step(s, 1, { ...emptyInput(), healPressed: true });
  assert.ok(!sp.downed && !sp.dead, '自己爬起來');
  assert.equal(sp.inv.find((it) => it.id === 'med_firstaid').n, HEIST.firstAid - 1);
  // 單人倒地太久：被捕 → 任務失敗
  shoot(s, sp, 999);
  step(s, secs(DOWNED.time + 0.5));
  assert.ok(sp.dead);
  assert.equal(s.hs.over?.won, false, '單人被捕：失敗');
  assert.equal(sp.result.pay, 0);
});

test('警報：開槍有人聽到就響（0.66）、保全看到人會響；響了之後警察幾秒後到，一波一波（喘息的時候被捕的人回來，在隊友旁邊）', () => {
  const w = heist();
  const p = w.player;
  assert.equal(w.hs.phase, 'calm');
  step(w, 30);
  assert.equal(w.hs.phase, 'calm', '安靜的時候不會自己響');
  step(w, 1, { ...emptyInput(), firePressed: true, fireHeld: true, aimX: p.x + 3, aimY: p.y });
  step(w, 1);
  assert.equal(w.hs.alarm, false, '在車旁邊開槍：裡面的人聽不到');
  put(p, 30.5, 25.5); // 大廳
  step(w, 10, { ...emptyInput(), firePressed: true, fireHeld: true, aimX: p.x + 3, aimY: p.y });
  step(w, 1);
  assert.equal(w.hs.alarm, true, '大廳開槍：有人聽到就響');
  assert.equal(w.hs.why, 'gun');
  assert.equal(w.hs.phase, 'arrive');
  assert.ok(w.entities.filter((e) => e.type === 'guard').every((e) => e.police), '保全也開始找人');
  p.hp = p.maxHp = 1e6; // 測試：不要死
  const mate = addP(w, { name: '隊友', heist: STARTER });
  mate.hp = mate.maxHp = 1e6;
  step(w, secs(HEIST_LAYOUTS.heist_bank.alarm + 0.1));
  assert.equal(w.hs.phase, 'assault');
  assert.equal(w.hs.wave, 1);
  step(w, secs(20));
  const police = w.entities.filter((e) => e.police && !e.dead && e.type !== 'guard');
  assert.ok(police.length >= 2, `警察來了：${police.length}`); // 0.74：保全多一個（看監視器的），上限裡保全占的多一個
  assert.ok(police.length <= policeCap(1, 2), '不會超過上限');
  assert.ok(police.every((e) => e.state === 'chase' || e.state === 'combat' || e.state === 'search' || e.state === 'hold'), '警察一直找玩家（0.71：靠近了就架槍）');
  step(w, secs(40));
  const many = w.entities.filter((e) => e.police && !e.dead && !e.sniper).length; // 上限也算警報響了之後變成警察的保全
  assert.equal(many, policeCap(1, 2), `沒人打警察：補到上限就停（${many}）`);
  // 隊友被捕：喘息的時候回來
  mate.hp = 1;
  mate.hsDowns = HEIST.downs;
  shoot(w, mate, 999);
  assert.ok(mate.dead);
  w.hs.timer = 0.01;
  step(w, 2);
  assert.equal(w.hs.phase, 'break');
  assert.ok(!mate.dead, '回來了');
  assert.ok(Math.hypot(mate.x - p.x, mate.y - p.y) < 4, '在隊友旁邊');
  assert.equal(mate.hsDowns, 0);
  assert.equal(mate.hsDep, null, '部署物不會再給一次');
  const n = w.entities.filter((e) => e.police && !e.dead).length;
  step(w, secs(10));
  assert.ok(w.entities.filter((e) => e.police && !e.dead).length <= n, '喘息的時候不會再來新的');
  // 保全看到人也會響
  const g = heist('heist_jewelry');
  const guard = g.entities.find((e) => e.type === 'guard' && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => !g.map.isSolid(Math.floor(e.x + dx * 1.2), Math.floor(e.y + dy * 1.2))));
  const [dx, dy] = [[1, 0], [-1, 0], [0, 1], [0, -1]].find(([ax, ay]) => !g.map.isSolid(Math.floor(guard.x + ax * 1.2), Math.floor(guard.y + ay * 1.2)));
  guard.frozen = true; // 站著不動（貼身的人背後也察覺得到）
  put(g.player, guard.x + dx * 1.2, guard.y + dy * 1.2);
  guard.frozen = false;
  step(g, secs(3));
  assert.ok(g.hs.alarm, '保全看到人就響');
});

test('贓款袋：撿起來背著（走得慢、金條不能跑）、G 丟出去（牆擋住、櫃台飛得過去）；背著走進車旁邊、丟進去都算搬上車；倒地會掉', () => {
  const w = heist();
  const p = w.player;
  const z = w.hs.van.zone;
  put(p, 30.5, 25.5, 30.5, 27.5); // 大廳
  const b = addBag(w, 'gold', 30.5, 26.4);
  const y0 = p.y;
  assert.equal(findInteractable(w, p)?.kind, 'hsbag');
  press(w);
  assert.equal(p.hsBag, b.id);
  step(w, 2);
  assert.ok(p.hsSpeed < 0.7 && p.hsNoSprint, '金條很重');
  const walk = (q, sprint = false) => {
    const x0 = q.x;
    step(w, secs(0.5), { ...emptyInput(), moveX: 1, sprint });
    const d = q.x - x0;
    put(q, x0, q.y, q.x, q.y + 1);
    q.vx = q.vy = 0;
    return d;
  };
  const slow = walk(p);
  const slowRun = walk(p, true);
  const bagOff = p.hsBag;
  p.hsBag = null;
  b.carrier = null;
  step(w, 1);
  const fast = walk(p);
  assert.ok(slow < fast * 0.75, `背著金條走得慢：${slow.toFixed(2)} / ${fast.toFixed(2)}`);
  assert.ok(Math.abs(slowRun - slow) < 0.05, '背著金條按 Shift 也跑不起來');
  b.carrier = p.id;
  p.hsBag = bagOff;
  step(w, 1);
  assert.equal(b.x, p.x, '袋子跟著人');
  // 丟：往北丟（最遠 throw 格）
  step(w, 1, { ...emptyInput(), throw: 'frag', aimX: p.x, aimY: p.y - 10 });
  assert.equal(p.hsBag, null);
  assert.equal(p.inv.find((it) => it.id === 'throw_frag').n, HEIST.grenades, '背著袋子的時候 G 不會丟手榴彈');
  step(w, secs(1));
  assert.ok(Math.abs(y0 - b.y - BAGS.gold.throw) < 0.3, `飛了 ${BAGS.gold.throw} 格：${y0 - b.y}`);
  assert.ok(!w.map.isSolid(Math.floor(b.x), Math.floor(b.y)), '不會停在擋路的格子上');
  // 櫃台（大廳和員工區中間）飛得過去
  const j = addBag(w, 'jewel', 0, 0);
  j.carrier = p.id;
  p.hsBag = j.id;
  put(p, 40.5, 20.5);
  throwBag(w, p, 40.5, 10);
  step(w, secs(1));
  assert.equal(w.map.getBlock(40, 18), B.TELLER); // 0.70 大理石櫃台
  assert.ok(j.y < 18 && !w.map.isSolid(Math.floor(j.x), Math.floor(j.y)), `飛過櫃台：${j.y}`);
  // 錢袋往牆丟：停在牆前面
  const m = addBag(w, 'money', 20.5, 25.5);
  m.carrier = p.id;
  p.hsBag = m.id;
  put(p, 20.5, 25.5);
  throwBag(w, p, 10, 25.5);
  step(w, secs(1));
  assert.ok(m.x > 19 && m.x < 20.5, `停在西邊的牆前面：${m.x}`);
  // 背著走進車旁邊：搬上車
  const c = addBag(w, 'money', 0, 0);
  c.carrier = p.id;
  p.hsBag = c.id;
  put(p, z.x0 + 1.5, z.y0 + 1.5);
  step(w, 1);
  assert.equal(securedCount(w.hs), 1);
  assert.equal(p.hsBag, null);
  // 丟進去
  const t = addBag(w, 'jewel', 0, 0);
  t.carrier = p.id;
  p.hsBag = t.id;
  put(p, z.x1 + 1.5, z.y1 - 0.5);
  assert.ok(!w.map.isSolid(Math.floor(p.x), Math.floor(p.y)) && !inZone(w.hs, p.x, p.y));
  throwBag(w, p, z.x0 + 1, z.y1 - 0.5);
  step(w, secs(1));
  assert.equal(securedCount(w.hs), 2, '丟進車旁邊');
  assert.equal(securedValue(w.hs), BAGS.money.value + BAGS.jewel.value);
  // 倒地：袋子掉在原地
  const d = addBag(w, 'money', 0, 0);
  d.carrier = p.id;
  p.hsBag = d.id;
  put(p, 30.5, 25.5);
  shoot(w, p, 999);
  step(w, 1);
  assert.equal(d.carrier, null);
  assert.equal(Math.round(d.x * 10), 305);
});

test('銀行：拿門禁卡 → 開門禁門 → 按住 E 裝鑽頭（很吵）→ 卡住了按住 E 修 → 鑽開金庫門；技術員裝的比較快', () => {
  const w = heist('heist_bank', { cls: 'technician' });
  const p = w.player;
  const k = w.hs.card;
  let door0 = null;
  for (let y = 0; y < w.map.h && !door0; y++) for (let x = 0; x < w.map.w && !door0; x++) if (w.map.getBlock(x, y) === B.CARDDOOR) door0 = { x, y };
  put(p, door0.x + 1.5, door0.y + 0.5, door0.x, door0.y + 0.5);
  press(w);
  assert.equal(w.map.getBlock(door0.x, door0.y), B.CARDDOOR, '沒有門禁卡開不了');
  assert.ok(w.events.some((e) => e.type === 'notice' && e.text.includes('門禁卡')));
  put(p, k.x, k.y + 1, k.x, k.y);
  assert.equal(findInteractable(w, p)?.kind, 'hscard');
  press(w);
  assert.ok(w.hs.hasCard);
  // 門禁門
  let door = null;
  for (let y = 0; y < w.map.h && !door; y++) for (let x = 0; x < w.map.w && !door; x++) if (w.map.getBlock(x, y) === B.CARDDOOR) door = { x, y };
  put(p, door.x + 1.5, door.y + 0.5, door.x, door.y + 0.5);
  assert.equal(findInteractable(w, p)?.kind, 'hscdoor');
  press(w);
  assert.equal(w.map.getBlock(door.x, door.y), B.DOOR_OPEN);
  // 鑽頭
  const d = w.hs.drills[0];
  put(p, d.x, d.y + 0.8, d.x, d.y - 1);
  assert.equal(findInteractable(w, p)?.kind, 'hsdrill');
  hold(w, secs(0.7));
  assert.ok(!d.placed, '要按住');
  step(w, 1);
  hold(w, secs(1.6));
  assert.ok(d.placed, '裝好了');
  assert.ok(!w.hs.alarm, '0.66：裝鑽頭不會直接響警報（很吵：聽到的人會來看、平民會跑）');
  soundAlarm(w);
  assert.equal(Math.round(d.need), Math.round(HEIST_LAYOUTS.heist_bank.drill.time / HEIST.drill), '技術員快 20%');
  assert.ok(d.jams.length >= 2);
  p.hp = p.maxHp = 1e6;
  const first = d.jams[0];
  step(w, secs(first + 0.5));
  assert.ok(d.jam, '卡住了');
  const t = d.t;
  step(w, secs(2));
  assert.equal(d.t, t, '卡住的時候不會動');
  hold(w, secs(2.1));
  assert.ok(!d.jam, '修好了');
  // 跳到最後
  d.jams = [];
  d.t = d.need - 0.05;
  step(w, 5);
  assert.ok(d.done);
  for (const tl of d.tiles) assert.equal(w.map.getBlock(tl.x, tl.y), B.NONE, '金庫門開了');
  assert.ok(objectives(w).some(([s, done]) => s.includes('金庫門') && done));
});

test('銀樓：按住 E 打破珠寶櫃（拿到一袋珠寶、很大聲）；保險櫃鑽開掉出袋子', () => {
  const w = heist('heist_jewelry');
  const p = w.player;
  let c = null;
  for (let y = 0; y < w.map.h && !c; y++) for (let x = 0; x < w.map.w && !c; x++) if (w.map.getBlock(x, y) === B.DISPLAY && !w.map.isSolid(x, y + 1)) c = { x, y };
  put(p, c.x + 0.5, c.y + 1.5, c.x + 0.5, c.y);
  assert.equal(findInteractable(w, p)?.kind, 'hscase');
  hold(w, secs(1.3));
  assert.equal(w.map.getBlock(c.x, c.y), B.DISPLAY_BROKEN);
  assert.ok(w.noises.some((n) => n.kind === 'impact' && n.radius === STEALTH.smash), '打破玻璃的聲音（0.66：聽到的人會來看）');
  assert.equal(w.hs.bags.find((b) => b.id === p.hsBag)?.kind, 'jewel', '背在身上');
  assert.ok(objectives(w)[0][0].includes('1/8'));
  const d = w.hs.drills[0];
  d.placed = true;
  d.need = 1;
  d.jams = [];
  p.hp = p.maxHp = 1e6;
  const n = w.hs.bags.length;
  step(w, secs(1.2));
  assert.ok(d.done);
  assert.equal(w.map.getBlock(d.tiles[0].x, d.tiles[0].y), B.HSAFE_OPEN);
  assert.equal(w.hs.bags.length, n + HEIST_LAYOUTS.heist_jewelry.safeBags.length, '保險櫃裡的袋子');
});

test('上車：搬夠了，站著的人都在車旁邊 2 秒就出發；大家都上車多 10%；有人被抓照樣分錢（沒有多的）', () => {
  const w = heist('heist_jewelry');
  const p = w.player;
  const mate = addP(w, { name: '隊友', heist: STARTER });
  soundAlarm(w); // 強攻（潛入多 30% 在 heist066 測）
  const z = w.hs.van.zone;
  w.hs.secured.jewel = HEIST_LAYOUTS.heist_jewelry.minBags;
  put(p, z.x0 + 1.5, z.y0 + 1.5);
  put(mate, 30.5, 12.5); // 還在店裡
  step(w, secs(3));
  assert.equal(w.hs.over, null, '隊友還沒上車');
  put(mate, z.x0 + 2.5, z.y0 + 1.5);
  step(w, secs(HEIST.escapeHold + 0.1));
  const pay = Math.round(HEIST_LAYOUTS.heist_jewelry.minBags * BAGS.jewel.value * (1 + HEIST.allOut));
  assert.equal(w.hs.over?.won, true);
  assert.equal(w.hs.over.pay, pay);
  assert.equal(p.result.pay, pay);
  assert.equal(mate.result.pay, pay, '每個人都拿全部的錢');
  // 有人被抓：照樣分錢、沒有多的
  const w2 = heist('heist_jewelry');
  soundAlarm(w2);
  const q = addP(w2, { name: '隊友', heist: STARTER });
  w2.hs.secured.money = 5;
  q.dead = true;
  put(w2.player, w2.hs.van.zone.x0 + 1.5, w2.hs.van.zone.y0 + 1.5);
  assert.equal(heistPay(w2), 5 * BAGS.money.value);
  step(w2, secs(HEIST.escapeHold + 0.1));
  assert.equal(q.result.pay, 5 * BAGS.money.value);
  assert.match(q.result.title, /被抓/);
  // 沒搬夠：不能走
  const w3 = heist('heist_jewelry');
  w3.hs.secured.jewel = HEIST_LAYOUTS.heist_jewelry.minBags - 1;
  step(w3, secs(HEIST.escapeHold + 0.5));
  assert.equal(w3.hs.over, null);
});

test('部署物：干擾器讓附近的警察暈眩；哨戒砲塔打警察（打完子彈就停）；彈藥包補子彈', () => {
  const w = heist('heist_bank', { cls: 'ghost' });
  const p = w.player;
  soundAlarm(w);
  const guard = w.entities.find((e) => e.type === 'guard');
  put(p, guard.x - 2, guard.y);
  placeDeploy(w, p);
  step(w, 1);
  assert.ok(guard.blindT > 0, '干擾器：暈了');
  step(w, secs(DEPLOYS.ecm.dur + 0.5));
  assert.equal(w.hs.deps.length, 0, '時間到就沒了');
  const t = heist('heist_bank', { cls: 'technician' });
  const tp = t.player;
  const g2 = t.entities.find((e) => e.type === 'guard');
  put(tp, g2.x - 3, g2.y, g2.x, g2.y);
  placeDeploy(t, tp);
  const s = t.hs.deps[0];
  s.angle = Math.atan2(g2.y - s.y, g2.x - s.x);
  tp.x = tp.px = 2.5;
  tp.y = tp.py = 34.5; // 人走開
  g2.frozen = true;
  step(t, secs(4));
  assert.ok(s.ammo < DEPLOYS.sentry.ammo, '砲塔開槍了');
  assert.ok(g2.dead || g2.hp < g2.maxHp, '打到保全');
  const e = heist('heist_bank', { cls: 'enforcer' });
  const ep = e.player;
  placeDeploy(e, ep);
  ep.inv = ep.inv.filter((it) => ITEMS[it.id].cat !== 'ammo');
  const k = e.hs.deps[0];
  put(ep, k.x, k.y + 0.8, k.x, k.y);
  press(e);
  for (const [id, n] of ammoNeeds(ep)) assert.equal(ep.inv.filter((it) => it.id === id).reduce((s2, it) => s2 + it.n, 0), n, '彈藥包補滿');
  assert.equal(k.uses, DEPLOYS.ammobag.uses - 1);
});

const CODE = '646464';
function server() {
  const srv = new GameServer({ seed: 5, code: CODE });
  const open = (first) => {
    const c = { inbox: [], closed: false };
    c.link = srv.connect((t) => c.inbox.push(JSON.parse(t)), () => (c.closed = true));
    c.say = (m) => srv.message(c.link, JSON.stringify(m));
    c.last = (t) => [...c.inbox].reverse().find((m) => m.t === t);
    if (first) c.say(first);
    return c;
  };
  const join = (name, room, extra = {}) => open({ t: 'hello', v: GAME_VERSION, code: CODE, name, room, ...extra });
  const tick = (n = 1) => {
    for (let i = 0; i < n; i++) srv.tick();
  };
  return { srv, open, join, tick };
}

test('伺服器的搶劫房：房長按開始、帶的是自己選的（房主照樣檢查）；畫面狀態送搶劫的狀態（加入的人只收合理的數字）；結局送分到多少', () => {
  const { srv, open, join, tick } = server();
  const room = srv.rooms.get('heist_bank');
  const a = join('房長', 'heist_bank', { heist: { primary: 'rifle_ar', secondary: 'pistol_45', armor: 4, cls: 'technician' } });
  const b = join('隊員', 'heist_bank', { heist: { primary: 'zw_raygun', secondary: 'rifle_ar', armor: 99, cls: 'constructor' } });
  b.say({ t: 'ready', on: true });
  tick();
  a.say({ t: 'start' });
  const pa = a.link.sess.player;
  const pb = b.link.sess.player;
  assert.deepEqual(pa.weapons.map((g) => g.id), ['rifle_ar', 'pistol_45']);
  assert.equal(pa.hsClass, 'technician');
  assert.deepEqual([pb.weapons[0].id, pb.weapons[1].id, pb.hsArmorCls, pb.hsClass], [STARTER.primary, STARTER.secondary, STARTER.armor, STARTER.cls], '亂送的換成一開始的');
  assert.ok(room.world.coop, '一定是合作');
  const w = a.last('w');
  const mirror = createMirror(w.seed, w.id, w.mapId);
  assert.ok(mirror.hs, '鏡像世界也有搶劫的配置（同一個種子）');
  assert.deepEqual(mirror.hs.van, room.world.hs.van);
  soundAlarm(room.world);
  room.world.hs.secured.gold = 2;
  addBag(room.world, 'money', pa.x + 1, pa.y);
  placeDeploy(room.world, pa);
  pa.hsArmor = 10;
  pa.hsHurtAt = room.world.time; // 剛被打到（不會馬上回）
  tick(2);
  const snap = a.last('s');
  assert.ok(snap.hs && snap.me.ha, '畫面狀態有搶劫的狀態、自己的護甲條');
  applySnapshot(mirror, snap);
  assert.equal(mirror.hs.phase, 'arrive');
  assert.equal(mirror.hs.secured.gold, 2);
  assert.equal(mirror.hs.bags.length, room.world.hs.bags.length);
  assert.equal(mirror.hs.deps[0].kind, 'sentry');
  assert.equal(mirror.player.hsArmor, 10);
  assert.equal(mirror.player.hsClass, 'technician');
  // 壞掉的資料
  applySnapshot(mirror, { ...snap, hs: { ph: 99, t: 'x', w: -5, bg: [[1, 9, 0, 0, -1], [2, 0, 'a', 1, -1], 'zz'], sc: [1e9, -1], dp: [[1, 0, 2, NaN, 3]], ov: [1, 1e12, 5] }, me: { ...snap.me, ha: [1e9, 1e9], hd: 77, hk: 9, hv: 50 } });
  assert.equal(mirror.hs.wave, 0);
  assert.equal(mirror.hs.bags.length, 0, '不認得的袋子不要');
  assert.equal(mirror.hs.secured.money, 999);
  assert.equal(mirror.hs.deps.length, 0);
  assert.equal(mirror.hs.over.pay, 1e8);
  assert.ok(mirror.player.hsArmorMax <= 500 && mirror.player.hsArmor <= mirror.player.hsArmorMax);
  assert.equal(mirror.player.hsDowns, 9);
  assert.equal(mirror.player.hsClass, null);
  assert.equal(mirror.player.hsSpeed, 1.2);
  // 房間清單：第幾波
  const q = open({ t: 'info', v: GAME_VERSION, code: CODE });
  const info = cleanRooms(q.last('i').rooms).find((r) => r.id === 'heist_bank');
  assert.equal(info.phase, 'raid');
  assert.equal(info.max, 4);
  // 結局：分到多少（加入的人收到的是檢查過的）
  room.world.hs.secured.gold = 5;
  room.world.hs.alarm = true; // 強攻（潛入的錢另外算）
  const z = room.world.hs.van.zone;
  for (const p of [pa, pb]) Object.assign(p, { x: z.x0 + 1.5, px: z.x0 + 1.5, y: z.y0 + 1.5, py: z.y0 + 1.5, hp: 1e6, maxHp: 1e6 });
  tick(SIM_HZ * 3);
  const end = [...a.inbox].reverse().find((m) => m.t === 's' && m.me?.res);
  assert.ok(end, '結局');
  applySnapshot(mirror, end);
  assert.equal(mirror.player.result.heist, true);
  assert.equal(mirror.player.result.won, true);
  assert.equal(mirror.player.result.pay, Math.round(securedValue(room.world.hs) * (1 + HEIST.allOut)), '大家都上車：多 10%（地上那一袋錢也在車旁邊）');
  assert.ok(a.inbox.some((m) => m.t === 's' && m.ev.some((e) => e.type === 'hsOver')), '結束的事件大家都收到');
  applySnapshot(mirror, { ...end, me: { ...end.me, res: { heist: true, won: true, pay: 1e12 } } });
  assert.equal(mirror.player.result.pay, 1e8, '太大的數字');
  applySnapshot(mirror, { ...end, me: { ...end.me, res: { heist: true, won: 'yes', pay: '9999' } } });
  assert.deepEqual([mirror.player.result.won, mirror.player.result.pay], [false, 0], '壞掉的資料');
  assert.deepEqual(cleanEvents([{ type: 'hsOver', won: 1, pay: 1e12 }, { type: 'hsSecure', id: 1, kind: 'nope', n: 1, x: 1, y: 1 }, { type: 'hsSecure', id: 1, kind: 'gold', n: 3, x: 1, y: 1 }], 70, 52).map((e) => e.pay ?? e.kind), [1e8, 'gold']);
});

test('審查修正：子彈穿過隊友；倒地清掉按住 E 的進度；狙擊手補空著的位置；部署物有上限、砲塔打完就收掉', () => {
  // 隊友站在中間：子彈穿過去打到後面的保全
  const w = heist();
  const p = w.player;
  const mate = addP(w, { name: '隊友', heist: STARTER });
  const guard = w.entities.find((e) => e.type === 'guard');
  guard.frozen = true;
  put(p, guard.x - 4, guard.y, guard.x, guard.y);
  put(mate, guard.x - 2, guard.y);
  assert.ok(!w.map.isSolid(Math.floor(p.x), Math.floor(p.y)) && !w.map.isSolid(Math.floor(mate.x), Math.floor(mate.y)));
  const hp = guard.hp;
  for (let i = 0; i < 6; i++) step(w, 4, { ...emptyInput(), firePressed: true, aimX: guard.x, aimY: guard.y });
  step(w, 10);
  assert.ok(guard.hp < hp || guard.dead, '隊友擋不住子彈');
  assert.equal(mate.hp, mate.maxHp);
  // 倒地：按住 E 的進度清掉
  p.hsHold = { key: 'd0', kind: 'hsdrill', t: 1, need: 1.5 };
  p.hsDowns = 0;
  shoot(w, p, 999);
  assert.ok(p.downed);
  assert.equal(p.hsHold, null);
  // 狙擊手：西邊的死了，補西邊的（不會疊在東邊）
  const s = heist();
  soundAlarm(s);
  Object.assign(s.hs, { phase: 'break', timer: 0.01, wave: 3 });
  step(s, 2);
  const sn = s.entities.filter((e) => e.type === 'hsniper' && !e.dead);
  assert.equal(sn.length, 2);
  const west = sn.find((e) => e.hsSpot === 0);
  west.dead = true;
  Object.assign(s.hs, { phase: 'break', timer: 0.01 });
  step(s, 2);
  const now = s.entities.filter((e) => e.type === 'hsniper' && !e.dead);
  assert.deepEqual(now.map((e) => e.hsSpot).sort(), [0, 1], '補的是空著的位置');
  // 部署物的上限；砲塔打完子彈就收掉
  const d = heist('heist_bank', { cls: 'technician' });
  for (let i = 0; i < 30; i++) {
    const q = addP(d, { name: `q${i}`, heist: { ...STARTER, cls: 'mastermind' } });
    placeDeploy(d, q);
  }
  assert.equal(d.hs.deps.length, 24, '最多 24 個');
  d.hs.deps.length = 0;
  placeDeploy(d, d.player);
  d.hs.deps[0].ammo = 0;
  step(d, 1);
  assert.equal(d.hs.deps.length, 1, '0.72：砲塔打完子彈不會消失（補子彈、B 收回）');
});

test('審查修正：被抓了離開又回來還是被抓（照名字記，倒地次數、用過的部署物照舊），隊伍沒有「大家都上車」的 10%；加入的人不收亂送的種類', () => {
  const { srv, join, tick } = server();
  const room = srv.rooms.get('heist_jewelry');
  const a = join('房長', 'heist_jewelry');
  const b = join('隊員', 'heist_jewelry');
  b.say({ t: 'ready', on: true });
  tick();
  a.say({ t: 'start' });
  const w = room.world;
  const pb = b.link.sess.player;
  placeDeploy(w, pb);
  pb.hsDowns = HEIST.downs;
  pb.hp = 1;
  dealDamage(w, pb, 9999, cop(w), WEAPONS.pistol_service);
  assert.ok(pb.dead, '被抓了');
  b.say({ t: 'bye' });
  tick();
  assert.ok(!w.players.includes(pb));
  const b2 = join('隊員', 'heist_jewelry');
  tick();
  const back = b2.link.sess.player;
  assert.ok(back.dead, '回來還是被抓（等喘息）');
  assert.equal(back.hsDep, null, '部署物用過了');
  // 喘息：回來
  soundAlarm(w);
  Object.assign(w.hs, { phase: 'assault', wave: 1, timer: 0.01 });
  tick(2);
  assert.ok(!back.dead, '喘息的時候回來了');
  assert.equal(back.hsDowns, 0);
  // 一個沒被抓的人離開：不影響
  const c = join('路人', 'heist_jewelry');
  tick();
  c.say({ t: 'bye' });
  tick();
  w.hs.secured.jewel = 3;
  const pa = a.link.sess.player;
  assert.equal(heistPay({ ...w, players: [pa, back] }), Math.round(3 * BAGS.jewel.value * (1 + HEIST.allOut)), '被抓的人回來了、離開的人沒被抓：照樣多 10%');
  // 被抓了離開、沒回來：隊伍算有人被抓
  const d = join('逃兵', 'heist_jewelry');
  tick();
  const pd = d.link.sess.player;
  pd.hsDowns = HEIST.downs;
  dealDamage(w, pd, 9999, cop(w), WEAPONS.pistol_service);
  d.say({ t: 'bye' });
  tick();
  assert.equal(heistPay(w), 3 * BAGS.jewel.value, '被抓了離開的人：沒有 10%');
  // 加入的人：袋子、部署物的種類只收整數編號（"at"、"length" 不算），飛行中的袋子不跳提示
  const wm = a.last('w');
  const mirror = createMirror(wm.seed, wm.id, wm.mapId);
  const snap = a.last('s');
  applySnapshot(mirror, { ...snap, hs: { ...snap.hs, bg: [[1, 'at', 1, 1, -1], [2, 'length', 1, 1, -1], [3, 0, 30, 20, -1, 1]], dp: [[1, 'at', 2, 3, 3, 1, 0, 0], [2, '__proto__', 2, 3, 3, 1, 0, 0]] } });
  assert.deepEqual(mirror.hs.bags.map((x) => [x.id, x.kind, x.fly]), [[3, 'money', 1]]);
  assert.equal(mirror.hs.deps.length, 0);
});
