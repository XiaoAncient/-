import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, emptyInput, spawnEnemy } from '../src/sim/world.js';
import { isBackstab } from '../src/sim/combat.js';
import { ITEMS } from '../src/data/items.js';
import { LINES, LINE_KEYS } from '../src/data/voices.js';
import { STARTER, PUSH, THROW_KIT, ARMORY, HEIST, cleanPick, cleanHeistSave, heistBuy, heistEquip, levelOf } from '../src/data/heist.js';
import { soundAlarm, placeDeploy, refillThrows, throwCount } from '../src/sim/heist.js';
import { GameServer } from '../src/net/server.js';
import { GAME_VERSION, SIM_DT } from '../src/config.js';

// 0.71：搶劫模式的一般警察看不到人就架槍、喊話，一陣子沒人出來才一部分推進；投擲物欄（再帶一種）、補投擲物

const secs = (s) => Math.ceil(s / SIM_DT);
const heist = (map = 'heist_bank', pick = {}, seed = 4242) => {
  const w = createWorld(seed, null, { map, heist: { ...STARTER, ...pick } });
  w.player.hsMasked = true;
  return w;
};
const put = (p, x, y, fx = x, fy = y - 1) => {
  p.x = p.px = x;
  p.y = p.py = y;
  p.vx = p.vy = 0;
  p.angle = Math.atan2(fy - y, fx - x);
};
const only = (w) => {
  w.entities = w.entities.filter((e) => e.kind !== 'npc');
};
const run = (w, n = 1, inp = emptyInput()) => {
  const out = [];
  for (let i = 0; i < n; i++) {
    stepWorld(w, inp);
    out.push(...w.events);
  }
  return out;
};
const cop = (w, type, x, y, angle = 0) => {
  const e = spawnEnemy(w, type, x, y, angle);
  Object.assign(e, { police: true, huntUntil: 1e9, carry: [], noLoot: true });
  return e;
};
// 銀行：經理辦公室（關著門）、大廳
const OFFICE = [38.5, 8.5];
const LOBBY = [30.5, 22.5];

test('架槍：交火中你躲起來了，一般警察不追，停在原地對著你消失的地方', () => {
  const w = heist();
  only(w);
  soundAlarm(w);
  w.hs.huntT = 1e9; // 不要每 2.5 秒去找人
  const p = w.player;
  p.hp = p.maxHp = 1e6;
  put(p, ...LOBBY);
  const e = cop(w, 'cop', LOBBY[0] + 6, LOBBY[1], Math.PI);
  run(w, secs(1));
  assert.equal(e.state, 'combat', '看到了');
  const at = { x: e.x, y: e.y };
  put(p, 2.5, 34.5); // 不見了
  run(w, secs(4));
  assert.equal(e.state, 'hold', '架槍');
  assert.ok(Math.hypot(e.x - at.x, e.y - at.y) < 1.5, '沒有追過去');
  assert.ok(Math.hypot(e.holdAt.x - LOBBY[0], e.holdAt.y - LOBBY[1]) < 2, '對著你消失的地方');
  // 特殊警察照樣衝（不架槍）
  const d = cop(w, 'hdozer', LOBBY[0] + 4, LOBBY[1] + 3, Math.PI);
  run(w, secs(3));
  assert.notEqual(d.state, 'hold', '推土機不架槍');
});

test('找你的時候：照路走到離你 stop 格內就停下來架槍（不會走進你躲的房間）；從瞄著的地方冒出來反應很快', () => {
  const w = heist();
  only(w);
  soundAlarm(w);
  const p = w.player;
  p.hp = p.maxHp = 1e6;
  put(p, ...OFFICE);
  const e = cop(w, 'cop', 35.5, 34.5, -Math.PI / 2); // 大街
  w.hs.huntT = 0;
  run(w, secs(20));
  assert.equal(e.state, 'hold', `停下來架槍（${e.state}）`);
  assert.ok(e.y > 11.5, `沒有走進辦公室（${e.x.toFixed(1)}, ${e.y.toFixed(1)}）`);
  assert.ok(Math.hypot(e.x - p.x, e.y - p.y) > 3);
  // 從他瞄著的地方走出來：反應很快
  const a = Math.atan2(e.holdAt.y - e.y, e.holdAt.x - e.x);
  e.angle = a;
  w.hs.huntT = 1e9;
  put(p, e.x + Math.cos(a) * 2.5, e.y + Math.sin(a) * 2.5);
  run(w, 1);
  assert.equal(e.state, 'combat');
  assert.ok(e.reactT < 0.4, `已經瞄好了：${e.reactT.toFixed(2)} 秒`);
});

test('推進：全場 wait 秒沒看到人，挑一部分推進（特警、重裝先），越推越多；看到人了從頭算；架槍的時候會喊話', () => {
  const w = heist();
  only(w);
  soundAlarm(w);
  Object.assign(w.hs, { phase: 'assault', wave: 1, timer: 999, pushAt: w.time, seenAt: -1e9, huntT: 1e9 });
  const p = w.player;
  p.hp = p.maxHp = 1e6;
  put(p, ...OFFICE);
  const cops = [cop(w, 'swat', 30.5, 27.5), cop(w, 'swat', 32.5, 27.5), ...[0, 1, 2, 3].map((i) => cop(w, 'cop', 36.5 + i * 2, 27.5))];
  for (const e of cops) Object.assign(e, { state: 'hold', holdAt: { x: 35.5, y: 30 }, holdFor: { x: OFFICE[0], y: OFFICE[1] } });
  const step = (s) => {
    const ev = [];
    for (let i = 0; i < secs(s); i++) {
      w.hs.spawnT = 1e9;
      ev.push(...run(w, 1));
      for (const e of cops) if (e.hsPush > w.time) e.frozen = true; // 推進的人先停住（不要碰到人，才看得到下一次推進）
    }
    return ev;
  };
  const pushing = () => cops.filter((e) => e.hsPush > w.time);
  const ev = step(PUSH.wait[0] - 1);
  assert.equal(pushing().length, 0, '還沒到時間');
  assert.ok(ev.some((x) => x.type === 'say' && x.line === 'taunt'), '架槍的時候喊話');
  const ev2 = step(1.2);
  assert.equal(pushing().length, Math.ceil(6 * PUSH.share[0]), '第一次推三分之一');
  assert.ok(pushing().every((e) => e.type === 'swat'), '特警先');
  assert.ok(ev2.some((x) => x.type === 'say' && x.line === 'push'), '喊「衝進去」');
  step(PUSH.wait[0]);
  assert.equal(pushing().length, 2 + Math.ceil(4 * PUSH.share[1]), '第二次推更多');
  // 看到人了：從頭算
  w.hs.seenAt = w.time;
  step(PUSH.wait[0] + 0.2);
  assert.equal(pushing().length, 4 + Math.ceil(2 * PUSH.share[0]), '看到過人：比例從頭算');
  assert.ok(LINES.taunt.length && LINES.push.length && LINE_KEYS.includes('taunt'));
});

test('投擲物欄：買、帶（要等級、贓款），存檔只認買過的；帶進去的數量；喘息、彈藥包補 1 個', () => {
  assert.equal(cleanPick({ throw: 'throw_flash' }).throw, 'throw_flash');
  assert.equal(cleanPick({ throw: 'throw_frag' }).throw, '', '手榴彈本來就帶');
  assert.equal(cleanPick({ throw: '__proto__' }).throw, '');
  const h = cleanHeistSave({ cash: 50000, pick: { throw: 'throw_flash' } });
  assert.equal(h.pick.throw, '', '沒買的不能帶');
  assert.match(heistBuy(h, 'throw', 'throw_flash'), /要 4 級/);
  h.xp = 1e6;
  assert.equal(heistBuy(h, 'throw', 'throw_flash'), null);
  assert.equal(h.cash, 50000 - ARMORY.throw.throw_flash);
  assert.deepEqual([h.throws, h.pick.throw], [['throw_flash'], 'throw_flash']);
  assert.equal(heistBuy(h, 'throw', 'throw_flash'), '已經有了');
  assert.equal(heistEquip(h, 'throw', ''), null);
  assert.equal(h.pick.throw, '');
  assert.ok(heistEquip(h, 'throw', 'throw_smoke'), '還沒買煙霧彈');
  assert.equal(cleanHeistSave(JSON.parse(JSON.stringify({ ...h, pick: { ...h.pick, throw: 'throw_flash' } }))).pick.throw, 'throw_flash', '存檔讀回來');
  assert.ok(levelOf(h.xp).level >= 4);
  // 帶進去
  const w = heist('heist_bank', { throw: 'throw_flash', cls: 'enforcer' });
  only(w);
  const p = w.player;
  assert.equal(throwCount(p, 'throw_flash'), THROW_KIT.throw_flash);
  assert.equal(throwCount(p, 'throw_frag'), HEIST.grenades);
  assert.equal(refillThrows(w, p, 1), 0, '滿的不補');
  // 用掉了：喘息補 1 個
  p.inv = p.inv.filter((it) => ITEMS[it.id].cat !== 'throw');
  soundAlarm(w);
  Object.assign(w.hs, { phase: 'assault', wave: 1, timer: 0.01, spawnT: 1e9 });
  const ev = run(w, 2);
  assert.equal(w.hs.phase, 'break');
  assert.deepEqual([throwCount(p, 'throw_flash'), throwCount(p, 'throw_frag')], [1, 1], '每一種補 1 個');
  assert.ok(ev.some((x) => x.type === 'notice' && x.id === p.id && /投擲物/.test(x.text)));
  // 彈藥包：子彈是滿的也補投擲物
  placeDeploy(w, p);
  const k = w.hs.deps[0];
  put(p, k.x, k.y + 0.8, k.x, k.y);
  run(w, 1, { ...emptyInput(), interactPressed: true, interactHeld: true });
  assert.deepEqual([throwCount(p, 'throw_flash'), throwCount(p, 'throw_frag')], [2, 2], '彈藥包補 1 個');
  assert.equal(k.uses, 3);
});

test('特警還沒丟出去的閃光彈：打倒他就掉在地上，走過去撿（最多 3 顆）；連線看得到是閃光彈', () => {
  const w = heist();
  only(w);
  soundAlarm(w);
  const p = w.player;
  put(p, ...LOBBY);
  const s = cop(w, 'swat', LOBBY[0] + 3, LOBBY[1], Math.PI);
  s.frozen = true;
  s.hp = 1;
  run(w, secs(0.5), { ...emptyInput(), firePressed: true, fireHeld: true, aimX: s.x, aimY: s.y });
  assert.ok(s.dead);
  const k = w.hs.pickups.find((q) => q.item === 'throw_flash');
  assert.ok(k, '掉了一顆閃光彈');
  put(p, k.x, k.y);
  const ev = run(w, 1);
  assert.equal(throwCount(p, 'throw_flash'), 1);
  assert.ok(ev.some((x) => x.type === 'hsAmmo' && x.id === p.id && x.kind === 1));
  // 已經 3 顆：撿不起來
  refillThrows(w, { inv: p.inv, hsThrowMax: { throw_flash: 3 } }, 5);
  w.hs.pickups.push({ id: 99, x: p.x, y: p.y, t: 30, item: 'throw_flash' });
  run(w, 1);
  assert.equal(throwCount(p, 'throw_flash'), 3);
  assert.ok(w.hs.pickups.some((q) => q.id === 99), '留在地上');
  // 連線：子彈盒和閃光彈分得出來
  const CODE = '717171';
  const srv = new GameServer({ seed: 7, code: CODE });
  const inbox = [];
  const link = srv.connect((t) => inbox.push(JSON.parse(t)), () => {});
  srv.message(link, JSON.stringify({ t: 'hello', v: GAME_VERSION, code: CODE, name: '甲', room: 'heist_bank' }));
  srv.tick();
  srv.message(link, JSON.stringify({ t: 'start' }));
  srv.tick();
  const world = srv.rooms.get('heist_bank').world;
  const me = link.sess.player;
  world.hs.pickups.push({ id: 1, x: me.x + 1, y: me.y, t: 30, item: 'throw_flash' }, { id: 2, x: me.x - 1, y: me.y, t: 30 });
  srv.tick();
  srv.tick();
  const snap = [...inbox].reverse().find((m) => m.t === 's');
  assert.deepEqual(snap.hs.pk.map((q) => q[2]), [1, 0]);
});

test('審查修正：架槍的警察背刺不算偷襲；推進的人丟了閃光彈先背對著等它爆、喊「衝進去」一定喊得出來', () => {
  const w = heist();
  only(w);
  soundAlarm(w);
  const p = w.player;
  p.hp = p.maxHp = 1e6;
  put(p, ...OFFICE);
  const e = cop(w, 'cop', 35.5, 34.5, -Math.PI / 2);
  w.hs.huntT = 0;
  run(w, secs(20));
  assert.equal(e.state, 'hold');
  put(p, e.x - Math.cos(e.angle) * 1.2, e.y - Math.sin(e.angle) * 1.2);
  p.crouching = true;
  assert.equal(isBackstab(w, p, e), false, '架槍的警察知道你在附近');
  // 推進：特警丟閃光彈，大家先等它爆
  const v = heist();
  only(v);
  soundAlarm(v);
  Object.assign(v.hs, { phase: 'assault', wave: 1, timer: 999, pushAt: v.time, seenAt: -1e9, huntT: 1e9 });
  const q = v.player;
  q.hp = q.maxHp = 1e6;
  put(q, 10.5, 36.5);
  const s = cop(v, 'swat', 23.5, 36.5, 0); // 背對著你（看不到）；中間沒有車擋著，閃光彈丟得過去
  Object.assign(s, { state: 'hold', holdAt: { x: 30, y: 36.5 }, holdFor: { x: 10.5, y: 36.5 } });
  s.sayAt = v.time; // 剛剛才說過話：「衝進去」還是要喊
  const ev = [];
  for (let i = 0; i < secs(PUSH.wait[0] + 0.3); i++) {
    v.hs.spawnT = 1e9;
    ev.push(...run(v, 1));
    if (s.hsPush > v.time) break;
  }
  assert.ok(s.hsPush > v.time, '推進了');
  assert.ok(ev.some((x) => x.type === 'say' && x.line === 'push'), '喊了');
  assert.ok(ev.some((x) => x.type === 'throw' || v.throwables.some((t) => t.kind === 'flash')), '丟了閃光彈');
  assert.ok(s.pushGo > v.time && s.state === 'hold', '先站著等');
  run(v, secs(PUSH.flashWait + 0.3));
  assert.ok(!(s.blindT > 0), '沒有閃到自己');
  assert.notEqual(s.state, 'hold', '爆了之後衝過去');
});
