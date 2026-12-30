// 第一人稱原型：入口（畫面迴圈、鍵盤滑鼠、背包、選單）
// 網址參數（截圖、測試用，加了 auto 就不用點畫面）：?auto=1 ?seed=7331 ?spawn=S3 ?x=150&y=130（格）?yaw=-90&pitch=0（度）
//   ?q=high、medium、low（畫質）?gun=rifle_ar&att=sight:att_reddot,muzzle:att_brake（主武器換成這把）?slot=1（0 主武器、1 副武器、2 近戰）?give=armor_heavy,med_bandage:3（身上多帶的東西）
//   ?aim=1 ?fire=1 ?crouch=1 ?prone=1 ?lean=-1 或 1 ?fwd=1 ?bag=1（打開背包）?t=0.5（跑幾秒之後停住）
//   ?foe=8（正前方幾公尺放一個不會動的敵人，其他的都拿掉）?kind=scav（哪一種，見 src/data/enemies.js）?foegun=rifle_ar ?foeyaw=90（他轉幾度）?foehp=80
//   ?die=crumple&dt=0.4（他倒下去第幾秒，見 fbody.js 的 DEATHS）?gone=lowerL,shinR（斷了哪裡）
//   ?home=1（在安全屋，不讀也不寫存檔）?shop=trade、bench、maps、guide ?tab=ammo（工作檯的分頁）?deploy=1（出發的面板）
//   ?debug=1（照平常那樣玩，但是主控台可以看 fpsDemo）
//   ?reload=0.5&empty=1（停在換彈的一半）?cycle=0.5（停在拉槍機的一半）?swing=0.4（停在揮刀的一半）?toss=0.3（停在丟東西的一半）
import { DEATHS, springTo } from './fbody.js';
import { sightOf } from './fmodel.js';
import { Hands, inHurry, raiseAct, raiseKind } from './fhold.js';
import { DT, HOME, MOUSE, MOVES, NIGHT, PING_UI, TUNE, TUNE_INFO, QUALITY, SPAWN_FIGHT } from './fdata.js';
import { createWorld, createSafe, step, emptyCmd, dirOf, eyeOf, gunOf, lampOf, PITCH_MAX } from './fsim.js';
import { rayBody, rayWorld } from './fray.js';
import { View, zoomFov } from './fdraw.js';
import { loadAll } from './fassets.js';
import { Sfx } from './faudio.js';
import { Ambience } from './fambience.js';
import { MouseFilter, edgeOf, lockMouse } from './fmouse.js';
import { Watch } from './fwatch.js';
import { Ripples } from './fripple.js';
import { Marks, Numbers, choiceOf, pointAt } from './fmarks.js';
import { FpsGuide } from './fguide.js';
import { Hud, clock } from './fhud.js';
import { Bag } from './fbag.js';
import { pic } from './ficons.js';
import { Shop, forestChart } from './fshop.js';
import { Save } from './fsave.js';
import { depart, gearText, greeting, importSave, intelText, keepSecure, load, randomSeed, resume, settle } from './fcamp.js';
import { findInteractable } from '../../src/sim/containers.js';
import { makeItem } from '../../src/sim/inventory.js';
import { throwableOf } from '../../src/sim/throwables.js';
import { cleanQuickbar } from '../../src/sim/profile.js';
import { ITEMS, WEAPONS } from '../../src/data/items.js';
import { NOISE } from '../../src/config.js';
import { SPAWNS } from '../../src/data/raid.js';
import { MAPS } from '../../src/data/maps.js';
import { upgradeBonus } from '../../src/data/upgrades.js';
import { syncProfile } from '../../src/sim/safehouse.js';

const $ = (id) => document.getElementById(id);
const q = new URLSearchParams(location.search);
const num = (k, d) => (q.has(k) && Number.isFinite(Number(q.get(k))) ? Number(q.get(k)) : d);
const AUTO = q.has('auto');
const KEY = 'fpsDemo2'; // 自己的設定，和遊戲的存檔分開
const HOME_SHOT = AUTO && q.has('home');

const tune = { ...TUNE };
let quality = 'high';
const guided = { guide: true, guideSafe: false, guideRaid: false, guideSafeSteps: '', guideRaidSteps: '' }; // 新手指引做到哪裡（要不要顯示看 tune.guide）
let quickbar = cleanQuickbar(null); // 快捷欄 4～8
try {
  const old = JSON.parse(localStorage.getItem('fpsDemo1') || '{}'); // 美術改版以前的設定：看多遠不沿用（那時候霧很近）
  delete old.view;
  const s = { ...old, ...JSON.parse(localStorage.getItem(KEY) || '{}') };
  if (QUALITY[s.quality]) quality = s.quality;
  for (const k of ['guideSafe', 'guideRaid']) if (typeof s[k] === 'boolean') guided[k] = s[k];
  for (const k of ['guideSafeSteps', 'guideRaidSteps']) if (/^[01]{0,12}$/.test(s[k] ?? '')) guided[k] = s[k] ?? '';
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
  $('go').textContent = '讀取存檔…';
} catch (err) {
  $('msg').textContent = `開不起來：${err.message}`;
  $('go').textContent = '開不起來';
  throw err;
}
const sfx = new Sfx();
sfx.fetchAll();
const ambience = new Ambience(sfx); // 背景音、配樂、心跳
const watch = new Watch($('watch'));
const ripples = new Ripples($('ripples'));
const marks = new Marks($('pings'), $('wheel')); // 滑鼠中鍵的標記
const numbers = new Numbers($('numbers')); // 傷害數字
const guide = new FpsGuide($('guide'), guided, () => save());
const hud = new Hud();
const inv = new Bag($('inv')); // 背包、搜刮：規則和原版同一套，樣子是自己的
inv.quick = {
  get: () => bar(),
  set: (list) => {
    if (profile) {
      profile.quickbar = cleanQuickbar(list);
      keep();
    } else quickbar = cleanQuickbar(list);
  },
  use: (k) => quickUse(k),
};
const bar = () => profile?.quickbar ?? quickbar;
const shop = new Shop($('shop')); // 商人、工作檯、地圖桌、筆記
shop.onSay = (bad) => sfx.ui(bad);
shop.onField = (a) => inv.queue.push(a); // 林場裡的裝彈台：和背包的指令一樣送進去
const store = new Save({ storage: safeStorage(), use: window.claude?.use ? (n) => window.claude.use(n) : null });
let profile = null; // 存檔。用網址參數看畫面的時候沒有
let kept = ''; // 上次存的內容：有變才存
let keepT = 0;
let homeNote = ''; // 回到安全屋要說的話（醫療站修了護甲）
let w = null;
let playing = false;
let yaw = 0;
let pitch = 0;
let acc = 0;
let last = performance.now();
let bob = 0;
let strides = 0; // 走了幾步
// 畫面上的動作：都是彈簧，慢慢加速、慢慢停（V 是速度）
const feel = { lower: 0, lowerV: 0, run: 0, runV: 0, move: 0, moveV: 0, strafe: 0, strafeV: 0, sx: 0, sxV: 0, sy: 0, syV: 0, hit: 0, hitV: 0, fall: 0, fallV: 0 };
let oldYaw = 0;
let oldPitch = 0;
let climb = [0, 0]; // 後座力留下來、還沒加到視角的部分
const hands = new Hands(); // 手上的動作：換彈、拉槍機、換槍、拿出來（fhold.js）
let toss = null; // 左手正在丟東西 { t, kind }
let uiOpen = false; // 背包、商人、出發的面板開著：滑鼠放開來點
let frames = 0;
let fpsT = 0;
let slow = 0; // 連續幾秒低於 30 FPS
const keys = new Set();
const NONE = { jump: false, lamp: false, ping: null, fire: false, crouch: false, prone: false, use: false, reload: false, ammo: false, heal: false, throw: null, slot: -1 };
const once = { ...NONE };
let buttons = 0;
let mark = null; // 按著中鍵：{ at 按下去時準星指的地方, t 按了幾秒, dx, dy 滑鼠移了多少, open 選單開了 }
let tried = false; // 在靶場開過槍了（新手指引）
let free = false; // 沒辦法鎖滑鼠時的玩法
let locking = false;
let ended = false; // 這一局結束了（撤離、死掉、失蹤）
let lockWhy = ''; // 為什麼鎖不住
const mouse = new MouseFilter();
let edge = [0, 0]; // 沒鎖滑鼠：滑鼠在畫面哪一邊的邊緣（或已經滑出去了）

function safeStorage() {
  try {
    return window.localStorage;
  } catch {
    return null; // 瀏覽器不給用
  }
}

// 手上的東西：槍、近戰、空手（null）
const itemOf = (p) => {
  if (p.slot === 2) return p.melee ? { kind: 'melee', id: p.melee.id, it: p.melee } : null;
  const it = p.weapons[p.slot];
  return it ? { kind: 'gun', id: it.id, att: it.att ?? null, it } : null;
};

// ---------- 存檔、安全屋、出發 ----------

// 存檔。now：重要的時候（出發、一局結束）馬上存到帳號
function keep(now = false) {
  if (!profile) return;
  if (w?.safehouse) syncProfile(w, profile);
  const s = JSON.stringify(profile);
  if (s === kept && !now) return;
  kept = s;
  store.put(profile, now);
}
// 走進安全屋（剛打開遊戲、一局結束）
function goHome(note = '') {
  enter(createSafe(profile, randomSeed(), { tune })); // 每次種子不一樣：改造詞條的結果才不會每次進來都一樣
  const s = note || greeting(profile, homeNote);
  homeNote = '';
  if (s) hud.say(s, '', 5);
  if (!AUTO) keep(true);
}
// 出發。這時候就標記「在一局裡」：關掉網頁算沒撤離（和原版一樣）
function goRaid() {
  syncProfile(w, profile);
  const seed = depart(profile);
  store.backup({ ...profile, inRaid: false });
  const at = SPAWNS.find((s) => s.id === q.get('spawn')) ?? null;
  const { loadout, upgrades } = JSON.parse(JSON.stringify(profile));
  const raid = createWorld(num('seed', seed), { tune, loadout, upgrades, at });
  raid.intel = upgradeBonus(profile.upgrades, 'intel'); // 情報桌：小地圖標出值錢的箱子
  enter(raid);
  keep(true);
}
// 直接開一局（截圖、測試用，不碰存檔）
function newGame() {
  if (HOME_SHOT) {
    profile = load(null);
    profile.money = num('money', profile.money);
    for (const s of (q.get('up') ?? '').split(',').filter(Boolean)) profile.upgrades[s.split(':')[0]] = Number(s.split(':')[1]);
    w = createSafe(profile, num('seed', 7), { tune });
    if (q.has('x')) Object.assign(w.player, { x: num('x', 0), y: num('y', 0), px: num('x', 0), py: num('y', 0) });
  } else {
    const s = [...SPAWNS, SPAWN_FIGHT].find((x) => x.id === q.get('spawn'));
    w = createWorld(num('seed', Math.floor(Math.random() * 1e9)), { tune, at: q.has('x') ? { x: num('x', 0), y: num('y', 0) } : s ?? null });
  }
  stage();
  enter(w);
}
function enter(world) {
  w = world;
  const p = w.player;
  yaw = q.has('yaw') ? (num('yaw', -90) * Math.PI) / 180 : p.angle;
  pitch = (num('pitch', 0) * Math.PI) / 180;
  view.setWorld(w);
  view.prepare(p.x, p.y, far(), 4000);
  hud.reset(w);
  watch.reset();
  ripples.reset();
  marks.reset();
  numbers.reset();
  mark = null;
  inv.closeAll();
  inv.drain();
  shop.close();
  $('deploy').hidden = true;
  for (const k in feel) feel[k] = 0;
  climb = [0, 0];
  hands.reset();
  bob = strides = 0;
  toss = null;
  oldYaw = yaw;
  oldPitch = pitch;
  ended = false;
}

const far = () => (w.safehouse ? HOME.view : tune.view); // 看多遠

function resize() {
  const k = Math.min(window.devicePixelRatio || 1, 2560 / Math.max(1, innerWidth)) * QUALITY[view?.quality ?? quality].scale; // 最多 2560 點寬，再細也看不出來
  cv.width = Math.max(1, Math.round(innerWidth * k));
  cv.height = Math.max(1, Math.round(innerHeight * k));
}
addEventListener('resize', resize);
resize();

// ---------- 選單 ----------

function save() {
  try {
    const { guide: _, ...steps } = guided;
    localStorage.setItem(KEY, JSON.stringify({ ...tune, quality, ...steps }));
  } catch {
    // 存不了就算了
  }
}
for (const [k, o] of Object.entries(QUALITY)) $('quality').add(new Option(o.name, k));
$('quality').value = quality;
$('quality').addEventListener('change', () => {
  quality = $('quality').value;
  view.setQuality(quality);
  resize();
  save();
});

for (const [k, [lo, hi, st, name]] of Object.entries(TUNE_INFO)) {
  const row = document.createElement('div');
  row.className = 'row';
  const label = document.createElement('label');
  const input = document.createElement('input');
  const out = document.createElement('output');
  const toggle = lo === 0 && hi === 1 && st === 1; // 只有開、關的
  Object.assign(input, toggle ? { type: 'checkbox', id: `t_${k}`, checked: tune[k] > 0 } : { type: 'range', id: `t_${k}`, min: lo, max: hi, step: st, value: tune[k] });
  label.htmlFor = input.id;
  label.textContent = name;
  out.textContent = toggle ? '' : tune[k];
  input.addEventListener('input', () => {
    tune[k] = toggle ? Number(input.checked) : Number(input.value);
    if (!toggle) out.textContent = tune[k];
    save();
  });
  row.append(label, input, out);
  $('tune').append(row);
}
$('reguide').addEventListener('click', () => {
  guide.reset();
  tune.guide = 1;
  $('t_guide').checked = true;
  save();
  $('reguide').textContent = '好了，回到遊戲就會出現';
});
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
  if (on) $('msg').textContent = msg;
  $('go').textContent = ended ? '回安全屋' : w ? '繼續' : '開始';
  $('again').hidden = !w || w.safehouse || ended;
  $('again').textContent = '放棄這一局';
  armed = '';
  $('result').hidden = !ended;
  if (on) saveInfo();
  keys.clear();
  buttons = 0;
  mark = null;
  acc = 0;
}
async function start() {
  if (locking || (!profile && !AUTO)) return;
  locking = true;
  sfx.unlock();
  $('msg').textContent = '準備中…';
  const lock = lockMouse(cv); // 一定要在按下去的當下就要求，等地圖做好才要求會太晚
  if (!w || ended) goHome(w ? '' : firstNote);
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
// 背包打開：放開滑鼠；關掉：再鎖回來（瀏覽器不肯的話先不鎖，點一下畫面會再試）
function mouseFor(ui) {
  uiOpen = ui;
  document.body.style.cursor = ui || !playing ? '' : 'none';
  buttons = 0;
  edge = [0, 0];
  if (ui) return void document.exitPointerLock?.();
  if (AUTO || !playing || document.pointerLockElement === cv) return;
  if (!free) {
    free = true;
    lockWhy = '剛關掉面板，點一下畫面就會鎖住';
  }
  relock();
}
$('go').addEventListener('click', start);
// 瀏覽器規定點過才能出聲：第一次點就開始（開始畫面的配樂）
addEventListener('pointerdown', () => sfx.unlock(), { once: true });
// 要按兩次的按鈕（放棄、重新開始）：第一次先說會怎樣
let armed = '';
let firstNote = ''; // 打開遊戲、第一次走進安全屋要說的話
function twice(id, ask) {
  if (armed === id) {
    armed = '';
    return true;
  }
  armed = id;
  $(id).textContent = ask;
  return false;
}
$('again').addEventListener('click', () => {
  if (!twice('again', '身上的東西會全部不見，再按一次放棄')) return;
  const p = w.player;
  if (!p.result) p.result = { killer: '', weapon: '', title: '你放棄了這一局', reason: '身上的東西都沒了。' };
  over();
  finish(0);
});

// 存檔管理（只有在安全屋、還沒開始的時候可以動）
const when = (t) => new Date(t).toLocaleString('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
function saveInfo(msg = '') {
  $('where').textContent = store.where;
  $('savemsg').textContent = msg;
  if (!profile) return;
  const s = profile.stats;
  $('stats').textContent = `${profile.money.toLocaleString()} 元　倉庫 ${profile.stash.length} 件　出發 ${s.raids} 次、撤離 ${s.extracts} 次、沒回來 ${s.deaths} 次　打倒 ${s.kills} 個敵人`;
  const raid = profile.inRaid;
  for (const id of ['import', 'fresh', 'restore']) $(id).disabled = raid;
  $('fresh').textContent = '重新開始';
  $('restore').textContent = '換回這一份';
  const list = store.backups();
  $('backrow').hidden = !list.length;
  $('backup').replaceChildren(...list.map((b, i) => new Option(`${when(b.at)}　${(JSON.parse(b.data).money ?? 0).toLocaleString()} 元`, String(i))));
}
store.onWhere = () => ($('where').textContent = store.where);
function swap(next, msg) {
  keep();
  store.backup(profile);
  profile = next;
  w = null;
  ended = false;
  firstNote = '';
  keep(true);
  menu(true);
  saveInfo(msg);
}
$('export').addEventListener('click', async () => {
  keep();
  const data = JSON.stringify(profile);
  const d = new Date();
  const filename = `fps-save-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}.json`;
  try {
    if (window.claude?.use) {
      const downloads = await Promise.race([window.claude.use('downloads'), new Promise((ok) => setTimeout(ok, 5000, null))]);
      if (!downloads) throw new Error('這裡不能下載');
      await downloads.save({ filename, data });
    } else {
      const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([data], { type: 'application/json' })), download: filename });
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    }
    saveInfo('匯出好了。');
  } catch {
    // 不能下載：給文字自己複製
    $('dump').hidden = false;
    $('dump').value = data;
    $('dump').select();
    saveInfo('這裡不能下載檔案。把下面的文字全部複製起來，存成 .json 檔，之後可以匯入。');
  }
});
$('import').addEventListener('click', () => $('file').click());
$('file').addEventListener('change', async () => {
  const f = $('file').files[0];
  $('file').value = '';
  if (!f) return;
  const next = f.size < 1 << 20 ? importSave(await f.text()) : null;
  if (!next) return saveInfo('這個檔案不是存檔。');
  swap(next, '匯入好了。原本的存檔留在下面的備份裡。');
});
$('fresh').addEventListener('click', () => {
  if (twice('fresh', '倉庫、錢全部重來，再按一次')) swap(load(null), '重新開始了。原本的存檔留在下面的備份裡。');
});
$('restore').addEventListener('click', () => {
  const b = store.backups()[Number($('backup').value)];
  if (!b || !twice('restore', '現在的會變成備份，再按一次')) return;
  const next = importSave(b.data);
  if (next) swap(next, '換回來了。');
});
// 打開網頁就先讀存檔
async function openSave() {
  const got = await store.open();
  if (got.unsure) {
    // 帳號裡可能有存檔只是讀不到：不能當成第一次玩，讓玩家自己選
    $('go').hidden = true;
    $('unsure').hidden = false;
    $('msg').textContent = '讀不到你 Claude 帳號裡的存檔，可能是網路太慢。';
    return;
  }
  useSave(got.data);
}
function useSave(data) {
  profile = load(data);
  firstNote = resume(profile);
  $('unsure').hidden = true;
  $('go').hidden = false;
  $('go').disabled = false;
  $('go').textContent = '開始';
  if (firstNote) keep(true);
  saveInfo();
}
$('retry').addEventListener('click', () => {
  $('msg').textContent = '再讀一次…';
  $('unsure').hidden = true;
  openSave();
});
$('temp').addEventListener('click', () => {
  store.playTemp();
  $('msg').textContent = '先用新的存檔玩，只存在這個瀏覽器。下次讀得到帳號裡的存檔，會用回帳號的。';
  useSave(null);
});
// 關掉網頁、切到別的分頁：把還沒存的存起來
addEventListener('pagehide', () => {
  keep();
  store.flush();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) sfx.ctx?.suspend(); // 切到別的分頁：安靜
  else sfx.ctx?.resume();
  if (!document.hidden) return;
  keep();
  store.flush();
});

// 出發的面板
function askDeploy() {
  syncProfile(w, profile);
  $('gear').textContent = gearText(profile);
  $('intel').textContent = intelText(profile);
  keep(); // 情報桌說的那一局先存起來，重新整理也不會變
  $('chart').replaceChildren(forestChart());
  $('deploy').hidden = false;
}
$('stay').addEventListener('click', () => ($('deploy').hidden = true));
$('leave').addEventListener('click', () => {
  $('deploy').hidden = true;
  $('load').hidden = false;
  setTimeout(() => {
    goRaid();
    $('load').hidden = true;
    last = performance.now();
  }, 60); // 先讓「出發中」出現、滑鼠鎖回去
});
document.addEventListener('pointerlockchange', () => {
  if (document.pointerLockElement === cv) {
    free = false;
    edge = [0, 0];
    mouse.reset(1); // 剛鎖住的第一筆是游標跳到中間的距離，不算
    if (!playing) menu(false);
  } else if (!AUTO && playing && !uiOpen && !ended) menu(true, '暫停中。');
});

document.addEventListener('fullscreenchange', () => {
  if (free && playing && !document.fullscreenElement) menu(true, '暫停中。'); // 全螢幕的時候按 Esc，瀏覽器只會離開全螢幕
});

// ---------- 輸入 ----------

addEventListener('keydown', (e) => {
  if (!playing || e.repeat) return;
  if (e.code === 'Escape' && inv.open) return inv.closeAll();
  if (panel()) {
    // 商人、工作檯、出發的面板開著：只收關掉的鍵
    if (!['Escape', 'Tab', 'KeyF', 'KeyI'].includes(e.code)) return;
    e.preventDefault();
    shop.close();
    $('deploy').hidden = true;
    return;
  }
  if (free && e.code === 'Escape') return menu(true, '暫停中。');
  if (/^(Key[A-Z]|Digit\d|Space|Tab|Shift|Arrow)/.test(e.code) && !e.ctrlKey) e.preventDefault();
  if (inv.open && (e.code === 'ControlLeft' || e.code === 'ShiftLeft')) return; // 背包裡：切一半、放進安全包
  keys.add(e.code);
  const c = e.code;
  if (c === 'Tab' || c === 'KeyI') return inv.toggle();
  if (c === 'KeyF') {
    if (inv.open && w.player.looting === null) return inv.closeAll();
    // 林場裡的裝彈台：直接開面板（和原版一樣，做的時候才送指令）
    const t = inv.open ? null : findInteractable(w, w.player);
    if (t?.kind === 'reloader') return shop.show('reload', t);
    once.use = true;
  }
  if (c === 'Space') once.jump = true;
  if (c === 'KeyL') once.lamp = true;
  if (c === 'KeyO') guide.toggle();
  if (c === 'KeyC') once.crouch = true;
  if (c === 'KeyZ') once.prone = true;
  if (c === 'KeyR') once.reload = true;
  if (c === 'KeyT') once.ammo = true;
  if (c === 'KeyH') once.heal = true;
  const bomb = { KeyG: 'frag', KeyV: 'flash', KeyX: 'molotov', KeyB: 'smoke' }[c];
  if (bomb && !inv.open) once.throw = bomb;
  const d = /^Digit([1-8])$/.exec(c);
  if (d && Number(d[1]) <= 3) once.slot = Number(d[1]) - 1;
  else if (d) quickUse(Number(d[1]) - 4);
});
// 快捷欄：用背包裡的那一種醫療用品（和原版一樣）
function quickUse(k) {
  const id = bar()[k];
  const p = w.player;
  if (!id || p.dead) return;
  const it = p.inv.find((s) => s.id === id);
  if (!it) return hud.say(`背包裡沒有${ITEMS[id].name}`, '', 1.4);
  inv.queue.push({ op: 'use', uid: it.uid });
}
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => {
  keys.clear();
  buttons = 0;
  edge = [0, 0];
});
addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener('mousemove', (e) => {
  if (!playing || uiOpen || (!free && document.pointerLockElement !== cv) || w.player.dead) return;
  edge = free ? edgeOf(e.clientX, e.clientY, innerWidth, innerHeight) : [0, 0];
  const zoom = Math.tan((nowFov() * Math.PI) / 360) / Math.tan((tune.fov * Math.PI) / 360); // 放大的時候轉慢一點
  const k = 0.0022 * tune.sens * zoom;
  const [mx, my] = mouse.take(e.movementX, e.movementY, e.timeStamp, innerWidth, innerHeight);
  if (mark) {
    mark.dx += mx;
    mark.dy += my;
    if (mark.open) return void (edge = [0, 0]); // 選單開著：滑鼠用來選，不轉頭
  }
  yaw += mx * k;
  pitch = Math.max(-PITCH_MAX, Math.min(PITCH_MAX, pitch - my * k));
});
document.documentElement.addEventListener('mouseleave', (e) => {
  mouse.reset(1); // 離開畫面再回來，中間那一段不算
  if (free && playing && !uiOpen) edge = edgeOf(e.clientX, e.clientY, innerWidth, innerHeight, true); // 滑出去了：往那一邊繼續轉
});
addEventListener('mousedown', (e) => {
  if (!playing || uiOpen) return;
  buttons = e.buttons;
  if (free && lockWhy !== '這個網頁不給鎖') relock();
  if (e.button === 0) once.fire = true;
  if (e.button === 1) {
    e.preventDefault(); // 不要出現瀏覽器的自動捲動
    if (!w.player.dead) mark = { at: pointAt(w, dirOf(yaw + w.player.kickYaw, pitch + w.player.kick)), t: 0, dx: 0, dy: 0, open: false };
  }
});
addEventListener('mouseup', (e) => {
  buttons = uiOpen ? 0 : e.buttons;
  if (e.button !== 1 || !mark) return;
  if (!uiOpen) once.ping = { k: mark.open ? choiceOf(mark.dx, mark.dy) : 'spot', ...mark.at };
  mark = null;
});
addEventListener('wheel', (e) => {
  if (!playing || uiOpen || !e.deltaY) return;
  const p = w.player;
  const has = [p.weapons[0], p.weapons[1], p.melee];
  for (let i = 1, k = p.slot; i < 3; i++) {
    k = (k + Math.sign(e.deltaY) + 3) % 3;
    if (has[k]) return void (once.slot = k);
  }
}, { passive: true });

// 真的丟得出去才做動作
const ready = (p, kind) => !(p.throwCd > 0) && !p.swing && !p.dead && throwableOf(p, kind);

function command() {
  const c = emptyCmd();
  c.fwd = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
  c.side = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
  c.sprint = keys.has('ShiftLeft') || keys.has('ShiftRight');
  c.aiming = (buttons & 2) !== 0;
  c.fire = (buttons & 1) !== 0;
  c.firePressed = once.fire;
  c.jump = once.jump;
  c.lamp = once.lamp;
  c.ping = once.ping;
  c.crouch = once.crouch;
  c.prone = once.prone;
  c.lean = (keys.has('KeyE') ? 1 : 0) - (keys.has('KeyQ') ? 1 : 0);
  c.use = once.use;
  c.useHeld = keys.has('KeyF');
  c.reload = once.reload;
  c.ammo = once.ammo;
  c.heal = once.heal;
  c.throw = once.throw;
  c.slot = once.slot;
  c.actions = inv.drain();
  if (c.throw && ready(w.player, c.throw)) toss = { t: 0, kind: c.throw };
  if (panel() && shop.mode !== 'reload') Object.assign(c, { fwd: 0, side: 0, lean: 0, sprint: false, fire: false, firePressed: false, use: false, useHeld: false, jump: false });
  c.yaw = yaw;
  c.pitch = pitch;
  Object.assign(once, NONE);
  return c;
}

// ---------- 每一幀 ----------

const panel = () => shop.open || !$('deploy').hidden;
const smooth = (v) => v * v * (3 - 2 * v);
const nowAim = () => {
  const p = w.player;
  const k = playing ? Math.min(1, acc / DT) : 1;
  return p.was ? p.was.aim + (p.aim - p.was.aim) * k : p.aim;
};
const nowFov = () => zoomFov(tune.fov, itemOf(w.player), smooth(nowAim()));

function onEvent(e) {
  view.onEvent(e);
  sfx.onEvent(e, w);
  ambience.onEvent(e, w);
  if (tune.numbers) numbers.add(e);
  if (e.type === 'ping') marks.handle([e], w);
  if (e.type === 'shot' && e.me && w.safehouse) tried = true;
  hud.onEvent(e, w);
  if (e.type === 'hurt' && tune.shake) feel.hitV += (Math.sin(e.from - yaw) >= 0 ? 1 : -1) * 0.55; // 被打到：頭晃一下
  else if (e.type === 'heard') tune.ripples && ripples.hear(w, e, yaw, nowFov());
  else if (e.type === 'step' && e.me) strides++;
  else if (e.type === 'spot') watch.spotted(e.id);
  else if (e.type === 'ui' && w.safehouse) {
    if (e.ui === 'exit') askDeploy();
    else shop.show(e.ui === 'trader' ? 'trade' : e.ui, e.what);
  } else if (e.type === 'win' || e.type === 'lose') {
    over();
    finish(e.type === 'win' ? 1200 : 2200);
  }
}
// 一局結束，馬上存：撤離帶回東西，沒撤離身上的就沒了
function over() {
  if (!profile || w.safehouse) return;
  homeNote = settle(profile, w);
  keep(true);
}

// 這一局結束：撤離成功寫帶出來什麼，死了寫誰打的（和原版的結算一樣）
function finish(ms) {
  const world = w;
  setTimeout(() => {
    if (w !== world || ended) return;
    ended = true;
    free = false;
    inv.closeAll();
    shop.close();
    document.exitPointerLock?.();
    const p = w.player;
    const o = p.result ?? {};
    const el = (tag, text, cls = '') => Object.assign(document.createElement(tag), { textContent: text, className: cls });
    const rows = [];
    const stat = el('div', '', 'stat');
    const put = (name, value) => {
      const box = el('span', name);
      box.prepend(el('b', String(value)));
      stat.append(box);
    };
    if (o.extracted) {
      const items = [...p.weapons, p.melee, p.armor, p.helmet, p.backpack, ...p.inv, ...(p.secure ?? [])].filter(Boolean);
      const worth = (it) => ITEMS[it.id].value * (it.n || 1);
      const top = [...items].sort((a, b) => worth(b) - worth(a)).slice(0, 12);
      rows.push(el('h2', '撤離成功'), el('p', `從${o.extract}離開`));
      put('花的時間', clock(o.time));
      put('帶出來的東西', `${items.length} 件`);
      put('總價值（元）', items.reduce((n, it) => n + worth(it), 0).toLocaleString());
      const list = el('div', '', 'loot');
      for (const it of top) {
        const box = el('div', '', `cell r-${ITEMS[it.id].rarity}`);
        box.title = ITEMS[it.id].name;
        box.append(pic(it.id, ITEMS[it.id].name) ?? '', el('span', ITEMS[it.id].name, 'nm'));
        if (it.n > 1) box.append(el('span', String(it.n), 'n'));
        list.append(box);
      }
      rows.push(stat, list);
    } else {
      rows.push(el('h2', o.title ?? '你死了'), el('p', o.reason ?? (o.weapon ? `${o.killer}用${o.weapon}打倒了你，身上的東西都沒了。` : `${o.killer || '敵人'}，身上的東西都沒了。`)), stat);
      put('撐了多久', clock(w.time));
    }
    put('打倒', w.kills);
    put('爆頭', w.heads);
    put('開槍', w.shots);
    put('打中', w.hits);
    $('result').className = o.extracted ? 'good' : 'bad';
    $('result').replaceChildren(...rows);
    menu(true, '');
  }, AUTO ? 0 : ms);
}

// 左上角：FPS、滑鼠
function stats(real) {
  frames++;
  fpsT += real;
  if (fpsT <= 0.5) return;
  const fps = frames / fpsT;
  slow = fps < 30 && quality !== 'low' ? slow + fpsT : 0;
  $('fps').textContent = `${slow > 4 ? '畫面有點慢：按 Esc 可以把畫質調低\n' : ''}${fps < 10 ? fps.toFixed(1) : Math.round(fps)} FPS　${Math.round(view.drawn / 1000)}k 面\n${view.gpu}${free && !uiOpen ? `\n滑鼠沒有鎖住，滑到畫面邊邊會繼續轉\n原因：${lockWhy.slice(-90)}` : ''}`;
  frames = 0;
  fpsT = 0;
}

const autoEnd = num('t', Infinity);
function autoCmd() {
  const c = command();
  c.aiming = q.has('aim');
  c.fire = c.firePressed = q.has('fire');
  c.crouch = q.has('crouch') && w.time === 0;
  c.prone = q.has('prone') && w.time === 0;
  c.lamp = q.has('dark') && w.time === 0;
  c.jump = q.has('jump') && w.time === 0;
  c.lean = num('lean', 0);
  c.fwd = num('fwd', 0);
  c.slot = q.has('slot') && w.time === 0 ? num('slot', 0) : -1;
  return c;
}


// 紅外線指示器照到哪裡
function laserAt(p) {
  const cw = gunOf(p);
  if (!cw?.def.laser || p.dead || p.sprinting) return null;
  const from = eyeOf(p);
  const d = dirOf(yaw + p.kickYaw, pitch + p.kick);
  let far = Math.max(NIGHT.range, lampOf(p).range); // 燈關著也照得到
  far = Math.min(far, rayWorld(w, from, d, far, 'bullet')?.t ?? far);
  for (const e of w.enemies) if (!e.dead && Math.hypot(e.x - p.x, e.y - p.y) < far + 1) far = Math.min(far, rayBody(e, from, d, far)?.t ?? far);
  far -= 0.02;
  return [from.x + d.x * far, from.z + d.z * far, from.y + d.y * far];
}

function frame(now) {
  requestAnimationFrame(frame);
  const real = Math.max(0, (now - last) / 1000); // 真的過了多久（算 FPS 用）；第一格的時間可能比 last 早
  const dt = Math.min(0.1, real);
  last = now;
  if (!w) return void ambience.update(null, { on: false, dt: 0, volume: tune.volume, ambience: tune.ambience, music: tune.music });
  const p = w.player;
  if (playing) {
    acc += dt;
    if (toss && (toss.t += dt) > TOSS_TIME) toss = null;
    if (!p.dead && !uiOpen) {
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
      for (const e of w.out.splice(0)) onEvent(e);
    }
    // 後座力不會自己回來的部分：加到看的方向，要自己往下拉
    const k = 1 - Math.exp(-45 * dt);
    pitch = Math.min(PITCH_MAX, pitch + climb[0] * k);
    yaw += climb[1] * k;
    climb = climb.map((v) => v * (1 - k));
    const sp = Math.hypot(p.x - p.px, p.y - p.py) / DT;
    const side = ((p.y - p.py) * Math.cos(yaw) - (p.x - p.px) * Math.sin(yaw)) / DT;
    springTo(feel, 'move', p.dead ? 0 : Math.min(1, sp / 3.5), 11, 1, dt);
    // 走路的晃動對著腳步聲：每踩一步，槍沉到最低
    if (feel.move > 0.02) bob += ((Math.PI * sp) / NOISE.stride) * dt + (Math.PI * (strides + 0.5 + (p.stepAcc ?? 0) / NOISE.stride) - bob) * Math.min(1, dt * 6);
    springTo(feel, 'run', p.sprinting ? 1 : 0, 12, 1, dt);
    springTo(feel, 'lower', p.vault ? 1 : p.stanceT > 0.12 ? 0.7 : 0, 13, 1, dt);
    springTo(feel, 'strafe', Math.max(-1, Math.min(1, side / 3.5)), 9, 1, dt);
    // 槍跟著視角轉，但是慢半拍
    const rate = (v) => Math.tanh(v / Math.max(dt, 1 / 240) / 9) * 0.6;
    springTo(feel, 'sx', rate(yaw - oldYaw), 11, 1, dt);
    springTo(feel, 'sy', rate(pitch - oldPitch), 11, 1, dt);
    springTo(feel, 'hit', 0, 14, 0.5, dt);
    springTo(feel, 'fall', p.dead ? 0.7 : 0, 5, 0.8, dt);
  }
  if (mark && playing) {
    mark.t += dt;
    if (uiOpen || p.dead) mark = null;
    else if (!mark.open && mark.t > PING_UI.hold) Object.assign(mark, { open: true, dx: 0, dy: 0 });
  }
  watch.update(w, yaw, playing ? dt : 0);
  ripples.update(p, { yaw, pitch, fov: nowFov(), w: innerWidth, h: innerHeight }, playing ? dt : 0);
  sfx.steps = tune.steps;
  sfx.listen(w, yaw, watch.top, playing ? dt : 0);
  ambience.update(w, { on: !ended, dt: playing ? dt : 0, volume: tune.volume, ambience: tune.ambience, music: tune.music });
  oldYaw = yaw;
  oldPitch = pitch;
  view.prepare(p.x, p.y, far(), 4);
  const alpha = playing ? Math.min(1, acc / DT) : 1;
  const was = p.was ?? p;
  const mid = (k) => was[k] + (p[k] - was[k]) * alpha;
  // 換槍：先把舊的放下去，看不到了才換成新的拿起來
  const item = itemOf(p);
  const step1 = playing ? dt : 0;
  if (AUTO && !q.has('live')) hands.pose(item); // 截圖：不做拿出來的動作
  const { shown, down } = hands.swap(item, step1);
  let raise = hands.raise(step1, inHurry(p, (buttons & 1) !== 0));
  if (hands.cut) sfx.unraise();
  if (raise?.start) sfx.raise(shown, raise);
  if (q.has('raise')) raise = { kind: raiseKind(shown), act: raiseAct(shown), a: num('raise', 0.5), b: num('check', 0), w: 1 };
  const same = shown?.it === item?.it;
  const fix = { reload: q.has('reload') ? num('reload', 0.5) : undefined, empty: q.has('empty'), cycle: q.has('cycle') ? num('cycle', 0.5) : undefined };
  const act = hands.of(p, same ? item : null, step1, playing ? Math.max(0, DT - acc) : 0, fix);
  const scoped = item?.kind === 'gun' && sightOf(item.id, item.att).scoped && p.aim > 0.95 && same;
  const sw = p.swing ? { t: p.swing.t - (playing ? DT - acc : 0), windup: p.swing.def.windup, recover: p.swing.def.recover } : null;
  const throwing = q.has('toss') ? { u: num('toss', 0.3), kind: q.get('throw') ?? 'frag' } : toss ? { u: 0.25 + (toss.t / TOSS_TIME) * 0.75, kind: toss.kind } : null;
  const fov = nowFov();
  view.render({
    yaw, pitch, alpha, item: shown, aim: nowAim(), bright: tune.bright, kick: mid('kick'), kickYaw: mid('kickYaw'), push: mid('push'), sway: [feel.sx, feel.sy], strafe: feel.strafe, breath: Math.sin(w.time * 1.6),
    roll: feel.fall + feel.hit * 0.12 + feel.strafe * 0.008, dt: playing ? dt : 0, fov, far: far(), bob, move: feel.move, shake: tune.shake, run: Math.max(0, Math.min(1, feel.run)), lower: Math.max(down, feel.lower), raise, ...act,
    swing: q.has('swing') ? { t: num('swing', 0.4), windup: 0.4, recover: 0.6 } : sw, toss: throwing, laser: laserAt(p), hideGun: p.dead || scoped,
  });
  const eye = view.at; // 畫這一格的眼睛：貼在世界裡的字才對得準
  marks.show(p, eye, mark, playing ? dt : 0);
  numbers.show(eye, playing ? dt : 0);
  hud.pings = marks.list;
  guided.guide = tune.guide > 0;
  guide.update(playing ? dt : 0, {
    context: ended ? null : w.safehouse ? 'safe' : 'raid', visible: playing && !uiOpen && !p.dead && !AUTO,
    lootingStash: Boolean(w.safehouse && w.stash && p.looting === w.stash.id), lootingAny: !w.safehouse && p.looting !== null, invOpen: inv.open && p.looting === null,
    shop: shop.open ? shop.mode : null, deploy: !$('deploy').hidden, rangeShot: tried, extracting: p.extractT > 0 || Boolean(p.result?.extracted),
  });
  inv.update(w);
  if (shop.open) shop.update(w, profile);
  if ((inv.open || panel()) !== uiOpen) {
    mouseFor(!uiOpen);
    if (playing && (inv.open || bagWas)) sfx.bag(inv.open, inv.open && w.player.looting !== null ? w.containerById.get(w.player.looting)?.kind : 'bag');
    bagWas = inv.open;
  }
  // 每秒看一次有沒有變：安全屋存全部，局裡只存安全包
  if (profile && !AUTO && playing && (keepT += dt) > 1) {
    keepT = 0;
    if (w.safehouse || keepSecure(profile, p)) keep();
  }
  hud.update(w, { yaw, fov, item, scoped, target: uiOpen ? null : findInteractable(w, p), quick: bar(), money: profile?.money, dt: playing ? dt : 0 });
  stats(playing ? Math.min(5, real) : 0);
}
let bagWas = false; // 剛剛開著的是背包（關的時候有聲音）
const TOSS_TIME = 0.42; // 丟東西的動作幾秒
requestAnimationFrame(frame);

// 截圖、測試用：照網址參數擺好（槍、配件、身上的東西、前面放一個敵人）
function stage() {
  const p = w.player;
  const att = Object.fromEntries((q.get('att') ?? '').split(',').filter(Boolean).map((s) => s.split(':')));
  if (WEAPONS[q.get('gun')]) {
    const it = makeItem(w, q.get('gun'));
    if (Object.keys(att).length) it.att = att;
    p.weapons[0] = it;
    p.inv.push(makeItem(w, it.ammoId, 60));
  }
  for (const s of (q.get('give') ?? '').split(',').filter(Boolean)) {
    const [id, n] = s.split(':');
    if (!ITEMS[id]) continue;
    const it = makeItem(w, id, Number(n) || 1);
    const { cat } = ITEMS[id];
    if (cat === 'armor' || cat === 'helmet' || cat === 'backpack' || cat === 'melee') p[cat] = it;
    else p.inv.push(it);
  }
  if (q.has('slot')) p.slot = num('slot', 0);
  p.held = `${p.slot}:${(p.slot === 2 ? p.melee : p.weapons[p.slot])?.uid ?? ''}`;
  if (!q.has('foe')) return;
  const a = q.has('yaw') ? (num('yaw', -90) * Math.PI) / 180 : p.angle;
  const e = w.enemies.find((x) => x.type === (q.get('kind') ?? 'scav'));
  for (const x of w.enemies) if (x !== e) w.byId.delete(x.id);
  w.entities = [p, e];
  w.count = -1;
  w.enemies = [e];
  const d = dirOf(a, 0);
  Object.assign(e, { x: p.x + d.x * num('foe', 8), y: p.y + d.y * num('foe', 8), angle: a + Math.PI + (num('foeyaw', 0) * Math.PI) / 180, state: q.get('state') ?? 'combat', frozen: !q.has('live') });
  Object.assign(e, { px: e.x, py: e.y, pangle: e.angle });
  if (q.has('foelie')) e.down = e.prone = true;
  if (q.has('foelean')) Object.assign(e, { leanOff: num('foelean', 0.42), leanDrop: MOVES.leanDrop });
  if (WEAPONS[q.get('foegun')]) e.weapons = [makeItem(w, q.get('foegun')), null];
  if (q.has('foehp')) e.hp = e.maxHp = num('foehp', 80);
  if (DEATHS[q.get('die')]) Object.assign(e, { dead: true, frozen: false, deadT: num('dt', 5) - num('t', 0), death: { type: q.get('die'), yaw: e.yaw, from: e.yaw, side: 1, gone: (q.get('gone') ?? '').split(',').filter(Boolean) } });
}
if (AUTO) {
  newGame();
  menu(false);
  if (q.has('bag')) inv.toggle();
  if (q.has('stash')) w.player.looting = w.stash.id;
  if (q.has('shop')) shop.show(...({ trade: ['trade'], bench: ['bench'], maps: ['read', 'maps'], guide: ['read', 'guide'] }[q.get('shop')] ?? ['trade']));
  if (q.has('tab')) shop.tab = q.get('tab');
  if (q.has('deploy')) askDeploy();
} else openSave();
if (AUTO || q.has('debug')) window.fpsDemo = { get w() { return w; }, view, sfx, ambience, marks, numbers, hud, hands, q, inv, shop, store, get profile() { return profile; } }; // 測試用
