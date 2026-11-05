import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, emptyInput } from '../src/sim/world.js';
import { GameMap } from '../src/sim/map.js';
import { dealDamage } from '../src/sim/combat.js';
import { canSee } from '../src/sim/ai.js';
import { emitNoise } from '../src/sim/noise.js';
import { lineClear, angleDiff } from '../src/sim/visibility.js';
import { WEAPONS } from '../src/data/items.js';
import { ENEMIES } from '../src/data/enemies.js';
import { MAPS } from '../src/data/maps.js';
import { B, OPAQUE } from '../src/sim/tiles.js';
import { GameHost } from '../src/net/host.js';
import { createMirror, applySnapshot } from '../src/net/client.js';
import { GAME_VERSION } from '../src/config.js';

// 0.56：狙擊手（每張地圖）、王牌狙擊手（市區的 Boss）。紅外線瞄著你，瞄滿才開槍；子彈飛得慢，聽到槍聲再閃還來得及

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const muzzles = (world, id) => world.events.filter((ev) => ev.type === 'muzzle' && ev.id === id).length;

// 空曠的場地：玩家在西邊。西北角有一間四面都是牆的小房間（把玩家藏起來）
function field(type, x = 60.5, y = 20.5, angle = Math.PI, h = 40, seed = 1) {
  const map = new GameMap(130, h);
  for (let yy = 2; yy <= 4; yy++) for (let xx = 2; xx <= 4; xx++) if (xx !== 3 || yy !== 3) map.setBlock(xx, yy, B.WALL);
  const world = createWorld(seed, { map, spawn: { x: 25.5, y: 20.5 }, npcSpawns: [{ type, x, y, angle }] });
  world.player.hp = world.player.maxHp = 1e6; // 不要被打死（只看狙擊手怎麼打）
  const s = world.entities.find((e) => e.type === type);
  pin(s, [[x, y, angle]]);
  return { world, p: world.player, s };
}
// 狙擊點固定在這幾個地方（空地上每個地方都一樣好，不然會挑到別的地方）
function pin(s, pts) {
  s.perches = pts.map(([x, y, a]) => ({ x, y, views: [a] }));
  s.perchI = 0;
  s.x = s.home.x = pts[0][0];
  s.y = s.home.y = pts[0][1];
  s.angle = s.look = pts[0][2];
}
function hide(p) {
  p.x = p.px = 3.5;
  p.y = p.py = 3.5;
}
const laserOn = (world, p) => world.lasers.some((l) => l.on === p.id);

test('每張地圖都有狙擊手、市區還有王牌狙擊手：重型狙擊槍裝狙擊鏡，身上有煙霧彈、閃光彈和高級狙擊子彈；狙擊點看不到玩家的出生點', () => {
  for (const map of ['forest', 'mine', 'city']) {
    const world = createWorld(7, null, { map });
    const snipers = world.entities.filter((e) => e.type === 'sniper');
    assert.ok(snipers.length >= 3, `${map}：${snipers.length} 個狙擊手`);
    for (const s of [...snipers, ...world.entities.filter((e) => e.type === 'sniperboss')]) {
      const boss = s.type === 'sniperboss';
      assert.equal(s.weapons[0].id, 'sniper_heavy');
      assert.equal(s.weapons[0].att?.sight, 'att_scope');
      assert.equal(s.inv.find((i) => i.id === 'throw_smoke')?.n, 2);
      assert.ok(s.inv.find((i) => i.id === 'throw_flash')?.n >= 1);
      const ammo = s.carry.find((i) => i.id === (boss ? 'ammo_308_hap' : 'ammo_308_ap'));
      assert.ok(ammo && ammo.n >= (boss ? 10 : 8) && ammo.n <= 12, `${s.type} 身上的子彈 ${ammo?.n}`);
      for (const q of s.perches) { // Boss 的巡邏路線也一樣（審查後）
        for (const sp of MAPS[map].spawns) {
          const d = Math.hypot(sp.x - q.x, sp.y - q.y);
          assert.ok(d >= 40 && (d >= ENEMIES[s.type].sniper.scope + 5 || !lineClear(world.map, OPAQUE, q.x, q.y, sp.x, sp.y)), `${map} 的狙擊點 (${q.x}, ${q.y}) 看得到出生點 ${sp.id}`);
        }
      }
    }
    if (map === 'city') {
      const b = world.entities.find((e) => e.type === 'sniperboss');
      const span = Math.max(...b.perches.flatMap((q) => b.perches.map((r) => dist(q, r))));
      assert.ok(b && b.boss && b.perches.length >= 6 && span > 140, `市區有王牌狙擊手，巡邏路線橫跨市區（${b.perches.length} 個路口、最遠 ${span.toFixed(0)} 格）`);
    } else assert.ok(!world.entities.some((e) => e.type === 'sniperboss'), 'Boss 只在市區');
  }
});

test('狙擊鏡：面向的方向 35 格外也看得到你（一般敵人只有 17 格）；旁邊、灌木後面、煙裡看不到', () => {
  const { world, p, s } = field('sniper', 60.5, 20.5);
  p.x = 25.5;
  p.y = 20.5;
  assert.ok(canSee(world, s, p), '正前方 35 格');
  const merc = { ...s, scope: null };
  assert.ok(!canSee(world, merc, p), '沒有狙擊鏡看不到');
  p.y = 34.5; // 偏了 22 度（狙擊鏡只有正負 18 度）
  assert.ok(!canSee(world, s, p), '旁邊');
  p.y = 20.5;
  world.map.setBlock(45, 20, B.BUSH);
  assert.ok(!canSee(world, s, p), '灌木後面');
  world.map.setBlock(45, 20, B.NONE);
  world.smokes.push({ x: 40.5, y: 20.5, t: 3, dur: 25, radius: 4.5 });
  assert.ok(!canSee(world, s, p), '煙裡');
});

test('被盯上：身上有一條紅外線，瞄滿才開槍；站著不動會被打中', () => {
  for (const type of ['sniper', 'sniperboss']) {
    const { world, p, s } = field(type, 60.5, 20.5);
    let on = null;
    let shot = null;
    let hit = null;
    for (let i = 0; i < 60 * 15 && hit === null; i++) {
      stepWorld(world, emptyInput());
      if (on === null && laserOn(world, p)) on = world.time;
      for (const ev of world.events.splice(0)) {
        if (ev.type === 'muzzle' && ev.id === s.id && shot === null) shot = world.time;
        if (ev.type === 'hit' && ev.id === p.id) hit = world.time;
      }
    }
    const S = ENEMIES[type].sniper;
    assert.ok(on !== null && shot !== null && hit !== null, `${type}：紅外線 ${on}、開槍 ${shot}、打中 ${hit}`);
    assert.ok(shot - on >= S.aim, `${type}：紅外線指著你 ${(shot - on).toFixed(2)} 秒才開槍（至少 ${S.aim} 秒）`);
    assert.ok(hit - shot >= 0.45, `子彈飛了 ${(hit - shot).toFixed(2)} 秒`);
  }
});

test('聽到槍聲再閃（0.25 秒後才開始跑）：子彈還沒飛到，閃得掉（普通的、王牌的都一樣）', () => {
  assert.ok(35 / WEAPONS.sniper_heavy.speed >= 0.55, '35 格外飛半秒以上');
  for (const type of ['sniper', 'sniperboss']) {
    let shots = 0;
    let hits = 0;
    for (let seed = 1; seed <= 4; seed++) {
      const { world, p, s } = field(type, 60.5, 20.5, Math.PI, 40, seed);
      let go = null;
      let dir = 1;
      for (let i = 0; i < 60 * 12; i++) {
        const inp = emptyInput();
        if (go !== null && world.time >= go && world.time < go + 0.6) {
          inp.moveY = dir;
          inp.sprint = true;
        }
        stepWorld(world, inp);
        for (const ev of world.events.splice(0)) {
          if (ev.type === 'muzzle' && ev.id === s.id) {
            shots++;
            go = world.time + 0.25;
            dir = p.y > 20.5 ? -1 : 1;
          }
          if (ev.type === 'hit' && ev.id === p.id) hits++;
        }
      }
    }
    assert.ok(shots >= 8, `${type} 開了 ${shots} 槍`);
    assert.equal(hits, 0, `${type} 打中 ${hits} 槍`);
  }
});

test('提前量：一直往同一個方向跑，紅外線指在你前面（照你跑的方向）', () => {
  const { world, p, s } = field('sniperboss', 60.5, 30.5, Math.PI, 80);
  p.x = p.px = 28.5;
  p.y = p.py = 15.5;
  let ahead = 0;
  let n = 0;
  for (let i = 0; i < 60 * 8; i++) {
    stepWorld(world, { ...emptyInput(), moveY: 1 });
    world.events.length = 0;
    if (s.state === 'combat' && s.laser && world.time > 3 && p.y < 70) {
      n++;
      // 紅外線那條線在你的位置（x）時的 y：比你前面
      const y = s.y + (s.laser.y - s.y) * ((p.x - s.x) / (s.laser.x - s.x));
      if (y > p.y + 0.4) ahead++;
    }
  }
  assert.ok(n > 30 && ahead / n > 0.8, `紅外線在你前面的比例 ${ahead}/${n}`);
});

test('你躲起來：紅外線盯著你消失的地方一陣子（不會追過來），之後再回去掃視', () => {
  const { world, p, s } = field('sniper', 60.5, 20.5);
  for (let i = 0; i < 60 * 8 && s.state !== 'combat'; i++) stepWorld(world, emptyInput());
  assert.equal(s.state, 'combat');
  hide(p);
  const S = ENEMIES.sniper.sniper;
  const t0 = world.time;
  while (world.time < t0 + S.watch - 0.5) stepWorld(world, emptyInput());
  assert.equal(s.state, 'combat');
  assert.ok(s.laser, '紅外線還開著');
  assert.ok(Math.abs(angleDiff(Math.atan2(20.5 - s.y, 25.5 - s.x), s.angle)) < 0.1, '指著你消失的地方');
  assert.ok(dist(s, s.home) < 0.5, '沒有追過來');
  while (world.time < t0 + S.watch + 1.5) stepWorld(world, emptyInput());
  assert.equal(s.state, 'perch', '回去掃視');
  assert.ok(dist(s, s.home) < 0.5);
});

test('太近：11～14 格看得到你在靠近就丟閃光彈；9 格內丟煙霧彈、跑到另一個狙擊點', () => {
  const { world, p, s } = field('sniper', 60.5, 20.5);
  pin(s, [[60.5, 20.5, Math.PI], [90.5, 30.5, Math.PI]]);
  p.x = p.px = 42.5;
  const thrown = [];
  let reloc = null;
  for (let i = 0; i < 60 * 14; i++) {
    const inp = emptyInput();
    const d = dist(s, p);
    if (d > 4 && reloc === null) { // 他開始換位置就不追了
      inp.moveX = (s.x - p.x) / d;
      inp.moveY = (s.y - p.y) / d;
      inp.sprint = true;
    }
    stepWorld(world, inp);
    for (const ev of world.events.splice(0)) if (ev.type === 'throw' && ev.id === s.id) thrown.push([ev.kind, d]);
    if (s.state === 'relocate' && reloc === null) reloc = d;
  }
  const flash = thrown.find(([k]) => k === 'flash');
  const smoke = thrown.find(([k]) => k === 'smoke');
  assert.ok(flash && flash[1] >= 11 && flash[1] <= 14.5, `閃光彈 ${flash}`);
  assert.ok(smoke && smoke[1] < ENEMIES.sniper.sniper.close + 0.5, `煙霧彈 ${smoke}`);
  assert.ok(reloc !== null, '換位置');
  assert.ok(dist(s, { x: 90.5, y: 30.5 }) < 3, `跑到另一個狙擊點（在 ${s.x.toFixed(1)}, ${s.y.toFixed(1)}）`);
});

test('被看不到的人打到：紅外線轉過去指著打過來的地方，找不到就丟煙霧彈換位置', () => {
  const { world, p, s } = field('sniper', 62.5, 20.5, 0);
  for (let y = 0; y < 40; y++) if (y !== 20) world.map.setBlock(30, y, B.WALL);
  pin(s, [[62.5, 20.5, 0], [90.5, 32.5, 0]]);
  hide(p); // 打他的人躲在牆後面（看不到）
  for (let i = 0; i < 60; i++) stepWorld(world, emptyInput());
  dealDamage(world, s, 5, { ...p, x: 25.5, y: 25.5 }, WEAPONS.sniper_bolt);
  for (let i = 0; i < 60; i++) stepWorld(world, emptyInput()); // 轉身要一下子（轉了快半圈）
  assert.equal(s.state, 'combat');
  assert.ok(s.laser && Math.abs(angleDiff(Math.atan2(25.5 - s.y, 25.5 - s.x), s.angle)) < 0.1, '紅外線指著打過來的地方');
  world.events.length = 0;
  for (let i = 0; i < 60 * 1; i++) stepWorld(world, emptyInput());
  assert.ok(world.events.some((ev) => ev.type === 'throw' && ev.id === s.id && ev.kind === 'smoke'), '丟煙霧彈');
  assert.equal(s.state, 'relocate');
  assert.equal(s.perchI, 1);
});

test('聽到聲音：不離開狙擊點，轉過去用狙擊鏡看', () => {
  const { world, p, s } = field('sniper', 60.5, 20.5, Math.PI);
  hide(p);
  for (let i = 0; i < 30; i++) stepWorld(world, emptyInput());
  emitNoise(world, 75.5, 30.5, 60, 'gun', p.id);
  for (let i = 0; i < 60 * 3; i++) stepWorld(world, emptyInput());
  assert.ok(Math.abs(angleDiff(Math.atan2(10, 15), s.angle)) < 0.4, `轉過去（面向 ${s.angle.toFixed(2)}）`);
  assert.ok(dist(s, s.home) < 0.5, '沒有離開');
});

test('王牌狙擊手：沿著大街的路口巡邏整張地圖', () => {
  const world = createWorld(12345, null, { map: 'city' });
  const p = world.player;
  p.hp = p.maxHp = 1e9;
  p.x = p.px = 322.5; // 藏在大樓室內那一塊的角落
  p.y = p.py = 218.5;
  const b = world.entities.find((e) => e.type === 'sniperboss');
  const start = { x: b.x, y: b.y };
  const seen = new Set([b.perchI]);
  let far = 0;
  for (let i = 0; i < 60 * 150; i++) {
    stepWorld(world, emptyInput());
    world.events.length = 0;
    seen.add(b.perchI);
    far = Math.max(far, dist(b, start));
  }
  assert.ok(seen.size >= 4, `走過 ${seen.size} 個路口`);
  assert.ok(far > 60, `離起點最遠 ${far.toFixed(0)} 格`);
});

test('連線：紅外線送給附近的人（指著他的標出來），很遠的不送；壞掉的資料不要', () => {
  const h = new GameHost({ seed: 5, code: '123456' });
  const inbox = [];
  const a = h.connect((t) => inbox.push(JSON.parse(t)), () => {});
  h.message(a, JSON.stringify({ t: 'hello', v: GAME_VERSION, code: '123456', name: 'A' }));
  h.tick();
  const pa = a.player;
  h.world.lasers = [
    { x0: pa.x + 50, y0: pa.y, x1: pa.x, y1: pa.y, on: pa.id }, // 從 50 格外指著他
    { x0: pa.x + 60, y0: pa.y + 10, x1: pa.x + 1, y1: pa.y + 3, on: -1 }, // 經過他附近
    { x0: pa.x + 150, y0: pa.y + 150, x1: pa.x + 120, y1: pa.y + 160, on: 99 }, // 很遠
  ].map((l) => ({ ...l, x0: Math.min(l.x0, h.world.map.w - 1), y0: Math.min(l.y0, h.world.map.h - 1), x1: Math.min(l.x1, h.world.map.w - 1), y1: Math.min(l.y1, h.world.map.h - 1) }));
  const snap = h.snapshot(a, [], []);
  assert.equal(snap.lz.length, 2);
  assert.equal(snap.lz[0][4], 1, '指著他');
  assert.equal(snap.lz[1][4], 0);
  const w = inbox.find((m) => m.t === 'w');
  const mirror = createMirror(w.seed, w.id);
  applySnapshot(mirror, { ...snap, lz: [...snap.lz, [1, 2, 'x', 4], 'bad', [1e9, -1e9, 3, 4, 1]] });
  assert.equal(mirror.lasers.length, 3);
  assert.equal(mirror.lasers[0].on, mirror.player.id);
  assert.ok(mirror.lasers[2].x0 <= mirror.map.w + 8 && mirror.lasers[2].y0 >= -8, '位置限制在地圖附近');
  applySnapshot(mirror, { ...snap, lz: undefined });
  assert.equal(mirror.lasers.length, 0, '沒有就清掉');
});

test('審查後：換一個人瞄要重新瞄滿；被閃到、打針（紅外線斷掉）之後也要重新瞄', async () => {
  const { addPlayer } = await import('../src/sim/world.js');
  const { world, p, s } = field('sniper', 60.5, 20.5);
  const b = addPlayer(world, { name: 'B', spawn: { x: 3.5, y: 3.5 } });
  b.hp = b.maxHp = 1e6;
  for (let i = 0; i < 60 * 10 && !(s.holdT > 1.4); i++) stepWorld(world, emptyInput());
  assert.ok(s.holdT > 1.4, '快瞄滿了');
  hide(p);
  b.x = b.px = 27.5;
  b.y = b.py = 22.5;
  world.events.length = 0;
  const t0 = world.time;
  let shot = null;
  for (let i = 0; i < 60 * 6 && shot === null; i++) {
    stepWorld(world, emptyInput());
    if (muzzles(world, s.id)) shot = world.time - t0;
  }
  assert.ok(shot >= ENEMIES.sniper.sniper.aim, `換人之後 ${shot?.toFixed(2)} 秒才開槍`);
  // 瞄著 B 快瞄滿了，被閃到 1 秒：恢復之後重新瞄
  for (let i = 0; i < 60 * 2; i++) stepWorld(world, emptyInput());
  while (s.holdT < 1) stepWorld(world, emptyInput());
  s.blindT = 1;
  world.events.length = 0;
  let after = null;
  const t1 = world.time;
  for (let i = 0; i < 60 * 6 && after === null; i++) {
    stepWorld(world, emptyInput());
    if (muzzles(world, s.id)) after = world.time - t1;
  }
  assert.ok(after >= 1 + ENEMIES.sniper.sniper.reaim - 0.05, `被閃到之後 ${after?.toFixed(2)} 秒才開槍`);
});

test('審查後：換位置只換到附近的狙擊點（Boss 只到相鄰的路口），換位置的路上被看得到的人打到就停下來瞄他', () => {
  const world = createWorld(7, null, { map: 'city' });
  const p = world.player;
  p.hp = p.maxHp = 1e9;
  p.x = p.px = 322.5; // 藏在大樓室內那一塊的角落
  p.y = p.py = 218.5;
  const b = world.entities.find((e) => e.type === 'sniperboss');
  for (let i = 0; i < 60; i++) stepWorld(world, emptyInput());
  const start = { x: b.x, y: b.y };
  dealDamage(world, b, 1, { ...p, x: b.x - 30, y: b.y + 2 }, WEAPONS.sniper_bolt);
  for (let i = 0; i < 60 * 2.5 && b.state !== 'relocate'; i++) stepWorld(world, emptyInput());
  assert.equal(b.state, 'relocate');
  const goal = b.perches[b.perchI];
  assert.ok(dist(goal, start) <= 60, `換到 ${dist(goal, start).toFixed(0)} 格外的路口`);
  // 路上（剛開始跑，還不會自己停下來瞄）被看得到的人打到：停下來瞄他（空地上）
  const f = field('sniper', 60.5, 20.5, Math.PI);
  pin(f.s, [[60.5, 20.5, Math.PI], [90.5, 30.5, 0]]);
  hide(f.p);
  for (let i = 0; i < 30; i++) stepWorld(f.world, emptyInput());
  dealDamage(f.world, f.s, 1, { ...f.p, x: 30.5, y: 25.5 }, WEAPONS.sniper_bolt);
  for (let i = 0; i < 60 * 3 && f.s.state !== 'relocate'; i++) stepWorld(f.world, emptyInput());
  assert.equal(f.s.state, 'relocate');
  for (let i = 0; i < 20; i++) stepWorld(f.world, emptyInput());
  f.p.x = f.p.px = f.s.x + Math.cos(f.s.angle) * 15;
  f.p.y = f.p.py = f.s.y + Math.sin(f.s.angle) * 15;
  assert.ok(canSee(f.world, f.s, f.p));
  dealDamage(f.world, f.s, 1, f.p, WEAPONS.sniper_bolt);
  stepWorld(f.world, emptyInput());
  assert.equal(f.s.state, 'combat');
});

test('審查後：紅外線指著看不到的人，連線只送到牆（不會露出他在哪）；站著不動的測試敵人沒有紅外線', () => {
  const h = new GameHost({ seed: 5, code: '123456' });
  const inbox = [];
  const a = h.connect((t) => inbox.push(JSON.parse(t)), () => {});
  h.message(a, JSON.stringify({ t: 'hello', v: GAME_VERSION, code: '123456', name: 'A' }));
  h.tick();
  const pa = a.player;
  h.world.lasers = [{ x0: pa.x + 10, y0: pa.y + 10, x1: pa.x + 10, y1: pa.y - 5, on: 987654, wx: pa.x + 10, wy: pa.y - 9 }]; // 指著一個他看不到的人
  const snap = h.snapshot(a, [], []);
  assert.deepEqual(snap.lz[0].slice(2), [Math.round((pa.x + 10) * 1000) / 1000, Math.round((pa.y - 9) * 1000) / 1000, 0]);
  const { world, s } = field('sniper', 60.5, 20.5);
  for (let i = 0; i < 60 * 4 && !s.laser; i++) stepWorld(world, emptyInput());
  assert.ok(world.lasers.length === 1);
  s.frozen = true;
  stepWorld(world, emptyInput());
  assert.equal(world.lasers.length, 0);
});
