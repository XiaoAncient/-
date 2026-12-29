// 第一人稱原型：入口（畫面迴圈、鍵盤滑鼠、HUD、選單）
// 網址參數（截圖、測試用，加了 auto 就不用點畫面）：?auto=1 ?seed=7331 ?spawn=S3 ?x=150&y=130（格）?yaw=-90&pitch=0（度）
//   ?slot=1（第幾把槍，從 0 算）?aim=1 ?foe=8（正前方幾公尺放一個不會動的拾荒者）?fire=1 ?crouch=1 ?t=0.5（跑幾秒之後停住）
import { DT, TUNE, TUNE_INFO, SPAWN_FIGHT, LOADOUT, SCAV } from './fdata.js';
import { createWorld, step, emptyCmd, dirOf, doorAhead, spreadOf, placeName, makeScav, PITCH_MAX } from './fsim.js';
import { View, zoomFov } from './fdraw.js';
import { Sfx } from './faudio.js';
import { WEAPONS } from '../../src/data/items.js';
import { SPAWNS } from '../../src/data/raid.js';
import { PLAYER, DEFAULT_SEED } from '../../src/config.js';

const $ = (id) => document.getElementById(id);
const q = new URLSearchParams(location.search);
const num = (k, d) => (q.has(k) && Number.isFinite(Number(q.get(k))) ? Number(q.get(k)) : d);
const AUTO = q.has('auto');
const KEY = 'fpsDemo1'; // 自己的設定，和遊戲的存檔分開
const spawns = [SPAWN_FIGHT, ...SPAWNS];

const tune = { ...TUNE };
try {
  const s = JSON.parse(localStorage.getItem(KEY) || '{}');
  for (const k of Object.keys(TUNE)) if (Number.isFinite(s[k])) tune[k] = Math.max(TUNE_INFO[k][0], Math.min(TUNE_INFO[k][1], s[k]));
} catch {
  // 讀不到就用預設
}

const cv = $('cv');
let view;
try {
  view = new View(cv);
} catch (err) {
  $('msg').textContent = `開不起來：${err.message}`;
  $('go').disabled = true;
  throw err;
}
const sfx = new Sfx();
let w = null;
let playing = false;
let yaw = 0;
let pitch = 0;
let acc = 0;
let last = performance.now();
let bob = 0;
let lower = 0;
let run = 0;
let move = 0;
let markT = 0;
let hurtFrom = null;
let hurtT = 0;
let noticeT = 0;
let feed = [];
let frames = 0;
let fpsT = 0;
const keys = new Set();
const once = { fire: false, crouch: false, use: false, reload: false, slot: -1 };
let buttons = 0;
let lockFails = 0;
let free = false; // 沒辦法鎖滑鼠時的玩法
let edge = 0; // 滑鼠在畫面左邊（-1）、右邊（1）的邊緣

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
  hurtT = 0;
}

function resize() {
  const k = Math.min(2, window.devicePixelRatio || 1);
  cv.width = Math.max(1, Math.round(innerWidth * k));
  cv.height = Math.max(1, Math.round(innerHeight * k));
}
addEventListener('resize', resize);
resize();

// ---------- 選單 ----------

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
    try {
      localStorage.setItem(KEY, JSON.stringify(tune));
    } catch {
      // 存不了就算了
    }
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
function start(fresh) {
  sfx.unlock();
  sfx.preload([...LOADOUT, ...SCAV.guns.map((g) => g[0])]);
  if (fresh || !w) newGame();
  // 滑鼠鎖定成功才開始（見 pointerlockchange）。剛按 Esc 馬上再鎖，瀏覽器會拒絕：再按一次就好
  const no = () => {
    if (document.pointerLockElement === cv) return;
    if (++lockFails < 2) $('msg').textContent = '瀏覽器還沒讓滑鼠鎖定，等一秒再按一次。';
    else {
      free = true; // 有些網頁的框不給鎖：不鎖也能玩，滑鼠移到畫面邊邊會繼續轉
      menu(false);
    }
  };
  try {
    const r = cv.requestPointerLock();
    if (r?.catch) r.catch(no);
    else if (!r && !('onpointerlockerror' in document)) no();
  } catch {
    no();
  }
}
$('go').addEventListener('click', () => start(false));
$('again').addEventListener('click', () => start(true));
document.addEventListener('pointerlockchange', () => {
  if (document.pointerLockElement === cv) {
    lockFails = 0;
    free = false;
    menu(false);
  } else if (!AUTO && !w?.player.dead) menu(true, '暫停中。');
});

// ---------- 輸入 ----------

addEventListener('keydown', (e) => {
  if (!playing || e.repeat) return;
  if (free && e.code === 'Escape') return menu(true, '暫停中。');
  if (/^(Key[A-Z]|Digit\d|Space|Tab|Shift)/.test(e.code) && !e.ctrlKey) e.preventDefault();
  keys.add(e.code);
  if (e.code === 'KeyC') once.crouch = true;
  if (e.code === 'KeyE') once.use = true;
  if (e.code === 'KeyR') once.reload = true;
  const d = /^Digit([1-9])$/.exec(e.code);
  if (d && Number(d[1]) <= LOADOUT.length) once.slot = Number(d[1]) - 1;
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => {
  keys.clear();
  buttons = 0;
});
addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener('mousemove', (e) => {
  if (!playing || (!free && document.pointerLockElement !== cv) || w.player.dead) return;
  edge = !free ? 0 : e.clientX < innerWidth * 0.04 ? -1 : e.clientX > innerWidth * 0.96 ? 1 : 0;
  const zoom = Math.tan((nowFov() * Math.PI) / 360) / Math.tan((tune.fov * Math.PI) / 360); // 放大的時候轉慢一點
  const k = 0.0022 * tune.sens * zoom;
  yaw += e.movementX * k;
  pitch = Math.max(-PITCH_MAX, Math.min(PITCH_MAX, pitch - e.movementY * k));
});
addEventListener('mousedown', (e) => {
  if (!playing) return;
  buttons = e.buttons;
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
  c.use = once.use;
  c.reload = once.reload;
  c.slot = once.slot;
  c.yaw = yaw;
  c.pitch = pitch;
  Object.assign(once, { fire: false, crouch: false, use: false, reload: false, slot: -1 });
  return c;
}

// ---------- 每一幀 ----------

const nowFov = () => zoomFov(tune.fov, w.player.guns[w.player.slot].id, w.player.aim);

function onEvent(e) {
  const p = w.player;
  view.onEvent(e);
  sfx.onEvent(e, p);
  if (e.type === 'hit' && e.id !== 0) {
    markT = 0.25;
    $('mark').className = e.head ? 'head' : '';
  } else if (e.type === 'hurt') {
    hurtFrom = e.from;
    hurtT = 1;
  } else if (e.type === 'kill') feed.unshift({ t: 6, s: `${e.head ? '爆頭！' : ''}打倒拾荒者　${WEAPONS[e.gun].name}　${Math.round(e.dist)} 公尺` });
  else if (e.type === 'notice') {
    $('hint').textContent = e.text;
    noticeT = 1.6;
  } else if (e.type === 'lose') setTimeout(() => {
    if (!w.player.dead) return;
    free = false;
    document.exitPointerLock?.();
    menu(true, `你倒下了。撐了 ${Math.floor(w.time / 60)} 分 ${Math.floor(w.time % 60)} 秒，打倒 ${w.kills} 個（爆頭 ${w.heads}），開 ${w.shots} 槍。`);
  }, 1500);
}

function hud(dt) {
  const p = w.player;
  const g = p.guns[p.slot];
  const def = WEAPONS[g.id];
  const fov = nowFov();
  const gap = Math.max(3, (Math.tan((spreadOf(w, p) * Math.PI) / 360) / Math.tan((fov * Math.PI) / 360)) * innerWidth / 2);
  const scoped = def.type === 'sniper' && p.aim > 0.95;
  $('cross').style.setProperty('--gap', `${gap.toFixed(1)}px`);
  $('cross').hidden = scoped || p.dead;
  $('scope').hidden = !scoped;
  markT -= dt;
  $('mark').style.opacity = Math.max(0, markT * 4);
  hurtT = Math.max(0, hurtT - dt);
  $('hurt').style.opacity = Math.max(hurtT * 0.7, p.dead ? 0.8 : (1 - p.hp / p.maxHp) * 0.45);
  $('arrow').hidden = hurtT <= 0;
  if (hurtT > 0) $('arrow').style.transform = `rotate(${hurtFrom - yaw}rad)`;
  $('hp').textContent = `生命 ${Math.ceil(p.hp)}${p.crouching ? '　蹲' : ''}`;
  $('hpbar').style.width = `${(p.hp / p.maxHp) * 100}%`;
  $('stbar').style.width = `${(p.stamina / PLAYER.staminaMax) * 100}%`;
  $('gun').textContent = def.name;
  $('mag').textContent = p.reloadT > 0 ? '換彈…' : `${g.mag} / ${def.mag}`;
  $('slots').textContent = p.guns.map((x, i) => (i === p.slot ? `【${i + 1}】` : ` ${i + 1} `)).join('');
  const deg = (((yaw * 180) / Math.PI + 90) % 360 + 360) % 360;
  $('compass').textContent = `${['北', '東北', '東', '東南', '南', '西南', '西', '西北'][Math.round(deg / 45) % 8]}　${Math.round(deg) % 360}°`;
  $('place').textContent = placeName(w);
  feed.forEach((f) => (f.t -= dt));
  feed = feed.filter((f) => f.t > 0).slice(0, 5);
  $('feed').textContent = feed.map((f) => f.s).join('\n');
  noticeT -= dt;
  if (noticeT <= 0) {
    const d = doorAhead(w);
    $('hint').textContent = d && !p.dead ? `[E] ${d}` : '';
  }
  frames++;
  fpsT += dt;
  if (fpsT > 0.5) {
    $('fps').textContent = `${Math.round(frames / fpsT)} FPS　${Math.round(view.drawn / 1000)}k 面\n${view.gpu}`;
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
  c.fwd = num('fwd', 0);
  c.slot = q.has('slot') && w.time === 0 ? num('slot', 1) : -1;
  return c;
}

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (!w) return;
  const p = w.player;
  if (playing) {
    acc += dt;
    if (free && edge && !p.dead) yaw += edge * 2.2 * dt;
    while (acc >= DT) {
      acc -= DT;
      if (w.time >= autoEnd) break;
      step(w, AUTO ? autoCmd() : command());
      for (const e of w.events.splice(0)) onEvent(e);
    }
    const ease = (a, b, k) => a + (b - a) * (1 - Math.exp(-k * dt));
    const sp = Math.hypot(p.x - p.px, p.y - p.py) / DT;
    move = ease(move, Math.min(1, sp / 3.5), 10);
    bob += dt * (3 + sp * 1.5) * (sp > 0.2 ? 1 : 0);
    run = ease(run, p.sprinting ? 1 : 0, 10);
    lower = ease(lower, p.reloadT > 0 ? 1 : p.switchT > 0 ? 0.8 : 0, 12);
  }
  view.prepare(p.x, p.y, tune.view, 4);
  const def = WEAPONS[p.guns[p.slot].id];
  view.render({ yaw, pitch, alpha: playing ? Math.min(1, acc / DT) : 1, dt: playing ? dt : 0, fov: nowFov(), far: tune.view, bob, move, run, lower, hideGun: p.dead || (def.type === 'sniper' && p.aim > 0.95) });
  hud(playing ? dt : 0);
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
    w.enemies = [foe];
  }
  menu(false);
  window.fpsDemo = { w, view }; // 測試用
}
