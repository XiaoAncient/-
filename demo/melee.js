// 近戰手感 Demo：入口（畫面迴圈、鍵盤滑鼠、右邊的面板）
// 網址參數（測試、截圖用）：?feel=old ?scene=train ?w=melee_bat（武器）?diff=5 ?count=10 ?auto=1（自動打）?freeze=8（第 8 秒停住）?fresh=1（不讀存的設定）
import { Draw, VW, VH, TILE } from './mdraw.js';
import { Sfx } from './maudio.js';
import { createWorld, step, DT, setWeapon, resetHands } from './msim.js';
import { WEAPONS, ZTYPES, TUNE, TUNE_INFO, MELEE, ZOMBIE_MELEE, CLASSES, CLASS_KEYS, clsOf, roundHp } from './mdata.js';

const $ = (id) => document.getElementById(id);
const q = new URLSearchParams(location.search);
const KEY = 'meleeDemo1';
const DEFAULTS = { feel: 'new', scene: 'field', diff: 4, count: 8, types: { zombie: true, runner: true, armored: true, tank: true }, god: true, chargeBreak: true, showReach: false, slow: false, wid: 'melee_bat', tune: { ...TUNE } };
const widx = (id) => Math.max(0, WEAPONS.findIndex((x) => x.id === id));

function load() {
  if (!q.has('fresh')) {
    try {
      const s = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (s && typeof s === 'object') return { ...DEFAULTS, ...s, types: { ...DEFAULTS.types, ...(s.types || {}) }, tune: { ...TUNE, ...(s.tune || {}) }, paused: false };
    } catch {
      // 讀不到就用預設
    }
  }
  return { ...DEFAULTS, types: { ...DEFAULTS.types }, tune: { ...TUNE }, paused: false };
}
const st = load();
delete st.buff; // 2026-11-19：殭屍不加強（舊的存檔可能還有）
delete st.weapon;
if (!WEAPONS.some((x) => x.id === st.wid)) st.wid = DEFAULTS.wid;
if (q.has('feel')) st.feel = q.get('feel') === 'old' ? 'old' : 'new';
if (q.has('scene')) st.scene = q.get('scene') === 'train' ? 'train' : 'field';
if (q.has('w') && WEAPONS.some((x) => x.id === q.get('w'))) st.wid = q.get('w');
if (q.has('diff')) st.diff = Number(q.get('diff')) || st.diff;
if (q.has('count')) st.count = Number(q.get('count')) || st.count;
const AUTO = q.has('auto');
const FREEZE = Number(q.get('freeze')) || 0;
// ?freezeOn=heavyhit|hit|kill|slam|shove|whoosh：發生的那一刻（再過 fdelay 秒）停住（截圖用）
const FREEZE_ON = q.get('freezeOn');
const FDELAY = Number(q.get('fdelay')) || 0.02;
let freezeAt = 0;
const matches = (ev) => {
  if (!FREEZE_ON || freezeAt) return false;
  if (FREEZE_ON === 'heavyhit') return ev.type === 'hit' && ev.heavy;
  if (FREEZE_ON === 'hit') return ev.type === 'hit' || ev.type === 'oldHit';
  if (FREEZE_ON === 'kill') return (ev.type === 'hit' || ev.type === 'oldHit') && ev.kill;
  if (FREEZE_ON === 'whoosh') return ev.type === 'whoosh' || ev.type === 'slash';
  return ev.type === FREEZE_ON;
};

function save() {
  try {
    const { paused, ...rest } = st;
    localStorage.setItem(KEY, JSON.stringify(rest));
  } catch {
    // 存不了沒關係
  }
}

const cv = $('cv');
let draw = null;
const sfx = new Sfx();
let world = null;

const opts = () => ({ scene: st.scene, feel: st.feel, diff: st.diff, count: st.count, types: st.types, god: st.god, chargeBreak: st.chargeBreak, tune: st.tune, weapon: widx(st.wid), seed: Number(q.get('seed')) || 20261119 });

function restart() {
  world = createWorld(opts());
  draw.reset(world);
  auto.t = 0;
}

// ---------- 輸入 ----------
const keys = new Set();
const mouse = { cx: VW / 2, cy: VH / 2, inside: false, down: false, pressed: false, released: false };
let shoveQ = false;
const GAME_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft', 'ShiftRight', 'KeyE', 'KeyF', 'Space', 'Tab']);

window.addEventListener('keydown', (e) => {
  const k = e.code;
  if (GAME_KEYS.has(k)) e.preventDefault();
  if (e.repeat) return;
  keys.add(k);
  sfx.unlock();
  if (k.startsWith('Digit')) {
    const c = CLASS_KEYS[Number(k.slice(5)) - 1];
    if (c) {
      const list = WEAPONS.filter((x) => x.cls === c);
      const cur = list.findIndex((x) => x.id === st.wid);
      pickWeapon(widx(list[(cur + 1) % list.length].id));
    }
  } else if (k === 'KeyT') setFeel(st.feel === 'new' ? 'old' : 'new');
  else if (k === 'KeyR') restart();
  else if (k === 'KeyP') st.paused = !st.paused;
  else if (k === 'KeyH') {
    document.body.classList.toggle('nopanel');
    fit();
  } else if (k === 'KeyG') setCheck('slow', !st.slow);
  else if (k === 'KeyF') shoveQ = true;
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => {
  keys.clear();
  if (mouse.down) {
    mouse.down = false;
    mouse.released = true;
  }
});
cv.addEventListener('mousedown', (e) => {
  sfx.unlock();
  if (e.button === 0) {
    mouse.down = true;
    mouse.pressed = true;
  } else if (e.button === 2) shoveQ = true;
  e.preventDefault();
});
window.addEventListener('mouseup', (e) => {
  if (e.button === 0 && mouse.down) {
    mouse.down = false;
    mouse.released = true;
  }
});
cv.addEventListener('contextmenu', (e) => e.preventDefault());
cv.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    const i = widx(st.wid);
    pickWeapon((i + (e.deltaY > 0 ? 1 : -1) + WEAPONS.length) % WEAPONS.length);
  },
  { passive: false },
);
window.addEventListener('mousemove', (e) => {
  const r = cv.getBoundingClientRect();
  mouse.cx = ((e.clientX - r.left) / r.width) * VW;
  mouse.cy = ((e.clientY - r.top) / r.height) * VH;
  mouse.inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
});

function playerInput() {
  const inp = {
    mx: (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0),
    my: (keys.has('KeyS') ? 1 : 0) - (keys.has('KeyW') ? 1 : 0),
    sprint: keys.has('ShiftLeft') || keys.has('ShiftRight'),
    down: mouse.down,
    pressed: mouse.pressed,
    released: mouse.released,
    shove: shoveQ,
    repair: keys.has('KeyE'),
    aimX: (mouse.cx + draw.ox) / TILE,
    aimY: (mouse.cy + draw.oy) / TILE,
  };
  mouse.pressed = false;
  mouse.released = false;
  shoveQ = false;
  return inp;
}

// 自動打（截圖、測試用）：靠近最近的殭屍；兩隻以上在身邊就蓄力重擊，被咬就推，不然點一下
const auto = { t: 0, hold: false, holdAt: 0, tap: false };
function autoInput(w) {
  auto.t += DT;
  const p = w.player;
  const inp = { mx: 0, my: 0, sprint: false, down: false, pressed: false, released: false, shove: false, repair: false, aimX: p.x + 1, aimY: p.y };
  let best = null;
  let bd = 1e9;
  for (const z of w.zombies) {
    if (z.dead || z.zstate === 'out') continue;
    const d = Math.hypot(z.x - p.x, z.y - p.y);
    if (d < bd) {
      bd = d;
      best = z;
    }
  }
  if (!best) return inp;
  inp.aimX = best.x;
  inp.aimY = best.y;
  const wpn = WEAPONS[p.weapon];
  const reach = p.radius + wpn.reach + best.radius;
  if (bd > reach + 0.1 && !auto.hold) {
    inp.mx = (best.x - p.x) / bd;
    inp.my = (best.y - p.y) / bd;
  }
  const near = w.zombies.filter((z) => Math.hypot(z.x - p.x, z.y - p.y) < reach + 0.8).length;
  if (auto.tap) {
    inp.released = true;
    auto.tap = false;
  } else if (auto.hold) {
    if (p.hold?.full || auto.t - auto.holdAt > 2.5 || !p.hold) {
      inp.released = true;
      auto.hold = false;
    } else inp.down = true;
  } else if (!p.act && !p.hold && bd < reach + 0.4) {
    if (w.opts.feel === 'new' && near >= 2 && p.stamina > 3.5) {
      inp.pressed = true;
      inp.down = true;
      auto.hold = true;
      auto.holdAt = auto.t;
    } else if (w.opts.feel === 'new' && best.bite && p.stamina > 2 && auto.t % 3 < 1.2) inp.shove = true;
    else {
      inp.pressed = true;
      inp.down = true;
      auto.tap = true;
    }
  }
  return inp;
}

// ---------- 面板 ----------
function seg(id, value, onPick) {
  const box = $(id);
  for (const b of box.querySelectorAll('button')) {
    b.classList.toggle('on', b.dataset.v === String(value));
    b.onclick = () => {
      onPick(b.dataset.v);
      b.blur();
    };
  }
}

function refreshSegs() {
  seg('feel', st.feel, (v) => setFeel(v));
  seg('scene', st.scene, (v) => {
    st.scene = v;
    save();
    restart();
    refreshSegs();
  });
}

function setFeel(v) {
  st.feel = v;
  save();
  if (world) {
    world.opts.feel = v;
    resetHands(world.player);
  }
  refreshSegs();
}

function pickWeapon(i) {
  st.wid = WEAPONS[i].id;
  save();
  if (world) setWeapon(world, i);
  for (const b of $('weapons').querySelectorAll('button')) b.classList.toggle('on', Number(b.dataset.i) === i);
  refreshTip();
}

function refreshTip() {
  const wpn = WEAPONS[widx(st.wid)];
  const C = clsOf(wpn);
  const H = wpn.heavy;
  const T = st.tune;
  const hp = roundHp(st.diff);
  const light = wpn.damage * ZOMBIE_MELEE;
  const heavy = light * H.mul;
  const hits = (d) => Math.ceil(hp / d - 1e-9);
  const per = wpn.windup + C.strike + wpn.recover;
  const cost = wpn.cost * T.cost;
  $('wtip').innerHTML = '';
  const add = (text, cls) => {
    const div = document.createElement('div');
    div.textContent = text;
    if (cls) div.className = cls;
    $('wtip').append(div);
  };
  add(`【${C.name}】${C.desc}`, 'cls');
  add(wpn.tip);
  add(`輕擊一下 ${Math.round(light)}（${per.toFixed(2)} 秒一下）、重擊 ${Math.round(heavy)}；蓄滿 ${(MELEE.tap + wpn.charge * T.charge).toFixed(2)} 秒`);
  add(`體力：輕擊 ${cost.toFixed(2)}、重擊 ${(cost * MELEE.heavyCost).toFixed(2)}（滿的是 ${MELEE.stamina.max}）`);
  add(`霧屍 ${Math.round(hp)} 血：輕擊 ${hits(light)} 下、重擊 ${hits(heavy)} 下`);
}

function setCheck(id, v) {
  st[id] = v;
  $(id).checked = v;
  save();
  if (world) {
    world.opts.god = st.god;
    world.opts.chargeBreak = st.chargeBreak;
  }
}

function buildPanel() {
  const wb = $('weapons');
  CLASS_KEYS.forEach((c, n) => {
    const head = document.createElement('div');
    head.className = 'wclass';
    const k = document.createElement('kbd');
    k.textContent = String(n + 1);
    head.append(k, ` ${CLASSES[c].name}`);
    wb.append(head);
    const row = document.createElement('div');
    row.className = 'grid';
    WEAPONS.forEach((wpn, i) => {
      if (wpn.cls !== c) return;
      const b = document.createElement('button');
      b.dataset.i = String(i);
      b.textContent = wpn.name;
      b.onclick = () => {
        pickWeapon(i);
        b.blur();
      };
      row.append(b);
    });
    wb.append(row);
  });
  pickWeapon(widx(st.wid));
  refreshSegs();
  const diff = $('diff');
  diff.value = String(st.diff);
  const showDiff = () => {
    $('diffv').textContent = `${st.diff}（${Math.round(roundHp(st.diff))} 血）`;
  };
  showDiff();
  diff.oninput = () => {
    st.diff = Number(diff.value);
    showDiff();
    refreshTip();
  };
  diff.onchange = () => {
    save();
    restart();
    diff.blur();
  };
  const count = $('count');
  count.value = String(st.count);
  $('countv').textContent = String(st.count);
  count.oninput = () => {
    st.count = Number(count.value);
    $('countv').textContent = String(st.count);
    if (world) world.opts.count = st.count;
    save();
  };
  count.onchange = () => count.blur();
  const types = $('types');
  for (const [k, Z] of Object.entries(ZTYPES)) {
    const l = document.createElement('label');
    l.className = 'check';
    const c = document.createElement('input');
    c.type = 'checkbox';
    c.checked = Boolean(st.types[k]);
    c.onchange = () => {
      st.types[k] = c.checked;
      save();
      c.blur();
    };
    l.append(c, ` ${Z.name}${Z.big ? '（大隻）' : ''}`);
    types.append(l);
  }
  for (const id of ['god', 'chargeBreak', 'showReach', 'slow']) {
    const c = $(id);
    c.checked = Boolean(st[id]);
    c.onchange = () => {
      setCheck(id, c.checked);
      c.blur();
    };
  }
  const tune = $('tune');
  for (const [k, name, min, max] of TUNE_INFO) {
    const row = document.createElement('label');
    row.className = 'tune-row';
    const n = document.createElement('span');
    n.textContent = name;
    const r = document.createElement('input');
    r.type = 'range';
    r.min = String(min);
    r.max = String(max);
    r.step = '0.05';
    r.value = String(st.tune[k]);
    r.id = `tune_${k}`;
    const v = document.createElement('span');
    v.className = 'v';
    v.textContent = `×${st.tune[k].toFixed(2)}`;
    r.oninput = () => {
      st.tune[k] = Number(r.value);
      v.textContent = `×${st.tune[k].toFixed(2)}`;
      if (k === 'volume') sfx.setVolume(st.tune.volume);
      refreshTip();
      save();
    };
    r.onchange = () => r.blur();
    row.append(n, r, v);
    tune.append(row);
  }
  sfx.setVolume(st.tune.volume);
  $('copy').onclick = () => {
    const text = summary();
    const ta = $('copied');
    ta.value = text;
    ta.hidden = false;
    navigator.clipboard?.writeText(text).then(
      () => {
        $('copy').textContent = '複製好了';
        setTimeout(() => ($('copy').textContent = '複製數字'), 1500);
      },
      () => ta.select(),
    );
    $('copy').blur();
  };
  $('resetTune').onclick = () => {
    Object.assign(st.tune, TUNE);
    for (const [k] of TUNE_INFO) {
      $(`tune_${k}`).value = String(st.tune[k]);
      $(`tune_${k}`).nextSibling.textContent = `×${st.tune[k].toFixed(2)}`;
    }
    sfx.setVolume(st.tune.volume);
    refreshTip();
    save();
    $('resetTune').blur();
  };
}

function summary() {
  const T = st.tune;
  return [
    `近戰 Demo：手感 ${st.feel === 'new' ? '新的' : '現在的'}、武器 ${WEAPONS[widx(st.wid)].name}（${clsOf(WEAPONS[widx(st.wid)]).name}）、場景 ${st.scene === 'train' ? '車廂' : '空地'}、回合 ${st.diff}、同時 ${st.count} 隻`,
    TUNE_INFO.filter(([k]) => k !== 'volume').map(([k, name]) => `${name} ×${T[k].toFixed(2)}`).join('、'),
    `被咬會打斷蓄力：${st.chargeBreak ? '開' : '關'}`,
  ].join('\n');
}

function fit() {
  const panelW = document.body.classList.contains('nopanel') ? 0 : $('panel').offsetWidth;
  const aw = window.innerWidth - panelW - 12;
  const ah = window.innerHeight - 12;
  let s = Math.min(aw / VW, ah / VH);
  if (s >= 2) s = Math.floor(s * 2) / 2; // 大的時候用整數或半格，像素才整齊
  s = Math.max(1, s);
  cv.style.width = `${Math.round(VW * s)}px`;
  cv.style.height = `${Math.round(VH * s)}px`;
}
window.addEventListener('resize', fit);

// ---------- 迴圈 ----------
let last = performance.now();
let acc = 0;
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  const frozen = (FREEZE > 0 && world.time >= FREEZE) || (freezeAt > 0 && world.time >= freezeAt);
  if (!st.paused && !frozen) {
    acc += dt * (st.slow ? 0.3 : 1);
    let n = 0;
    while (acc >= DT && n < 6) {
      step(world, AUTO ? autoInput(world) : playerInput());
      for (const ev of world.events) {
        draw.handle(ev, world, st.tune);
        sfx.handle(ev, world);
        if (matches(ev)) freezeAt = world.time + FDELAY;
      }
      world.events.length = 0;
      acc -= DT;
      n++;
      if (freezeAt > 0 && world.time >= freezeAt) break;
    }
    if (n === 6) acc = 0;
    sfx.tick(dt, world);
  }
  draw.frame(world, frozen || st.paused ? 0 : dt * (st.slow ? 0.3 : 1), st, mouse);
  requestAnimationFrame(frame);
}

// 測試、截圖用：在瀏覽器的主控台看得到現在的狀態
window.__demo = {
  get world() {
    return world;
  },
  get draw() {
    return draw;
  },
  st,
  // 玩家附近放大三倍的畫面（截圖用）
  zoom(k = 3) {
    const p = world.player;
    const w = VW / k;
    const h = VH / k;
    const sx = Math.max(0, Math.min(VW - w, p.x * TILE - draw.ox - w / 2));
    const sy = Math.max(0, Math.min(VH - h, p.y * TILE - draw.oy - h / 2));
    const out = document.createElement('canvas');
    out.width = VW;
    out.height = VH;
    const g = out.getContext('2d');
    g.imageSmoothingEnabled = false;
    g.drawImage(cv, sx, sy, w, h, 0, 0, VW, VH);
    return out.toDataURL('image/png');
  },
};

async function start() {
  try {
    await Promise.race([document.fonts.load('11px Cubic'), new Promise((r) => setTimeout(r, 1500))]);
  } catch {
    // 字型讀不到就用預設的
  }
  draw = new Draw(cv);
  buildPanel();
  restart();
  $('loading').remove();
  fit();
  requestAnimationFrame((t) => {
    last = t;
    frame(t);
  });
}
setTimeout(start, 30);
