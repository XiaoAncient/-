import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { TOP } from '../src/data/train.js';
import { TM_MELEE, TM_FEEL } from '../src/data/trainmelee.js';
import { newRun } from '../src/sim/trainrun.js';
import { spawnHordeAt } from '../src/sim/zombies.js';
import { makeItem } from '../src/sim/inventory.js';
import { trainMeleeTick, tmPredict, tmEncodeFull, tmDecodeFull, tmShovePress } from '../src/sim/trainmelee.js';
import { sanitizeInput } from '../src/sim/player.js';
import { cleanEvents } from '../src/net/events.js';
import { Predictor } from '../src/net/predict.js';
import { SIM_DT, GAME_VERSION } from '../src/config.js';
import { GameServer } from '../src/net/server.js';
import { NetClient } from '../src/net/client.js';

// 0.93.1 火車模式的近戰：加入的人自己先揮（按下去馬上揮，打中的停頓、刀光、聲音先出來；扣血、殭屍的反應等房主）

const DT = SIM_DT;
// 一個火車世界、一個拿著近戰的人（前面 at 放殭屍，站著不動）
function arena(weapon, at = []) {
  const w = createWorld(7, null, { map: TRAIN_MAP, players: 2, run: newRun(7) });
  w.entities.filter((e) => e.horde).forEach((e) => (e.dead = true));
  w.zm.toSpawn = 0;
  const p = w.players[0];
  p.x = 30;
  p.y = TOP + 2.5;
  p.angle = 0;
  p.slot = 2;
  p.melee = makeItem(w, weapon);
  const zs = at.map(([dx, dy]) => {
    const z = spawnHordeAt(w, 'zombie', w.zm.windows[0], p.x + dx, p.y + dy);
    z.zstate = 'in';
    z.hp = z.maxHp = 5000;
    z.zstunUntil = 1e9;
    return z;
  });
  w.events.length = 0;
  return { w, p, zs };
}
const input = (p, o = {}) => sanitizeInput({ ...emptyInput(), aimX: p.x + 5, aimY: p.y, ...o });
// 一串按鍵：點一下、按住蓄滿放開（重擊）、揮的時候再點（接著揮）、F 推
function script(id) {
  const n = Math.round((TM_MELEE.tap + TM_FEEL[id].charge + 0.05) / DT);
  const s = [];
  s.push({ firePressed: true, fireHeld: true });
  for (let i = 0; i < 40; i++) s.push({});
  for (let i = 0; i < n; i++) s.push({ firePressed: i === 0, fireHeld: true });
  for (let i = 0; i < 30; i++) s.push({});
  s.push({ firePressed: true, fireHeld: true });
  for (let i = 0; i < 12; i++) s.push({});
  s.push({ firePressed: true, fireHeld: true }); // 揮的時候按：揮完接著出
  for (let i = 0; i < 60; i++) s.push({});
  s.push({ throw: 'smoke' });
  for (let i = 0; i < 40; i++) s.push({});
  return s;
}
const view = (T) => ({
  seq: T.seq, swingDir: T.swingDir, hs: +T.hs.toFixed(4),
  act: T.act && { id: T.act.id, kind: T.act.kind, heavy: T.act.heavy, type: T.act.type, t: +T.act.t.toFixed(4), pending: Boolean(T.act.pending), struck: T.act.struck, done: T.act.done, recover: +T.act.recover.toFixed(4) },
  hold: T.hold && { id: T.hold.id, t: +T.hold.t.toFixed(4), c: +T.hold.c.toFixed(4), charging: T.hold.charging, full: T.hold.full },
  queued: T.queued && { t: +T.queued.t.toFixed(4), released: T.queued.released },
});

test('預測：同一串按鍵，自己先算的跟房主算的一模一樣（動作、蓄力、接著揮、推、編號、體力），事件也一樣', () => {
  for (const id of ['melee_knife', 'melee_bat', 'melee_axe', 'melee_sledge']) {
    const A = arena(id);
    const B = arena(id);
    const out = [];
    for (const o of script(id)) {
      if (o.throw === 'smoke') {
        tmShovePress(A.p); // F：updatePlayer、predict.js 的 step 裡按的
        tmShovePress(B.p);
      }
      trainMeleeTick(A.w, A.p, input(A.p, o), DT);
      A.w.time += DT;
      tmPredict(B.w, B.p, input(B.p, o), DT, (ev) => out.push(ev));
      assert.deepEqual(view(B.p.tm), view(A.p.tm), id);
      assert.equal(B.p.stamina.toFixed(4), A.p.stamina.toFixed(4), `${id} 體力`);
    }
    const kinds = (list) => list.filter((e) => e.type.startsWith('tm')).map((e) => `${e.type}:${e.aid ?? e.hid}`);
    assert.deepEqual(kinds(out), kinds(A.w.events), `${id} 事件一樣`);
    assert.ok(out.some((e) => e.type === 'tmswing') && out.some((e) => e.type === 'tmshove'), '有揮有推');
    assert.equal(B.w.events.length, 0, '預測的事件不會放進世界');
  }
});

test('預測：打中只算停頓、打中幾隻（不扣血、殭屍不動、不出聲）；房主的那一下照樣扣血', () => {
  const B = arena('melee_bat', [[1, 0]]);
  const z = B.zs[0];
  const hp = z.hp;
  const x = z.x;
  const out = [];
  B.w.noises = [];
  for (let i = 0; i < 40; i++) tmPredict(B.w, B.p, input(B.p, { firePressed: i === 0, fireHeld: i === 0 }), DT, (ev) => out.push(ev));
  const hit = out.find((e) => e.type === 'tmhit');
  assert.ok(hit, '先算出打中了');
  assert.equal(hit.id, z.id);
  assert.equal(z.hp, hp, '不扣血');
  assert.equal(z.x, x, '殭屍不動');
  assert.equal(z.tmHs ?? 0, 0, '殭屍不會停');
  assert.equal(B.w.events.length, 0);
  assert.equal((B.w.noises ?? []).length, 0, '殭屍聽不到');
  // 房主：一樣的按鍵，扣血、殭屍往後退、事件的編號一樣
  const A = arena('melee_bat', [[1, 0]]);
  for (let i = 0; i < 40; i++) {
    trainMeleeTick(A.w, A.p, input(A.p, { firePressed: i === 0, fireHeld: i === 0 }), DT);
    A.w.time += DT;
  }
  const real = A.w.events.find((e) => e.type === 'tmhit');
  assert.ok(A.zs[0].hp < 5000, '房主扣血');
  assert.equal(real.aid, hit.aid, '同一個動作的編號');
});

test('完整狀態：送過去再接著算，跟房主一樣（揮到一半、蓄到一半、排著下一下、打過的殭屍不會再打一次）', () => {
  for (const cut of [5, 30, 70, 95, 130]) {
    const A = arena('melee_axe', [[1, 0], [1.2, 0.6]]);
    const s = script('melee_axe');
    let i = 0;
    for (; i < cut; i++) {
      stepWorldMulti(A.w, new Map(A.w.players.map((q) => [q.id, q === A.p ? input(A.p, s[i]) : emptyInput()])));
      A.w.zm.toSpawn = 0;
    }
    const enc = JSON.parse(JSON.stringify(tmEncodeFull(A.p.tm, A.w.time)));
    const B = arena('melee_axe', [[1, 0], [1.2, 0.6]]);
    B.p.x = A.p.x;
    B.p.y = A.p.y;
    B.p.stamina = A.p.stamina;
    B.p.exhausted = A.p.exhausted;
    B.p.staminaDelay = A.p.staminaDelay;
    B.p.tm = tmDecodeFull(enc, B.p);
    B.p.tmClock = 0;
    assert.deepEqual(view(B.p.tm), view(A.p.tm), `${cut}：收到的狀態一樣`);
    // 房主已經打過的殭屍（編號）：接著算也不會再打一次
    const hitBefore = A.p.tm.act?.hit ? [...A.p.tm.act.hit] : [];
    const zmap = new Map(A.zs.map((z, k) => [z.id, B.zs[k].id]));
    if (B.p.tm.act?.hit) B.p.tm.act.hit = new Set(hitBefore.map((id) => zmap.get(id)));
    const out = [];
    for (; i < s.length; i++) {
      stepWorldMulti(A.w, new Map(A.w.players.map((q) => [q.id, q === A.p ? input(A.p, s[i]) : emptyInput()])));
      A.w.zm.toSpawn = 0;
      if (s[i].throw === 'smoke') tmShovePress(B.p); // F（房主那邊在 updatePlayer 裡按）
      tmPredict(B.w, B.p, input(B.p, s[i]), DT, (ev) => out.push(ev));
    }
    assert.equal(B.p.tm.seq, A.p.tm.seq, `${cut}：之後的動作編號一樣`);
    const again = out.filter((e) => e.type === 'tmhit' && hitBefore.some((id) => zmap.get(id) === e.id) && e.aid === A.p.tm.seq);
    assert.equal(again.length, 0, `${cut}：打過的不會再打`);
  }
  // 壞掉的資料：當沒有
  const { p } = arena('melee_bat');
  for (const bad of [null, 5, 'x', [], [1, 2], { a: 1 }]) assert.equal(tmDecodeFull(bad, p), null);
  const T = tmDecodeFull([1, 'x', 9, NaN, -5, 1e9, 1, [1, 1e9, 9, 99], [NaN, 1], [3, 0, 1, 99, 1e9, -1, 9, 99, 1e9, 1, 99, 99, 99, 999, 9, 9, -3, ['a', 5]], ['x', 1, 1]], p);
  assert.ok(T.hold.c <= 1 && T.hold.t <= 60);
  assert.ok(T.act.windup <= 3 && T.act.recover <= 6 && T.act.t <= T.act.windup + T.act.strike + T.act.recover);
  assert.deepEqual([...T.act.hit], [5]);
  assert.ok(Number.isFinite(T.lunge.vx) && T.lunge.t <= 1);
  assert.equal(tmDecodeFull([0, 0, 1, 0, 0, 0, 0, 0, 0, [1, 0, 0, 0, 0.1, 0.2, 0.1, 0.3, 0, 1, 1, 1, 1, 0, 0, 0, 0, []], 0], { melee: null }).act, null, '手上沒有近戰：不接著揮');
});

test('事件：編號照格式檢查（壞掉的變 -1）', () => {
  const evs = cleanEvents([
    { type: 'tmswing', id: 3, aid: 12, x: 1, y: 1, a0: 0, heavy: false, kind: 'sweep', cls: 'light' },
    { type: 'tmhit', id: 4, by: 3, aid: 'x', x: 1, y: 1, ang: 0, bang: 0, heavy: false, cls: 'light', snd: 'blade', kill: false, gib: false, hs: 0.01, fl: 0, side: 1 },
    { type: 'tmcharged', id: 3, hid: 7 },
  ], 100, 100);
  assert.equal(evs[0].aid, 12);
  assert.equal(evs[1].aid, -1);
  assert.equal(evs[2].hid, 7);
});

test('連線（伺服器的房間，來回大約 0.1 秒）：B 按下去自己馬上揮；打中、刀光、聲音只放一次；殭屍照樣被房主打；動作編號對得上', () => {
  const CODE = '931932';
  const LAG = 3; // 單程幾步（60 步一秒）
  const srv = new GameServer({ seed: 43, code: CODE });
  const open = (first) => {
    const c = { inbox: [], closed: false };
    c.link = srv.connect((t) => c.inbox.push(JSON.parse(t)), () => (c.closed = true));
    c.say = (m) => srv.message(c.link, JSON.stringify(m));
    c.say(first);
    return c;
  };
  const join = (name) => open({ t: 'hello', v: GAME_VERSION, code: CODE, name, room: TRAIN_MAP });
  const room = srv.rooms.get(TRAIN_MAP);
  const a = join('A');
  const b = join('B');
  srv.tick();
  b.say({ t: 'ready', on: true });
  srv.tick();
  a.say({ t: 'start' });
  srv.tick();
  const w = room.world;
  w.zm.train.intro = null;
  for (const e of w.entities) if (e.horde) e.despawn = true;
  srv.tick();
  w.zm.toSpawn = 0;
  const pa = w.players.find((p) => p.name === 'A');
  const pb = w.players.find((p) => p.name === 'B');
  pb.x = 30;
  pb.y = TOP + 2.5;
  pa.x = 26;
  pa.y = TOP + 2.5;
  pb.slot = 2;
  pb.melee = makeItem(w, 'melee_axe');
  pb.stamina = pb.staminaMax = 30;
  const mir = new NetClient({ host: 'x', port: 1, code: CODE, name: 'B' });
  mir.seq = 1e6; // 測試直接送輸入（不經過 sendInput）
  mir.handle(b.inbox.find((m) => m.t === 'w'));
  b.inbox.length = 0;
  const pred = new Predictor();
  const me = mir.world.player;
  const toSrv = [];
  const toCli = [];
  const shown = [];
  let q = 1;
  let firstAct = null;
  const s = script('melee_axe');
  const W = 20; // 先站著收幾則畫面狀態（自己的角色先動要有房主算的起點）
  let z = null;
  for (let i = 0; i < W + s.length + 30; i++) {
    if (i === W) {
      z = spawnHordeAt(w, 'zombie', w.zm.windows[0], pb.x + 1, pb.y);
      z.zstate = 'in';
      z.hp = z.maxHp = 5000;
      z.zstunUntil = 1e9;
    }
    const o = (i >= W && s[i - W]) || {};
    const inp = { ...emptyInput(), aimX: pb.x + 5, aimY: pb.y, ...o };
    const myQ = q++;
    toSrv.push({ at: i + LAG, m: { t: 'in', i: inp, q: myQ } });
    pred.push(mir.world, myQ, inp);
    if (i === W) firstAct = me.tm?.act ?? me.tm?.hold ?? null;
    for (const x of toSrv.filter((x) => x.at <= i)) b.say(x.m);
    toSrv.splice(0, toSrv.filter((x) => x.at <= i).length);
    a.say({ t: 'in', i: { ...emptyInput(), aimX: pa.x + 5, aimY: pa.y }, q: myQ });
    w.zm.toSpawn = 0;
    srv.tick();
    for (const m of b.inbox.splice(0)) toCli.push({ at: i + LAG, m });
    const due = toCli.filter((x) => x.at <= i);
    toCli.splice(0, due.length);
    let snap = false;
    for (const x of due) if (x.m.t === 's') {
      mir.handle(x.m);
      snap = true;
    }
    if (snap) pred.reconcile(mir.world, mir.world.ackQ);
    shown.push(...pred.filter(mir.world, mir.world.events.splice(0)));
  }
  assert.ok(firstAct, '按下去的那一步：自己的畫面馬上開始揮（不用等房主）');
  assert.ok(z.hp < 5000, '房主那邊照樣打到殭屍');
  const mine = shown.filter((e) => (e.type === 'tmhit' ? e.by : e.id) === pb.id);
  for (const type of ['tmswing', 'tmend', 'tmshove']) {
    const ids = mine.filter((e) => e.type === type).map((e) => e.aid);
    assert.ok(ids.length > 0, `有 ${type}`);
    assert.equal(new Set(ids).size, ids.length, `${type} 每個動作只放一次`);
  }
  const hits = mine.filter((e) => e.type === 'tmhit');
  assert.ok(hits.some((e) => e.pred), '打中：自己先算出來');
  assert.ok(hits.some((e) => e.dup), '房主的那一份標著已經放過（只補血、打死的聲音）');
  const loud = hits.filter((e) => !e.dup);
  assert.equal(new Set(loud.map((e) => `${e.aid}:${e.id}`)).size, loud.length, '打中的聲音、鏡頭只放一次');
  assert.equal(me.tm.seq, pb.tm.seq, '動作的編號對得上');
  assert.equal(me.tm.act, null, '最後都揮完了');
  srv.stop?.();
});
