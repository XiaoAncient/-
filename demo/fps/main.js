// 第一人稱原型：入口（畫面迴圈、鍵盤滑鼠、背包、選單）
// 網址參數（截圖、測試用，加了 auto 就不用點畫面）：?auto=1 ?seed=7331 ?spawn=S3 ?x=150&y=130（格）?yaw=-90&pitch=0（度）
//   ?q=high、medium、low（畫質）?gun=rifle_ar&att=sight:att_reddot,muzzle:att_brake（主武器換成這把）?slot=1（0 主武器、1 副武器、2 近戰）?give=armor_heavy,med_bandage:3（身上多帶的東西）
//   ?aim=1 ?fire=1 ?crouch=1 ?prone=1 ?lean=-1 或 1 ?fwd=1 ?bag=1（打開背包）?t=0.5（跑幾秒之後停住）
//   ?foe=8（正前方幾公尺放一個不會動的敵人，其他的都拿掉）?kind=scav（哪一種，見 src/data/enemies.js）?foegun=rifle_ar ?foeyaw=90（他轉幾度）?foehp=80
//   ?die=crumple&dt=0.4（他倒下去第幾秒，見 fbody.js 的 DEATHS）?gone=lowerL,shinR（斷了哪裡）
//   ?home=1（在安全屋，不讀也不寫存檔）?shop=trade、bench、maps、guide ?tab=ammo（工作檯的分頁）?deploy=1（出發的面板）
//   ?testroom=1（測試房間，不用密碼）?testpanel=items、enemies、self（打開面板的那一頁）?cat=key（物品的哪一類）?call=boss,bear（叫出來，站著不動）?see=1（全亮）
//   ?debug=1（照平常那樣玩，但是主控台可以看 fpsDemo）
//   ?reload=0.5&empty=1（停在換彈的一半）?cycle=0.5（停在拉槍機的一半）?swing=0.4（停在揮刀的一半）?hurl=0.5&throw=frag（停在準備丟的一半，1 以上是甩出去幾秒）
import { DEATHS, springTo } from './fbody.js';
import { sightOf } from './fmodel.js';
import { Hands, inHurry, raiseAct, raiseKind } from './fhold.js';
import { Fallen } from './fdown.js';
import { Medic } from './fmed.js';
import { Hurler } from './fhurl.js';
import { DOORS, DT, HOME, MAID, MOUSE, MOVES, NIGHT, PING_UI, PLACES, TUNE, TUNE_INFO, QUALITY, SCHOOL, SPAWN_FIGHT, TEST, ZOMB } from './fdata.js';
import { createWorld, createSafe, createZombies, createSchool, createTest, easy, facingThing, respawn, schoolRetry, step, emptyCmd, dirOf, eyeOf, gunOf, lampOf, PITCH_MAX } from './fsim.js';
import { rayBody, rayWorld } from './fray.js';
import { seenFrom } from './fstack.js';
import { View, zoomFov } from './fdraw.js';
import { loadAll } from './fassets.js';
import { Sfx } from './faudio.js';
import { Ambience } from './fambience.js';
import { MouseFilter, edgeOf, lockMouse, rawMouse, splitMoves } from './fmouse.js';
import { Watch } from './fwatch.js';
import { ZombieHud, ZombieShow } from './fzhud.js';
import { quakeOf } from './fbossfx.js';
import { quakeOfOffice } from './fotfx.js';
import { Ripples } from './fripple.js';
import { Marks, Numbers, choiceOf, pointAt } from './fmarks.js';
import { TEXT, FpsGuide } from './fguide.js';
import { aidReady } from '../../src/sim/trader.js';
import { Spot } from './fspot.js';
import { Tips } from './ftips.js';
import { Hud, clock } from './fhud.js';
import { Bag } from './fbag.js';
import { pic } from './ficons.js';
import { Shop, chartOf } from './fshop.js';
import { Slots, fileUse } from './fsave.js';
import { SlotCards } from './fslots.js';
import { ours, takeKeys } from './fctrl.js';
import { openStore, testOf } from './fstore.js';
import { MaidChat } from './fmaidui.js';
import { LESSONS, SchoolGuide, graduate, needSchool, skipSchool } from './fschool.js';
import { depart, gearText, greeting, importSave, insuredOn, intelText, keepSecure, load, passOk, randomSeed, resume, settle, settleLate, undepart } from './fcamp.js';
import { CATS, call } from './ftest.js';
import { inSewer } from '../../src/sim/zones.js';
import { lightOf } from '../../src/sim/light.js';
import { makeItem } from '../../src/sim/inventory.js';
import { cleanQuickbar } from '../../src/sim/profile.js';
import { ITEMS, WEAPONS } from '../../src/data/items.js';
import { NOISE } from '../../src/config.js';
import { skipToRound } from '../../src/sim/zombies.js';
import { MAPS } from '../../src/data/maps.js';
import { upgradeBonus } from '../../src/data/upgrades.js';
import { syncProfile } from '../../src/sim/safehouse.js';
import { K, actionOf, changed, codeOf, same, setBinds, usesCtrl } from './fkeys.js';
import { KeyMenu, relabel } from './fkeyui.js';

const $ = (id) => document.getElementById(id);
const q = new URLSearchParams(location.search);
const num = (k, d) => (q.has(k) && Number.isFinite(Number(q.get(k))) ? Number(q.get(k)) : d);
const AUTO = q.has('auto');
const KEY = 'fpsDemo2'; // 自己的設定，和遊戲的存檔分開
const disk = openStore(); // 瀏覽器不給用的時候是 null
if (testOf()) $('testver').textContent = `測試版 ${testOf()}，存檔和正式版分開`;
const HOME_SHOT = AUTO && q.has('home');

const tune = { ...TUNE };
let quality = 'high';
const guided = { guide: true, guideSafe: false, guideRaid: false, guideSafeSteps: '', guideRaidSteps: '', guideTips: '' }; // 新手指引做到哪裡（要不要顯示看 tune.guide）
let dummy = 0; // 靶場的假人穿幾級防彈衣
let place = PLACES[0]; // 要去哪一張地圖
let quickbar = cleanQuickbar(null); // 快捷欄 4～8
try {
  const old = JSON.parse(disk.getItem('fpsDemo1') || '{}'); // 美術改版以前的設定：看多遠不沿用（那時候霧很近）
  delete old.view;
  const s = { ...old, ...JSON.parse(disk.getItem(KEY) || '{}') };
  if (QUALITY[s.quality]) quality = s.quality;
  setBinds(s.binds);
  if (PLACES.includes(s.place)) place = s.place;
  if (Number.isInteger(s.dummy) && s.dummy >= 0 && s.dummy <= 6) dummy = s.dummy;
  for (const k of ['guideSafe', 'guideRaid']) if (typeof s[k] === 'boolean') guided[k] = s[k];
  for (const k of ['guideSafeSteps', 'guideRaidSteps', 'guideTips']) if (/^[01]{0,12}$/.test(s[k] ?? '')) guided[k] = s[k] ?? '';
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
const zhud = new ZombieHud($('zm'), $('behind'));
const zshow = new ZombieShow();
const ripples = new Ripples($('ripples'));
const marks = new Marks($('pings'), $('wheel')); // 滑鼠中鍵的標記
const numbers = new Numbers($('numbers')); // 傷害數字
const guide = new FpsGuide($('guide'), guided, () => save());
const lessons = new SchoolGuide($('guide'), $('tip')); // 新手教學裡：一樣放在這兩格
const spot = new Spot($('spot')); // 把這一步要看的地方圈起來
const tips = new Tips($('tip'), guided, () => save()); // 在地圖裡第一次遇到狀況：教該按什麼
const hud = new Hud();
const inv = new Bag($('inv')); // 背包、搜刮：規則和原版同一套，樣子是自己的
inv.say = (text) => hud.say(text, '', 1.6);
inv.quick = {
  get: () => bar(),
  set: (list) => {
    if (w?.test || w?.school || w?.horde) testQuick = cleanQuickbar(list); // 測試房間裡改的不存
    else if (profile) {
      profile.quickbar = cleanQuickbar(list);
      keep();
    } else quickbar = cleanQuickbar(list);
  },
  use: (k) => quickUse(k),
};
let testQuick = null; // 測試房間裡的快捷欄
const bar = () => ((w?.test || w?.school || w?.horde) && testQuick) || (profile?.quickbar ?? quickbar);
const shop = new Shop($('shop')); // 商人、工作檯、地圖桌、筆記
shop.onSay = (bad) => sfx.ui(bad);
const chat = new MaidChat($('maidtalk')); // 和吳小刻說話
chat.onSay = (bad) => sfx.ui(bad);
shop.onCase = (what) => (what === 'save' ? keep(true) : sfx.crate(what)); // 開箱：開了馬上存檔
inv.onCase = () => {
  inv.closeAll();
  shop.show('case');
};
shop.onField = (a) => inv.queue.push(a); // 林場裡的裝彈台：和背包的指令一樣送進去
// 從自己電腦的伺服器開的（第一人稱.bat）：存檔放在「文件」資料夾，也才能連線
const OWN = location.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(location.hostname) && !window.claude;
async function ownApi(path, body) {
  const res = await fetch(path, body === undefined ? undefined : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(String(res.status));
  return res.json();
}
// 同樣的網址但不是遊戲的伺服器（只是放檔案的）：沒有這些功能
const served = OWN && !AUTO && (await fetch('/api/fps/save').then((r) => r.status !== 404 && r.status !== 501, () => true));
const slots = new Slots({ storage: disk, use: served ? fileUse(ownApi) : window.claude?.use ? (n) => window.claude.use(n) : null });
let store = slots.store; // 現在用的那一格
// 放在網路上的網頁版（webdemo.mjs --online）：沒有伺服器，其中一個人的瀏覽器當房主（froom.js）。broker：自己電腦上測試用
const ROOMS = !served && !AUTO && !window.claude && document.documentElement.dataset.online === '1'
  ? { ...(OWN && q.has('broker') ? { url: q.get('broker'), ice: [] } : {}) } : null;
let online = null; // 連線（fnet.js）
let pending = false; // 連線死掉了、還沒問房主保險的東西有沒有被撿走
let spect = false; // 正在看隊友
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
const medic = new Medic(); // 用醫療用品的動作（fmed.js）
const fallen = new Fallen(); // 倒地、扶隊友的動作
const hands = new Hands(); // 手上的動作：換彈、拉槍機、換槍、拿出來（fhold.js）
const hurler = new Hurler(); // 丟東西的動作（fhurl.js）
let bomb = null; // 正按著的投擲鍵 { act 哪個動作, kind }
let callT = 2.5; // 商人下一次喊話還有幾秒
let uiOpen = false; // 背包、商人、出發的面板開著：滑鼠放開來點
let frames = 0;
let fpsT = 0;
let slow = 0; // 連續幾秒低於 30 FPS
const keys = new Set();
const NONE = { jump: false, lamp: false, ping: null, fire: false, crouch: false, prone: false, use: false, reload: false, ammo: false, heal: false, throw: null, stow: false, place: false, slot: -1 };
const once = { ...NONE };
let knob = null; // 對著門按住 F：{ t 按了幾秒, at 哪一扇、開著還關著, open, kind, done }
const knobKey = (t) => `${t.kind}${t.x},${t.y}${Boolean(t.open)}`;
const held = (id) => keys.has(codeOf(id)); // 這個動作的鍵（或滑鼠鍵）正按著
let mark = null; // 按著標記鍵：{ at 按下去時準星指的地方, t 按了幾秒, dx, dy 滑鼠移了多少, open 選單開了 }
let tried = false; // 在靶場開過槍了（新手指引）
let free = false; // 沒辦法鎖滑鼠時的玩法
let locking = false;
let ended = false; // 這一局結束了（撤離、死掉、失蹤）
let lockWhy = ''; // 為什麼鎖不住
const mouse = new MouseFilter();
let edge = [0, 0]; // 沒鎖滑鼠：滑鼠在畫面哪一邊的邊緣（或已經滑出去了）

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
let invited = false; // 說過朋友邀請你了
function goHome(note = '') {
  // 好好回來的（撤離、教學、測試房間、殭屍模式、沒出發成）從門走進來；剛打開遊戲、死了、失蹤在床邊醒來
  const p = w?.player;
  const from = w && (w.test || w.horde || w.school || p?.result?.extracted || (p && !p.dead && !p.result)) ? 'door' : 'bed';
  enter(createSafe(profile, randomSeed(), { tune, cls: dummy, from })); // 每次種子不一樣：改造詞條的結果才不會每次進來都一樣
  const s = note || (online?.invite && !invited ? K`朋友在等你：走到有綠色牌子的門按 F，選「組隊一起進去」（房號 ${online.invite}）` : greeting(profile, homeNote));
  invited = true;
  homeNote = '';
  if (s) hud.say(s, '', 5);
  if (!AUTO) keep(true);
}
// 出發。這時候就標記「在一局裡」：關掉網頁算沒撤離（和原版一樣）
function goRaid() {
  syncProfile(w, profile);
  const seed = depart(profile);
  store.backup({ ...profile, inRaid: false });
  const at = MAPS[place].spawns.find((s) => s.id === q.get('spawn')) ?? null;
  const { loadout, upgrades } = JSON.parse(JSON.stringify(profile));
  const raid = createWorld(num('seed', seed), { tune, map: place, loadout, upgrades, at });
  raid.intel = upgradeBonus(profile.upgrades, 'intel'); // 情報桌：小地圖標出值錢的箱子
  enter(raid);
  keep(true);
}
// 測試房間（規則和原版一樣）：帶著身上的裝備進去，不標記「在一局裡」，裡面拿到、用掉、死掉的都不會存回去
const testGear = () => (profile ? { ...JSON.parse(JSON.stringify({ loadout: profile.loadout, upgrades: profile.upgrades })) } : {});
function goTest() {
  if (w?.safehouse && profile) {
    syncProfile(w, profile); // 安全屋裡的東西先存起來
    keep(true);
  }
  if (!w?.test) testQuick = [...bar()];
  enter(createTest(num('seed', randomSeed()), { tune, cls: dummy, ...testGear() }));
  hud.say(K('測試房間：按 P 打開面板。東西帶不出去，存檔不會變'), '', 5);
}
// 測試房間裡死了：在出生點重來，帶進來的裝備還在
function testAgain() {
  respawn(w, testGear());
  settleIn();
  hud.say('重來了。屍體在原地，東西可以去撿回來', '', 3);
}
// 新手教學（fschool.js）：借的裝備，自己的東西留在安全屋。不標記「在一局裡」，關掉網頁也不會掉東西
function goSchool() {
  if (w?.safehouse && profile) {
    syncProfile(w, profile);
    keep(true);
  }
  testQuick = [...bar()];
  enter(createSchool(num('seed', randomSeed()), { tune }));
}
// 殭屍模式：原版的療養院。身上的裝備不帶進去，也沒有東西帶得出來，存檔不會動
function goZombies() {
  if (w?.safehouse && profile) {
    syncProfile(w, profile);
    keep(true);
  }
  if (!w?.horde) testQuick = [...bar()];
  enter(createZombies(num('seed', randomSeed()), { tune }));
  hud.say(K('殭屍從窗戶爬進來：站在窗邊按住 F 釘木板，打殭屍拿分數'), '', 6);
}
function schoolBack() {
  schoolRetry(w);
  settleIn();
  hud.say('重來：從這一段的開頭開始，東西都還在', '', 3);
}
// 教學做完：東西放進倉庫。地圖裡那張新手清單只留教學沒教到的（時間、撤離點有哪幾個）
function schoolDone() {
  const got = graduate(profile, w);
  guided.guideRaidSteps = TEXT.raid.steps.map((_, i) => (i > 1 || guided.guideRaidSteps[i] === '1' ? '1' : '0')).join('');
  save();
  keep(true);
  return got;
}
// 連線進去了。world 是照伺服器的狀態跑的那一份（fmirror.js）
function goOnline(c, { back }) {
  if (c.world.horde) { // 殭屍模式：存檔不會動
    syncProfile(w, profile);
    keep(true);
    testQuick = [...bar()];
    enter(c.world);
    hud.say(K('一起撐下去：站在窗邊按住 F 釘木板，打殭屍拿分數。連線中遊戲不會暫停'), '', 6);
    return;
  }
  syncProfile(w, profile);
  depart(profile);
  store.backup({ ...profile, inRaid: false });
  const raid = c.world;
  raid.intel = upgradeBonus(profile.upgrades, 'intel');
  enter(raid);
  keep(true);
  hud.say(back ? '回到隊伍了：你在隊友旁邊' : '連線中：遊戲不會暫停', 'good', 3);
}
// 斷線、房主關掉、這一局的時間到了（規則和原版一樣）
function offline(c, { reason, insBack, res }) {
  if (pending) {
    pending = false;
    homeNote = settleLate(profile, reason === 'lost' ? 'all' : insBack);
    keep(true);
  }
  if (c.world.horde) {
    spect = false;
    if (w !== c.world || ended) return;
    if (!c.mirror.ready) return goHome('連線中斷了，這一場沒有開始');
    w.player.result ??= { title: reason === 'lost' ? '連線中斷了' : ROOMS ? '房主關掉房間了' : '伺服器關了', reason: '這一場到這裡結束。你的存檔沒有變。' };
    return finish(0);
  }
  if (spect) return endWatch('這一局結束了。');
  if (w !== c.world || ended) return;
  const p = w.player;
  if (!c.mirror.ready) {
    undepart(profile);
    goHome('連線中斷了，這一局沒有開始');
    return;
  }
  if (p.result || p.dead) {
    over(insBack); // 已經結算過的不會再算一次
    return finish(0);
  }
  const lost = '身上的東西都沒了。';
  if (reason === 'raid' && res === 'd') p.result = { title: '這一局結束了', reason: `你在最後幾秒死了或失蹤了：${lost}` };
  else if (reason === 'lost') p.result = { title: '連線中斷了', reason: `和${ROOMS ? '房主' : '伺服器'}的連線斷了，這一局算失蹤：${lost}` };
  else p.result = { extracted: true, extract: '', time: w.time, note: reason === 'raid' ? '這一局結束了，你帶著身上的東西離開' : `${ROOMS ? '房主關掉房間了' : '伺服器關了'}，你帶著身上的東西離開` };
  over(reason === 'lost' ? undefined : insBack);
  finish(0);
}
// 離開連線的這一局：死掉的先問房主，屍體上保了險的東西還在不在
async function quitOnline() {
  spect = false;
  const c = online?.c;
  if (!c) return;
  if (pending) {
    // 房主沒回答（斷了、太慢）：不知道有沒有被拿走，就當作都還在
    const late = new Promise((ok) => setTimeout(ok, 2300, 'all'));
    const back = c.mirror?.ready && c.ws?.readyState !== 1 && !c.insBack ? 'all' : await Promise.race([c.claim(), late]);
    if (pending) {
      pending = false;
      homeNote = settleLate(profile, back);
    }
  }
  if (online.c === c) online.leave();
}
// 殭屍模式死了：過一下自動看隊友，下一回合回來就看回自己
function hordeWatch() {
  const p = w.player;
  const wait = w.horde && w.net && p.dead && !p.result && !ended && w.zm.state !== 'over';
  if (wait && !spect && playing && w.time - p.deathTime > ZOMB.watch && mates().length) {
    spect = true;
    pitch = -0.12;
    online.c.watch(0);
  } else if (spect && w.horde && !p.dead) {
    spect = false;
    settleIn();
  }
}
// 看隊友
function endWatch(msg = '') {
  spect = false;
  menu(true, msg);
  document.exitPointerLock?.();
}
$('spect').addEventListener('click', async () => {
  if (!online?.c) return;
  spect = true;
  pitch = -0.12;
  online.c.watch(0);
  if (await lockMouse(cv)) menu(false);
});
const mates = () => (w?.net && online?.c ? w.team.filter((m) => m.id !== w.player.id && m.state < 2) : []);
// 直接開一局（截圖、測試用，不碰存檔）
function newGame() {
  if (q.has('school')) {
    w = createSchool(num('seed', 7), { tune });
    if (q.has('x')) Object.assign(w.player, { x: num('x', 0), y: num('y', 0), px: num('x', 0), py: num('y', 0) });
  } else if (q.has('zombies')) { // zround：第幾回合、see：全亮
    w = createZombies(num('seed', 7), { tune });
    if (q.has('zround')) skipToRound(w, num('zround', 1));
    if (q.has('x')) Object.assign(w.player, { x: num('x', 0), y: num('y', 0), px: num('x', 0), py: num('y', 0) });
    w.see = q.has('see');
  } else if (q.has('testroom')) {
    w = createTest(num('seed', 7), { tune, cls: num('cls', dummy) });
    if (q.has('x')) Object.assign(w.player, { x: num('x', 0), y: num('y', 0), px: num('x', 0), py: num('y', 0) });
    w.test.frozen = true;
    w.test.see = q.has('see');
    for (const type of (q.get('call') ?? '').split(',')) call(w, type);
  } else if (HOME_SHOT) {
    profile = load(null);
    profile.money = num('money', profile.money);
    for (const s of (q.get('up') ?? '').split(',').filter(Boolean)) profile.upgrades[s.split(':')[0]] = Number(s.split(':')[1]);
    w = createSafe(profile, num('seed', 7), { tune, cls: num('cls', dummy), from: q.get('from') ?? 'bed' });
    if (q.has('x')) Object.assign(w.player, { x: num('x', 0), y: num('y', 0), px: num('x', 0), py: num('y', 0) });
  } else {
    const map = PLACES.includes(q.get('map')) ? q.get('map') : PLACES[0];
    const s = [...MAPS[map].spawns, ...(map === PLACES[0] ? [SPAWN_FIGHT] : [])].find((x) => x.id === q.get('spawn'));
    w = createWorld(num('seed', Math.floor(Math.random() * 1e9)), { tune, map, at: q.has('x') ? { x: num('x', 0), y: num('y', 0) } : s ?? null });
  }
  stage();
  enter(w);
}
function enter(world) {
  w = world;
  const p = w.player;
  view.setWorld(w);
  view.prepare(p.x, p.y, far(), 4000);
  hud.reset(w);
  watch.reset();
  zhud.reset();
  zshow.reset(w);
  ripples.reset();
  marks.reset();
  numbers.reset();
  settleIn();
  ended = false;
}
// 剛站到一個地方（進來、重來）：視角、手上的動作從頭開始
function settleIn() {
  yaw = q.has('yaw') ? (num('yaw', -90) * Math.PI) / 180 : w.player.angle;
  pitch = (num('pitch', 0) * Math.PI) / 180;
  mark = null;
  inv.closeAll();
  inv.drain();
  shop.close();
  chat.close();
  close.k = 0;
  $('deploy').hidden = true;
  for (const k in feel) feel[k] = 0;
  climb = [0, 0];
  hands.reset();
  medic.reset();
  fallen.reset();
  bob = strides = 0;
  hurler.reset();
  bomb = null;
  oldYaw = yaw;
  oldPitch = pitch;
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
    disk.setItem(KEY, JSON.stringify({ ...tune, quality, place, dummy, ...steps, binds: changed() }));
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
const words = () => ['manual', 'noaid'].forEach((id) => relabel($(id))); // 網頁裡寫死的操作說明
words();
new KeyMenu($('binds'), () => {
  save();
  words();
});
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
  $('again').textContent = w?.test ? '離開測試房間' : w?.horde ? '離開殭屍模式' : w?.school ? '離開教學' : '放棄這一局';
  $('retest').hidden = !(w?.test || w?.school || w?.horde) || (ended ? !w.horde : Boolean(w?.net));
  $('retest').textContent = w?.horde ? (ended ? w.net ? '回房間再玩一次' : '再玩一次' : '殭屍模式重新開始') : w?.school ? '教學重新開始' : '測試房間重新開始';
  $('spect').hidden = !(ended && w?.player.dead && mates().length);
  armed = '';
  $('result').hidden = !ended;
  if (on) saveInfo();
  keys.clear();
  dropBomb();
  mark = null;
  acc = 0;
}
async function start() {
  if (locking || (!profile && !AUTO)) return;
  locking = true;
  sfx.unlock();
  $('msg').textContent = '準備中…';
  const lock = lockMouse(cv); // 一定要在按下去的當下就要求，等地圖做好才要求會太晚
  const full = takeKeys(); // 按鍵有用到 Ctrl：進全螢幕
  if (ended) await quitOnline();
  if (!w || ended) goHome(w ? '' : firstNote);
  lockWhy = await lock;
  const bad = await full;
  if (bad) hud.say(bad, 'bad', 6);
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
  mouseHeld(0);
  document.body.style.cursor = ui || !playing ? '' : 'none';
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
  if (w.test) {
    goHome('離開了測試房間');
    return start();
  }
  if (w.horde) {
    const { net } = w;
    goHome('離開療養院了');
    if (net) quitOnline();
    return start();
  }
  if (w.school) {
    goHome('離開教學了。下次從出發的門可以再玩，也可以按「跳過教學」');
    return start();
  }
  if (!twice('again', '身上的東西會全部不見，再按一次放棄')) return;
  const p = w.player;
  if (!p.result) p.result = { killer: '', weapon: '', title: '你放棄了這一局', reason: '身上的東西都沒了。' };
  over(w.net && online?.c ? null : undefined); // 連線：問房主還有哪些收得回來（丟在地上的也算）
  finish(0);
  quitOnline();
});

$('retest').addEventListener('click', async () => {
  if (w.horde && w.net) { // 回到同一台的房間，等大家準備好再開始
    const { at } = online;
    await quitOnline();
    goHome();
    await start();
    askDeploy();
    return online.join(at.s, { room: at.room });
  }
  if (w.horde) goZombies();
  else if (w.school) goSchool();
  else goTest();
  start();
});

// 存檔管理（只有在安全屋、還沒開始的時候可以動）
const when = (t) => new Date(t).toLocaleString('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
const inRaid = () => Boolean(profile?.inRaid || pending || (w && !w.safehouse && !ended)); // 在一局裡、測試房間裡：不能換存檔
const cards = new SlotCards($('slots3'), slots, {
  pick: (n) => pickSlot(n),
  rename: (n, text) => (keep(), slots.rename(n, text), saveInfo(`第 ${n} 格改叫「${slots.at(n).info().name}」了。`)),
  copy(n) {
    keep();
    const to = slots.copy(n);
    saveInfo(to ? `複製到第 ${to} 格了。` : '沒有空的格子可以放複本，先刪掉一格。');
  },
  erase: (n) => slots.erase(n) && saveInfo(`第 ${n} 格刪掉了。按「開新的」之後，可以從下面的備份換回來。`),
});
function saveInfo(msg = '') {
  $('where').textContent = store.where;
  $('savemsg').textContent = msg;
  cards.draw(inRaid());
  if (!profile) return;
  const s = profile.stats;
  $('stats').textContent = `${profile.money.toLocaleString()} 元　倉庫 ${profile.stash.length} 件　出發 ${s.raids} 次、撤離 ${s.extracts} 次、沒回來 ${s.deaths} 次　打倒 ${s.kills} 個敵人`;
  const raid = inRaid();
  for (const id of ['import', 'fresh', 'restore']) $(id).disabled = raid;
  $('fresh').textContent = '重新開始';
  $('restore').textContent = '換回這一份';
  const list = store.backups();
  $('backrow').hidden = !list.length;
  $('backup').replaceChildren(...list.map((b, i) => new Option(`${when(b.at)}　${(JSON.parse(b.data).money ?? 0).toLocaleString()} 元`, String(i))));
}
for (const s of slots.list) s.onWhere = () => s === store && ($('where').textContent = store.where);
// 換到另一格。空的就是新的存檔
let picking = false;
async function pickSlot(n) {
  if (picking || locking || inRaid() || n === slots.n) return;
  picking = true;
  if (w || store.rec) keep(true); // 還沒開始玩的新存檔：不用存
  $('go').disabled = true;
  await quitOnline(); // 還在房間裡等的話先離開
  store = slots.use(n);
  profile = null;
  w = null;
  ended = false;
  kept = '';
  hands.reset();
  $('savemsg').textContent = '讀取中…';
  await openSave();
  picking = false;
  if (!profile) return;
  keep(true);
  menu(true);
  saveInfo(`現在用第 ${n} 格「${store.info().name}」。`);
}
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
// 連線：Claude 上的網頁、單一檔案沒有這些檔案，不會載入
async function openOnline() {
  try {
    const net = await import('./fnet.js');
    chaseCam = net.chaseCam;
    $('leave').textContent = '自己出發';
    $('zombiego').textContent = '自己玩殭屍模式';
    $('zombienote').textContent += '要和朋友一起玩（最多 4 個人），在「和朋友一起玩」的房間裡按「殭屍模式」。';
    $('netkeys').hidden = false;
    $('roominfo').hidden = !ROOMS;
    online = net.setup($('netbox'), {
      tune, place: () => place, storage: disk, gear: () => (syncProfile(w, profile), JSON.parse(JSON.stringify({ loadout: profile.loadout, upgrades: profile.upgrades }))),
      enter: goOnline, ended: offline, rooms: ROOMS, dropped: () => hud.say('連線斷了，確認房主還在不在…', 'bad', 12),
    });
    if (online.invite) $('msg').textContent = K`朋友邀請你一起玩（房號 ${online.invite}）。按「開始」，走到有綠色牌子的門按 F。`;
  } catch (err) {
    console.error('連線的功能載入不了', err);
  }
}
let chaseCam = null;
// 打開網頁就先讀存檔
async function openSave() {
  const got = await store.open();
  if (got.unsure) {
    // 帳號裡可能有存檔只是讀不到：不能當成第一次玩，讓玩家自己選
    $('go').hidden = true;
    $('unsure').hidden = false;
    saveInfo();
    openRest();
    $('msg').textContent = served ? '讀不到「文件」資料夾裡的存檔。請確認黑色視窗還開著，沒有別的程式正在用存檔。' : '讀不到你 Claude 帳號裡的存檔，可能是網路太慢。';
    return;
  }
  useSave(got.data);
  openRest();
}
// 另外兩格：晚一點讀，不用等它們
let rested = false;
async function openRest() {
  if (rested) return;
  rested = true;
  await Promise.all(slots.list.filter((s) => s !== store).map((s) => s.open().catch(() => {})));
  if (!cards.naming) cards.draw(inRaid());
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
  $('msg').textContent = `先用新的存檔玩，只存在這個瀏覽器。下次讀得到${served ? '「文件」資料夾' : '帳號'}裡的存檔，會用回${served ? '那一份' : '帳號的'}。`;
  useSave(null);
});
// 關掉網頁、切到別的分頁：把還沒存的存起來
addEventListener('pagehide', () => {
  keep();
  slots.flush();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) sfx.ctx?.suspend(); // 切到別的分頁：安靜
  else sfx.ctx?.resume();
  if (!document.hidden) return;
  keep();
  slots.flush();
});

// 選地圖：地圖、說明、情報桌的消息、連線的房間都跟著換
function showPlace() {
  const d = MAPS[place];
  for (const b of $('places').children) b.classList.toggle('on', b.dataset.map === place);
  $('about').textContent = `${d.desc}\n一局 ${Math.round(d.raidTime / 60)} 分鐘，走到開著的撤離點站滿 8 秒就能離開。從哪裡開始每次不一樣。`;
  $('intel').textContent = intelText(profile, place);
  $('chart').replaceChildren(chartOf(place));
}
for (const id of PLACES) {
  const b = Object.assign(document.createElement('button'), { type: 'button', textContent: MAPS[id].name });
  b.dataset.map = id;
  b.addEventListener('click', () => {
    if (online?.c) return; // 連線中、在組隊房間裡：要先離開房間
    place = id;
    save();
    showPlace();
    online?.refresh();
  });
  $('places').append(b);
}
// 出發的面板
function askDeploy() {
  syncProfile(w, profile);
  $('gear').textContent = gearText(profile);
  $('noaid').hidden = !aidReady(profile) || w.player.weapons.some(Boolean); // 沒有槍又還沒領補給
  $('schoolnote').hidden = $('skip').hidden = !needSchool(profile);
  $('schoolgo').hidden = needSchool(profile);
  showPlace();
  keep(); // 情報桌說的那一局先存起來，重新整理也不會變
  $('deploy').hidden = false;
  online?.open();
}
// 測試房間要密碼：這次打開遊戲輸入過一次就好，重新整理要再輸入（和原版一樣）
let unlocked = false;
function openTest() {
  if (online?.c) return void ($('passmsg').textContent = '先離開組隊的房間');
  $('passmsg').textContent = '';
  if (unlocked) return enterTest();
  $('pass').hidden = !$('pass').hidden;
  if (!$('pass').hidden) $('passbox').focus();
}
function enterTest() {
  $('passbox').value = '';
  noDeploy();
  $('load').hidden = false;
  setTimeout(() => {
    goTest();
    $('load').hidden = true;
    last = performance.now();
  }, 60);
}
$('testgo').addEventListener('click', openTest);
$('zombiego').addEventListener('click', () => {
  if (online?.c) return void ($('passmsg').textContent = '先離開組隊的房間');
  leave(goZombies);
});
$('pass').addEventListener('submit', (e) => {
  e.preventDefault();
  if (online?.c) return void ($('passmsg').textContent = '先離開組隊的房間');
  unlocked = passOk($('passbox').value);
  sfx.ui(!unlocked);
  if (unlocked) return enterTest();
  $('passmsg').textContent = '密碼不對';
  $('passbox').select();
});
function noDeploy() {
  $('deploy').hidden = true;
  $('pass').hidden = true;
  $('passmsg').textContent = '';
  online?.close();
}
$('stay').addEventListener('click', noDeploy);
// 第一次自己出發：先進新手教學（跟朋友組隊的不用）
$('leave').addEventListener('click', () => leave(needSchool(profile) ? goSchool : goRaid));
$('skip').addEventListener('click', () => {
  skipSchool(profile);
  leave(goRaid);
});
$('schoolgo').addEventListener('click', () => {
  if (online?.c) return void ($('passmsg').textContent = '先離開組隊的房間');
  leave(goSchool);
});
function leave(go) {
  noDeploy();
  $('load').hidden = false;
  setTimeout(() => {
    go();
    $('load').hidden = true;
    last = performance.now();
  }, 60); // 先讓「出發中」出現、滑鼠鎖回去
}
let rawOn = false; // 現在讀的是滑鼠的原始訊號
let rawTry = false;
let rawBad = false; // 這個瀏覽器不行，不用再試
async function goRaw() {
  rawOn = rawTry = true;
  rawOn = await rawMouse(cv);
  rawTry = false;
  if (!rawOn) rawBad = true;
  if (document.pointerLockElement !== cv && playing && !uiOpen) {
    free = true;
    relock();
  }
}
document.addEventListener('pointerlockchange', () => {
  if (document.pointerLockElement !== cv) rawOn = false;
  if (document.pointerLockElement === cv) {
    free = false;
    edge = [0, 0];
    mouse.reset(1); // 剛鎖住的第一筆是游標跳到中間的距離，不算
    if (!playing) menu(false);
    if (tune.raw && !rawOn && !rawBad) goRaw();
  } else if (rawTry) rawBad = true; // 換成原始訊號的時候鎖不見了：這台不行，用一般的鎖回去（goRaw）
  else if (spect && playing) endWatch();
  else if (!AUTO && playing && !uiOpen && !ended) menu(true, pauseText());
});

document.addEventListener('fullscreenchange', () => {
  if ((free || usesCtrl()) && playing && !document.fullscreenElement) menu(true, pauseText()); // 全螢幕的時候按 Esc，瀏覽器只會離開全螢幕
});

// ---------- 輸入 ----------

// 用 Ctrl 玩的時候不小心關掉分頁：先問一聲
addEventListener('beforeunload', (e) => usesCtrl() && playing && e.preventDefault());
addEventListener('keydown', (e) => {
  if (playing && ours(e)) e.preventDefault(); // 一直按著的也要擋，所以在最前面
  if (!playing || e.repeat) return;
  const act = actionOf(e.code); // 這個鍵現在是哪個動作（fkeys.js，選單可以改）
  if (spect) {
    if (e.code === 'Escape') endWatch();
    else if (act === 'left' || e.code === 'ArrowLeft') online.c?.watch(-1);
    else if (act === 'right' || e.code === 'ArrowRight') online.c?.watch(1);
    return;
  }
  if (e.target.matches?.('input') && e.code !== 'Escape') return; // 正在打 IP、房號
  if (e.code === 'Escape' && inv.open) return inv.closeAll();
  if (panel()) {
    const n = /^(?:Digit|Numpad)([1-9])$/.exec(e.code)?.[1];
    if (chat.open && n) return chat.answer(n - 1);
    // 商人、工作檯、出發的面板開著：只收關掉的鍵
    if (!shuts(e.code, act)) return;
    e.preventDefault();
    return closePanel();
  }
  if (free && e.code === 'Escape') return menu(true, pauseText());
  if ((act || /^(Key[A-Z]|Digit\d|Space|Tab|Shift|Arrow)/.test(e.code)) && !e.ctrlKey) e.preventDefault();
  if (inv.open && (same(e.code) === 'ControlLeft' || e.code === 'ShiftLeft')) return; // 背包裡：切一半、放進安全包
  keys.add(same(e.code));
  press(act ?? (e.code === 'KeyI' ? 'bag' : null)); // I 沒有別的用途的時候也是背包
});
const shuts = (code, act) => code === 'Escape' || act === 'bag' || act === 'use' || (code === 'KeyI' && !act) || (act === 'panel' && shop.mode === 'test');
function closePanel() {
  shop.close();
  chat.close();
  noDeploy();
}
const SLOT = { slot1: 0, slot2: 1, slot3: 2 };
// 按下一個動作的鍵。一直按著才有用的（走路、跑、探頭、瞄準）在 command() 看
function press(act) {
  if (act === 'bag') return inv.toggle();
  if (act === 'use') {
    if (inv.open && w.player.looting === null) return inv.closeAll();
    // 林場裡的裝彈台：直接開面板（和原版一樣，做的時候才送指令）
    const t = inv.open ? null : facingThing(w, w.player);
    if (t?.kind === 'reloader') return shop.show('reload', t);
    // 門：放開得快是直接打開，按住是慢慢開。衝刺的時候按了就開
    if (easy(t) && !held('sprint')) knob = { t: 0, at: knobKey(t), open: t.open, kind: t.kind, done: false };
    else once.use = true;
  }
  if (act === 'panel' && w.test && !w.player.dead) {
    inv.closeAll();
    return shop.show('test');
  }
  if (act === 'fire' && !inv.open) once.fire = true;
  if (act === 'ping' && !inv.open && !w.player.dead) mark = { at: pointAt(w, dirOf(yaw + w.player.kickYaw, pitch + w.player.kick)), t: 0, dx: 0, dy: 0, open: false };
  if (act === 'jump') once.jump = true;
  if (act === 'lamp') once.lamp = true;
  if (act === 'look' && !inv.open) hands.look();
  if (act === 'guide') (w.school ? lessons : guide).toggle();
  if (act === 'crouch') once.crouch = true;
  if (act === 'prone') once.prone = true;
  if (act === 'reload') once.reload = true;
  if (act === 'ammo') once.ammo = true;
  if (act === 'heal') once.heal = true;
  if (act === 'smoke' && w.horde) once.place = true; // 殭屍模式：放塔、收塔（沒有煙霧彈）
  const boom = { frag: 'frag', flash: w.horde ? 'decoy' : 'flash', molotov: 'molotov', smoke: 'smoke' }[act];
  if (boom && !inv.open && !(w.horde && boom === 'smoke')) {
    once.throw = boom;
    bomb = { act, kind: boom };
  }
  if (act in SLOT) once.slot = SLOT[act];
  else if (act === 'quick4' && w.horde && w.player.weapons[2]) once.slot = 3; // 背上的第三把槍
  else if (/^quick/.test(act)) quickUse(Number(act.slice(5)) - 4);
}
// 放開
function release(act) {
  if (act === bomb?.act) bomb = null;
  if (act === 'ping' && mark) {
    if (!uiOpen) once.ping = { k: mark.open ? choiceOf(mark.dx, mark.dy) : 'spot', ...mark.at };
    mark = null;
  }
  if (act !== 'use' || !knob) return;
  if (knob.t < DOORS.tap && !knob.done) once.use = true;
  knob = null;
}
// 快捷欄：用背包裡的那一種醫療用品（和原版一樣）
function quickUse(k) {
  const id = bar()[k];
  const p = w.player;
  if (!id || p.dead) return;
  const it = p.inv.find((s) => s.id === id);
  if (!it) return hud.say(`背包裡沒有${ITEMS[id].name}`, '', 1.4);
  inv.queue.push({ op: 'use', uid: it.uid });
}
addEventListener('keyup', (e) => {
  keys.delete(same(e.code));
  release(actionOf(e.code));
});
addEventListener('blur', () => {
  keys.clear();
  dropBomb();
  edge = [0, 0];
  knob = null;
});
addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener('pointermove', (e) => {
  if (e.pointerType === 'touch' || !playing || uiOpen || (!free && document.pointerLockElement !== cv) || (w.player.dead && !spect)) return;
  edge = free ? edgeOf(e.clientX, e.clientY, innerWidth, innerHeight) : [0, 0];
  const zoom = Math.tan((nowFov() * Math.PI) / 360) / Math.tan((tune.fov * Math.PI) / 360); // 放大的時候轉慢一點
  const k = 0.0022 * tune.sens * zoom;
  let [mx, my] = [0, 0];
  for (const q of splitMoves(e)) {
    const [x, y] = mouse.take(q.movementX, q.movementY, q.timeStamp, innerWidth, innerHeight);
    mx += x;
    my += y;
  }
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
// 滑鼠現在按著哪幾個鍵：瀏覽器每次都會講，漏掉一次放開也會自己對回來
const BITS = [[1, 'Mouse0'], [2, 'Mouse2'], [4, 'Mouse1'], [8, 'Mouse3'], [16, 'Mouse4']];
function mouseHeld(bits) {
  for (const [bit, code] of BITS) bits & bit ? keys.add(code) : keys.delete(code);
}
addEventListener('mousedown', (e) => {
  if (!playing) return;
  if (e.button > 0) e.preventDefault(); // 中鍵不要自動捲動，側鍵不要回到上一頁
  const act = actionOf(`Mouse${e.button}`);
  if (uiOpen) {
    // 背包、面板開著：左右鍵是點東西的，其他的鍵可以拿來關掉
    if (e.button === 0 || e.button === 2 || spect) return;
    if (panel()) shuts('', act) && closePanel();
    else if (inv.open && (act === 'bag' || act === 'use')) press(act);
    return;
  }
  mouseHeld(e.buttons);
  if (free && lockWhy !== '這個網頁不給鎖') relock();
  if (!spect) press(act);
});
addEventListener('mouseup', (e) => {
  if (playing && e.button > 2) e.preventDefault(); // 側鍵是在放開的時候回到上一頁
  mouseHeld(uiOpen ? 0 : e.buttons);
  release(actionOf(`Mouse${e.button}`));
});
addEventListener('wheel', (e) => {
  if (playing && ours(e)) e.preventDefault(); // Ctrl＋滾輪是放大縮小網頁
  if (!playing || uiOpen || !e.deltaY) return;
  const p = w.player;
  const has = [p.weapons[0], p.weapons[1], p.melee];
  for (let i = 1, k = p.slot; i < 3; i++) {
    k = (k + Math.sign(e.deltaY) + 3) % 3;
    if (has[k]) return void (once.slot = k);
  }
}, { passive: false });

// 暫停、切到別的視窗：不是放開，是收回來
function dropBomb() {
  bomb = null;
  if (w?.player.windup) once.stow = true;
}

// 方向鍵轉視角：拿去做別的動作的就不轉
const turning = (code) => (keys.has(code) && !actionOf(code) ? 1 : 0);

function command() {
  const c = emptyCmd();
  c.fwd = (held('fwd') ? 1 : 0) - (held('back') ? 1 : 0);
  c.side = (held('right') ? 1 : 0) - (held('left') ? 1 : 0);
  c.sprint = held('sprint');
  c.aiming = held('aim') && !uiOpen;
  c.fire = held('fire') && !uiOpen;
  c.firePressed = once.fire;
  c.jump = once.jump;
  c.lamp = once.lamp;
  c.ping = once.ping;
  c.crouch = once.crouch;
  c.prone = once.prone;
  c.lean = (held('leanR') ? 1 : 0) - (held('leanL') ? 1 : 0);
  c.use = once.use;
  c.useHeld = held('use');
  c.ease = Boolean(knob && !knob.done && knob.t >= DOORS.tap);
  c.reload = once.reload;
  c.ammo = once.ammo;
  c.heal = once.heal;
  c.throw = once.throw ?? bomb?.kind ?? null; // 按住準備，放開丟
  c.stow = once.stow;
  if (w.player.windup && (inv.open || uiOpen)) Object.assign(c, { throw: null, stow: true }); // 打開背包、商店：收回來
  c.slot = once.slot;
  c.place = once.place;
  c.actions = inv.drain();
  if (panel() && shop.mode !== 'reload') Object.assign(c, { fwd: 0, side: 0, lean: 0, sprint: false, fire: false, firePressed: false, use: false, useHeld: false, jump: false });
  c.yaw = yaw;
  c.pitch = pitch;
  c.show = showing;
  Object.assign(once, NONE);
  return c;
}

// ---------- 每一幀 ----------

// 選單開著的時候，單人暫停，連線照樣跑
const running = () => playing || Boolean(w?.net && online?.c);
const pauseText = () => (w?.net ? `連線中，遊戲不會暫停。${w.hostNote ? `\n${w.hostNote}` : ''}` : '暫停中。');
let showing = null; // 手上的花招做到哪裡
const panel = () => shop.open || chat.open || !$('deploy').hidden;
const smooth = (v) => v * v * (3 - 2 * v);
const nowAim = () => {
  const p = w.player;
  const k = running() ? Math.min(1, acc / DT) : 1;
  return p.was ? p.was.aim + (p.aim - p.was.aim) * k : p.aim;
};
const nowFov = () => {
  const fov = zoomFov(tune.fov, itemOf(w.player), smooth(nowAim()));
  return close.k ? fov + (Math.min(fov, close.fov) - fov) * smooth(close.k) : fov;
};
// 和吳小刻說話：鏡頭轉過去對著她、拉近。close.k：0 平常、1 拉好了
const close = { k: 0, fov: 60 };
function meet() {
  syncProfile(w, profile);
  close.to = null;
  chat.show(profile);
}
function closeUp(dt) {
  if (w.maid && chat.open) {
    const [dx, dy] = [w.maid.x - w.player.x, w.maid.y - w.player.y];
    const d = Math.max(0.6, Math.hypot(dx, dy));
    close.fov = (Math.atan(MAID.frame / d) * 360) / Math.PI;
    const k = 1 - Math.exp(-7 * dt);
    const turn = Math.atan2(dy, dx) - yaw;
    yaw += Math.atan2(Math.sin(turn), Math.cos(turn)) * k;
    pitch += (Math.atan2(MAID.aim - view.at.eye[1], d) - pitch) * k;
  }
  close.k = Math.max(0, Math.min(1, close.k + (w.maid && chat.open ? dt : -dt) / MAID.zoom));
}

let shutT = 9; // 傳送之後過了幾秒
function onEvent(e) {
  if (w.horde && e.type === 'spot') return; // 殭屍本來就知道你在哪裡：不用「被發現」的聲音
  view.onEvent(e);
  sfx.onEvent(e, w);
  ambience.onEvent(e, w);
  if (tune.numbers) numbers.add(e);
  if (e.type === 'ping') marks.handle([e], w);
  if (e.type === 'shot' && e.me && w.safehouse) tried = true;
  if (e.type === 'dummy') {
    dummy = e.cls; // 記起來，下次進安全屋還是這一級
    save();
  }
  hud.onEvent(e, w);
  zhud.onEvent(e, w);
  zshow.onEvent(e, w);
  const quake = tune.shake ? quakeOf(e, w.player) || quakeOfOffice(e, w.player) : 0;
  if (quake) { // 巨屍跺地：整個畫面震一下
    feel.hitV += (Math.random() < 0.5 ? 1 : -1) * 1.5 * quake;
    feel.fallV += 0.9 * quake;
  }
  if (e.type === 'hurt' && tune.shake) feel.hitV += (Math.sin(e.from - yaw) >= 0 ? 1 : -1) * 0.55; // 被打到：頭晃一下
  if (e.type === 'portal' && e.me) {
    // 走大門、樓梯、人孔：背對著門站好，畫面黑一下
    const at = w.portals.find((o) => Math.hypot(o.ax - w.player.x, o.ay - w.player.y) < 0.6); // 連線的時候角度還是按下去那時候的
    yaw = oldYaw = at ? Math.atan2(at.ay - at.y - 0.5, at.ax - at.x - 0.5) : w.player.angle;
    pitch = oldPitch = 0;
    climb = [0, 0];
    shutT = 0;
  }
  if (e.type === 'heard') tune.ripples && ripples.hear(w, e, yaw, nowFov());
  else if (e.type === 'step' && e.me && !e.echo) strides++;
  else if (e.type === 'spot') watch.spotted(e.id);
  else if (e.type === 'ui' && w.safehouse) {
    if (e.ui === 'exit') askDeploy();
    else if (e.ui === 'maid') meet();
    else shop.show(e.ui === 'trader' ? 'trade' : e.ui, e.what);
  } else if (e.type === 'zover') finish(2600);
  else if ((e.type === 'win' || e.type === 'lose') && !w.test && !w.horde && !(w.school && e.type === 'lose')) {
    over();
    finish(e.type === 'win' ? 1200 : 2200);
  }
}
// 一局結束，馬上存：撤離帶回東西，沒撤離身上的就沒了
function over(tokens) {
  if (!profile || !profile.inRaid || w.safehouse) return;
  for (const t of [shop.talk, chat.talk]) t.raid(Boolean(w.player.result?.extracted), w.kills);
  if (w.net && tokens === undefined) tokens = w.player.dead && online?.c ? null : insuredOn(w.player); // 死了：離開的時候才知道有沒有被撿走
  pending = Boolean(w.net) && tokens === null && w.player.result?.extracted !== true;
  homeNote = settle(profile, w, w.net ? tokens : 'all');
  keep(true);
}

// 這一局結束：撤離成功寫帶出來什麼，死了寫誰打的（和原版的結算一樣）
function finish(ms) {
  const world = w;
  setTimeout(() => {
    if (w !== world || ended) return;
    ended = true;
    spect = false;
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
      if (w.school) {
        const got = schoolDone();
        rows.push(el('h2', '教學完成'), el('p', got.length ? `搜到的東西放進倉庫了：${got.map((g) => `${ITEMS[g.id].name}${g.n > 1 ? ` ${g.n}` : ''}`).join('、')}。借你的槍還給教練了。` : '東西上次就拿過了，這次只是練習。'),
          el('p', '接下來從出發的門去真的地圖：帶進去的東西死了就沒了，時間到之前要撤離。'));
      } else rows.push(el('h2', '撤離成功'), el('p', o.note ?? `從${o.extract}離開`));
      put('花的時間', clock(o.time - (w.since ?? 0)));
      if (!w.school) {
        put('帶出來的東西', `${items.length} 件`);
        put('總價值（元）', items.reduce((n, it) => n + worth(it), 0).toLocaleString());
      }
      const list = el('div', '', 'loot');
      for (const it of top) {
        const box = el('div', '', `cell r-${ITEMS[it.id].rarity}`);
        box.title = ITEMS[it.id].name;
        box.append(pic(it.id, ITEMS[it.id].name) ?? '', el('span', ITEMS[it.id].name, 'nm'));
        if (it.n > 1) box.append(el('span', String(it.n), 'n'));
        list.append(box);
      }
      rows.push(stat, ...(w.school ? [] : [list]));
    } else {
      rows.push(el('h2', o.title ?? '你死了'), el('p', o.reason ?? (o.weapon ? `${o.killer}用${o.weapon}打倒了你，身上的東西都沒了。` : `${o.killer || '敵人'}，身上的東西都沒了。`)), stat);
      put('撐了多久', clock(w.time - (w.since ?? 0)));
    }
    if (w.horde) {
      put('回合', w.zm.over?.round ?? w.zm.round);
      put('總分', (p.zearned ?? 0).toLocaleString());
    }
    if (w.horde && w.net && w.zm.players?.length > 1) {
      const team = el('div', '', 'zteam');
      for (const m of [...w.zm.players].sort((a, b) => b.kills - a.kills)) team.append(el('b', m.name), el('span', `打倒 ${m.kills} 隻`), el('span', `剩 ${m.pts.toLocaleString()} 分`));
      rows.push(team);
    }
    put('打倒', w.kills);
    put('爆頭', w.heads);
    put('開槍', w.shots);
    put('打中', w.hits);
    $('result').className = o.extracted ? 'good' : 'bad';
    $('result').replaceChildren(...rows);
    if (w.net && o.extracted) quitOnline();
    menu(true, w.net && p.dead && w.rejoinKey && mates().length ? '隊友還在裡面：回安全屋重新整裝，再從出發的門選「回到隊伍」。' : '');
  }, AUTO ? 0 : ms);
}

// 左上角：FPS、滑鼠
function stats(real) {
  frames++;
  fpsT += real;
  if (fpsT <= 0.5) return;
  const fps = frames / fpsT;
  slow = fps < 30 && quality !== 'low' ? slow + fpsT : 0;
  $('fps').textContent = `${slow > 4 ? '畫面有點慢：按 Esc 可以把畫質調低\n' : ''}${fps < 10 ? fps.toFixed(1) : Math.round(fps)} FPS　${Math.round(view.drawn / 1000)}k 面\n${view.gpu}${free && !uiOpen ? `\n滑鼠沒有鎖住，滑到畫面邊邊會繼續轉\n原因：${lockWhy.slice(-90)}` : mouse.blocked ? `\n擋掉滑鼠亂跳 ${mouse.blocked} 次` : ''}`;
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
  let far = Math.max(NIGHT.range, lampOf(p, w).range); // 燈關著也照得到
  far = Math.min(far, rayWorld(w, from, d, far, 'bullet')?.t ?? far);
  for (const e of w.pals ? [...w.enemies, ...w.pals] : w.enemies) if (!e.dead && Math.hypot(e.x - p.x, e.y - p.y) < far + 1) far = Math.min(far, rayBody(e, from, d, far)?.t ?? far);
  far -= 0.02;
  return [from.x + d.x * far, from.z + d.z * far, from.y + d.y * far];
}

function frame(now) {
  requestAnimationFrame(frame);
  const real = Math.max(0, (now - last) / 1000); // 真的過了多久（算 FPS 用）；第一格的時間可能比 last 早
  const dt = Math.min(0.1, real);
  last = now;
  if (!w) return void ambience.update(null, { on: false, dt: 0, volume: tune.volume, ambience: tune.ambience, music: tune.music });
  if (w.test && w.player.dead && w.time - w.player.deathTime > TEST.again) testAgain();
  if (w.school && w.player.dead && w.time - w.player.deathTime > SCHOOL.again) schoolBack();
  hordeWatch();
  const p = w.player;
  const on = running();
  if (on) {
    acc += dt;
    if (playing && !uiOpen && (!p.dead || spect)) {
      // 方向鍵也能轉；沒鎖滑鼠的時候看滑鼠在哪一邊
      const [ex, ey] = free ? edge : [0, 0];
      const zoom = nowFov() / tune.fov;
      yaw += (ex + turning('ArrowRight') - turning('ArrowLeft')) * MOUSE.turn[0] * zoom * dt;
      pitch = Math.max(-PITCH_MAX, Math.min(PITCH_MAX, pitch - (ey + turning('ArrowDown') - turning('ArrowUp')) * MOUSE.turn[1] * zoom * dt));
    }
    while (acc >= DT) {
      acc -= DT;
      if (w.time >= autoEnd) break;
      const c = AUTO ? autoCmd() : command();
      if (w.net) w.net.step(c);
      else step(w, c);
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
  if (mark && on) {
    mark.t += dt;
    if (uiOpen || p.dead) mark = null;
    else if (!mark.open && mark.t > PING_UI.hold) Object.assign(mark, { open: true, dx: 0, dy: 0 });
  }
  shutT += on ? dt : 0;
  watch.update(w, yaw, on ? dt : 0);
  zhud.update(w, yaw, nowFov(), on ? dt : 0);
  zshow.update(w, on ? dt : 0);
  ripples.update(p, { yaw, pitch, fov: nowFov(), w: innerWidth, h: innerHeight }, on ? dt : 0);
  sfx.steps = tune.steps;
  const seat = spect ? w.byId.get(w.watch?.id) ?? null : null; // 正在看哪個隊友
  sfx.listen(w, yaw, watch.top, on ? dt : 0, seat);
  ambience.update(w, { on: !ended || spect, dt: on ? dt : 0, volume: tune.volume, ambience: tune.ambience, music: tune.music });
  oldYaw = yaw;
  oldPitch = pitch;
  view.prepare((seat ?? p).x, (seat ?? p).y, far(), 4);
  const alpha = on ? Math.min(1, acc / DT) : 1;
  const was = p.was ?? p;
  const mid = (k) => was[k] + (p[k] - was[k]) * alpha;
  // 換槍：先把舊的放下去，看不到了才換成新的拿起來
  const item = itemOf(p);
  const step1 = on ? dt : 0;
  if (AUTO && !q.has('live')) hands.pose(item); // 截圖：不做拿出來的動作
  const { shown, down } = hands.swap(item, step1);
  let raise = hands.raise(step1, inHurry(p, held('fire') || Boolean(p.windup)));
  if (hands.cut) sfx.unraise();
  if (raise?.start) sfx.raise(shown, raise);
  if (q.has('raise')) raise = { kind: raiseKind(shown), act: q.get('look') ?? raiseAct(shown), len: 1.5, a: num('raise', 0.5), b: num('check', 0), w: 1 };
  const same = shown?.it === item?.it;
  // 用醫療用品、修護甲：手上的先放下去，做完再拿起來
  const cure = medic.step(p.dead || p.downed ? null : p.using, step1);
  if (AUTO && q.has('med')) Object.assign(cure, { stow: 1, heal: { id: q.get('med'), b: num('b', 0.5), k: num('k', 1) } });
  // 倒地、扶隊友：槍放下去，換成兩隻手。扶到一半要開槍、換彈就先把槍拿起來
  const fell = fallen.step(p, on ? (Math.hypot(p.x - p.px, p.y - p.py) / DT) * dt : 0, step1, (held('fire') || held('aim')) || p.reloadT > 0 || p.fireCd > 0, Boolean(w.horde));
  // 拿出來、檢視做到哪裡：下一步送給房主，隊友才看得到
  showing = raise && !cure.heal && !fell.stow ? { act: hands.draw?.from === 0 ? 'look' : 'draw', t: raise.b * raise.len, len: Math.max(0.1, raise.len), quick: Boolean(hands.draw?.hurry), empty: shown?.kind === 'gun' && !(shown.it.mag > 0) } : null;
  const fix = { reload: q.has('reload') ? num('reload', 0.5) : undefined, empty: q.has('empty'), press: q.has('press'), cycle: q.has('cycle') ? num('cycle', 0.5) : undefined };
  const act = hands.of(p, same ? item : null, step1, on ? Math.max(0, DT - acc) : 0, fix);
  const scoped = item?.kind === 'gun' && sightOf(item.id, item.att).scoped && p.aim > 0.95 && same;
  const sw = hands.swing(p, step1, on ? DT - acc : 0);
  const hurl = hurler.step(p.dead || p.downed ? null : p.windup, step1, on ? acc : 0);
  if (hurl.cue) sfx.fx(hurl.cue, { wet: 0.02 });
  if (q.has('hurl')) Object.assign(hurl, { stow: 1, arm: { kind: q.get('throw') ?? 'frag', u: Math.min(1, num('hurl', 0.5)), out: num('hurl', 0.5) > 1 ? num('hurl', 0.5) - 1 : -1, k: 1 } });
  if (w.maid || close.k) closeUp(on ? dt : 0);
  const fov = nowFov();
  const cam = seat ? chaseCam(seat, alpha, yaw, pitch, (from, d, far) => rayWorld(w, from, d, far, 'bullet')?.t) : null;
  view.render({
    cam, seat,
    yaw, pitch, alpha, item: shown, aim: nowAim(), bright: tune.bright, kick: mid('kick'), kickYaw: mid('kickYaw'), push: mid('push'), sway: [feel.sx, feel.sy], strafe: feel.strafe, breath: Math.sin(w.time * 1.6),
    shut: Math.min(1, 0.02 + (shutT / 0.35) ** 2), nvg: !seat && !p.dead && inSewer(w, p.x, p.y) && lightOf(p) === 'nvg',
    roll: fell.roll * tune.shake + feel.fall + feel.hit * 0.12 + feel.strafe * 0.008, dt: on ? dt : 0, fov, far: far(), bob, move: feel.move, shake: tune.shake, run: Math.max(0, Math.min(1, feel.run)), lower: Math.max(down, close.k, feel.lower, fell.stow, cure.stow * cure.stow * (3 - 2 * cure.stow), hurl.stow), raise, heal: cure.heal, hurl: hurl.arm, ...act,
    swing: q.has('swing') ? { t: num('swing', 0.4), windup: 0.4, recover: 0.6 } : sw, laser: laserAt(p), hideGun: p.dead || (scoped && !fell.pose) || close.k > 0.6, maid: w.maid ? chat.acting : null,
    down: fell.pose, dip: fell.dip, side: p.helper ? Math.atan2(p.helper.y - p.y, p.helper.x - p.x) - yaw : 0,
  });
  const eye = view.at; // 畫這一格的眼睛：貼在世界裡的字才對得準
  const from = (o) => seenFrom(w, o, seat ?? p);
  marks.show(seat ?? p, eye, mark, on ? dt : 0, from);
  numbers.show(eye, on ? dt : 0, from);
  online?.pals.show(w.net && online.c && (playing || !ended) ? w : null, { at: eye, alpha, rtt: online.c?.rtt, spect, seat });
  hud.pings = marks.list;
  guided.guide = tune.guide > 0;
  guide.update(playing ? dt : 0, {
    context: ended || w.test || w.school || w.horde ? null : w.safehouse ? 'safe' : 'raid', visible: playing && !uiOpen && !p.dead && !AUTO,
    lootingStash: Boolean(w.safehouse && w.stash && p.looting === w.stash.id), lootingAny: !w.safehouse && p.looting !== null, invOpen: inv.open && p.looting === null,
    shop: shop.open ? shop.mode : null, deploy: !$('deploy').hidden, aid: profile ? !aidReady(profile) : shop.open, rangeShot: tried, extracting: p.extractT > 0 || Boolean(p.result?.extracted),
  });
  if (guide.context) lessons.off();
  else lessons.update(w, playing && !uiOpen && !p.dead && !p.result && !ended);
  tips.update(playing ? dt : 0, { w, p, yaw, fov, top: watch.top, red: watch.red.size }, guided.guide && !guide.hiddenByUser && !w.safehouse && !w.test && !w.school && !w.horde && playing && !ended && !uiOpen && !p.dead && !p.downed && !spect && !AUTO);
  spot.update(playing ? dt : 0, { w, guide: w.school ? lessons : guide, view: eye, busy: (held('fire') || held('aim')) || spect || Boolean(tips.now), on: tune.spot > 0 }); // 有提示的時候先收掉，畫面不能暗
  $('shop').classList.toggle('want-aid', guided.guide && guide.wantAid);
  inv.update(w);
  if (shop.open) shop.update(w, profile);
  chat.update(on ? dt : 0);
  if (view.bowed) { // 她看到你，鞠躬
    view.bowed = false;
    if (playing && !uiOpen && profile) hud.caption('maid', `${MAID.name}：${chat.talk.bow(profile)}`, 3.6);
    callT = Math.max(callT, 8); // 商人等一下再喊
  }
  // 走過去、還沒跟他說話：商人隨口喊一句
  if (w.merchant && playing && !uiOpen && (callT -= on ? dt : 0) <= 0 && Math.hypot(w.merchant.x - p.x, w.merchant.y - p.y) < 6) {
    callT = 16 + Math.random() * 14;
    hud.caption(w.merchant.id, `商人：${shop.talk.call()}`, 3.4);
  }
  if ((inv.open || panel()) !== uiOpen) {
    mouseFor(!uiOpen);
    if (playing && (inv.open || bagWas)) sfx.bag(inv.open, inv.open && w.player.looting !== null ? w.containerById.get(w.player.looting)?.kind : 'bag');
    bagWas = inv.open;
  }
  // 每秒看一次有沒有變：安全屋存全部，局裡只存安全包
  if (profile && !AUTO && on && (keepT += dt) > 1) {
    keepT = 0;
    if (w.safehouse || keepSecure(profile, p)) keep();
  }
  const target = uiOpen ? null : facingThing(w, p);
  if (knob) {
    if (on) knob.t += dt;
    if (!easy(target) || knobKey(target) !== knob.at) knob.done = true; // 開好了，或是轉頭了
  }
  const ease = knob && !knob.done && knob.t >= DOORS.tap ? { k: Math.min(1, knob.t / DOORS.hold), text: knob.open ? '慢慢關門' : '慢慢開門' } : null;
  hud.update(w, { yaw, fov, item, scoped, target, quick: bar(), money: profile?.money, dt: on ? dt : 0, ease });
  stats(on ? Math.min(5, real) : 0);
}
let bagWas = false; // 剛剛開著的是背包（關的時候有聲音）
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
  if (q.has('foecharge')) e.charge = { phase: q.get('foecharge'), t: 0, dx: 1, dy: 0 };
  if (q.has('foelunge')) e.lunge = num('foelunge', 0.3);
  if (WEAPONS[q.get('foegun')]) e.weapons = [makeItem(w, q.get('foegun')), null];
  if (q.has('foehp')) e.hp = e.maxHp = num('foehp', 80);
  if (DEATHS[q.get('die')]) Object.assign(e, { dead: true, frozen: false, deadT: num('dt', 5) - num('t', 0), death: { type: q.get('die'), yaw: e.yaw, from: e.yaw, side: 1, gone: (q.get('gone') ?? '').split(',').filter(Boolean) } });
}
if (AUTO) {
  newGame();
  menu(false);
  if (q.has('bag')) inv.toggle();
  if (q.has('stash')) w.player.looting = w.stash.id;
  if (q.has('testpanel')) {
    shop.show('test');
    if (['items', 'enemies', 'self'].includes(q.get('testpanel'))) shop.tests.tab = q.get('testpanel');
    if (CATS.some(([id]) => id === q.get('cat'))) shop.tests.cat = q.get('cat');
  }
  if (q.has('shop')) shop.show(...({ trade: ['trade'], bench: ['bench'], maps: ['read', 'maps'], guide: ['read', 'guide'] }[q.get('shop')] ?? ['trade']));
  if (q.has('tab')) shop.tab = q.get('tab');
  if (q.has('deploy')) askDeploy();
} else {
  if (served || ROOMS) await openOnline();
  openSave();
}
if (AUTO || q.has('debug')) window.fpsDemo = { get w() { return w; }, get online() { return online; }, view, sfx, ambience, marks, numbers, guide, spot, hud, hands, q, inv, shop, store, get profile() { return profile; } }; // 測試用
