import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, emptyInput } from '../src/sim/world.js';
import { GameMap } from '../src/sim/map.js';
import { createSafehouse } from '../src/sim/safehouse.js';
import { newProfile, sanitizeProfile, buildStash, dumpItems } from '../src/sim/profile.js';
import { sanitizeLoadout, buildLoadout, dumpLoadout } from '../src/sim/loadout.js';
import { makeItem, capacity } from '../src/sim/inventory.js';
import { weaponStats } from '../src/sim/stats.js';
import { fire } from '../src/sim/combat.js';
import { sightRange } from '../src/sim/ai.js';
import { sellPrice } from '../src/sim/trader.js';
import { premium, insure } from '../src/sim/insurance.js';
import { attachTo, detachFrom, craftAttachment, attachGuns, dismantleAt, countMaterial } from '../src/sim/bench.js';
import { ATT_SLOTS, cleanAttachments, attFits, weaponSlots, attEffectText, attTypesText } from '../src/data/attachments.js';
import { ATT_RECIPES } from '../src/data/workbench.js';
import { ATT_LOOSE } from '../src/data/loot.js';
import { ITEMS, WEAPONS, ATTACHMENTS } from '../src/data/items.js';
import { NPC, GAME_VERSION, PLAYER } from '../src/config.js';
import { GameHost } from '../src/net/host.js';
import { createMirror, applySnapshot } from '../src/net/client.js';
import { cleanEvents } from '../src/net/events.js';

// 武器配件：數值、存檔和連線的檢查、工作檯（配件台）裝拆做、掉落、滅音器、狙擊鏡、戰術燈

const FX_KEYS = ['spread', 'aimSpread', 'recoil', 'noise', 'damage', 'reload', 'magPct', 'aimMove', 'aimRange', 'view', 'cone', 'noticed', 'sup', 'laser', 'nvg'];

test('配件的資料：每個都有格子、效果、裝得上的槍；配方不能拿來賺錢；滅音器做不出來', () => {
  assert.equal(Object.keys(ATTACHMENTS).length, 10); // 0.60：頭盔的頭燈、夜視儀
  for (const [id, a] of Object.entries(ATTACHMENTS)) {
    assert.equal(ITEMS[id].cat, 'attachment');
    const helmet = a.types?.includes('helmet');
    assert.ok((helmet ? ['lamp', 'nvg'] : ATT_SLOTS).includes(a.slot), `${id} 的格子`);
    for (const k of Object.keys(a.fx)) assert.ok(FX_KEYS.includes(k), `${id} 的效果 ${k}`);
    assert.ok(attEffectText(id).length > 0);
    assert.ok(attTypesText(id).length > 0, `${id} 至少裝得上一種槍（或頭盔）`);
    if (helmet) assert.ok(attFits('helmet_hard', id) && !Object.keys(WEAPONS).some((w) => attFits(w, id)), `${id} 只裝得上頭盔`);
    else assert.ok(Object.keys(WEAPONS).some((w) => attFits(w, id)), `${id} 有槍裝得上`);
  }
  for (const [id, r] of Object.entries(ATT_RECIPES)) {
    assert.equal(ITEMS[id].cat, 'attachment');
    assert.ok(r.money > sellPrice({ id, n: 1 }), `${id}：光是錢就比賣掉拿到的多`);
    assert.ok(r.lv >= 2 && r.lv <= 3);
  }
  assert.ok(!ATT_RECIPES.att_suppressor);
  // 內建滅音的槍沒有槍口格；一次只裝一兩發的沒有彈匣格；霰彈槍沒有瞄具
  for (const id of ['pistol_silenced', 'smg_silenced', 'rifle_silenced', 'sniper_mist']) assert.ok(!attFits(id, 'att_suppressor'), id);
  for (const id of ['sniper_single', 'shotgun_double', 'pistol_revolver', 'crossbow', 'lmg_556']) assert.ok(!attFits(id, 'att_magext'), id);
  assert.ok(!attFits('shotgun_pump', 'att_reddot'));
  assert.ok(!attFits('pistol_old', 'att_scope'), '狙擊鏡只裝得上步槍、狙擊槍、輕機槍');
  assert.ok(attFits('rifle_ar', 'att_scope'));
});

test('數值：配件的倍率乘在詞條後面；彈匣的詞條和配件各自照基本彈匣加；沒有配件時還是原本的資料', () => {
  const base = WEAPONS.rifle_ar;
  assert.equal(weaponStats({ id: 'rifle_ar' }), base);
  assert.equal(weaponStats({ id: 'rifle_ar', att: {} }), base, '空的配件也一樣');
  const gun = { id: 'rifle_ar', att: { muzzle: 'att_suppressor', grip: 'att_grip', sight: 'att_reddot', laser: 'att_laser', magazine: 'att_magext' } };
  const s = weaponStats(gun);
  assert.ok(Math.abs(s.noise - base.noise * 0.3) < 1e-9);
  assert.ok(Math.abs(s.damage - base.damage * 0.9) < 1e-9);
  assert.ok(Math.abs(s.recoil - base.recoil * 0.85) < 1e-9);
  assert.ok(Math.abs(s.aimSpread - base.aimSpread * 0.8) < 1e-9);
  assert.ok(Math.abs(s.spread - base.spread * 0.7) < 1e-9);
  assert.ok(Math.abs(s.reload - base.reload * 1.15) < 1e-9);
  assert.equal(s.mag, base.mag + Math.round(base.mag * 0.5));
  assert.equal(s.sup, true);
  assert.equal(s.laser, true);
  // 擴充彈匣 III（詞條）＋加長彈匣：30 + 15 + 15，不是越乘越多
  const both = weaponStats({ id: 'rifle_ar', aff: [{ k: 'extended', t: 3 }], att: { magazine: 'att_magext' } });
  assert.equal(both.mag, 60);
  // 改了配件，數值馬上跟著變（不會用到舊的）
  gun.att = { ...gun.att, magazine: undefined };
  delete gun.att.magazine;
  assert.equal(weaponStats(gun).mag, base.mag);
  // 制退器＋前握把：後座力相乘
  assert.ok(Math.abs(weaponStats({ id: 'rifle_ar', att: { muzzle: 'att_brake', grip: 'att_grip' } }).recoil - base.recoil * 0.75 * 0.85) < 1e-9);
});

test('存檔、連線收到的配件：不合法的都拿掉（亂的格子、裝不上的、不是配件、__proto__）', () => {
  assert.equal(cleanAttachments(null, 'rifle_ar'), undefined);
  assert.equal(cleanAttachments(['att_grip'], 'rifle_ar'), undefined);
  assert.equal(cleanAttachments({ grip: 'att_grip' }, 'melee_knife'), undefined, '不是槍');
  assert.equal(cleanAttachments({ grip: 'att_grip' }, 'pistol_old'), undefined, '手槍沒有握把格');
  assert.deepEqual(cleanAttachments({ sight: 'att_grip', grip: 'att_grip', muzzle: 'loot_goldbar', laser: 'nope', light: 5 }, 'rifle_ar'), { grip: 'att_grip' });
  const evil = JSON.parse('{"__proto__": {"polluted": 1}, "sight": "att_reddot", "constructor": "att_grip"}');
  const out = cleanAttachments(evil, 'rifle_ar');
  assert.deepEqual(out, { sight: 'att_reddot' });
  assert.equal(({}).polluted, undefined);
  assert.equal(cleanAttachments({ muzzle: 'att_suppressor' }, 'smg_silenced'), undefined, '內建滅音的槍裝不上滅音器');
});

test('存檔：加長彈匣的子彈不會被砍掉；配件存得住、讀得回來（背包、倉庫、身上）', () => {
  const profile = newProfile();
  const L = profile.loadout;
  L.weapons[0] = { id: 'rifle_ar', n: 1, mag: 45, ammoId: 'ammo_762', att: { magazine: 'att_magext', sight: 'att_reddot' } };
  L.inv.push({ id: 'smg_worn', n: 1, mag: 0, ammoId: 'ammo_9mm', att: { grip: 'att_grip', muzzle: 'att_suppressor' } });
  profile.stash.push({ id: 'rifle_battle', n: 1, mag: 0, ammoId: 'ammo_308', att: { light: 'att_light' } });
  const s = sanitizeProfile(JSON.parse(JSON.stringify(profile)));
  assert.equal(s.loadout.weapons[0].mag, 45, '45 發還在');
  assert.deepEqual(s.loadout.weapons[0].att, { sight: 'att_reddot', magazine: 'att_magext' });
  assert.deepEqual(s.loadout.inv.at(-1).att, { muzzle: 'att_suppressor', grip: 'att_grip' });
  assert.deepEqual(s.stash.at(-1).att, { light: 'att_light' });
  // 放進遊戲裡再存回來：一樣
  const world = createSafehouse(s);
  const p = world.player;
  assert.equal(p.weapons[0].mag, 45);
  const dumped = dumpLoadout(p);
  assert.deepEqual(dumped.weapons[0].att, s.loadout.weapons[0].att);
  const stash = buildStash(world, s.stash);
  assert.deepEqual(dumpItems(stash).at(-1).att, { light: 'att_light' });
  // 物件不共用（改了遊戲裡的，不會改到存檔資料）
  p.weapons[0].att.sight = 'att_scope';
  assert.equal(s.loadout.weapons[0].att.sight, 'att_reddot');
  // 加長彈匣被亂拿掉：子彈砍到原本的彈匣大小
  const bad = sanitizeLoadout({ ...JSON.parse(JSON.stringify(L)), weapons: [{ id: 'rifle_ar', n: 1, mag: 45, ammoId: 'ammo_762' }, null] });
  assert.equal(bad.weapons[0].mag, 30);
});

test('連線：房主照規則檢查帶進來的配件；自己的配件送回來；別人看不到你的配件', () => {
  const h = new GameHost({ seed: 5, code: '123456' });
  const say = (s, m) => h.message(s, JSON.stringify(m));
  const inbox = [];
  const a = h.connect((t) => inbox.push(JSON.parse(t)), () => {});
  const L = JSON.parse(JSON.stringify(newProfile().loadout));
  L.weapons[0] = { id: 'rifle_ar', n: 1, mag: 45, ammoId: 'ammo_762', att: { magazine: 'att_magext', laser: 'att_laser', grip: 'att_suppressor', sight: 'att_scope' } };
  say(a, { t: 'hello', v: GAME_VERSION, code: '123456', name: 'A', loadout: L });
  const pa = a.player;
  assert.deepEqual(pa.weapons[0].att, { sight: 'att_scope', laser: 'att_laser', magazine: 'att_magext' }, '握把格放滅音器：拿掉');
  assert.equal(pa.weapons[0].mag, 45);
  const w = inbox.find((m) => m.t === 'w');
  const mirror = createMirror(w.seed, w.id);
  const inboxB = [];
  const b = h.connect((t) => inboxB.push(JSON.parse(t)), () => {});
  say(b, { t: 'hello', v: GAME_VERSION, code: '123456', name: 'B' });
  b.player.x = pa.x + 2;
  b.player.y = pa.y;
  for (let i = 0; i < 3; i++) {
    say(a, { t: 'in', i: emptyInput() });
    h.tick();
    applySnapshot(mirror, inbox.at(-1));
  }
  assert.deepEqual(mirror.player.weapons[0].att, pa.weapons[0].att, '自己的配件送回來（紅外線才畫得出來）');
  // 別人那邊（B 自己沒有配件）：只知道 A 拿的槍的種類，看不到配件（紅線別人看不到）
  const toB = JSON.stringify(inboxB.filter((m) => m.t === 's'));
  assert.ok(toB.includes('rifle_ar'), 'B 看得到 A 拿的槍');
  assert.ok(!toB.includes('att_'), 'B 收到的資料裡沒有 A 的配件');
});

test('工作檯（配件台）：要先蓋；裝上、換掉、拆下；加長彈匣拆掉時多的子彈退回來；保了險的不能改', () => {
  const profile = newProfile();
  profile.money = 100000;
  const world = createSafehouse(profile);
  const p = world.player;
  const gun = makeItem(world, 'rifle_ar');
  gun.mag = 30;
  p.inv = [gun, makeItem(world, 'att_reddot'), makeItem(world, 'att_magext')];
  world.stash.items.push(makeItem(world, 'att_scope'));
  assert.match(attachTo(world, profile, gun.uid, 'att_reddot'), /要先蓋配件台/);
  profile.upgrades.attach = 1;
  assert.equal(attachTo(world, profile, gun.uid, 'att_reddot'), null);
  assert.deepEqual(gun.att, { sight: 'att_reddot' });
  assert.equal(countMaterial(p, world.stash, 'att_reddot'), 0, '配件從背包拿走了');
  // 換成倉庫裡的狙擊鏡：紅點退回背包
  assert.equal(attachTo(world, profile, gun.uid, 'att_scope'), null);
  assert.equal(gun.att.sight, 'att_scope');
  assert.equal(countMaterial(p, world.stash, 'att_reddot'), 1);
  assert.equal(countMaterial(p, world.stash, 'att_scope'), 0);
  // 加長彈匣：裝上、填滿、拆掉 → 多的 15 發退回來
  assert.equal(attachTo(world, profile, gun.uid, 'att_magext'), null);
  gun.mag = weaponStats(gun).mag;
  assert.equal(gun.mag, 45);
  const ammoBefore = countMaterial(p, world.stash, gun.ammoId);
  assert.equal(detachFrom(world, profile, gun.uid, 'magazine'), null);
  assert.equal(gun.mag, 30);
  assert.equal(countMaterial(p, world.stash, gun.ammoId), ammoBefore + 15);
  assert.equal(countMaterial(p, world.stash, 'att_magext'), 1);
  // 裝不上的、沒有的、亂的格子
  assert.match(attachTo(world, profile, gun.uid, 'att_suppressor'), /沒有這個配件/);
  assert.match(detachFrom(world, profile, gun.uid, 'grip'), /沒有配件/);
  assert.match(detachFrom(world, profile, gun.uid, '__proto__'), /沒有配件/);
  const pistol = makeItem(world, 'pistol_old');
  p.inv.push(pistol);
  assert.match(attachTo(world, profile, pistol.uid, 'att_scope'), /裝不上/);
  // 拆光：att 欄位拿掉
  assert.equal(detachFrom(world, profile, gun.uid, 'sight'), null);
  assert.equal(gun.att, undefined);
  // 保了險的槍不能改
  const eq = p.weapons[0];
  assert.equal(insure(world, profile, eq.uid), null);
  assert.match(attachTo(world, profile, eq.uid, 'att_reddot'), /保了險/);
  assert.ok(attachGuns(p, world.stash).some((r) => r.it === eq));
});

test('工作檯（配件台）：背包、倉庫都放不下拆下來的配件就不拆（什麼都不動）', () => {
  const profile = newProfile();
  profile.upgrades.attach = 1;
  const world = createSafehouse(profile);
  const p = world.player;
  const gun = p.weapons[0];
  gun.att = { grip: 'att_grip' };
  p.inv = [];
  while (p.inv.length < capacity(p)) p.inv.push(makeItem(world, 'helmet_hard'));
  world.stash.items = [];
  while (world.stash.items.length < world.stash.capacity) world.stash.items.push(makeItem(world, 'helmet_hard'));
  const before = JSON.stringify([gun, p.inv, world.stash.items]);
  assert.match(detachFrom(world, profile, gun.uid, 'grip'), /放不下/);
  assert.equal(JSON.stringify([gun, p.inv, world.stash.items]), before);
});

test('做配件：配件台 2 級做普通的、3 級做進階的；扣錢和素材', () => {
  const profile = newProfile();
  profile.money = 100000;
  const world = createSafehouse(profile);
  const p = world.player;
  world.stash.items.push(makeItem(world, 'loot_screws', 10), makeItem(world, 'loot_tape', 5), makeItem(world, 'loot_radio', 3), makeItem(world, 'loot_core', 2));
  assert.match(craftAttachment(world, profile, 'att_grip').err, /要先蓋/);
  profile.upgrades.attach = 2;
  const money = profile.money;
  assert.equal(craftAttachment(world, profile, 'att_grip').err, undefined);
  assert.equal(profile.money, money - ATT_RECIPES.att_grip.money);
  assert.equal(countMaterial(p, world.stash, 'att_grip'), 1);
  assert.match(craftAttachment(world, profile, 'att_scope').err, /要升到 3 級/);
  profile.upgrades.attach = 3;
  assert.equal(craftAttachment(world, profile, 'att_scope').err, undefined);
  assert.match(craftAttachment(world, profile, 'att_suppressor').err, /沒有這個配方/);
  assert.match(craftAttachment(world, profile, 'loot_goldbar').err, /沒有這個配方/);
});

test('賣槍、保險、分解都算上配件：賣價和保費比較高；分解時配件退回來', () => {
  const plain = { id: 'rifle_ar', n: 1, mag: 0 };
  const modded = { ...plain, att: { muzzle: 'att_suppressor', sight: 'att_reddot' } };
  assert.ok(sellPrice(modded) > sellPrice(plain));
  assert.ok(premium(modded) > premium(plain));
  const profile = newProfile();
  const world = createSafehouse(profile);
  const p = world.player;
  const gun = makeItem(world, 'rifle_ar');
  gun.att = { muzzle: 'att_suppressor', sight: 'att_reddot' };
  gun.mag = 0;
  p.inv = [gun];
  const res = dismantleAt(world, profile, gun.uid);
  assert.equal(res.err, undefined);
  assert.equal(countMaterial(p, world.stash, 'att_suppressor'), 1);
  assert.equal(countMaterial(p, world.stash, 'att_reddot'), 1);
  // 素材是照沒有配件的槍算的（配件已經退回來了，不能再算一次）
  const mats = res.got.reduce((v, g) => v + ITEMS[g.id].value * g.n, 0);
  assert.ok(mats <= sellPrice(plain), `${mats} <= ${sellPrice(plain)}`);
});

function arena() {
  const map = new GameMap(60, 30);
  return createWorld(1, { map, spawn: { x: 10.5, y: 15.5 }, npcSpawns: [{ x: 40.5, y: 15.5, angle: Math.PI }] });
}

test('滅音器：開槍沒有火光（送給連線的人也有這個記號），中彈的人只知道大概的方向', () => {
  const world = arena();
  const p = world.player;
  p.weapons[0] = makeItem(world, 'rifle_ar');
  p.weapons[0].att = { muzzle: 'att_suppressor' };
  p.weapons[0].mag = 30;
  p.slot = 0;
  world.events.splice(0);
  fire(world, p, 0, false, false);
  const ev = world.events.find((e) => e.type === 'muzzle');
  assert.equal(ev.sup, true);
  assert.ok(world.bullets.every((b) => b.quiet), '子彈是安靜的（中彈只知道大概方向）');
  const [clean] = cleanEvents([ev], 60, 30);
  assert.equal(clean.sup, true, '連線的人收到的也有記號');
  // 沒裝的：有火光
  p.weapons[0].att = undefined;
  p.fireCd = 0;
  world.events.splice(0);
  world.bullets.splice(0);
  fire(world, p, 0, false, false);
  assert.equal(world.events.find((e) => e.type === 'muzzle').sup, false);
  assert.ok(world.bullets.every((b) => !b.quiet));
});

test('滅音器：火光的特效跳過；狙擊鏡瞄準時走得慢；戰術燈敵人比較遠就看得到', async () => {
  const { Effects } = await import('../src/render/effects.js');
  const fx = new Effects();
  const view = { player: { id: 1, x: 0, y: 0, dead: false } };
  const shot = (sup) => ({ type: 'muzzle', id: 1, weapon: 'rifle_ar', angle: 0, sx: 0, sy: 0, x: 0.6, y: 0, bow: false, noise: 18, sup });
  fx.handle([shot(true)], view, () => true);
  assert.equal(fx.flashes.length, 0);
  fx.handle([shot(false)], view, () => true);
  assert.equal(fx.flashes.length, 1);
  // 狙擊鏡：瞄準時走路比較慢
  const speedOf = (att) => {
    const world = arena();
    const p = world.player;
    p.weapons[0] = makeItem(world, 'rifle_ar');
    p.weapons[0].att = att;
    p.slot = 0;
    for (let i = 0; i < 30; i++) stepWorld(world, { ...emptyInput(), moveX: 1, aiming: true });
    return Math.hypot(p.vx, p.vy);
  };
  assert.ok(speedOf({ sight: 'att_scope' }) < speedOf({ sight: 'att_reddot' }) * 0.85);
  // 戰術燈：拿在手上才算
  const world = arena();
  const p = world.player;
  p.weapons[0] = makeItem(world, 'rifle_ar');
  p.slot = 0;
  assert.equal(sightRange(p), NPC.visionRange);
  p.weapons[0].att = { light: 'att_light' };
  assert.ok(Math.abs(sightRange(p) - NPC.visionRange * 1.3) < 1e-9);
  p.slot = 2;
  assert.equal(sightRange(p), NPC.visionRange, '收起來（拿刀）就不算');
  assert.equal(PLAYER.aimSpeedMul > 0, true);
});

test('掉落：武器箱、保險箱有時多一個配件（保險箱只有稀有以上）；敵人的槍有時裝了配件；配件都合法', () => {
  let loose = 0;
  let npcGuns = 0;
  for (const seed of [1, 2, 3]) {
    for (const map of ['forest', 'mine']) {
      const world = createWorld(seed, null, { map });
      for (const c of world.containers) {
        for (const it of c.items) {
          if (ITEMS[it.id].cat === 'attachment') {
            loose++;
            assert.ok(ATT_LOOSE[c.kind] > 0, `${c.kind} 不會有配件`);
            if (c.kind === 'safe') assert.ok(['rare', 'epic', 'legendary'].includes(ITEMS[it.id].rarity), '保險箱只出稀有以上');
          }
          if (it.att) assert.deepEqual(cleanAttachments(it.att, it.id), it.att, '箱子裡的槍：配件合法');
        }
      }
      for (const e of world.entities) {
        const g = e.weapons?.[0];
        if (!g?.att) continue;
        npcGuns++;
        assert.deepEqual(cleanAttachments(g.att, g.id), g.att, '敵人的槍：配件合法');
        assert.equal(g.mag, weaponStats(g).mag, '加長彈匣就裝滿');
      }
    }
  }
  assert.ok(loose > 6, `箱子裡的配件 ${loose}`);
  assert.ok(npcGuns > 3, `裝了配件的敵人槍 ${npcGuns}`);
  // 同一個種子：一樣
  const a = createWorld(9, null, { map: 'forest' });
  const b = createWorld(9, null, { map: 'forest' });
  assert.deepEqual(a.containers.map((c) => c.items.map((it) => [it.id, it.att])), b.containers.map((c) => c.items.map((it) => [it.id, it.att])));
  assert.ok(weaponSlots('rifle_ar').length === 6);
});

test('紅外線：停在看得到的靶、擋子彈的木箱上（不會穿過去）；沒裝就不畫', async () => {
  const { Renderer } = await import('../src/render/renderer.js');
  const { B } = await import('../src/sim/tiles.js');
  const world = arena();
  const p = world.player;
  const lines = [];
  const ctx = { save() {}, restore() {}, beginPath() {}, stroke() {}, fillRect() {}, moveTo() {}, lineTo(x, y) { lines.push([x, y]); }, set strokeStyle(v) {}, set fillStyle(v) {}, set lineWidth(v) {} };
  const fake = { world, ctx, isVisible: () => true };
  const endAt = (shown = []) => {
    lines.length = 0;
    Renderer.prototype.drawLaser.call(fake, p.x, p.y, 0, 17, shown, 0, 0);
    return lines.length ? lines.at(-1)[0] / 16 : null;
  };
  assert.ok(Math.abs(endAt() - (p.x + 17)) < 0.01, '空地：打到視野邊緣');
  world.map.setBlock(16, 15, B.CRATE);
  assert.ok(endAt() <= 16.01, '停在木箱（擋子彈的格子）上');
  world.map.setBlock(16, 15, B.NONE);
  world.map.setBlock(13, 15, B.BARRIER);
  assert.ok(endAt() > 20, '沙袋不擋（子彈會從自己的沙袋上面飛過去）');
  world.map.setBlock(13, 15, B.NONE);
  const npc = world.entities.find((e) => e.kind === 'npc');
  npc.x = 20.5;
  npc.y = 15.5;
  assert.ok(endAt([npc]) < 20.5, '停在看得到的人身上');
  assert.ok(endAt([]) > 25, '看不到的人不擋（不會露出位置）');
});

test('保了險的東西不能改造詞條（取消保險時照現在的樣子退錢，會多退）', async () => {
  const { rerollAffixes, refineAffixes } = await import('../src/sim/bench.js');
  const profile = newProfile();
  profile.money = 100000;
  const world = createSafehouse(profile);
  const gun = world.player.weapons[0];
  gun.aff = [{ k: 'steady', t: 1 }];
  world.stash.items.push(makeItem(world, 'loot_radio', 3), makeItem(world, 'loot_mistheart', 1));
  assert.equal(insure(world, profile, gun.uid), null);
  const money = profile.money;
  assert.match(rerollAffixes(world, profile, gun.uid), /保了險/);
  assert.match(refineAffixes(world, profile, gun.uid), /保了險/);
  assert.equal(profile.money, money, '沒有扣錢');
  assert.deepEqual(gun.aff, [{ k: 'steady', t: 1 }]);
});

test('連線：看不到的人開槍，只送給聽得到的人（滅音器範圍小）；看得到開槍的人、開槍的人自己一定送', () => {
  const h = new GameHost({ seed: 5, code: '123456' });
  const join = (name) => {
    const s = h.connect(() => {}, () => {});
    h.hello(s, { t: 'hello', v: GAME_VERSION, code: '123456', name });
    return s;
  };
  const a = join('A');
  const b = join('B');
  const gun = makeItem(h.world, 'rifle_ar');
  gun.att = { muzzle: 'att_suppressor' };
  gun.mag = 30;
  a.player.weapons[0] = gun;
  a.player.slot = 0;
  for (const e of h.world.entities) if (e.kind === 'npc') e.x = e.y = 1;
  const sent = (dist) => {
    b.player.x = a.player.x + dist;
    b.player.y = a.player.y;
    b.player.angle = Math.PI; // 背對 A 以外的方向不重要：看不看得到交給房主判斷
    h.world.events.splice(0);
    a.player.fireCd = 0;
    fire(h.world, a.player, Math.PI / 2, false, false);
    const snap = h.snapshot(b, h.world.events, []);
    const mine = h.snapshot(a, h.world.events, []);
    assert.ok(mine.ev.some((e) => e.type === 'muzzle'), '自己開的槍一定送');
    return snap.ev.some((e) => e.type === 'muzzle');
  };
  const noise = weaponStats(gun).noise;
  assert.ok(noise < 20);
  assert.equal(sent(noise + 30), false, '聽不到：不送');
  gun.att = undefined;
  assert.equal(sent(weaponStats(gun).noise - 5), true, '沒裝滅音器、聽得到：送');
});
