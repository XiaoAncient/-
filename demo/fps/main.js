// 第一人稱原型：入口（畫面迴圈、鍵盤滑鼠、HUD、選單）
// 網址參數（截圖、測試用，加了 auto 就不用點畫面）：?auto=1 ?seed=7331 ?spawn=S3 ?x=150&y=130（格）?yaw=-90&pitch=0（度）
//   ?q=high、medium、low（畫質）?slot=1（第幾把槍，從 0 算）?aim=1 ?foe=8（正前方幾公尺放一個不會動的拾荒者）?fire=1 ?crouch=1 ?prone=1 ?lean=-1 或 1 ?t=0.5（跑幾秒之後停住）
//   ?reload=0.5&empty=1（停在換彈的一半）?cycle=0.5（停在拉槍機的一半）?die=crumple&dt=0.4（那個拾荒者倒下去第幾秒，見 fbody.js 的 DEATHS）?foeyaw=90（他轉幾度）?gone=lowerL,shinR（斷了哪裡）
import { DEATHS, springTo } from './fbody.js';
import { feedStep } from './fmodel.js';
import { DT, GUNPLAY, LINES, MOUSE, SAY, RELOAD, TUNE, TUNE_INFO, QUALITY, SPAWN_FIGHT, LOADOUT, SCAV } from './fdata.js';
import { createWorld, step, emptyCmd, dirOf, doorAhead, spreadOf, placeName, makeScav, shellFed, PITCH_MAX } from './fsim.js';
import { View, zoomFov } from './fdraw.js';
import { loadAll } from './fassets.js';
import { Sfx } from './faudio.js';
import { MouseFilter, edgeOf, lockMouse } from './fmouse.js';
import { Watch, bearing } from './fwatch.js';
import { WEAPONS } from '../../src/data/items.js';
import { SPAWNS } from '../../src/data/raid.js';
import { PLAYER, DEFAULT_SEED } from '../../src/config.js';

const $ = (id) => document.getElementById(id);
const q = new URLSearchParams(location.search);
const num = (k, d) => (q.has(k) && Number.isFinite(Number(q.get(k))) ? Number(q.get(k)) : d);
const AUTO = q.has('auto');
const KEY = 'fpsDemo2'; // 自己的設定，和遊戲的存檔分開
const spawns = [SPAWN_FIGHT, ...SPAWNS];

const tune = { ...TUNE };
let quality = 'high';
try {
  const old = JSON.parse(localStorage.getItem('fpsDemo1') || '{}'); // 美術改版以前的設定：看多遠不沿用（那時候霧很近）
  delete old.view;
  const s = { ...old, ...JSON.parse(localStorage.getItem(KEY) || '{}') };
  if (QUALITY[s.quality]) quality = s.quality;
  for (const k of Object.keys(TUNE)) if (Number.isFinite(s[k])) tune[k] = Math.max(TUNE_INFO[k][0], Math.min(TUNE_INFO[k][1], s[k]));
} catch {
  // 讀不到就用預設
}

const cv = $('cv');
let view;
$('go').disabled = true;
try {
  const assets = await loadAll((n, all) => ($('go').textContent = `載入中 ${Math.floor((n / all) * 100)}%`));
  $('go').textContent = '準備中…';
  await new Promise((ok) => setTimeout(ok, 30)); // 讓字先出現
  view = new View(cv, assets, QUALITY[q.get('q')] ? q.get('q') : quality);
  $('go').textContent = '開始';
  $('go').disabled = false;
} catch (err) {
  $('msg').textContent = `開不起來：${err.message}`;
  $('go').textContent = '開不起來';
  throw err;
}
const sfx = new Sfx();
sfx.fetchAll();
const watch = new Watch($('watch'));
let w = null;
let playing = false;
let yaw = 0;
let pitch = 0;
let acc = 0;
let last = performance.now();
let bob = 0;
// 畫面上的動作：都是彈簧，慢慢加速、慢慢停（V 是速度）
const feel = { lower: 0, lowerV: 0, run: 0, runV: 0, move: 0, moveV: 0, strafe: 0, strafeV: 0, sx: 0, sxV: 0, sy: 0, syV: 0, hit: 0, hitV: 0, fall: 0, fallV: 0 };
let oldYaw = 0;
let oldPitch = 0;
let climb = [0, 0]; // 後座力留下來、還沒加到視角的部分
let shown = 1; // 手上看到的是第幾把（換槍的時候先放下舊的）
let undo = null; // 換彈取消了：手慢慢回去
let markT = 0;
let hurtFrom = null;
let hurtT = 0;
let noticeT = 0;
let feed = [];
let subs = []; // 字幕：誰說了什麼
let frames = 0;
let fpsT = 0;
let slow = 0; // 連續幾秒低於 30 FPS
const keys = new Set();
const once = { fire: false, crouch: false, prone: false, use: false, reload: false, slot: -1 };
let buttons = 0;
let free = false; // 沒辦法鎖滑鼠時的玩法
let locking = false;
let lockWhy = ''; // 為什麼鎖不住
const mouse = new MouseFilter();
let edge = [0, 0]; // 沒鎖滑鼠：滑鼠在畫面哪一邊的邊緣（或已經滑出去了）

for (const s of spawns) $('spawn').add(new Option(s.name, s.id));
if (q.has('spawn')) $('spawn').value = q.get('spawn');

function newGame() {
  const s = spawns.find((x) => x.id === $('spawn').value) ?? SPAWN_FIGHT;
  w = createWorld(num('seed', DEFAULT_SEED), q.has('x') ? { x: num('x', 0), y: num('y', 0) } : s, tune);
  yaw = (num('yaw', -90) * Math.PI) / 180;
  pitch = (num('pitch', 0) * Math.PI) / 180;
  view.setWorld(w);
  view.prepare(w.player.x, w.player.y, tune.view, 4000);
  feed = [];
  subs = [];
  watch.reset();
  hurtT = 0;
  for (const k in feel) feel[k] = 0;
  climb = [0, 0];
  undo = null;
  shown = w.player.slot;
  oldYaw = yaw;
  oldPitch = pitch;
}

function resize() {
  const k = Math.min(window.devicePixelRatio || 1, 2560 / Math.max(1, innerWidth)); // 最多 2560 點寬，再細也看不出來
  cv.width = Math.max(1, Math.round(innerWidth * k));
  cv.height = Math.max(1, Math.round(innerHeight * k));
}
addEventListener('resize', resize);
resize();

// ---------- 選單 ----------

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...tune, quality }));
  } catch {
    // 存不了就算了
  }
}
for (const [k, o] of Object.entries(QUALITY)) $('quality').add(new Option(o.name, k));
$('quality').value = quality;
$('quality').addEventListener('change', () => {
  quality = $('quality').value;
  view.setQuality(quality);
  save();
});

for (const [k, [lo, hi, st, name]] of Object.entries(TUNE_INFO)) {
  const row = document.createElement('div');
  row.className = 'row';
  const label = document.createElement('label');
  const input = document.createElement('input');
  const out = document.createElement('output');
  Object.assign(input, { type: 'range', id: `t_${k}`, min: lo, max: hi, step: st, value: tune[k] });
  label.htmlFor = input.id;
  label.textContent = name;
  out.textContent = tune[k];
  input.addEventListener('input', () => {
    tune[k] = Number(input.value);
    out.textContent = tune[k];
    save();
  });
  row.append(label, input, out);
  $('tune').append(row);
}
$('copy').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(JSON.stringify(tune));
    $('copy').textContent = '複製好了';
  } catch {
    $('copy').textContent = JSON.stringify(tune);
  }
});

function menu(on, msg = '') {
  playing = !on;
  $('menu').hidden = !on;
  document.body.style.cursor = on ? '' : 'none';
  if (msg) $('msg').textContent = msg;
  $('go').hidden = Boolean(w?.player.dead);
  $('go').textContent = w ? '繼續' : '開始';
  $('again').hidden = !w;
  keys.clear();
  buttons = 0;
  acc = 0;
}
async function start(fresh) {
  if (locking) return;
  locking = true;
  sfx.unlock();
  $('msg').textContent = '準備中…';
  const lock = lockMouse(cv); // 一定要在按下去的當下就要求，等地圖做好才要求會太晚
  if (fresh || !w) newGame();
  lockWhy = await lock;
  locking = false;
  if (!lockWhy) return; // 鎖住了：見 pointerlockchange
  // 鎖不住：開全螢幕（滑鼠不會跑到別的視窗），滑鼠移到畫面邊邊、滑出去都會繼續轉
  free = true;
  if (/sandbox/i.test(lockWhy)) lockWhy = '這個網頁不給鎖';
  await document.documentElement.requestFullscreen?.().catch(() => {});
  menu(false);
}
// 沒鎖住的時候，玩到一半點畫面會再試一次
async function relock() {
  if (locking || document.pointerLockElement === cv) return;
  locking = true;
  try {
    await cv.requestPointerLock();
  } catch {
    // 還是不行就照舊
  }
  locking = false;
}
$('go').addEventListener('click', () => start(false));
$('again').addEventListener('click', () => start(true));
document.addEventListener('pointerlockchange', () => {
  if (document.pointerLockElement === cv) {
    free = false;
    edge = [0, 0];
    mouse.reset(1); // 剛鎖住的第一筆是游標跳到中間的距離，不算
    if (!playing) menu(false);
  } else if (!AUTO && !w?.player.dead) menu(true, '暫停中。');
});

document.addEventListener('fullscreenchange', () => {
  if (free && playing && !document.fullscreenElement) menu(true, '暫停中。'); // 全螢幕的時候按 Esc，瀏覽器只會離開全螢幕
});

// ---------- 輸入 ----------

addEventListener('keydown', (e) => {
  if (!playing || e.repeat) return;
  if (free && e.code === 'Escape') return menu(true, '暫停中。');
  if (/^(Key[A-Z]|Digit\d|Space|Tab|Shift|Arrow)/.test(e.code) && !e.ctrlKey) e.preventDefault();
  keys.add(e.code);
  if (e.code === 'KeyC') once.crouch = true;
  if (e.code === 'KeyZ') once.prone = true;
  if (e.code === 'KeyF') once.use = true;
  if (e.code === 'KeyR') once.reload = true;
  const d = /^Digit([1-9])$/.exec(e.code);
  if (d && Number(d[1]) <= LOADOUT.length) once.slot = Number(d[1]) - 1;
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => {
  keys.clear();
  buttons = 0;
  edge = [0, 0];
});
addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener('mousemove', (e) => {
  if (!playing || (!free && document.pointerLockElement !== cv) || w.player.dead) return;
  edge = free ? edgeOf(e.clientX, e.clientY, innerWidth, innerHeight) : [0, 0];
  const zoom = Math.tan((nowFov() * Math.PI) / 360) / Math.tan((tune.fov * Math.PI) / 360); // 放大的時候轉慢一點
  const k = 0.0022 * tune.sens * zoom;
  const [mx, my] = mouse.take(e.movementX, e.movementY, e.timeStamp, innerWidth, innerHeight);
  yaw += mx * k;
  pitch = Math.max(-PITCH_MAX, Math.min(PITCH_MAX, pitch - my * k));
});
document.documentElement.addEventListener('mouseleave', (e) => {
  mouse.reset(1); // 離開畫面再回來，中間那一段不算
  if (free && playing) edge = edgeOf(e.clientX, e.clientY, innerWidth, innerHeight, true); // 滑出去了：往那一邊繼續轉
});
addEventListener('mousedown', (e) => {
  if (!playing) return;
  buttons = e.buttons;
  if (free && lockWhy !== '這個網頁不給鎖') relock();
  if (e.button === 0) once.fire = true;
});
addEventListener('mouseup', (e) => (buttons = e.buttons));
addEventListener('wheel', (e) => {
  if (playing && e.deltaY) once.slot = (w.player.slot + Math.sign(e.deltaY) + LOADOUT.length) % LOADOUT.length;
}, { passive: true });

function command() {
  const c = emptyCmd();
  c.fwd = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
  c.side = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
  c.sprint = keys.has('ShiftLeft') || keys.has('ShiftRight');
  c.aiming = (buttons & 2) !== 0;
  c.fire = (buttons & 1) !== 0;
  c.firePressed = once.fire;
  c.crouch = once.crouch;
  c.prone = once.prone;
  c.lean = (keys.has('KeyE') ? 1 : 0) - (keys.has('KeyQ') ? 1 : 0);
  c.use = once.use;
  c.reload = once.reload;
  c.slot = once.slot;
  c.yaw = yaw;
  c.pitch = pitch;
  Object.assign(once, { fire: false, crouch: false, prone: false, use: false, reload: false, slot: -1 });
  return c;
}

// ---------- 每一幀 ----------

const smooth = (v) => v * v * (3 - 2 * v);
const nowAim = () => {
  const p = w.player;
  const k = playing ? Math.min(1, acc / DT) : 1;
  return p.was ? p.was.aim + (p.aim - p.was.aim) * k : p.aim;
};
const nowFov = () => zoomFov(tune.fov, w.player.guns[w.player.slot].id, smooth(nowAim()));

function onEvent(e) {
  const p = w.player;
  view.onEvent(e);
  sfx.onEvent(e, w);
  if (e.type === 'hit' && e.id !== 0) {
    markT = 0.25;
    $('mark').className = e.head ? 'head' : '';
  } else if (e.type === 'hurt') {
    hurtFrom = e.from;
    hurtT = 1;
    feel.hitV += (Math.sin(e.from - yaw) >= 0 ? 1 : -1) * 0.55; // 被打到：頭晃一下
  } else if (e.type === 'kill') feed.unshift({ t: 6, s: `${e.head ? '爆頭！' : ''}打倒拾荒者　${WEAPONS[e.gun].name}　${Math.round(e.dist)} 公尺` });
  else if (e.type === 'spot') watch.spotted(e.id);
  else if (e.type === 'say') {
    // 字幕（和原版一樣，26 公尺內的看得到字）：寫在哪一邊
    if (Math.hypot(e.x - p.x, e.y - p.y) > SAY.text) return;
    subs = subs.filter((s) => s.id !== e.id);
    subs.push({ id: e.id, t: 2.4, s: `拾荒者（${bearing(Math.atan2(e.y - p.y, e.x - p.x) - yaw)}）：${LINES[e.line][e.v]}` });
    subs = subs.slice(-3);
  } else if (e.type === 'notice') {
    $('hint').textContent = e.text;
    noticeT = 1.6;
  } else if (e.type === 'lose') setTimeout(() => {
    if (!w.player.dead) return;
    free = false;
    document.exitPointerLock?.();
    menu(true, `你倒下了。撐了 ${Math.floor(w.time / 60)} 分 ${Math.floor(w.time % 60)} 秒，打倒 ${w.kills} 個（爆頭 ${w.heads}），開 ${w.shots} 槍。`);
  }, 1500);
}

// 上面的方位尺：每 15 度一格，八個方向寫字
const DIRS = ['北', '東北', '東', '東南', '南', '西南', '西', '西北'];
const ticks = Array.from({ length: 24 }, (_, i) => {
  const el = document.createElement('i');
  el.textContent = i % 3 === 0 ? DIRS[i / 3] : i * 15;
  if (i % 3 === 0) el.className = 'big';
  $('compass').append(el);
  return el;
});
function ruler(deg) {
  ticks.forEach((el, i) => {
    const d = ((i * 15 - deg + 540) % 360) - 180;
    el.style.transform = `translateX(calc(${(d * 3.6).toFixed(1)}px - 50%))`;
    el.style.opacity = Math.max(0, 1 - (Math.abs(d) / 62) ** 2);
  });
  $('deg').textContent = Math.round(deg) % 360;
}
for (const id of LOADOUT) $('slots').append(Object.assign(document.createElement('i'), { textContent: WEAPONS[id].name }));

function hud(dt, real) {
  const p = w.player;
  const g = p.guns[p.slot];
  const def = WEAPONS[g.id];
  const fov = nowFov();
  const gap = Math.max(3, (Math.tan((spreadOf(w, p) * Math.PI) / 360) / Math.tan((fov * Math.PI) / 360)) * innerWidth / 2);
  const scoped = def.type === 'sniper' && p.aim > 0.95;
  $('cross').style.setProperty('--gap', `${gap.toFixed(1)}px`);
  $('cross').hidden = p.aim > 0.6 || p.dead; // 瞄準時看槍上的準星、紅點
  $('scope').hidden = !scoped;
  markT -= dt;
  $('mark').style.opacity = Math.max(0, markT * 4);
  hurtT = Math.max(0, hurtT - dt);
  $('hurt').style.opacity = Math.max(hurtT * 0.7, p.dead ? 0.8 : (1 - p.hp / p.maxHp) * 0.45);
  $('arrow').hidden = hurtT <= 0;
  if (hurtT > 0) $('arrow').style.transform = `rotate(${hurtFrom - yaw}rad)`;
  $('hp').textContent = Math.ceil(p.hp);
  $('pose').textContent = p.prone ? '趴' : p.crouching ? '蹲' : '';
  $('hpbar').style.width = `${(p.hp / p.maxHp) * 100}%`;
  $('stbar').style.width = `${(p.stamina / PLAYER.staminaMax) * 100}%`;
  $('gun').textContent = def.name;
  $('mag').textContent = p.reloadT > 0 && !shellFed(p.guns[p.slot].id) ? '換彈' : g.mag;
  $('all').textContent = def.mag;
  [...$('slots').children].forEach((el, i) => el.classList.toggle('on', i === p.slot));
  const deg = (((yaw * 180) / Math.PI + 90) % 360 + 360) % 360;
  ruler(deg);
  $('place').textContent = placeName(w);
  feed.forEach((f) => (f.t -= dt));
  feed = feed.filter((f) => f.t > 0).slice(0, 5);
  $('feed').textContent = feed.map((f) => f.s).join('\n');
  subs.forEach((s) => (s.t -= dt));
  subs = subs.filter((s) => s.t > 0);
  $('subs').textContent = subs.map((s) => s.s).join('\n');
  noticeT -= dt;
  if (noticeT <= 0) {
    const d = doorAhead(w);
    $('hint').textContent = d && !p.dead ? `[F] ${d}` : '';
  }
  frames++;
  fpsT += real;
  if (fpsT > 0.5) {
    const fps = frames / fpsT;
    slow = fps < 30 && quality !== 'low' ? slow + fpsT : 0;
    $('fps').textContent = `${slow > 4 ? '畫面有點慢：按 Esc 可以把畫質調低\n' : ''}${fps < 10 ? fps.toFixed(1) : Math.round(fps)} FPS　${Math.round(view.drawn / 1000)}k 面\n${view.gpu}${free ? `\n滑鼠沒有鎖住，滑到畫面邊邊會繼續轉\n原因：${lockWhy.slice(-90)}` : ''}`;
    frames = 0;
    fpsT = 0;
  }
}

const autoEnd = num('t', Infinity);
function autoCmd() {
  const c = command();
  c.aiming = q.has('aim');
  c.fire = c.firePressed = q.has('fire');
  c.crouch = q.has('crouch') && w.time === 0;
  c.prone = q.has('prone') && w.time === 0;
  c.lean = num('lean', 0);
  c.fwd = num('fwd', 0);
  c.slot = q.has('slot') && w.time === 0 ? num('slot', 1) : -1;
  return c;
}

// 手上的動作做到哪裡：換彈、塞霰彈、拉槍機、滑套
// left：這格畫面比邏輯晚幾秒（邏輯一秒 60 步，螢幕更快的時候動作才不會一頓一頓）
let shells = { k: 0, u: 0, first: false, on: false };
function handsOf(p, def, dt, left) {
  const g = p.guns[p.slot];
  const shell = shellFed(g.id);
  const at = 1 - (p.reloadT + left) / p.reloadDur;
  const on = shell && p.reloadT > 0;
  shells = shell ? feedStep(shells, on, at, p.shellFirst, p.fireCd > 0, dt) : { ...shells, k: 0, on: false };
  let reload = !shell && p.reloadT > 0 ? { u: Math.max(0, at), empty: p.reloadEmpty, k: 1, slot: p.slot } : null;
  if (reload) undo = reload.u < 0.94 ? reload : null;
  else if (undo) {
    // 換到一半去換槍：手慢慢回到槍上，不要一下子跳回去
    undo = { ...undo, k: undo.k - dt / 0.16 };
    if (undo.k <= 0) undo = null;
    else reload = undo;
  }
  const gone = 60 / def.rpm - p.fireCd - left; // 上一發之後過了幾秒
  let cycle = !def.auto && def.rpm < 100 && p.fireCd > 0 ? Math.max(0, gone / (60 / def.rpm)) : null;
  if (q.has('reload')) {
    if (shell) shells = { k: 1, u: num('reload', 0.5), first: false, on: true };
    else reload = { u: num('reload', 0.5), empty: q.has('empty') };
  }
  if (q.has('cycle')) cycle = num('cycle', 0.5);
  // 滑套：開槍的時候往後一下；手槍打光了就停在後面
  const slide = cycle !== null ? 0 : def.type === 'pistol' && g.mag <= 0 ? 1.28 : p.fireCd > 0 ? Math.max(0, 1 - gone / 0.06) : 0;
  return { reload, feed: { ...shells, lead: RELOAD.first / (def.reload / def.mag) }, cycle, slide };
}

function frame(now) {
  requestAnimationFrame(frame);
  const real = (now - last) / 1000; // 真的過了多久（算 FPS 用）
  const dt = Math.min(0.1, real);
  last = now;
  if (!w) return;
  const p = w.player;
  if (playing) {
    acc += dt;
    if (!p.dead) {
      // 方向鍵也能轉；沒鎖滑鼠的時候看滑鼠在哪一邊
      const [ex, ey] = free ? edge : [0, 0];
      const zoom = nowFov() / tune.fov;
      yaw += (ex + (keys.has('ArrowRight') ? 1 : 0) - (keys.has('ArrowLeft') ? 1 : 0)) * MOUSE.turn[0] * zoom * dt;
      pitch = Math.max(-PITCH_MAX, Math.min(PITCH_MAX, pitch - (ey + (keys.has('ArrowDown') ? 1 : 0) - (keys.has('ArrowUp') ? 1 : 0)) * MOUSE.turn[1] * zoom * dt));
    }
    while (acc >= DT) {
      acc -= DT;
      if (w.time >= autoEnd) break;
      step(w, AUTO ? autoCmd() : command());
      climb[0] += p.turn[0];
      climb[1] += p.turn[1];
      p.turn[0] = p.turn[1] = 0;
      for (const e of w.events.splice(0)) onEvent(e);
    }
    // 後座力不會自己回來的部分：加到看的方向，要自己往下拉
    const k = 1 - Math.exp(-45 * dt);
    pitch = Math.min(PITCH_MAX, pitch + climb[0] * k);
    yaw += climb[1] * k;
    climb = climb.map((v) => v * (1 - k));
    const sp = Math.hypot(p.x - p.px, p.y - p.py) / DT;
    const side = ((p.y - p.py) * Math.cos(yaw) - (p.x - p.px) * Math.sin(yaw)) / DT;
    springTo(feel, 'move', p.dead ? 0 : Math.min(1, sp / 3.5), 11, 1, dt);
    bob += dt * (3 + sp * 1.5) * Math.min(1, feel.move * 4);
    springTo(feel, 'run', p.sprinting ? 1 : 0, 12, 1, dt);
    springTo(feel, 'lower', p.stanceT > 0.12 ? 0.7 : 0, 13, 1, dt);
    springTo(feel, 'strafe', Math.max(-1, Math.min(1, side / 3.5)), 9, 1, dt);
    // 槍跟著視角轉，但是慢半拍
    const rate = (v) => Math.tanh(v / Math.max(dt, 1 / 240) / 9) * 0.6;
    springTo(feel, 'sx', rate(yaw - oldYaw), 11, 1, dt);
    springTo(feel, 'sy', rate(pitch - oldPitch), 11, 1, dt);
    springTo(feel, 'hit', 0, 14, 0.5, dt);
    springTo(feel, 'fall', p.dead ? 0.7 : 0, 5, 0.8, dt);
  }
  watch.update(w, yaw, playing ? dt : 0);
  sfx.listen(w, yaw, watch.top, playing ? dt : 0);
  oldYaw = yaw;
  oldPitch = pitch;
  view.prepare(p.x, p.y, tune.view, 4);
  const def = WEAPONS[p.guns[p.slot].id];
  const alpha = playing ? Math.min(1, acc / DT) : 1;
  const was = p.was ?? p;
  const mid = (k) => was[k] + (p[k] - was[k]) * alpha;
  // 換槍：先把舊的放下去，看不到了才換成新的拿起來
  const swap = Math.max(0, Math.min(1, 1 - (p.switchT + (playing && p.switchT > 0 ? DT - acc : 0)) / GUNPLAY.switchTime));
  if (p.switchT <= 0 || swap > 0.4) shown = p.slot;
  const down = p.switchT <= 0 ? 0 : swap < 0.4 ? smooth(swap / 0.4) : 1 - smooth((swap - 0.4) / 0.6);
  const hands = handsOf(p, def, playing ? dt : 0, playing ? Math.max(0, DT - acc) : 0);
  if (shown !== p.slot) Object.assign(hands, { feed: null, cycle: null, slide: 0, reload: hands.reload?.slot === shown ? hands.reload : null });
  else if (hands.reload && hands.reload.slot !== undefined && hands.reload.slot !== shown) hands.reload = null;
  view.render({ yaw, pitch, alpha, gun: p.guns[shown].id, aim: nowAim(), bright: tune.bright, kick: mid('kick'), kickYaw: mid('kickYaw'), push: mid('push'), sway: [feel.sx, feel.sy], strafe: feel.strafe, breath: Math.sin(w.time * 1.6), roll: feel.fall + feel.hit * 0.12 + feel.strafe * 0.008, dt: playing ? dt : 0, fov: nowFov(), far: tune.view, bob, move: feel.move, run: Math.max(0, Math.min(1, feel.run)), lower: Math.max(down, feel.lower), ...hands, hideGun: p.dead || (def.type === 'sniper' && p.aim > 0.95 && shown === p.slot) });
  hud(playing ? dt : 0, playing ? Math.min(5, real) : 0);
}
requestAnimationFrame(frame);

if (AUTO) {
  newGame();
  if (q.has('foe')) {
    const p = w.player;
    const d = dirOf(yaw, 0);
    const foe = makeScav(w, 9999, { x: p.x + d.x * num('foe', 8), y: p.y + d.y * num('foe', 8), angle: yaw + Math.PI, guard: true });
    foe.look = yaw + Math.PI;
    foe.reactT = 1e9;
    foe.state = 'fight';
    foe.seen = { x: p.x, y: p.y };
    foe.hp = foe.maxHp = num('foehp', 80);
    foe.yaw += (num('foeyaw', 0) * Math.PI) / 180;
    if (DEATHS[q.get('die')]) Object.assign(foe, { dead: true, deadT: num('dt', 5) - num('t', 0), death: { type: q.get('die'), yaw: foe.yaw, from: foe.yaw, side: 1, gone: (q.get('gone') ?? '').split(',').filter(Boolean) } });
    w.enemies = [foe];
  }
  menu(false);
  window.fpsDemo = { w, view, q }; // 測試用
}
