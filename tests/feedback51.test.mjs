import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createWorld, stepWorld, emptyInput } from '../src/sim/world.js';
import { makeItem } from '../src/sim/inventory.js';
import { unlockDoor } from '../src/sim/doors.js';
import { B } from '../src/sim/tiles.js';
import { GameMap } from '../src/sim/map.js';
import { WEAPONS } from '../src/data/items.js';
import { MINE_EXTRACTS } from '../src/data/raid_mine.js';
import { SFX_FILES, GUN_SOUNDS, gunRec } from '../src/audio.js';
import { GameHost } from '../src/net/host.js';
import { GAME_VERSION } from '../src/config.js';

// 0.51：每一把槍自己的錄音、鑰匙用一次就沒了、背包和箱子比較柔的聲音、組隊房間（大廳）也能買保險

test('槍聲：每一把會開槍的槍都有錄音（檔案都在），而且大部分的槍聽起來不一樣', () => {
  const combos = new Set();
  let n = 0;
  for (const [id, w] of Object.entries(WEAPONS)) {
    if (w.energy || w.cone || w.chain || w.nail || w.type === 'bow' || w.type === 'launcher' || w.train) continue; // 0.90 火車模式的槍（槓桿步槍改 5.56）跟原本那把同一種聲音 // 殭屍模式的特殊武器、弓、榴彈另外合成
    const r = gunRec(id);
    assert.ok(r, `${id} 有錄音`);
    assert.ok(GUN_SOUNDS.includes(r.s), id);
    for (const k of [1, 2]) {
      const rel = SFX_FILES[`gun_${r.s}_${k}`];
      assert.ok(rel && fs.existsSync(new URL(`../${rel}`, import.meta.url)), `${id}：${rel}`);
    }
    combos.add(`${r.s}@${r.rate ?? 1}`);
    n++;
  }
  assert.ok(combos.size >= n - 2, `${n} 把槍有 ${combos.size} 種不同的聲音`);
  assert.equal(new Set(GUN_SOUNDS).size, GUN_SOUNDS.length);
  assert.ok(GUN_SOUNDS.length >= 19);
  for (const old of ['gun_pistol', 'gun_rifle', 'gun_sniper', 'gun_shotgun', 'ui_open', 'ui_close']) assert.ok(!Object.hasOwn(SFX_FILES, old), `${old} 不用了`);
  // 錄音是 48 kHz（以前降到 24 kHz，聽起來比較糊、粗）
  const b = fs.readFileSync(new URL(`../${SFX_FILES.gun_ak_1}`, import.meta.url));
  assert.equal(b.readUInt32LE(24), 48000);
});

test('背包、箱子：打開的聲音照容器的種類（木箱、櫃子、保險箱、屍體…），都有檔案', () => {
  const audio = fs.readFileSync(new URL('../src/audio.js', import.meta.url), 'utf8');
  for (const kind of ['bag', 'crate', 'cabinet', 'medbox', 'gunbox', 'safe', 'stash', 'stashbox', 'corpse', 'pile']) assert.match(audio, new RegExp(`\\b${kind}: \\['inv_`), kind);
  for (const k of ['inv_bag_open', 'inv_close', 'inv_corpse', 'inv_pile', 'inv_crate', 'inv_cabinet', 'inv_latch', 'inv_click']) assert.ok(fs.existsSync(new URL(`../${SFX_FILES[k]}`, import.meta.url)), k);
  const main = fs.readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.match(main, /sound\.bag\(inv\.open, c \? c\.kind : 'bag'\)/);
});

test('鑰匙用一次就沒了：開門的時候用掉（放在安全包裡的也是）', () => {
  const map = new GameMap(20, 20);
  map.setBlock(10, 10, B.LOCKED);
  const world = createWorld(1, { map, spawn: { x: 10.5, y: 11.5 }, npcSpawns: [], locks: [{ x: 10, y: 10, lock: 'radar' }] });
  const p = world.player;
  (p.secure ??= []).push(makeItem(world, 'key_radar'));
  assert.equal(unlockDoor(world, 10, 10, p), true);
  assert.equal(map.getBlock(10, 10), B.DOOR_OPEN);
  assert.ok(!p.secure.some((it) => it.id === 'key_radar'), '安全包裡的鑰匙用掉了');
  assert.ok(world.events.some((e) => e.type === 'notice' && e.text.includes('用掉了')));
  // 開了的門之後就是一般的門：再來一次不用鑰匙
  map.setBlock(10, 10, B.DOOR);
  assert.equal(world.map.getBlock(10, 10), B.DOOR);
});

test('鑰匙用一次就沒了：從要鑰匙的撤離點（坑道閘門）撤離時用掉', () => {
  const world = createWorld(7331, null, { map: 'mine' });
  const p = world.player;
  const e4 = MINE_EXTRACTS.find((e) => e.type === 'key');
  for (const e of world.entities) if (e.kind === 'npc') e.dead = true;
  p.inv.push(makeItem(world, 'key_tunnel'), makeItem(world, 'key_tunnel'));
  p.x = p.px = e4.x + 0.5;
  p.y = p.py = e4.y + 0.5;
  for (let i = 0; i < 60 * 10 && !p.result; i++) stepWorld(world, emptyInput());
  assert.ok(p.result?.extracted);
  assert.equal(p.inv.filter((it) => it.id === 'key_tunnel').length, 1, '用掉一把（帶兩把的剩一把）');
});

test('組隊房間（大廳）：買了保險把新的裝備告訴房主，開始的時候照新的（保險的記號也收到了）', () => {
  const CODE = '123456';
  const host = new GameHost({ seed: 5, code: CODE, lobby: true });
  const c = { inbox: [] };
  c.sess = host.connect((t) => c.inbox.push(JSON.parse(t)), () => {});
  const say = (m) => host.message(c.sess, JSON.stringify(m));
  const gun = { uid: 1, id: 'rifle_ar', n: 1, mag: 30, ammoId: 'ammo_762' };
  say({ t: 'hello', v: GAME_VERSION, code: CODE, name: '小明', loadout: { weapons: [gun, null], inv: [] } });
  assert.equal(c.sess.stage, 'lobby');
  say({ t: 'gear', loadout: 'nope' });
  say({ t: 'gear', loadout: [1, 2] });
  assert.equal(c.sess.join.loadout.weapons[0].id, 'rifle_ar', '不是物件的不理');
  say({ t: 'gear', loadout: { weapons: [{ ...gun, ins: 'r3-77' }, null], inv: [] } });
  assert.equal(c.sess.strikes, 0, '不算違規');
  say({ t: 'ready', on: true });
  host.startRaid();
  assert.equal(c.sess.stage, 'play');
  assert.ok(c.sess.insTokens.has('r3-77'), '保險的記號收到了');
  assert.equal(c.sess.player.weapons[0].ins, 'r3-77');
});
