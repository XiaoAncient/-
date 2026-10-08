import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, emptyInput } from '../src/sim/world.js';
import { zoneOf, outsidePos } from '../src/sim/zones.js';
import { emitNoise, canHear } from '../src/sim/noise.js';
import { findInteractable } from '../src/sim/containers.js';
import { extractStatus, extractDefs, raidTime, TIMED_OPEN } from '../src/sim/raid.js';
import { GameHost } from '../src/net/host.js';
import { createMirror, applySnapshot } from '../src/net/client.js';
import { GAME_VERSION } from '../src/config.js';
import { PORTAL_COOLDOWN, PORTAL_FIRE_DELAY } from '../src/sim/portals.js';

const WAIT = Math.ceil(PORTAL_COOLDOWN * 60) + 1; // 大門、樓梯每 0.8 秒才能再用一次

// 市區的大樓：大門、樓梯按 E 傳送；大樓裡外、不同樓層聽不到（只聽得到從大門傳過來的）；敵人會跟過來

function city() {
  const world = createWorld(7331, null, { map: 'city' });
  for (const e of world.entities) if (e.kind === 'npc') e.dead = true; // 敵人先拿開
  const p = world.player;
  p.hp = p.maxHp = 1e6;
  return world;
}
const step = (world, input = {}, n = 1) => {
  for (let i = 0; i < n; i++) stepWorld(world, { ...emptyInput(), ...input });
};
// 站到傳送點前面、面對它
function standAt(world, e, portal) {
  e.x = e.px = portal.ax;
  e.y = e.py = portal.ay;
  e.angle = Math.atan2(portal.y + 0.5 - portal.ay, portal.x + 0.5 - portal.ax);
}
const towerDoor = (world) => world.portals.find((q) => q.zone === 0 && q.label === '公司大樓');

test('大門：外面按 E 進到 1 樓，裡面按 E 出來；樓梯上下樓；太遠按不到', () => {
  const world = city();
  const p = world.player;
  const door = towerDoor(world);
  standAt(world, p, door);
  assert.equal(findInteractable(world, p)?.kind, 'portal');
  step(world, { interactPressed: true });
  const z1 = zoneOf(world, p.x, p.y);
  assert.ok(z1 > 0, '進到大樓裡');
  assert.equal(world.zones[z1 - 1].label, '公司大樓 1 樓');
  assert.ok(Math.hypot(p.x - p.px, p.y - p.py) < 1e-9, '不會從外面滑過來');
  // 剛進來：馬上再按 E 出不去（不能在門口一直進出），也不能馬上開槍
  assert.ok(p.fireCd >= PORTAL_FIRE_DELAY - 1e-9);
  const back = world.portals.find((q) => q.zone === z1 && q.kind === 'door');
  standAt(world, p, back);
  step(world, { interactPressed: true });
  assert.equal(zoneOf(world, p.x, p.y), z1, '0.8 秒內不能再用');
  step(world, {}, WAIT);
  // 上樓
  const up = world.portals.find((q) => q.zone === z1 && q.dir === 'up');
  standAt(world, p, up);
  step(world, { interactPressed: true });
  assert.equal(world.zones[zoneOf(world, p.x, p.y) - 1].label, '公司大樓 2 樓');
  step(world, {}, WAIT);
  // 下樓、出去
  const down = world.portals.find((q) => q.zone === zoneOf(world, p.x, p.y) && q.dir === 'down');
  standAt(world, p, down);
  step(world, { interactPressed: true });
  assert.equal(zoneOf(world, p.x, p.y), z1);
  step(world, {}, WAIT);
  const exit = world.portals.find((q) => q.zone === z1 && q.kind === 'door');
  standAt(world, p, exit);
  step(world, { interactPressed: true });
  assert.equal(zoneOf(world, p.x, p.y), 0);
  assert.ok(Math.hypot(p.x - door.ax, p.y - door.ay) < 0.01, '站在大門外面');
  // 太遠：按不到（連線的人不能從遠處傳送）
  step(world, {}, WAIT);
  p.x = p.px = door.ax;
  p.y = p.py = door.ay + 3;
  step(world, { interactPressed: true });
  assert.equal(zoneOf(world, p.x, p.y), 0);
});

test('聲音：大樓裡開槍，外面只有大門附近聽得到（小聲一點）；別棟大樓、別的樓層聽不到本來的聲音', () => {
  const world = city();
  const z1 = world.zones.findIndex((z) => z.label === '公司大樓 1 樓') + 1;
  const zone = world.zones[z1 - 1];
  const door = towerDoor(world);
  world.noises.length = 0;
  const n = emitNoise(world, zone.x + 10, zone.y + 10, 60, 'gun', -1);
  assert.equal(n.zone, z1);
  // 外面：本來的聲音聽不到（不同 zone），大門外面有傳出來的
  assert.equal(canHear(world, n, door.ax, door.ay + 2), false);
  const out = world.noises.find((m) => m.echo && m.zone === 0);
  assert.ok(out && Math.abs(out.x - door.ax) < 0.01, '從大門傳出來');
  assert.equal(out.radius, 30);
  assert.ok(canHear(world, out, door.ax, door.ay + 10));
  // 其他樓層：聽得到傳過去的；別棟大樓（座標上很近）聽不到
  const z2 = world.zones.findIndex((z) => z.label === '公司大樓 2 樓') + 1;
  assert.ok(world.noises.some((m) => m.echo && m.zone === z2));
  const police = world.zones.findIndex((z) => z.building === 'police') + 1;
  const pz = world.zones[police - 1];
  for (const m of world.noises) assert.equal(canHear(world, m, pz.x + 5, pz.y + 5), false, '警察局聽不到公司大樓裡的槍聲');
  // 外面的槍聲：從大門傳進 1 樓
  world.noises.length = 0;
  emitNoise(world, door.ax, door.ay + 5, 60, 'gun', -1);
  assert.ok(world.noises.some((m) => m.echo && m.zone === z1));
  // 很遠的腳步聲：不會傳進去
  world.noises.length = 0;
  emitNoise(world, door.ax + 40, door.ay + 40, 8, 'step', -1);
  assert.equal(world.noises.length, 1);
});

test('敵人：追你的人看到你走進大樓會跟進來；要回去的時候自己走大門出去', () => {
  const world = createWorld(7331, null, { map: 'city' });
  const p = world.player;
  p.hp = p.maxHp = 1e6;
  const door = towerDoor(world);
  // 留一個傭兵，其他拿開
  const npcs = world.entities.filter((e) => e.kind === 'npc');
  const m = npcs.find((e) => e.type === 'merc' && zoneOf(world, e.x, e.y) === 0);
  for (const e of npcs) if (e !== m) e.dead = true;
  m.guard = false;
  m.x = m.px = door.ax + 6;
  m.y = m.py = door.ay + 4;
  m.weapons[0].mag = 0; // 不要把你打死
  m.infiniteAmmo = false;
  m.inv = [];
  standAt(world, p, door);
  m.state = 'combat';
  m.targetId = p.id;
  m.lastSeen = { x: p.x, y: p.y };
  m.reactT = 0;
  step(world, { interactPressed: true });
  const z1 = zoneOf(world, p.x, p.y);
  assert.ok(z1 > 0);
  // 你往裡面走開一點
  p.x = p.px = p.x - 3;
  let followed = false;
  for (let i = 0; i < 60 * 15 && !followed; i++) {
    step(world);
    followed = zoneOf(world, m.x, m.y) === z1;
  }
  assert.ok(followed, '傭兵跟進大樓');
  // 回到外面原本的位置：走大門出去
  m.state = 'patrol';
  m.goal = { x: door.ax + 6, y: door.ay + 4 };
  m.path = null;
  m.targetId = null;
  p.x = p.px = 9999; // 不要被看到
  let back = false;
  for (let i = 0; i < 60 * 20 && !back; i++) {
    step(world);
    back = zoneOf(world, m.x, m.y) === 0;
  }
  assert.ok(back, '走大門出去');
});

test('連線：在外面的人收不到大樓裡的東西（角色、子彈、聲音的事件），大樓裡的人收得到同一層的', () => {
  const h = new GameHost({ seed: 7331, code: '123456', map: 'city' });
  const inA = [];
  const a = h.connect((t) => inA.push(JSON.parse(t)), () => {});
  h.message(a, JSON.stringify({ t: 'hello', v: GAME_VERSION, code: '123456', name: 'A' }));
  const inB = [];
  const b = h.connect((t) => inB.push(JSON.parse(t)), () => {});
  h.message(b, JSON.stringify({ t: 'hello', v: GAME_VERSION, code: '123456', name: 'B' }));
  const world = h.world;
  for (const e of world.entities) if (e.kind === 'npc') e.dead = true;
  const pa = a.player;
  const pb = b.player;
  pa.hp = pb.hp = 1e6;
  // A 站在地圖東邊（離室內那一塊很近）；B 在公司大樓屋頂
  pa.x = pa.px = 214.5;
  pa.y = pa.py = 100.5;
  const roof = world.zones.find((z) => z.label === '公司大樓屋頂');
  pb.x = pb.px = roof.x + 5.5;
  pb.y = pb.py = roof.y + 10.5;
  // B 開一槍、丟一個聲音
  world.bullets.push({ x: pb.x + 1, y: pb.y, px: pb.x, py: pb.y, dx: 1, dy: 0, speed: 0, left: 10, traveled: 0, shooter: pb.id, shooterName: 'B', shooterKind: 'player', weapon: 'pistol_old', pen: 1, dmgMul: 1, hs: 0, pellets: 1, dmg: 0, shot: 0, quiet: false, ox: pb.x, oy: pb.y, aim: null });
  world.events.push({ type: 'muzzle', id: pb.id, weapon: 'pistol_old', angle: 0, sx: pb.x, sy: pb.y, bow: false, noise: 35, sup: false, x: pb.x, y: pb.y });
  h.message(a, JSON.stringify({ t: 'in', i: emptyInput() }));
  h.message(b, JSON.stringify({ t: 'in', i: emptyInput() }));
  h.tick();
  const toA = inA.at(-1);
  assert.ok(!(toA.e ?? []).some((o) => o.i === pb.id), 'A 看不到 B');
  assert.equal((toA.b ?? []).length, 0, 'A 收不到大樓裡的子彈');
  assert.ok(!(toA.ev ?? []).some((ev) => ev.type === 'muzzle'), 'A 收不到大樓裡的槍聲（只會聽到從大門傳出來的）');
  assert.ok(!(toA.ev ?? []).some((ev) => ev.type === 'noise' && ev.noise.x > 220), 'A 收不到室內那一塊的聲音');
  const toB = inB.at(-1);
  assert.ok((toB.b ?? []).length >= 1, 'B 看得到自己的子彈');
  // 鏡像：傳送時直接跳過去
  const mirror = createMirror(inB.find((m) => m.t === 'w').seed, pb.id, 'city');
  applySnapshot(mirror, toB);
  const me = mirror.player;
  const snap = { ...toB, me: { ...toB.me, x: 150.5, y: 61.5 } };
  applySnapshot(mirror, snap);
  assert.equal(me.px, me.x, '一次移動很遠：不畫滑過去');
});

test('公司大樓屋頂的直升機：最後 5 分鐘才開，開了站上去可以撤離', () => {
  const world = city();
  const i = extractDefs(world).findIndex((e) => e.id === 'E5');
  const e5 = extractDefs(world)[i];
  assert.equal(e5.type, 'timed');
  assert.ok(zoneOf(world, e5.x, e5.y) > 0, '在屋頂（室內那一塊）');
  assert.equal(outsidePos(world, e5.x, e5.y).x, towerDoor(world).ax, '大地圖上畫在大樓的大門');
  step(world);
  assert.equal(world.raid.extracts[i].open, false);
  assert.equal(extractStatus(world, i).state, 'wait');
  world.time = raidTime(world) - TIMED_OPEN - 30;
  step(world);
  assert.equal(extractStatus(world, i).state, 'soon');
  world.time = raidTime(world) - TIMED_OPEN + 1;
  step(world);
  assert.equal(world.raid.extracts[i].open, true);
  const p = world.player;
  p.x = p.px = e5.x;
  p.y = p.py = e5.y;
  for (let k = 0; k < 60 * 10 && !p.result; k++) step(world);
  assert.equal(p.result?.extractId, 'E5');
});

test('審查修的：門口一直進出開槍不行；直升機的撤離點種類送得到；敵人聽到牆邊的槍聲不會走出大樓；傳送不算走路；自己的回音不送', async () => {
  const { cleanEvents } = await import('../src/net/events.js');
  // 1) 每一幀交替按 E、開槍＋E：大門 0.8 秒才能用一次
  const world = city();
  const p = world.player;
  const door = towerDoor(world);
  standAt(world, p, door);
  let flips = 0;
  let last = zoneOf(world, p.x, p.y);
  for (let i = 0; i < 120; i++) {
    const portal = world.portals.find((q) => q.zone === zoneOf(world, p.x, p.y) && q.kind === 'door' && (q.zone === 0 ? q === door : true));
    standAt(world, p, portal);
    step(world, { interactPressed: true, firePressed: i % 2 === 1, aimX: p.x + 5, aimY: p.y });
    const z = zoneOf(world, p.x, p.y);
    if (z !== last) flips++;
    last = z;
  }
  assert.ok(flips <= Math.ceil(120 / 60 / PORTAL_COOLDOWN) + 1, `2 秒內進出了 ${flips} 次`);
  // 2) 直升機（timed）的事件連線收得到
  assert.equal(cleanEvents([{ type: 'extractOpen', extract: 'E5', kind: 'timed', x: 241.5, y: 100.5 }], 324, 220)[0].kind, 'timed');
  // 3) 百貨公司 1 樓靠西邊牆的槍聲：裡面的拾荒者不會走出大樓
  const w2 = createWorld(7331, null, { map: 'city' });
  const mall = w2.zones.findIndex((z) => z.label === '百貨公司 1 樓') + 1;
  const mz = w2.zones[mall - 1];
  const npcs = w2.entities.filter((e) => e.kind === 'npc');
  const s = npcs.find((e) => zoneOf(w2, e.x, e.y) === mall);
  for (const e of npcs) if (e !== s) e.dead = true;
  w2.player.x = w2.player.px = 9999;
  s.guard = false;
  for (let k = 0; k < 30; k++) {
    s.state = 'idle';
    s.lastNoise = 0;
    emitNoise(w2, mz.x + 1.4, mz.y + 8.5, 60, 'gun', -1);
    step(w2, {}, 2);
    assert.equal(zoneOf(w2, s.x, s.y), mall, '拾荒者還在百貨公司裡');
    if (s.goal) assert.equal(zoneOf(w2, s.goal.x, s.goal.y), mall, '要去查看的地方在大樓裡');
  }
  // 4) 敵人走大門傳送：那一步不算走路
  const m = s;
  const exit = w2.portals.find((q) => q.zone === mall && q.kind === 'door');
  m.x = m.px = exit.ax;
  m.y = m.py = exit.ay;
  m.goal = { x: exit.x + 0.5, y: exit.y + 4 };
  m.state = 'patrol';
  m.portalT = undefined;
  m.path = null;
  w2.noises.length = 0;
  let steps = 0;
  for (let k = 0; k < 30 && zoneOf(w2, m.x, m.y) === mall; k++) step(w2);
  steps = w2.noises.filter((n) => n.kind === 'step' && n.sourceId === m.id && !n.echo).length;
  assert.ok(steps <= 3, `傳送後的腳步聲 ${steps}`);
});

test('連線：自己的聲音的回音不送給自己；中彈的方向是開槍的位置（開一槍就躲進大樓，不會知道他在室內哪裡）', () => {
  const h = new GameHost({ seed: 7331, code: '123456', map: 'city' });
  const inA = [];
  const a = h.connect((t) => inA.push(JSON.parse(t)), () => {});
  h.message(a, JSON.stringify({ t: 'hello', v: GAME_VERSION, code: '123456', name: 'A' }));
  const world = h.world;
  for (const e of world.entities) if (e.kind === 'npc') e.dead = true;
  const pa = a.player;
  const z1 = world.zones.find((z) => z.label === '公司大樓 1 樓');
  pa.x = pa.px = z1.x + 10.5;
  pa.y = pa.py = z1.y + 10.5;
  emitNoise(world, pa.x, pa.y, 40, 'gun', pa.id);
  h.message(a, JSON.stringify({ t: 'in', i: emptyInput() }));
  h.tick();
  const noises = (inA.at(-1).ev ?? []).filter((ev) => ev.type === 'noise' && ev.noise.sourceId === pa.id);
  assert.equal(noises.length, 1, '只收到自己本來的那一個');
  // 中彈方向：開槍的位置
  const w = city();
  const shooter = w.player;
  const victim = w.entities.find((e) => e.kind === 'npc');
  victim.dead = false;
  victim.hp = 1000;
  victim.x = victim.px = 120.5;
  victim.y = victim.py = 70.5;
  w.bullets.push({ x: 119.6, y: 70.5, px: 119.5, py: 70.5, dx: 1, dy: 0, speed: 60, left: 5, traveled: 3, shooter: shooter.id, shooterName: '你', shooterKind: 'player', weapon: 'pistol_old', pen: 1, dmgMul: 1, hs: 0, pellets: 1, dmg: 20, shot: 0, quiet: false, ox: 116.5, oy: 70.5, aim: null });
  shooter.x = shooter.px = 250.5; // 已經進大樓了
  shooter.y = shooter.py = 20.5;
  step(w);
  assert.ok(victim.lastHitFrom, '有被打到');
  assert.ok(Math.abs(victim.lastHitFrom.x - 116.5) < 0.01 && Math.abs(victim.lastHitFrom.y - 70.5) < 0.01, `方向 ${JSON.stringify(victim.lastHitFrom)}`);
});
