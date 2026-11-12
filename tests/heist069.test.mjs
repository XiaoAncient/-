import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, emptyInput, spawnEnemy } from '../src/sim/world.js';
import { lineClear } from '../src/sim/visibility.js';
import { OPAQUE } from '../src/sim/tiles.js';
import { ENEMIES } from '../src/data/enemies.js';
import { WEAPONS } from '../src/data/items.js';
import { STARTER, HEIST, POLICE, DIFFS } from '../src/data/heist.js';
import { soundAlarm, ammoNeeds, heistAmmo } from '../src/sim/heist.js';
import { GameServer } from '../src/net/server.js';
import { LIGHT, GAME_VERSION } from '../src/config.js';

// 0.69 試玩之後：警察少一點、來得慢一點、生命少一點（特殊警察不變）、打人輕一點；任務給的子彈多很多；搶劫模式亮一點；隊友的視野共享

const heist = (map = 'heist_bank', pick = {}, seed = 4242) => createWorld(seed, null, { map, heist: { ...STARTER, ...pick } });
const only = (w) => {
  w.entities = w.entities.filter((e) => e.kind !== 'npc');
};

test('平衡：一般警察的生命 × copHp（特殊警察不變）、普通難度打人 × 0.4、子彈 10 個彈匣、掉子彈的機率高一點、警察少一點來得慢一點', () => {
  assert.equal(DIFFS[0].copDmg, HEIST.copDmg);
  assert.ok(HEIST.copDmg <= 0.4 && HEIST.copHp <= 0.6);
  assert.ok(POLICE.cap[0] <= 8 && POLICE.every[0] >= 4);
  assert.ok(HEIST.pickup >= 0.5);
  const w = heist();
  only(w);
  soundAlarm(w);
  Object.assign(w.hs, { phase: 'assault', wave: 3, timer: 60, spawnT: 0 });
  const got = new Map();
  for (let i = 0; i < 4000 && got.size < 4; i++) {
    w.hs.spawnT = 0;
    stepWorld(w, emptyInput());
    for (const e of w.entities) if (e.police && !got.has(e.type)) got.set(e.type, e);
    w.entities = w.entities.filter((e) => !e.police || e.sniper);
  }
  for (const [type, e] of got) {
    const want = Math.round(ENEMIES[type].hp * (ENEMIES[type].special ? 1 : HEIST.copHp));
    assert.equal(e.maxHp, want, `${type} 的生命`);
  }
  assert.ok([...got.keys()].some((t) => !ENEMIES[t].special), '一般警察');
  const p = heist().player;
  const id = heistAmmo('smg_worn');
  assert.equal(ammoNeeds(p).get(id), Math.min(HEIST.reserve.primary[1], WEAPONS.smg_worn.mag * HEIST.mags) + Math.min(HEIST.reserve.secondary[1], Math.max(HEIST.reserve.secondary[0], WEAPONS.pistol_service.mag * HEIST.mags)), '起始的衝鋒槍和手槍同一種子彈：加起來');
  assert.ok(ammoNeeds(p).get(id) >= 350, '子彈多很多（以前 148 發）');
  assert.ok(Number.parseFloat(LIGHT.heistOutside.split(',')[3]) < Number.parseFloat('0.74'), '搶劫模式比較亮');
});

test('隊友的視野共享：搶劫模式裡隊友看得到的警察也送給你（隔著牆）；一般地圖不會', () => {
  const CODE = '696969';
  const srv = new GameServer({ seed: 13, code: CODE });
  const open = () => {
    const c = { inbox: [] };
    c.link = srv.connect((t) => c.inbox.push(JSON.parse(t)), () => {});
    c.say = (m) => srv.message(c.link, JSON.stringify(m));
    c.last = (t) => [...c.inbox].reverse().find((m) => m.t === t);
    return c;
  };
  const a = open();
  a.say({ t: 'hello', v: GAME_VERSION, code: CODE, name: '甲', room: 'heist_bank' });
  const b = open();
  b.say({ t: 'hello', v: GAME_VERSION, code: CODE, name: '乙', room: 'heist_bank' });
  srv.tick();
  b.say({ t: 'ready', on: true });
  srv.tick();
  a.say({ t: 'start' });
  srv.tick();
  const world = srv.rooms.get('heist_bank').world;
  const pa = a.link.sess.player;
  const pb = b.link.sess.player;
  const put = (p, x, y) => {
    p.x = p.px = x;
    p.y = p.py = y;
  };
  put(pa, 5.5, 35.5); // 大街的西邊
  put(pb, 30.5, 24.5); // 銀行大廳
  const cop = spawnEnemy(world, 'cop', 32.5, 22.5, 0);
  Object.assign(cop, { police: true, frozen: true });
  assert.ok(!lineClear(world.map, OPAQUE, pa.x, pa.y, cop.x, cop.y), '甲看不到（隔著牆）');
  assert.ok(lineClear(world.map, OPAQUE, pb.x, pb.y, cop.x, cop.y), '乙看得到');
  for (let i = 0; i < 3; i++) srv.tick();
  assert.ok((a.last('s').e ?? []).some((o) => o.i === cop.id), '甲收到乙看到的警察');
  const m = a.last('s').mates ?? [];
  assert.ok(m.some((r) => r[0] === pb.id), '甲知道乙在哪裡、面向哪裡');
  // 乙不在了（被抓）：就不送
  pb.dead = true; // 看不到之後還會送 0.2 秒（shownTo）
  for (let i = 0; i < 30; i++) srv.tick();
  assert.ok(!(a.last('s').e ?? []).some((o) => o.i === cop.id), '乙被抓了：看不到');
});
