// 第一人稱：試聽頁選出來的錄音（FX）：檔案、什麼時候放哪一種、還沒載好的時候用本來合成的頂著
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Sfx, soundFiles } from '../demo/fps/faudio.js';
import { BLADES, BOOM_FAR, CALLS, FX, MOTOR, PELLETS } from '../demo/fps/fdata.js';
import { cleanEvent, packEvent } from '../demo/fps/fproto.js';
import { createWorld, emptyCmd, step } from '../demo/fps/fsim.js';
import { B, F } from '../src/sim/tiles.js';
import { MELEE } from '../src/data/items.js';

// 沒有喇叭的 Sfx：記下放了哪個檔、合成了幾聲
const ear = (loaded = true) => {
  const s = new Sfx();
  const heard = { files: [], made: 0 };
  s.ctx = { currentTime: 1 };
  if (loaded) for (const n of soundFiles()) s.buf[n] = {};
  s.file = (n, o) => void heard.files.push([n, o]);
  s.noise = s.tone = () => void heard.made++;
  s.cry = () => void heard.made++;
  s.out = () => ({ node: null, delay: 0 });
  s.duck = () => {};
  const p = { id: 1, x: 10, y: 10 };
  const w = { player: p, byId: new Map([[1, p], [7, { id: 7, type: 'dog' }], [8, { id: 8, type: 'zombie' }]]) };
  const play = (e) => {
    heard.files.length = heard.made = 0;
    s.onEvent(e, w);
    return [...new Set(heard.files.map(([n]) => n.replace(/^fx_(.+)_\d+$/, '$1')))];
  };
  return { s, w, heard, play };
};
const near = { x: 14, y: 10, z: 1 };

test('試聽選的錄音：每一種、每一段都有檔案，都會先載，出處有寫', () => {
  const list = new Set(soundFiles());
  const credits = fs.readFileSync(new URL('../assets/CREDITS.md', import.meta.url), 'utf8');
  for (const [name, [n, vol]] of Object.entries(FX)) {
    assert.ok(n >= 1 && vol > 0 && vol < 4, name);
    for (let i = 1; i <= n; i++) {
      assert.ok(list.has(`fx_${name}_${i}`), name);
      assert.ok(fs.existsSync(new URL(`../assets/fps-audio/fx_${name}_${i}.mp3`, import.meta.url)), `${name} ${i}`);
    }
    assert.ok(credits.includes(`\`fx_${name}_*\``), `CREDITS 沒寫 fx_${name}`);
  }
  for (const c of Object.values(CALLS)) for (const [mood, n] of Object.entries(c)) if (mood !== 'lp') assert.ok(FX[n], n);
});

test('怪物的叫聲：每一種怪物都用自己那一組的錄音，盔甲屍悶在頭盔裡', () => {
  const { s, heard } = ear();
  const want = { bear: 'bear', mutant: 'bear', sewerboss: 'bear', mistman: 'mist', mistmother: 'mist', runner: 'runner', patient: 'runner', sewerhunter: 'runner', jumper: 'jump', sewerpouncer: 'jump', shade: 'jump', grabber: 'grab', sewerlurker: 'grab', snagger: 'grab', crawler: 'crawl', stitchling: 'crawl', bloater: 'bloat', plague: 'bloat', stitch: 'bloat', spitter: 'spit', screamer: 'scream', summoner: 'scream' };
  for (const [kind, g] of Object.entries(want)) for (const mood of ['idle', 'alert', 'death']) {
    heard.files.length = heard.made = 0;
    s.vocals = [];
    s.beast(kind, mood, near, 60);
    assert.match(heard.files[0]?.[0] ?? '', new RegExp(`^fx_${g}${mood}_\\d$`), `${kind} ${mood}`);
    assert.equal(heard.made, 0, `${kind} 不會再加合成的`);
  }
  for (const [mood, n] of [['idle', 'moan'], ['alert', 'zfound'], ['death', 'zdead']]) {
    heard.files.length = 0;
    s.vocals = [];
    s.beast('armored', mood, near, 60);
    assert.ok(heard.files[0][0].startsWith(`fx_${n}_`) && heard.files[0][1].lp < 1500, mood);
  }
});

test('汽笛、引擎：火車和船是兩種錄音；引擎的錄音重複放，接縫的前後都留了一段', () => {
  const { s, w, heard } = ear();
  s.me = w.player;
  s.horn(w);
  assert.match(heard.files[0][0], /^fx_horn_1$/);
  heard.files.length = 0;
  s.horn({ ...w, mapDef: { id: 'city' } });
  assert.match(heard.files[0][0], /^fx_shiphorn_1$/);
  assert.ok(MOTOR.loop[0] >= 0.1 && MOTOR.loop[1] > 2 && MOTOR.rec.heli > MOTOR.rec.boat);
  for (const n of ['heli', 'boat']) assert.ok(soundFiles().includes(`fx_${n}_1`));
});

test('試聽選的錄音：什麼事情放哪一種', () => {
  const { play, heard } = ear();
  const hit = { type: 'hit', mine: true, ...near };
  assert.deepEqual(play({ ...hit, head: true }), ['head']);
  assert.equal(heard.made, 0, '爆頭：只放選的那一種，沒有「叮」');
  assert.deepEqual(play({ ...hit, ar: 3, bounced: true }), ['plate']);
  assert.deepEqual(play({ type: 'noise', kind: 'bark', id: 7, ...near }), ['bark']);
  assert.equal(heard.files.length, 1, '錄音裡已經是完整的一聲，不用叫兩次');
  assert.deepEqual(play({ type: 'door', ...near }), ['open']);
  assert.deepEqual(play({ type: 'door', ...near, shut: true }), ['shut']);
  assert.deepEqual(play({ type: 'swing', id: 7, ...near }), ['swing']);
  assert.deepEqual(play({ type: 'swing', id: 1, me: true, ...near }), ['swing']);
  assert.deepEqual(play({ type: 'noise', kind: 'groan', id: 8, ...near }), ['moan']);
  assert.deepEqual(play({ type: 'lunge', id: 7, ...near }), ['growl']);
  assert.ok(play({ type: 'kill', id: 7, kind: 'dog', beast: true, ...near }).includes('whine'));
  assert.deepEqual(play({ type: 'impact', ...near }), ['wall']);
  assert.ok(play({ type: 'kill', id: 8, kind: 'zombie', beast: true, ...near }).includes('zdead'));
  const a = ear();
  a.s.beast('zombie', 'alert', near, 60);
  assert.match(a.heard.files[0][0], /^fx_zfound_/);
  // 丟東西：自己甩出去、別人甩出去、手榴彈落地（誘餌娃娃和汽油彈是別的聲音）
  assert.deepEqual(play({ type: 'throw', me: true, kind: 'frag' }), ['toss']);
  assert.deepEqual(play({ type: 'throw', id: 8, kind: 'frag', ...near }), ['toss']);
  for (const kind of ['frag', 'flash', 'smoke']) assert.deepEqual(play({ type: 'land', kind, ...near }), ['bounce']);
  assert.ok(!play({ type: 'land', kind: 'molotov', ...near }).includes('bounce'));
  // 爆炸：遠近是兩種錄音，近的還有掉下來的碎石
  assert.deepEqual(play({ type: 'explode', x: 10 + BOOM_FAR + 1, y: 10 }), ['boomfar']);
  assert.deepEqual(play({ type: 'explode', x: 10 + BOOM_FAR - 1, y: 10 }), ['boom']);
  assert.ok(heard.made > 3);
});

test('試聽選的錄音：輪流放，不會連續兩次同一段；還沒載好就用本來合成的', () => {
  const a = ear();
  let last = '';
  for (let i = 0; i < 30; i++) {
    a.play({ type: 'door', ...near });
    const now = a.heard.files[0][0];
    assert.notEqual(now, last);
    last = now;
  }
  const b = ear(false);
  for (const e of [{ type: 'hit', mine: true, head: true }, { type: 'swing', id: 7 }, { type: 'lunge', id: 7 }, { type: 'explode', x: 60, y: 10 }]) {
    assert.ok(!b.play({ ...near, ...e }).some((n) => FX[n]), e.type);
    assert.ok(b.heard.made > 0, `${e.type} 沒有聲音`);
  }
});

test('開門和關門是兩種聲音：事件分得出來，連線也送得到', () => {
  const w = createWorld(7331);
  const p = w.player;
  w.entities = [p];
  w.enemies = [];
  w.count = 1;
  w.containers.length = 0;
  for (let y = 120; y < 141; y++) for (let x = 120; x < 141; x++) w.map.setBlock(x, y, x === 132 ? B.WALL : B.NONE);
  w.map.setBlock(132, 130, B.DOOR);
  Object.assign(p, { x: 131.2, y: 130.5, px: 131.2, py: 130.5, angle: 0, pitch: 0 });
  w.noises.length = 0;
  const use = () => {
    const out = [];
    for (let k = 0; k < 40; k++) {
      step(w, { ...emptyCmd(), yaw: 0, use: k === 0 });
      out.push(...w.out.splice(0));
    }
    return out.find((e) => e.type === 'door');
  };
  const [open, shut] = [use(), use()];
  assert.ok(open && !open.shut, '開門');
  assert.ok(shut?.shut, '關門');
  assert.equal(cleanEvent(packEvent(shut), w).shut, true);
  assert.ok(!cleanEvent(packEvent(open), w).shut);
});

test('打到身體：沒穿、打穿、大部分擋住、擋下來是四種聲音，不再疊合成的；頭盔還是金屬聲', () => {
  const hit = { type: 'hit', mine: true, id: 3, ...near };
  for (const me of [false, true]) {
    for (const [ar, name] of [[0, 'bare'], [1, 'vest'], [2, 'vest'], [3, 'plate'], [4, 'stop'], [5, 'stop']]) {
      const { play, heard } = ear();
      assert.deepEqual(play({ ...hit, ar, bounced: ar === 5, me, mine: !me }), [name], `${ar}`);
      assert.equal(heard.made, 0, `${ar}`);
    }
  }
  const helmet = ear();
  assert.deepEqual(helmet.play({ ...hit, head: true, ar: 5, bounced: true }), []);
  assert.ok(helmet.heard.made > 0, '頭盔擋下來：金屬聲');
  // 野獸沒有衣服：打穿硬皮是打到肉
  assert.deepEqual(ear().play({ ...hit, id: 8, ar: 1 }), ['bare']);
  // 靶場的假人：沒穿的時候悶悶一聲，穿了和人一樣
  assert.deepEqual(ear().play({ ...hit, dummy: true, ar: 0 }), []);
  assert.deepEqual(ear().play({ ...hit, dummy: true, ar: 1 }), ['vest']);
});

test('霰彈一次好幾顆：同一個人只放一聲，打到牆最多幾聲', () => {
  const { play, heard, s } = ear();
  const shot = (e) => {
    let n = 0;
    for (let i = 0; i < 9; i++) {
      play({ ...near, ...e });
      n += heard.files.length;
    }
    return n;
  };
  assert.equal(shot({ type: 'hit', mine: true, id: 3, ar: 0 }), 1);
  assert.equal(shot({ type: 'hit', mine: true, id: 4, ar: 0 }), 1, '別的人另外算');
  assert.equal(shot({ type: 'impact' }), PELLETS.wall);
  s.ctx.currentTime += PELLETS.gap * 1.5;
  assert.equal(shot({ type: 'hit', mine: true, id: 3, ar: 0 }), 1, '下一槍又有');
});

test('刀砍中是切開的聲音；被野獸咬、被殭屍抓不是', () => {
  const hit = { type: 'hit', melee: true, ar: -1, ...near };
  assert.deepEqual(ear().play({ ...hit, id: 3, by: 1, mine: true }), ['stab']);
  assert.deepEqual(ear().play({ ...hit, id: 1, by: 5, me: true }), ['stab']);
  for (const by of [7, 8]) {
    const a = ear();
    assert.deepEqual(a.play({ ...hit, id: 1, by, me: true }), []);
    assert.ok(a.heard.made > 0);
  }
});

test('近戰武器：重量、形狀差很多的有自己的揮空和砍中，其他用小刀的；隊友的也一樣', () => {
  for (const id of Object.keys(BLADES)) assert.ok(MELEE[id], id);
  const real = createWorld(7331);
  for (const id of Object.keys(MELEE).filter((k) => !MELEE[k].train)) {
    const b = BLADES[id];
    const [sw, hit] = b ? [`${b}sw`, `${b}hit`] : ['swing', 'stab'];
    const a = ear();
    a.w.player.melee = { id };
    a.w.byId.get(8).type = null;
    a.w.byId.get(8).melee = { id };
    assert.deepEqual(a.play({ type: 'swing', id: 1, me: true, weapon: id, ...near }), [sw], id);
    assert.deepEqual(a.play({ type: 'swing', id: 8, weapon: id, ...near }), [sw], id);
    for (const by of [1, 8]) assert.deepEqual(a.play({ type: 'hit', melee: true, ar: -1, id: 3, by, mine: by === 1, ...near }), [hit], id);
    assert.equal(cleanEvent(packEvent({ type: 'swing', id: 8, weapon: id, x: 14, y: 10, angle: 0 }), real)?.weapon, id, '連線送得到是哪一把');
  }
  assert.equal(BLADES.melee_axe, 'axe');
  assert.equal(BLADES.melee_knife, undefined);
});

test('彈殼落地、子彈飛過：用選的錄音；連發不會每一顆都響；草地上沒有叮的一聲', () => {
  const { s, w, heard, play } = ear();
  const floor = { id: F.CONCRETE };
  w.map = { getFloor: () => floor.id };
  s.me = { x: 10, y: 10, yaw: 0 };
  s.w = w;
  for (const [type, want] of [['rifle', 'brass'], ['pistol', 'brass'], ['sniper', 'brass'], ['shotgun', 'hull']]) {
    heard.files.length = heard.made = 0;
    s.shellAt = -9;
    s.casing(type, 0.5);
    assert.match(heard.files[0][0], new RegExp(`^fx_${want}_\\d$`), type);
    assert.ok(heard.files[0][1].at && heard.files[0][1].when === 0.5, '掉在旁邊，晚一點才響');
    assert.equal(heard.made, 0);
  }
  heard.files.length = 0;
  s.shellAt = -9;
  for (let i = 0; i < 20; i++) s.casing('smg', 0.5 + i * 0.055);
  assert.ok(heard.files.length >= 8 && heard.files.length <= 11, `20 發響 ${heard.files.length} 聲`);
  floor.id = F.GRASS;
  heard.files.length = 0;
  s.casing('rifle', 9);
  assert.equal(heard.files.length, 0);
  for (const [gun, want] of [['rifle_ar', 'crackby'], ['sniper_bolt', 'crackby'], ['lmg_556', 'crackby'], ['pistol_old', 'flyby'], ['smg_worn', 'flyby'], ['shotgun_pump', 'flyby'], ['crossbow', 'flyby']]) {
    assert.deepEqual(play({ type: 'whiz', gun, ...near }), [want], gun);
    assert.equal(heard.made, 0, `${gun} 不會再加合成的`);
  }
});
