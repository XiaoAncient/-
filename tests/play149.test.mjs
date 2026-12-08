import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP, ZOMBIE_MAP } from '../src/data/maps.js';
import { SIM_HZ } from '../src/config.js';
import { LOOT_STATION, END_FIGHT, TOP } from '../src/data/train.js';
import { newRun, routeMap, stationSeed, nextChoices, trainVote } from '../src/sim/trainrun.js';
import { spawnHordeAt, bossHp, roundHp, BOSS } from '../src/sim/zombies.js';
import { findInteractable } from '../src/sim/containers.js';
import { cleanEvents } from '../src/net/events.js';
import { HEIST, DIFFS, HEIST_LAYOUTS, STARTER } from '../src/data/heist.js';
import { soundAlarm, alarmTime, setHeistDiff, refillAmmo } from '../src/sim/heist.js';
import { STARTER_LOADOUT } from '../src/sim/loadout.js';
import { INSURANCE, settleInsurance } from '../src/sim/insurance.js';
import { TEMPLATES } from '../src/sim/templates.js';

// 1.49.0 試玩（兩個 agent 用程式玩整個遊戲）找到的錯誤、使用者選的平衡

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));

// 窗外 6 格出一隻，幾秒內開始拆窗戶（回傳秒數；拆不到：Infinity）
function tearsIn(w, type, win, secs = 12) {
  const e = spawnHordeAt(w, type, win, win.ax + win.dx * 6, win.ay + win.dy * 6);
  for (let i = 0; i < SIM_HZ * secs; i++) {
    stepWorldMulti(w, idle(w));
    w.events.length = 0;
    if (e.zstate === 'tear' || e.zstate === 'climb' || e.zstate === 'in') return i / SIM_HZ;
    if (e.dead || e.despawn) return Infinity;
  }
  return Infinity;
}

test('大體型的殭屍、Boss 走得到窗戶開始拆（之前身體太大站不到拆的位置：火車模式永遠在窗外，殭屍模式要走很久或卡住）', () => {
  for (const type of ['bloater', 'tank', 'giant', 'butcher']) {
    for (const wi of [0, 5]) {
      const w = createWorld(7, null, { map: TRAIN_MAP, players: 1, run: newRun(7) });
      for (const e of w.entities) if (e.horde) e.dead = true;
      w.zm.toSpawn = 0;
      Object.assign(w.zm.train, { phase: 'fight', event: null });
      w.zm.state = 'active';
      const p = w.players[0];
      p.hp = p.maxHp = 1e9;
      const win = w.zm.windows.find((q) => q.wi === wi && !q.steel);
      Object.assign(p, { x: win.x + 0.5 - win.dx * 1.5, y: win.y + 0.5 - win.dy * 1.5 }); // 有人守在窗邊（之前卡住的處理也不會動）
      assert.ok(tearsIn(w, type, win) < 8, `火車 ${type} 第 ${wi} 扇窗`);
    }
  }
  for (const type of ['bloater', 'tank']) {
    for (let i = 0; i < 8; i++) {
      const w = createWorld(5, null, { map: ZOMBIE_MAP, players: 1 });
      w.players[0].hp = w.players[0].maxHp = 1e9;
      if (!w.zm.windows[i]) break;
      assert.ok(tearsIn(w, type, w.zm.windows[i]) < 8, `殭屍模式 ${type} 第 ${i} 扇窗`);
    }
  }
});

test('搶劫：放在腳下的彈藥包不會搶走珠寶櫃的 E（滿的時候不當目標；不滿也讓給正對著的）', () => {
  const w = createWorld(1, null, { map: 'heist_jewelry', heist: STARTER });
  const p = w.player;
  p.hsMasked = true;
  soundAlarm(w, 'gun');
  Object.assign(p, { x: 20.5, y: 11.5, angle: -Math.PI / 2 });
  assert.equal(findInteractable(w, p)?.kind, 'hscase');
  const inp = (o) => ({ ...emptyInput(), aimX: 20.5, aimY: 10.5, ...o });
  stepWorld(w, inp({ placePressed: true }));
  assert.equal(w.hs.deps.length, 1, '放下了');
  assert.equal(findInteractable(w, p)?.kind, 'hscase', '子彈是滿的：還是珠寶櫃');
  // 打了一些子彈：彈藥包有用了，但正對著珠寶櫃還是珠寶櫃
  const st = p.inv.find((it) => it.id === p.weapons[0].ammoId);
  st.n = Math.max(1, st.n - 10);
  assert.equal(findInteractable(w, p)?.kind, 'hscase');
  p.angle = Math.PI / 2; // 背對珠寶櫃：彈藥包
  assert.equal(findInteractable(w, p)?.kind, 'hsammo');
  p.angle = -Math.PI / 2;
  for (let i = 0; i < SIM_HZ * 3; i++) stepWorld(w, inp({ interactHeld: true }));
  assert.equal(p.hsBag !== null && p.hsBag !== undefined, true, '按住 E 打破了珠寶櫃、拿到袋子');
});

function lootRun() {
  for (let seed = 1; seed < 999; seed++) {
    const m = routeMap(seed);
    const c1 = m.links[0][0][0][0];
    const hit = m.links[1][c1].find(([j]) => m.cols[2][j].type === 'loot');
    if (hit) return { ...newRun(seed), col: 2, node: hit[0], path: [0, c1, hit[0]], station: 2, mist: -1 };
  }
  return null;
}

test('搜刮站：沒人下車 15 秒，也可以投票直接走（之前一直等到有人下車）', () => {
  const run = lootRun();
  const w = createWorld(stationSeed(run), null, { map: TRAIN_MAP, players: 2, run });
  const T = w.zm.train;
  const c = nextChoices(T.run)[0].node;
  assert.equal(trainVote(w, w.players[0].id, c), false, '一到站還不能投');
  for (let i = 0; i < SIM_HZ * (LOOT_STATION.skip - 1); i++) stepWorldMulti(w, idle(w));
  assert.equal(T.loot.voteOpen, false);
  w.events.length = 0;
  for (let i = 0; i < SIM_HZ * 1.5; i++) stepWorldMulti(w, idle(w));
  assert.equal(T.loot.voteOpen, true);
  assert.equal(T.loot.started, false, '還是沒人下車（倒數沒開始）');
  const ev = w.events.find((e) => e.type === 'tvoteopen');
  assert.ok(ev?.skip, '提示：也可以直接走');
  assert.equal(cleanEvents([ev])[0]?.skip, true, '連線送得到');
  assert.equal(trainVote(w, w.players[0].id, c), true);
  // 有人下過車：照舊（下車開始倒數，不會因為時間到 15 秒就打開）
  const v = createWorld(stationSeed(run), null, { map: TRAIN_MAP, players: 2, run });
  v.players[0].x = 21.5;
  v.players[0].y = TOP + 8.5;
  for (let i = 0; i < SIM_HZ * (LOOT_STATION.skip + 2); i++) stepWorldMulti(v, idle(v));
  assert.equal(v.zm.train.loot.started, true);
  assert.equal(v.zm.train.loot.voteOpen, false, '有人在車外：還不能投');
});

test('平衡：火車終點站、殭屍模式 Boss、搶劫警察照難度、一個人搶多一個急救包、銀行鑽頭', () => {
  assert.deepEqual(END_FIGHT.count, [16, 22]);
  // 殭屍模式：第 5 回合的小 Boss 16 倍、大 Boss 45 倍
  assert.equal(bossHp(5, 1, 'mini'), Math.round(roundHp(5) * 16));
  assert.equal(bossHp(15, 1, 'mini'), Math.round(roundHp(15) * BOSS.miniHp));
  assert.equal(bossHp(10, 1, 'big'), Math.round(roundHp(10) * 45));
  // 搶劫：超殺的警察快一倍
  assert.equal(HEIST_LAYOUTS.heist_jewelry.alarm, 18);
  assert.equal(HEIST_LAYOUTS.heist_mall.alarm, 22);
  assert.deepEqual(HEIST_LAYOUTS.heist_bank.drill, { time: 90, jams: [1, 2] });
  assert.deepEqual(DIFFS.map((d) => d.alarm), [1, 0.8, 0.6, 0.5]);
  const w = createWorld(1, null, { map: 'heist_jewelry', heist: STARTER });
  setHeistDiff(w, 3);
  assert.equal(alarmTime(w.hs), 9);
  const aid = () => w.player.inv.filter((it) => it.id === 'med_firstaid').reduce((n, it) => n + (it.n ?? 1), 0);
  const a0 = aid();
  soundAlarm(w, 'gun');
  assert.ok(Math.abs(w.hs.timer - 9) < 1e-9);
  assert.equal(aid(), a0 + HEIST.soloAid, '一個人搶：多急救包');
  const w2 = createWorld(1, null, { map: 'heist_jewelry', heist: STARTER, players: 2 });
  const b0 = w2.players[0].inv.filter((it) => it.id === 'med_firstaid').length;
  soundAlarm(w2, 'gun');
  assert.equal(w2.players[0].inv.filter((it) => it.id === 'med_firstaid').length, b0, '兩個人：照舊');
  void refillAmmo;
});

test('平衡：搜打撤開局的衝鋒槍子彈是穿甲彈；保險送回來的護甲耐久剩八成；礦場多兩個保險箱', () => {
  assert.equal(STARTER_LOADOUT.inv[0].id, 'ammo_9mm_ap');
  const profile = { insured: [{ id: 'armor_police', dur: 40, max: 40, ins: 'r1-1' }, { id: 'smg_worn', mag: 25, ins: 'r1-2' }] };
  settleInsurance(profile, 'all');
  assert.equal(INSURANCE.wear, 0.8);
  assert.equal(profile.insReturn[0].dur, 32, '護甲耐久剩八成');
  assert.equal(profile.insReturn[0].max, 40);
  assert.equal(profile.insReturn[1].mag, 0);
  assert.equal(profile.insReturn[1].dur, undefined);
  assert.ok(TEMPLATES.railoffice.rows.some((r) => r.includes('s')));
  assert.ok(TEMPLATES.damhouse.rows.some((r) => r.includes('s')));
});
