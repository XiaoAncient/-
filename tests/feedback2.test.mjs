import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, emptyInput } from '../src/sim/world.js';
import { GameMap } from '../src/sim/map.js';
import { B } from '../src/sim/tiles.js';
import { applyDamage, PLAYER_WEAR } from '../src/sim/combat.js';
import { makeItem } from '../src/sim/inventory.js';
import { emitNoise, canHear, playerHearMul } from '../src/sim/noise.js';
import { cleanEvents } from '../src/net/events.js';
import { ENEMIES } from '../src/data/enemies.js';
import { WEAPONS } from '../src/data/items.js';
import { DEFAULT_SEED } from '../src/config.js';

// 試玩回饋（第二批）：霧中人的地盤和警告、換彈完成音效、玩家聽力、玩家護甲磨損

function arena(npcs = [], w = 120, h = 40) {
  const map = new GameMap(w, h);
  const world = createWorld(1, { map, spawn: { x: 10.5, y: 20.5 }, npcSpawns: npcs.map((n) => ({ angle: Math.PI, ...n })) });
  world.player.angle = 0;
  return world;
}

function step(world, input = {}, n = 1) {
  for (let i = 0; i < n; i++) stepWorld(world, { ...emptyInput(), ...input });
}

const npcsOf = (world, type) => world.entities.filter((e) => e.kind === 'npc' && e.type === type);

test('被霧中人察覺：畫面會收到警告（同一個人短時間內只跳一次）', () => {
  const world = arena([{ type: 'mistman', x: 20.5, y: 20.5 }]);
  const p = world.player;
  const m = npcsOf(world, 'mistman')[0];
  p.x = p.px = 12.5;
  const alerts = [];
  for (let i = 0; i < 60 * 3; i++) {
    stepWorld(world, { ...emptyInput(), moveX: i % 60 < 30 ? -1 : 1, sprint: true });
    for (const ev of world.events.splice(0)) if (ev.type === 'alerted') alerts.push(ev);
  }
  assert.equal(m.state === 'hunt' || m.state === 'lurk', true);
  assert.equal(alerts.length, 1, '只跳一次');
  assert.equal(alerts[0].id, p.id);
  assert.equal(alerts[0].beast, 'mistman');
  // 連線時也收得到（檢查過的事件）
  const clean = cleanEvents([alerts[0], { type: 'alerted', id: p.id, by: 1, beast: '<script>' }], 120, 40);
  assert.equal(clean.length, 1);
  assert.deepEqual(clean[0], { type: 'alerted', id: p.id, by: alerts[0].by, beast: 'mistman' });
});

test('霧中人只聽黑沼裡的聲音：地盤外面開槍不會把牠引出來', () => {
  const world = arena([{ type: 'mistman', x: 20.5, y: 20.5 }]);
  const p = world.player;
  const m = npcsOf(world, 'mistman')[0];
  p.x = p.px = 20.5 + ENEMIES.mistman.leash + 4;
  emitNoise(world, p.x, p.y, 80, 'gun', p.id);
  step(world, {}, 30);
  assert.notEqual(m.state, 'hunt', '地盤外的槍聲不理');
  p.x = p.px = 20.5 + ENEMIES.mistman.leash - 4;
  emitNoise(world, p.x, p.y, 80, 'gun', p.id);
  step(world, {}, 3);
  assert.equal(m.state, 'hunt', '地盤裡的槍聲就撲過來');
});

test('霧中人的聽力上限：聽不到 30 格以外的聲音', () => {
  assert.ok(ENEMIES.mistman.hearingMax <= 30);
  assert.ok(ENEMIES.mistman.leash <= 24);
});

test('黑沼的物資比較好：霧中人的地盤裡有保險箱和武器箱', () => {
  const world = createWorld(DEFAULT_SEED);
  const m = npcsOf(world, 'mistman')[0];
  const inMarsh = world.containers.filter((c) => Math.hypot(c.x - m.home.x, c.y - m.home.y) <= ENEMIES.mistman.leash);
  const kinds = inMarsh.map((c) => c.kind);
  assert.ok(kinds.filter((k) => k === 'safe').length >= 3, `保險箱：${kinds.join(',')}`);
  assert.ok(kinds.filter((k) => k === 'gunbox').length >= 3, `武器箱：${kinds.join(',')}`);
});

test('換彈完成：發出 reloaded 事件（播放喀嚓聲），連線時也收得到', () => {
  const world = arena();
  const p = world.player;
  const w = p.weapons[0];
  w.mag = 0;
  p.inv = [makeItem(world, w.ammoId, 60)];
  step(world, { reloadPressed: true });
  assert.ok(p.reloadT > 0);
  let got = null;
  for (let i = 0; i < 60 * 5 && !got; i++) {
    stepWorld(world, emptyInput());
    got = world.events.find((ev) => ev.type === 'reloaded') ?? null;
  }
  assert.ok(got, '要有換彈完成的事件');
  assert.equal(got.id, p.id);
  assert.ok(w.mag > 0);
  assert.deepEqual(cleanEvents([got], 120, 40), [{ type: 'reloaded', id: p.id }]);
});

test('NPC 換彈完成不會發事件（只有玩家要聽喀嚓聲）', () => {
  const world = arena([{ x: 30.5, y: 20.5, noArmor: true }]);
  const n = world.entities.find((e) => e.kind === 'npc');
  n.weapons[0].mag = 0;
  n.reloadT = 0.01;
  n.reloadSlot = 0;
  n.reloadAmmo = n.weapons[0].ammoId;
  step(world, {}, 2);
  assert.ok(!world.events.some((ev) => ev.type === 'reloaded'));
});

test('玩家聽腳步聲比 NPC 遠（1.5 倍以上）；隔牆一樣會變近', () => {
  assert.ok(playerHearMul('step') >= 1.5);
  assert.equal(playerHearMul('gun'), 1, '槍聲不變');
  const world = arena();
  const n = { x: 30.5, y: 20.5, radius: 8, kind: 'step' };
  assert.equal(canHear(world, n, 30.5 + 11, 20.5), false, 'NPC：8 格外聽不到走路聲');
  assert.equal(canHear(world, n, 30.5 + 11, 20.5, playerHearMul('step')), true, '玩家：11 格外聽得到');
  // 隔一道牆：只聽得到一半遠
  world.map.setBlock(35, 20, B.WALL);
  assert.equal(canHear(world, n, 30.5 + 11, 20.5, playerHearMul('step')), false);
});

test('玩家身上的護甲磨得比較慢（敵人的照舊）', () => {
  const world = arena([{ x: 30.5, y: 20.5, noArmor: true }]);
  const p = world.player;
  const n = world.entities.find((e) => e.kind === 'npc');
  p.armor = makeItem(world, 'armor_military');
  n.armor = makeItem(world, 'armor_military');
  p.hp = n.hp = 1e6;
  const max = p.armor.dur;
  for (let i = 0; i < 5; i++) {
    applyDamage(world, p, 40, 4, false, 1, n, WEAPONS.rifle_ar);
    applyDamage(world, n, 40, 4, false, 1, p, WEAPONS.rifle_ar);
  }
  const wearP = max - p.armor.dur;
  const wearN = max - n.armor.dur;
  assert.ok(wearN > 0);
  assert.ok(Math.abs(wearP - wearN * PLAYER_WEAR) < 1e-6, `玩家 ${wearP} vs 敵人 ${wearN}`);
});

test('出生點：單人時每個機率一樣；多人時從離別人夠遠的出生點裡隨機挑', async () => {
  const { addPlayer } = await import('../src/sim/world.js');
  const { SPAWNS } = await import('../src/data/raid.js');
  const near = (p, s) => Math.abs(s.x + 0.5 - p.x) < 1 && Math.abs(s.y + 0.5 - p.y) < 1;
  const used = new Set();
  const second = new Set();
  for (let seed = 1; seed <= 40; seed++) {
    const world = createWorld(seed);
    const a = world.player;
    const sa = SPAWNS.find((s) => near(a, s));
    assert.ok(sa, '出生在出生點上');
    used.add(sa.id);
    const b = addPlayer(world, { name: 'B' });
    const sb = SPAWNS.find((s) => near(b, s));
    assert.ok(sb && sb !== sa, '第二個人不會和第一個人同一個出生點');
    const far = Math.max(...SPAWNS.map((s) => Math.hypot(s.x - a.x, s.y - a.y)));
    assert.ok(Math.hypot(sb.x - a.x, sb.y - a.y) >= far * 0.7 - 1, '離第一個人夠遠');
    second.add(sb.id);
  }
  assert.ok(used.size >= 6, `單人出生點要分散：${[...used]}`);
  assert.ok(second.size >= 2, `第二個人不是每次都同一個：${[...second]}`);
});

test('安全屋的靶場：只有靶場裡可以開槍、不耗子彈；靶打不死、護甲打不壞', async () => {
  const { createSafehouse } = await import('../src/sim/safehouse.js');
  const { newProfile } = await import('../src/sim/profile.js');
  const world = createSafehouse(newProfile());
  const p = world.player;
  const gun = p.weapons[0];
  const mag = gun.mag;
  assert.equal(world.targets.length, 7); // 0.61：沒有護甲、1～6 級
  assert.deepEqual(world.targets.map((t) => (t.armor ? t.armor.cls : 0)), [0, 1, 2, 3, 4, 5, 6]);
  // 靶場外面：開不了槍
  step(world, { firePressed: true, aimX: p.x + 5, aimY: p.y });
  assert.equal(world.bullets.length, 0, '安全屋其他地方不能開槍');
  // 走進靶場，對著沒有護甲的靶開槍
  const t = world.targets[0];
  p.x = p.px = world.range.x0 + 2;
  p.y = p.py = t.y;
  let hits = 0;
  for (let i = 0; i < 60 * 3; i++) {
    stepWorld(world, { ...emptyInput(), firePressed: i % 20 === 0, aimX: t.x, aimY: t.y, aiming: true });
    for (const ev of world.events.splice(0)) if (ev.type === 'hit' && ev.id === t.id) hits++;
  }
  assert.ok(hits >= 3, `打中靶 ${hits} 次`);
  assert.equal(gun.mag, mag, '不耗子彈');
  assert.equal(t.dead, false);
  assert.equal(t.hp, t.maxHp, '靶的血量回滿');
  // 有護甲的靶：耐久回滿
  const armored = world.targets[2];
  applyDamage(world, armored, 60, 3, false, 1, p, WEAPONS.rifle_ar);
  assert.equal(armored.armor.dur, armored.armor.max);
  assert.equal(armored.hp, armored.maxHp);
});

test('傷害數字：霰彈一瞬間好幾顆彈丸算成一個數字；設定可以關掉', async () => {
  const { Effects } = await import('../src/render/effects.js');
  const fx = new Effects();
  const world = { player: { id: 1, x: 0, y: 0, dead: false } };
  const hit = (dmg, extra = {}) => ({ type: 'hit', id: 7, by: 1, damage: dmg, headshot: false, bounced: false, x: 5, y: 5, fromX: 0, fromY: 0, ...extra });
  fx.handle([hit(10), hit(12), hit(9)], world, () => true);
  assert.equal(fx.numbers.length, 1);
  assert.equal(fx.numbers[0].dmg, 31);
  fx.update(0.5);
  fx.handle([hit(5, { headshot: true })], world, () => true);
  assert.equal(fx.numbers.length, 2);
  assert.equal(fx.numbers[1].head, true);
  fx.settings.damageNumbers = false;
  fx.handle([hit(5)], world, () => true);
  assert.equal(fx.numbers.length, 2, '關掉就不跳');
  // 被別人打（不是自己打的）不跳
  fx.settings.damageNumbers = true;
  fx.handle([hit(5, { by: 3 })], world, () => true);
  assert.equal(fx.numbers.length, 2);
});
