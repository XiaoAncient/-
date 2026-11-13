import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, emptyInput, addPlayer } from '../src/sim/world.js';
import { findPath } from '../src/sim/pathfind.js';
import { emitNoise } from '../src/sim/noise.js';
import { B } from '../src/sim/tiles.js';
import { STARTER, STEALTH, BAGS, HEIST_LAYOUTS, HOLD_KINDS, SMASH, cleanHeistSave } from '../src/data/heist.js';
import { soundAlarm, heistTargets, heistPay, placeDeploy, objectives } from '../src/sim/heist.js';
import { suspect, targetable, trespasser, heistWallHit, maxPagers, stealthPayMul, inRestricted, ALARM_WHY } from '../src/sim/stealth.js';
import { GameServer } from '../src/net/server.js';
import { createMirror, applySnapshot } from '../src/net/client.js';
import { encodeEntity } from '../src/net/host.js';
import { cleanEvents } from '../src/net/events.js';
import { GAME_VERSION, SIM_DT } from '../src/config.js';

// 0.66：搶劫模式的潛入（面具、保全只懷疑可疑的人、平民報警、監視器、呼叫器、屍體、槍聲）、銀行經理的金庫密碼、百貨公司

const secs = (s) => Math.ceil(s / SIM_DT);
// 這幾步的事件（單人的事件會一直累積，只看新的）
const run = (w, n = 1, inp = emptyInput()) => {
  const e0 = w.events.length;
  for (let i = 0; i < n; i++) stepWorld(w, inp);
  return w.events.slice(e0);
};
const heist = (map = 'heist_bank', pick = {}, seed = 4242) => createWorld(seed, null, { map, heist: { ...STARTER, ...pick } });
const put = (p, x, y, fx = x, fy = y + 1) => {
  p.x = p.px = x;
  p.y = p.py = y;
  p.angle = Math.atan2(fy - y, fx - x);
};
const hold = (w, n) => run(w, n, { ...emptyInput(), interactHeld: true });
// 只留下 keep 裡的 NPC（其他保全、平民拿掉，免得看到東西就響）；監視器先關掉
const only = (w, keep = []) => {
  w.entities = w.entities.filter((e) => e.kind !== 'npc' || keep.includes(e));
  w.hs.looped = true;
};
const guards = (w) => w.entities.filter((e) => e.type === 'guard' && !e.dead);
// 0.74 起保全照路線巡邏：測試裡站在放的地方
const stand = (g) => Object.assign(g, { route: null, home: { x: g.x, y: g.y }, goal: null, path: null, state: 'idle', stateT: 99 });
const civs = (w) => w.entities.filter((e) => e.civ && !e.dead);
const free = (w, x, y) => !w.map.isSolid(Math.floor(x), Math.floor(y));
// 銀行大廳（公開的地方）、經理辦公室旁邊的走廊（員工區）
const LOBBY = [30.5, 22.5];
const STAFF = [40.5, 12.5];

// 一直跟在 e 旁邊（追著跑的平民）按住 E，直到 done()
function chase(w, p, e, done, max = secs(4)) {
  for (let i = 0; i < max && !done(); i++) {
    const at = [[0.6, 0], [-0.6, 0], [0, 0.6], [0, -0.6]].map(([dx, dy]) => [e.x + dx, e.y + dy]).find(([x, y]) => free(w, x, y));
    put(p, at[0], at[1], e.x, e.y);
    hold(w, 1);
  }
}

// 用消音槍打死 e（e 先剩 1 滴血，一發就死；在這一步裡面死，呼叫器才算）
function shootDead(w, p, e) {
  e.hp = 1;
  e.frozen = true;
  for (let i = 0; i < 90 && !e.dead; i++) run(w, 1, { ...emptyInput(), firePressed: true, fireHeld: true, aimX: e.x, aimY: e.y });
  assert.ok(e.dead, `打死${e.name}`);
  run(w, 1);
}

test('面具：一開始沒戴，不能開槍、丟東西、碰搶劫的東西；按 M 一秒後戴好；警報響了、之後才加入的都戴著', () => {
  const w = heist('heist_jewelry');
  const p = w.player;
  assert.equal(p.hsMasked, false);
  assert.equal(heistTargets(w, p).length, 0, '沒戴面具：搶劫的東西都不能碰');
  run(w, 10);
  const ev = run(w, 2, { ...emptyInput(), firePressed: true, fireHeld: true, aimX: p.x + 3, aimY: p.y });
  assert.ok(!ev.some((e) => e.type === 'muzzle'), '沒戴面具不能開槍');
  assert.ok(ev.some((e) => e.type === 'notice' && e.text.includes('M')), '提示按 M');
  run(w, 1, { ...emptyInput(), maskPressed: true });
  assert.ok(p.hsMaskT > 0 && !p.hsMasked, '戴面具要一點時間');
  const ev2 = run(w, secs(STEALTH.mask) + 1);
  assert.ok(p.hsMasked && ev2.some((e) => e.type === 'hsMask' && e.id === p.id), '戴好了');
  assert.ok(heistTargets(w, p).length > 0, '戴了就能碰（保險櫃）');
  const ev3 = run(w, 2, { ...emptyInput(), firePressed: true, fireHeld: true, aimX: p.x + 3, aimY: p.y });
  assert.ok(ev3.some((e) => e.type === 'muzzle'), '戴了就能開槍');
  // 警報響了：大家都戴上；之後才加入的直接戴著
  const w2 = heist('heist_bank');
  const q = addPlayer(w2, { name: '隊友', heist: STARTER });
  assert.ok(!w2.player.hsMasked && !q.hsMasked);
  soundAlarm(w2, 'gun');
  assert.ok(w2.player.hsMasked && q.hsMasked, '警報響了大家都戴上');
  assert.equal(w2.hs.why, 'gun');
  assert.ok(addPlayer(w2, { name: '晚到', heist: STARTER }).hsMasked, '警報響了才加入：戴著');
});

test('保全只懷疑可疑的人：沒戴面具在大廳走沒事；戴了面具、背著袋子、走進員工區就可疑；看到了警報就響', () => {
  const w = heist('heist_bank');
  const p = w.player;
  put(p, ...LOBBY);
  assert.ok(free(w, ...LOBBY) && free(w, ...STAFF));
  assert.ok(!suspect(w, p) && !targetable(w, p), '沒戴面具在大廳');
  put(p, ...STAFF);
  assert.ok(!suspect(w, p) && trespasser(w, p) && targetable(w, p), '0.74 員工區（經理辦公室外面）：還沒被請出去過不算可疑，保全會注意');
  p.hsWarned = 1;
  assert.ok(suspect(w, p) && !trespasser(w, p), '被請出去過：可疑');
  p.hsEscortT = 5;
  assert.ok(!suspect(w, p), '正在被請出去：不算');
  p.hsWarned = 0;
  p.hsEscortT = 0;
  put(p, ...LOBBY);
  p.hsBag = 1;
  assert.ok(suspect(w, p), '背著袋子');
  p.hsBag = null;
  p.hsMasked = true;
  assert.ok(suspect(w, p), '戴著面具');
  p.hsMasked = false;
  soundAlarm(w);
  assert.ok(targetable(w, p), '警報響了誰都打');
  // 保全看著沒戴面具的人（大廳）：不會響
  const look = (masked, at) => {
    const v = heist('heist_bank');
    const g = guards(v)[0];
    only(v, [g]);
    const me = v.player;
    me.hsMasked = masked;
    put(me, ...at);
    put(g, at[0] - 4, at[1], at[0], at[1]);
    stand(g);
    for (let i = 0; i < secs(6) && !v.hs.alarm; i++) run(v, 1);
    return v.hs;
  };
  assert.equal(look(false, LOBBY).alarm, false, '沒戴面具在大廳：保全不理你');
  // 沒戴面具的客人走路、開門：保全不會過來看（戴了面具的腳步聲會）
  const steps = (masked) => {
    const v = heist('heist_bank');
    const g = guards(v)[0];
    only(v, [g]);
    put(g, LOBBY[0], LOBBY[1] - 3, LOBBY[0], LOBBY[1] - 9); // 背對著
    stand(g);
    v.player.hsMasked = masked;
    put(v.player, LOBBY[0] + 1, LOBBY[1]); // 3 格多（腳步聲 8 × 保全的聽力 0.5）
    emitNoise(v, v.player.x, v.player.y, 8, 'step', v.player.id);
    run(v, 2);
    return g.state;
  };
  assert.notEqual(steps(false), 'investigate', '客人的腳步聲：不理');
  assert.equal(steps(true), 'investigate', '戴了面具的腳步聲：過來看');
  const a = look(true, LOBBY);
  assert.ok(a.alarm && a.why === 'guard', '戴著面具被保全看到：警報響');
  const b = look(false, STAFF);
  assert.equal(b.alarm, false, '0.74 沒戴面具走進員工區被看到：請出去（不會響，heist074 測）');
});

test('監視器：看到可疑的人一陣子警報就響；沒戴面具在大廳拍到沒事；重播畫面、干擾器就看不到；躲藏的技能比較慢', () => {
  const cam = (opts = {}) => {
    const w = heist('heist_bank', opts.pick ?? {});
    const p = w.player;
    for (const e of w.entities) if (e.kind === 'npc') e.frozen = true; // 只看監視器
    const c = w.hs.cams[0];
    put(p, c.x + Math.cos(c.base) * 4, c.y + Math.sin(c.base) * 4);
    assert.ok(free(w, p.x, p.y));
    p.hsMasked = opts.masked ?? true;
    if (opts.detectMul) p.detectMul = opts.detectMul;
    opts.before?.(w, p);
    return { w, p, c };
  };
  const a = cam();
  run(a.w, secs(1));
  assert.ok(a.c.detect > 0.3 && a.c.detect < 1, `慢慢發現（${a.c.detect.toFixed(2)}）`);
  assert.ok(a.p.hsSeen > 0.3, '畫面上的被發現');
  for (let i = 0; i < secs(4) && !a.w.hs.alarm; i++) run(a.w, 1);
  assert.equal(a.w.hs.why, 'camera');
  const bare = cam({ masked: false });
  run(bare.w, secs(3));
  assert.ok(bare.c.detect === 0 && !bare.w.hs.alarm, '沒戴面具的客人：不理');
  const looped = cam({ before: (w) => (w.hs.looped = true) });
  run(looped.w, secs(3));
  assert.ok(looped.c.detect === 0 && !looped.w.hs.alarm, '重播畫面');
  const ecm = cam({ pick: { cls: 'ghost' }, before: (w, p) => placeDeploy(w, p) });
  assert.equal(ecm.w.hs.deps[0].kind, 'ecm');
  run(ecm.w, secs(3));
  assert.ok(ecm.c.detect === 0 && !ecm.w.hs.alarm, '干擾器開著');
  const hide = cam({ detectMul: 0.5 });
  run(hide.w, secs(1));
  assert.ok(Math.abs(hide.c.detect - a.c.detect / 2) < 0.15 || hide.c.detect < a.c.detect * 0.7, '躲藏：慢一半');
});

test('監視器被打壞：子彈打到那一格就壞（消音槍沒人聽到）；打壞兩台保全室發現；重播畫面了打壞不算', () => {
  const w = heist('heist_bank', { primary: 'smg_silenced' });
  const p = w.player;
  for (const e of w.entities) if (e.kind === 'npc') e.frozen = true;
  const c = w.hs.cams[0];
  put(p, c.x + Math.cos(c.base) * 3, c.y + Math.sin(c.base) * 3);
  p.hsMasked = true;
  run(w, 10);
  let dead = [];
  for (let i = 0; i < 30 && !c.dead; i++) dead = dead.concat(run(w, 1, { ...emptyInput(), firePressed: true, fireHeld: true, aimX: c.x, aimY: c.y }));
  assert.ok(c.dead, '打壞了');
  assert.ok(dead.some((e) => e.type === 'hsCamDead'));
  assert.equal(w.hs.alarm, false, '消音槍、只壞一台：還沒響');
  assert.equal(w.hs.camsBroken, 1);
  run(w, secs(2));
  assert.equal(c.detect, 0, '壞了就看不到');
  const c2 = w.hs.cams[1];
  heistWallHit(w, c2.tx, c2.ty);
  assert.ok(w.hs.alarm && w.hs.why === 'cams', `打壞 ${STEALTH.broken} 台：保全室發現`);
  const v = heist('heist_bank');
  v.hs.looped = true;
  for (const q of v.hs.cams) heistWallHit(v, q.tx, q.ty);
  assert.ok(v.hs.cams.every((q) => q.dead) && !v.hs.alarm, '重播畫面了：保全室不會發現');
});

test('呼叫器：殺了保全呼叫器響，時間內按住 E 回；沒回、回滿了就響；干擾器開著時間不會走；保全看到屍體就響', () => {
  const setup = (pick = {}) => {
    const w = heist('heist_bank', { primary: 'smg_silenced', ...pick });
    const p = w.player;
    const gs = guards(w);
    only(w, gs);
    for (const g of gs) g.frozen = true;
    p.hsMasked = true;
    put(p, ...LOBBY);
    put(gs[0], LOBBY[0] + 3, LOBBY[1], LOBBY[0] + 6, LOBBY[1]); // 背對著你
    for (const [i, g] of gs.slice(1).entries()) put(g, 5.5 + i * 2, 45.5, 5.5 + i * 2, 50); // 其他的保全看不到大廳
    run(w, 10);
    return { w, p, g: gs[0], gs };
  };
  // 回呼叫器
  const a = setup();
  const ev = [];
  const e0 = a.w.events.length;
  shootDead(a.w, a.p, a.g);
  ev.push(...a.w.events.slice(e0));
  assert.ok(ev.some((e) => e.type === 'hsPager'), '呼叫器響了');
  assert.equal(a.w.hs.pagers.length, 1);
  assert.equal(a.w.hs.alarm, false);
  put(a.p, a.g.x - 0.9, a.g.y, a.g.x, a.g.y);
  const ok = hold(a.w, secs(STEALTH.pagerHold) + 2);
  assert.ok(ok.some((e) => e.type === 'hsPagerOk'), '回好了');
  assert.equal(a.w.hs.pagers.length, 0);
  assert.equal(a.w.hs.pagersUsed, 1);
  run(a.w, secs(STEALTH.pager) + 2);
  assert.equal(a.w.hs.alarm, false, '回了就沒事');
  // 沒回：時間到就響
  const b = setup();
  shootDead(b.w, b.p, b.g);
  run(b.w, secs(STEALTH.pager) - 10);
  assert.equal(b.w.hs.alarm, false);
  run(b.w, 20);
  assert.ok(b.w.hs.alarm && b.w.hs.why === 'pager', '時間到沒回');
  // 回滿了：再殺一個馬上響
  const c = setup();
  c.w.hs.pagersUsed = maxPagers(c.w);
  shootDead(c.w, c.p, c.g);
  assert.ok(c.w.hs.alarm && c.w.hs.why === 'pager', `一局最多回 ${STEALTH.pagers} 次`);
  // 干擾器開著：時間不會走
  const d = setup({ cls: 'ghost' });
  placeDeploy(d.w, d.p);
  shootDead(d.w, d.p, d.g);
  const t0 = d.w.hs.pagers[0].t;
  run(d.w, secs(3));
  assert.equal(d.w.hs.pagers[0].t, t0, '干擾器：呼叫器的時間停住');
  // 另一個保全看到屍體
  const e = setup();
  const watcher = e.gs[1];
  put(watcher, e.g.x, e.g.y + 3, e.g.x, e.g.y);
  shootDead(e.w, e.p, e.g);
  run(e.w, secs(1));
  assert.ok(e.w.hs.alarm && e.w.hs.why === 'body', '保全看到屍體');
});

test('槍聲：有人聽到就響；消音槍聽不到；呼叫器、技能多回幾次', () => {
  const w = heist('heist_bank', { primary: 'smg_silenced' });
  const p = w.player;
  for (const e of w.entities) if (e.kind === 'npc') e.frozen = true; // 站著不動（還是聽得到）
  w.hs.looped = true;
  p.hsMasked = true;
  put(p, ...LOBBY);
  run(w, 10);
  run(w, 20, { ...emptyInput(), firePressed: true, fireHeld: true, aimX: p.x, aimY: p.y + 5 });
  assert.equal(w.hs.alarm, false, '消音槍：沒人聽到');
  run(w, secs(1), { ...emptyInput(), slot: 1 });
  run(w, 3, { ...emptyInput(), firePressed: true, fireHeld: true, aimX: p.x, aimY: p.y + 5 });
  assert.ok(w.hs.alarm && w.hs.why === 'gun', '手槍：大廳的人聽到');
  // 技能：呼叫器多回 2 次（最多那個人的）
  const v = heist('heist_bank', { cls: 'ghost', skills: { g_dodge: 2, g_hide: 2, g_pager: 2 } });
  assert.equal(maxPagers(v), STEALTH.pagers + 2);
  // 0.65 的輕裝、閃身換成同一層的躲藏、呼叫器：舊存檔直接換（後面靠它們的點數的第 2 層也留著）
  const old = cleanHeistSave({ xp: 1e6, skills: { g_dodge: 2, g_light: 2, g_evade: 2, g_knife: 1, __proto__x: 1 } });
  assert.deepEqual(old.skills, { g_dodge: 2, g_hide: 2, g_pager: 2, g_knife: 1 });
  assert.equal(Object.getPrototypeOf(cleanHeistSave({ skills: JSON.parse('{"__proto__": {"g_hide": 1}}') }).skills), Object.prototype);
});

test('平民：看到戴面具的人尖叫、跑去報警（幾秒後響）；綁起來就不會；干擾器打不了電話；聽到槍聲也會跑；殺了要扣錢', () => {
  const setup = (pick = {}) => {
    const w = heist('heist_mall', pick, 7);
    const p = w.player;
    const c = civs(w).find((e) => !e.manager && e.y > 20);
    only(w, [c]);
    put(p, c.x + Math.cos(c.angle) * 2, c.y + Math.sin(c.angle) * 2, c.x, c.y);
    assert.ok(free(w, p.x, p.y));
    return { w, p, c };
  };
  const a = setup();
  run(a.w, secs(1));
  assert.equal(a.c.civState, 'idle', '沒戴面具的客人：不理');
  a.p.hsMasked = true;
  const ev = run(a.w, secs(1.5)); // 0.74：2 格大約 1.15 秒
  assert.equal(a.c.civState, 'flee', '看到戴面具的人：跑');
  assert.ok(ev.some((e) => e.type === 'hsScream'));
  for (let i = 0; i < secs(STEALTH.call + 1) && !a.w.hs.alarm; i++) run(a.w, 1);
  assert.ok(a.w.hs.alarm && a.w.hs.why === 'call', '報警了');
  run(a.w, 1);
  assert.equal(a.c.civState, 'down', '警報響了：趴下');
  // 追上去綁起來
  const b = setup();
  b.p.hsMasked = true;
  run(b.w, secs(1.5));
  assert.equal(b.c.civState, 'flee');
  const tie = b.w.events.length;
  chase(b.w, b.p, b.c, () => b.c.civState === 'tied');
  assert.equal(b.c.civState, 'tied', '綁起來了');
  assert.ok(b.w.events.slice(tie).some((e) => e.type === 'hsTie'));
  const at = [b.c.x, b.c.y];
  run(b.w, secs(STEALTH.call + 2));
  assert.equal(b.w.hs.alarm, false, '綁起來就不會報警');
  assert.deepEqual([b.c.x, b.c.y], at, '綁著不會走');
  // 干擾器：打不了電話
  const d = setup({ cls: 'ghost' });
  d.p.hsMasked = true;
  placeDeploy(d.w, d.p);
  run(d.w, secs(1.5));
  assert.equal(d.c.civState, 'flee');
  const t0 = d.c.callT;
  run(d.w, secs(1));
  assert.equal(d.c.callT, t0, '干擾器開著：電話打不出去');
  // 聽到很大的聲音（打破玻璃；沒看到人）也會跑（槍聲有人聽到就直接響警報）
  const e = setup();
  emitNoise(e.w, e.c.x + 4, e.c.y, STEALTH.smash, 'impact', e.p.id);
  run(e.w, 2);
  assert.equal(e.c.civState, 'flee', '聽到打破玻璃');
  assert.equal(e.w.hs.alarm, false);
  // 殺了平民：扣錢（警察殺的不算）
  const f = setup({ primary: 'smg_silenced' });
  f.p.hsMasked = true;
  f.c.frozen = true;
  run(f.w, 10);
  shootDead(f.w, f.p, f.c);
  assert.equal(f.w.hs.civKilled, 1);
});

test('潛入的錢：沒響警報多 30%；殺一個平民扣 5%，最多扣一半；結算的錢照算', () => {
  assert.equal(stealthPayMul({ alarm: false, civKilled: 0 }), 1 + STEALTH.bonus);
  assert.equal(stealthPayMul({ alarm: true, civKilled: 0 }), 1);
  assert.ok(Math.abs(stealthPayMul({ alarm: true, civKilled: 3 }) - (1 - 3 * STEALTH.civPenalty)) < 1e-9);
  assert.equal(stealthPayMul({ alarm: true, civKilled: 99 }), 1 - STEALTH.civMax, '最多扣一半');
  const w = heist('heist_mall');
  w.hs.secured.goods = 2;
  const quiet = heistPay(w);
  soundAlarm(w);
  const loud = heistPay(w);
  assert.ok(quiet > loud, '沒響警報比較多');
  assert.equal(Math.round(loud * (1 + STEALTH.bonus)), quiet);
  w.hs.civKilled = 2;
  assert.equal(heistPay(w), Math.round(loud * (1 - 2 * STEALTH.civPenalty)));
});

test('銀行經理：綁起來、按住 E 問出金庫密碼，金庫門按住 E 輸入（不用鑽、不會響）', () => {
  const w = heist('heist_bank');
  const p = w.player;
  const m = civs(w).find((e) => e.manager);
  assert.ok(m, '有經理');
  only(w, [m]);
  p.hsMasked = true;
  const vault = w.hs.drills.find((d) => d.kind === 'vault');
  put(p, vault.x, vault.y + 0.9, vault.x, vault.y);
  assert.ok(heistTargets(w, p).some((t) => t.kind === 'hsdrill' && t.drill === 'vault'), '不知道密碼：要鑽');
  chase(w, p, m, () => m.civState === 'tied');
  assert.equal(m.civState, 'tied');
  const ev = [];
  for (let i = 0; i < secs(STEALTH.code + 2) && !w.hs.code; i++) ev.push(...hold(w, 1));
  assert.ok(w.hs.code && ev.some((e) => e.type === 'hsCode'), '問出密碼了');
  put(p, vault.x, vault.y + 0.9, vault.x, vault.y);
  const ts = heistTargets(w, p);
  assert.ok(ts.some((t) => t.kind === 'hsvault') && !ts.some((t) => t.kind === 'hsdrill' && t.drill === 'vault'), '知道密碼：輸入就好');
  hold(w, secs(STEALTH.vault) + 2);
  assert.ok(vault.done, '金庫打開了');
  for (const t of vault.tiles) assert.equal(w.map.getBlock(t.x, t.y), B.NONE);
  assert.equal(w.hs.alarm, false, '很安靜');
});

test('百貨公司：名牌包的架子、保全室的電腦、監視器、員工區、平民；按住 E 拿一袋名牌包；保全室的電腦讓監視器重播', () => {
  for (const seed of [1, 2, 3]) {
    const w = heist('heist_mall', {}, seed);
    const L = HEIST_LAYOUTS.heist_mall;
    const p = w.player;
    const shelves = [];
    let consoles = 0;
    for (let y = 0; y < w.map.h; y++) {
      for (let x = 0; x < w.map.w; x++) {
        if (w.map.getBlock(x, y) === B.SHELF) shelves.push([x, y]);
        if (w.map.getBlock(x, y) === B.CONSOLE) consoles++;
      }
    }
    assert.ok(shelves.length >= L.minBags, `架子夠搬（${shelves.length}）`);
    assert.equal(consoles, 1, '保全室的電腦');
    assert.equal(w.hs.cams.length, L.cameras.length);
    for (const c of w.hs.cams) assert.ok(w.map.isSolid(c.tx, c.ty), '監視器在牆上');
    assert.ok(w.hs.restricted.length && civs(w).length >= 6 && guards(w).length === L.guards + 1); // 0.74：巡邏的 + 看監視器的
    const from = [Math.floor(p.x), Math.floor(p.y)];
    for (const [x, y] of shelves) {
      const near = [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]].some(([nx, ny]) => !w.map.isSolid(nx, ny) && findPath(w.map, ...from, nx, ny, 40000));
      assert.ok(near, `走得到架子 ${x},${y}`);
    }
  }
  const w = heist('heist_mall');
  const p = w.player;
  only(w);
  p.hsMasked = true;
  w.hs.looped = false;
  let s = null;
  for (let y = 0; y < w.map.h && !s; y++) for (let x = 0; x < w.map.w && !s; x++) if (w.map.getBlock(x, y) === B.SHELF && free(w, x + 0.5, y + 1.5)) s = [x, y];
  put(p, s[0] + 0.5, s[1] + 1.4, s[0] + 0.5, s[1] + 0.5);
  const ev = hold(w, secs(SMASH) + 2);
  assert.equal(w.map.getBlock(s[0], s[1]), B.SHELF_EMPTY, '拿空了');
  const bag = w.hs.bags.find((b) => b.id === p.hsBag);
  assert.ok(bag && bag.kind === 'goods', '背著一袋名牌包');
  assert.ok(BAGS.goods.value > 0 && ev.some((e) => e.type === 'hsBag'));
  assert.equal(w.hs.alarm, false);
  const ob = objectives(w).map(([t]) => t);
  assert.ok(!ob.some((t) => t.includes('門禁')), '百貨公司沒有門禁卡');
  assert.ok(ob.some((t) => t.startsWith('拿名牌包（1/')) && ob.some((t) => t.includes('現金室')), ob.join('｜'));
  // 保全室的電腦
  let k = null;
  for (let y = 0; y < w.map.h && !k; y++) for (let x = 0; x < w.map.w && !k; x++) if (w.map.getBlock(x, y) === B.CONSOLE) k = [x, y];
  const spot = [[k[0] + 0.5, k[1] + 1.5], [k[0] + 1.5, k[1] + 0.5], [k[0] - 0.5, k[1] + 0.5]].find(([x, y]) => free(w, x, y));
  put(p, spot[0], spot[1], k[0] + 0.5, k[1] + 0.5);
  w.hs.bags.find((b) => b.id === p.hsBag).carrier = null;
  p.hsBag = null;
  const lp = hold(w, secs(STEALTH.console) + 2);
  assert.ok(w.hs.looped && lp.some((e) => e.type === 'hsLoop'), '監視器重播畫面');
});

test('連線：畫面狀態送呼叫器、監視器、重播、密碼、殺了幾個平民、警報為什麼響、自己的面具和被發現；加入的人只收合理的數字', () => {
  const CODE = '666666';
  const srv = new GameServer({ seed: 9, code: CODE });
  const inbox = [];
  const link = srv.connect((t) => inbox.push(JSON.parse(t)), () => {});
  const say = (m) => srv.message(link, JSON.stringify(m));
  const last = (t) => [...inbox].reverse().find((m) => m.t === t);
  say({ t: 'hello', v: GAME_VERSION, code: CODE, name: '搶匪', room: 'heist_mall' });
  srv.tick();
  say({ t: 'start' });
  const room = srv.rooms.get('heist_mall');
  const world = room.world;
  const pa = link.sess.player;
  assert.ok(pa && world.hs && !pa.hsMasked, '加入的人一開始也沒戴面具');
  const w = last('w');
  const mirror = createMirror(w.seed, w.id, w.mapId);
  assert.equal(mirror.hs.cams.length, world.hs.cams.length, '監視器的位置照種子自己算');
  world.hs.pagers.push({ id: 999, x: 30.5, y: 20.5, t: 7.25 });
  world.hs.cams[1].dead = true;
  world.hs.looped = true;
  world.hs.civKilled = 2;
  pa.hsMaskT = 0.5;
  const civ = civs(world)[0];
  civ.civState = 'tied';
  for (let i = 0; i < 4; i++) srv.tick();
  const snap = last('s');
  assert.deepEqual(snap.hs.pg, [[30.5, 20.5, snap.hs.pg[0][2]]]);
  assert.equal(snap.hs.cm.length, world.hs.cams.length);
  assert.equal(snap.me.mk, 0);
  assert.ok(snap.me.mt > 0);
  applySnapshot(mirror, snap);
  assert.equal(mirror.hs.pagers.length, 1);
  assert.ok(mirror.hs.cams[1].dead && !mirror.hs.cams[0].dead);
  assert.ok(mirror.hs.looped);
  assert.equal(mirror.hs.civKilled, 2);
  assert.ok(mirror.player.hsMaskT > 0 && !mirror.player.hsMasked);
  // 一個一個看：平民（綁起來、經理）、戴面具的人
  assert.equal(encodeEntity(civ).td, 1);
  const m = civs(world).find((e) => e.manager) ?? { ...civ, manager: true };
  assert.equal(encodeEntity({ ...m, civState: 'down' }).td, 2);
  pa.hsMasked = true;
  assert.equal(encodeEntity(pa).mk, 1);
  soundAlarm(world, 'camera');
  for (let i = 0; i < 4; i++) srv.tick();
  const s2 = last('s');
  assert.equal(s2.hs.wy, ALARM_WHY.indexOf('camera'));
  applySnapshot(mirror, s2);
  assert.equal(mirror.hs.why, 'camera');
  assert.ok(mirror.player.hsMasked);
  // 壞掉的資料
  applySnapshot(mirror, { ...s2, hs: { ...s2.hs, pg: [[1e9, -5, 1e9], 'x', [NaN, 1, 1], ...Array(20).fill([1, 1, 1])], cm: [['a', 7, 99], null], ck: 1e9, wy: 99, lp: 'yes' }, me: { ...s2.me, mk: 'yes', mt: 1e9, sn: -4 } });
  assert.ok(mirror.hs.pagers.length <= 8, '呼叫器最多 8 個');
  for (const g of mirror.hs.pagers) assert.ok(g.x >= -8 && g.x <= world.map.w + 8 && g.y >= -8 && g.y <= world.map.h + 8 && g.t >= 0 && g.t <= 60);
  assert.ok(Number.isFinite(mirror.hs.cams[0].angle) && mirror.hs.cams[0].detect <= 1);
  assert.equal(mirror.hs.civKilled, 99);
  assert.equal(mirror.hs.why, '');
  assert.equal(mirror.hs.looped, false);
  assert.equal(mirror.player.hsMasked, false);
  assert.ok(mirror.player.hsMaskT <= 5 && mirror.player.hsSeen === 0);
  // 事件
  const ev = cleanEvents([{ type: 'hsAlarm', why: 3 }, { type: 'hsPager', x: 1e9, y: 2 }, { type: 'hsPagerOk', id: 1, n: 2 }, { type: 'hsTie', id: 1, x: 3, y: 3 }, { type: 'hsLoop', id: 'x' }, { type: 'hsCamDead', x: 2, y: 2 }], 72, 52);
  assert.deepEqual(ev.map((e) => e.type), ['hsAlarm', 'hsPager', 'hsPagerOk', 'hsTie', 'hsLoop', 'hsCamDead']);
  assert.equal(ev[0].why, 3);
  assert.equal(ev[1].x, 80, '位置夾在地圖附近');
  assert.equal(ev[4].id, -1, '不認得的 id');
  // 按住 E 的種類照編號送（不認得的當成鑽頭）
  applySnapshot(mirror, { ...s2, me: { ...s2.me, hh: [HOLD_KINDS.indexOf('hsconsole'), 0.5] } });
  assert.equal(mirror.player.hsHold.kind, 'hsconsole');
  applySnapshot(mirror, { ...s2, me: { ...s2.me, hh: [99, 7] } });
  assert.deepEqual([mirror.player.hsHold.kind, mirror.player.hsHold.f], ['hsdrill', 1]);
});

// e 旁邊空著的地方
const beside = (w, e) => [[0.8, 0], [-0.8, 0], [0, 0.8], [0, -0.8]].map(([dx, dy]) => [e.x + dx, e.y + dy]).find(([x, y]) => free(w, x, y));

test('審查修正：警報響了殺平民也扣錢；警報響了問不到密碼（0.67 起可以綁人質）；砲塔、閃光彈的聲音有人聽到就響；監視器從背面打不壞；被打到的平民會跑；銀樓的員工區只有後面的房間', () => {
  // 殺平民：警報響了也扣錢；大聲的槍殺的也算
  for (const [pick, alarm] of [[{ primary: 'smg_silenced' }, true], [{}, false]]) {
    const w = heist('heist_mall', pick, 7);
    const c = civs(w)[0];
    only(w, [c]);
    w.player.hsMasked = true;
    put(c, 36.5, 30.5);
    put(w.player, 33.5, 30.5, c.x, c.y);
    if (alarm) soundAlarm(w);
    run(w, 10);
    shootDead(w, w.player, c);
    assert.equal(w.hs.civKilled, 1, alarm ? '警報響了殺的也算' : '大聲的槍殺的也算');
  }
  // 警報響了：平民趴著，不能綁、問不到密碼（金庫要鑽）
  const m = heist('heist_bank');
  const mgr = civs(m).find((e) => e.manager);
  only(m, [mgr]);
  mgr.frozen = true;
  m.player.hsMasked = true;
  const at = beside(m, mgr);
  put(m.player, at[0], at[1], mgr.x, mgr.y);
  assert.ok(heistTargets(m, m.player).some((t) => t.kind === 'hstie'));
  soundAlarm(m);
  assert.ok(heistTargets(m, m.player).some((t) => t.kind === 'hstie'), '0.67：警報響了可以綁（人質）');
  mgr.civState = 'tied';
  assert.ok(!heistTargets(m, m.player).some((t) => t.kind === 'hscode'), '警報響了問不到密碼');
  // 砲塔開槍：保全聽得到就響（砲塔在 stealthTick 之後才開槍，下一步聽到）
  const t = heist('heist_bank', { cls: 'technician' });
  const g = guards(t)[0];
  only(t, [g]);
  g.frozen = true;
  t.player.hsMasked = true;
  put(t.player, ...LOBBY, LOBBY[0] + 5, LOBBY[1]);
  put(g, LOBBY[0] + 5, LOBBY[1]);
  placeDeploy(t, t.player);
  assert.equal(t.hs.deps[0].kind, 'sentry');
  for (let i = 0; i < secs(4) && !t.hs.alarm; i++) run(t, 1);
  assert.ok(t.hs.alarm && t.hs.why === 'gun', `砲塔的槍聲（${t.hs.why}）`);
  // 閃光彈、汽油彈（只有爆炸的聲音，沒有爆炸）：有人聽到就響
  const fl = heist('heist_bank');
  const g2 = guards(fl)[0];
  only(fl, [g2]);
  g2.frozen = true;
  emitNoise(fl, g2.x + 3, g2.y, 30, 'explosion', fl.player.id);
  run(fl, 1);
  assert.ok(fl.hs.alarm && fl.hs.why === 'boom', '閃光彈的聲音');
  // 監視器：子彈從背面（牆的另一邊）打不壞
  const v = heist('heist_mall');
  const c0 = v.hs.cams[0];
  heistWallHit(v, c0.tx, c0.ty, Math.cos(c0.base), Math.sin(c0.base));
  assert.ok(!c0.dead, '從背面打不壞');
  heistWallHit(v, c0.tx, c0.ty, -Math.cos(c0.base), -Math.sin(c0.base));
  assert.ok(c0.dead, '從正面打得壞');
  // 被打到沒死的平民：跑去報警
  const h = heist('heist_mall', {}, 7);
  const cv = civs(h)[0];
  only(h, [cv]);
  run(h, 2);
  assert.notEqual(cv.civState, 'flee', '沒被打不會跑');
  cv.lastHitTime = h.time;
  run(h, 1);
  assert.equal(cv.civState, 'flee', '被打到就跑');
  // 銀樓：員工區是保險櫃的房間、後面的辦公室，中間的展示區不是
  const j = heist('heist_jewelry');
  const b = j.hs.building;
  assert.ok(!inRestricted(j.hs, b.x + 10.5, b.y + 2.5), '展示區後面還是展示區');
  assert.ok(inRestricted(j.hs, b.x + 2.5, b.y + 2.5) && inRestricted(j.hs, b.x + 18.5, b.y + 2.5), '保險櫃的房間、辦公室');
});
