import { startBonusVote, eventChoice } from './sim/trainevent.js';
import { testPassengers, spawnPassenger } from './sim/trainpass.js';
import { PASS_IDS } from './data/trainpass.js';
import { createWorld, stepWorld, emptyInput, addPlayer, spawnEnemy } from './sim/world.js';
import { DOWNED } from './sim/combat.js';
import { departInsurance, settleInsurance, clearIns, insure, uninsure, insurable, insuredCount, insMax, premium, carried } from './sim/insurance.js';
import { previewExtracts } from './sim/raid.js';
import { upgradeBonus, UPGRADES } from './data/upgrades.js';
import { MAPS, MAP_IDS, ZOMBIE_MAP, TRAIN_MAP } from './data/maps.js';
import { skipToRound, ZM, applyPerks, addDrop, DROP_KINDS, giveWeapon, placeTurret, openBuyDoor, TURRET, FLAME, spawnHordeAt } from './sim/zombies.js';
import { makeBeast } from './sim/beasts.js';
import { combatant, addEntity, hasTeam } from './sim/entity.js';
import { downedMateNear } from './sim/player.js';
import { startOvertime, spawnStaff } from './sim/overtime.js';
import { loadFaces } from './render/otfaces.js';
import { OT, OT_STAFF, LCD } from './data/overtime.js';
import { PAP } from './sim/stats.js';
import { loadRecords, recordZombieGame, recordText } from './zrecords.js';
import { PERKS, BUY_DOORS } from './data/asylum.js';
import { ENEMIES } from './data/enemies.js';
import { FAC_IDS, cleanAff } from './data/trainfaction.js';
import { MAPFX } from './sim/trainmapfx.js';
import { cleanAttachments } from './data/attachments.js';
import { powerOn } from './sim/power.js';
import { Renderer } from './render/renderer.js';
import { Input } from './input.js';
import { Hud } from './ui/hud.js';
import { TrainUi } from './ui/trainui.js';
import { TrainIntro } from './ui/trainintro.js';
import { CraftUi } from './ui/traincraft.js';
import { trainCraftItem, trainAffix } from './sim/traincraft.js';
import { startScavenge, lootBoxes } from './sim/trainloot.js';
import { TAFFIX_KEYS, TMAT_KEYS, TM_MELEE, feelOf } from './data/trainmelee.js';
import { ROUTE, LOOT_STATION, LOOT_SITES, isNight, TOP, boilerMax, cleanStart, startPayment, startMatches, REWARD_STAGE_INFO, TDROP_KINDS, TSPIKE, WINX, TSPEC, cleanLups, STATION_SITES, WRECK_SITE } from './data/train.js';
import { TALENT_IDS, cleanTal, cleanLocos, locoId, cleanFog, fogLv, FOG, cleanUps, cleanBps } from './data/trainmeta.js';
import { lootSiteOf, lootVariantOf } from './sim/mapgen_loot.js';
import { stationSiteOf, variantOf } from './sim/mapgen_stations.js';
import { gearOf, driveLeft, roofAdd } from './sim/traindrive.js';
import { DRIVE_EVENTS, TRAIN_EVENTS } from './data/trainevents.js'; // 1.11.0 測試網址 tdev；1.19.0 tev
import { leftBehind } from './sim/trainloot.js';
import { placeTrainTurret, trainTurret } from './sim/trainbuild.js';
import { trainBuy, trainSell } from './sim/traintrade.js';
import { depotCar, depotLup, depotWinBr, depotTspec, lockerOf } from './sim/traincars.js';
import { trainVote, trainPick, stationWin, nextWorldRun, keepSpot, placeAt, swapRec, stationSeed, nodeName, newRun, routeMap, nextChoices, trainIntroStart, trainIntroDone, startRun, stationOf } from './sim/trainrun.js';
import { Menu } from './ui/menu.js';
import { InventoryUI } from './ui/inventory.js';
import { buildIcons } from './render/icons.js';
import { renderOverview } from './render/mapview.js';
import { findInteractable, addContainer } from './sim/containers.js';
import { Sound } from './audio.js';
import { loadSettings, saveSettings } from './settings.js';
import { RARITY, WEAPONS, MELEE, ITEMS, defaultAmmo } from './data/items.js';
import { makeItem, capacity } from './sim/inventory.js';
import { SIM_DT, VIEW_W, VIEW_H, DEFAULT_SEED, GAME_VERSION } from './config.js';
import { NetClient, queryServer, resetRoom } from './net/client.js';
import { Predictor } from './net/predict.js';
import { NET_PORT, cleanCode } from './net/protocol.js';
import { createSafehouse, syncProfile } from './sim/safehouse.js';
import { medbayRepair } from './sim/upgrades.js';
import { newProfile, sanitizeProfile, ensureBasics, emptyLoadout, loadoutValue, dumpLoadout, dumpItems, cleanQuickbar, stashSlots } from './sim/profile.js';
import { refreshTrader, aidReady, aidAfterRaid, AID_TEXT } from './sim/trader.js';
import { ShopUI } from './ui/shop.js';
import { Guide } from './ui/guide.js';
import { SPECIALS } from './data/specials.js';
import { renderNews } from './ui/news.js';
import { drawTitleArt } from './ui/titleart.js';
import { inject, isNeedle } from './sim/stims.js';
import { createTestRoom, createTestZombies, testPassword, respawnTester } from './sim/testroom.js';
import { soundAlarm, refillAmmo, addBag, setHeistDiff, securedCount, heistFinish } from './sim/heist.js';
import { breakGlass } from './sim/glass.js';
import { HEIST_MAPS, HEIST_LAYOUTS, DEPLOYS, CLASSES, DIFFS, heistLoadout, levelOf, skillPoints, MAX_LEVEL, cleanDiff } from './data/heist.js';
import { renderHeistStats } from './ui/heiststats.js';

const params = new URLSearchParams(location.search);
const seed = Number.parseInt(params.get('seed') ?? '', 10) || DEFAULT_SEED;

const stage = document.getElementById('stage');
const canvas = document.getElementById('screen');
const statusEl = document.getElementById('status');

const errors = [];
window.addEventListener('error', (e) => errors.push(String(e.message)));
window.addEventListener('unhandledrejection', (e) => errors.push(String(e.reason)));

// 畫面以「螢幕實體像素」整數倍放大，Windows 125%/150% 縮放時像素一樣方正；
// 視窗太小時才用非整數縮小。位置也對齊實體像素，避免半像素模糊。
function fit() {
  const dpr = window.devicePixelRatio || 1;
  const w = window.innerWidth * dpr;
  const h = window.innerHeight * dpr;
  const s = Math.min(w / VIEW_W, h / VIEW_H);
  const scale = s >= 1 ? Math.floor(s) : s;
  const css = scale / dpr;
  stage.style.width = `${VIEW_W * css}px`;
  stage.style.height = `${VIEW_H * css}px`;
  stage.style.left = `${Math.floor((w - VIEW_W * scale) / 2) / dpr}px`;
  stage.style.top = `${Math.floor((h - VIEW_H * scale) / 2) / dpr}px`;
  stage.style.setProperty('--s', String(css));
}
// 視窗移到另一個縮放比例不同的螢幕、或瀏覽器縮放時，重新計算
function watchDpr() {
  matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`).addEventListener(
    'change',
    () => {
      fit();
      watchDpr();
    },
    { once: true },
  );
}
window.addEventListener('resize', fit);
fit();
watchDpr();

let world = createWorld(seed, null, { map: params.get('map') }); // 網址加 ?map=mine 看第二張地圖
const renderer = new Renderer(canvas);
renderer.setWorld(world);
const input = new Input(canvas);
const icons = buildIcons();
const hud = new Hud(document.getElementById('hud'), icons);
const sound = new Sound();
const inv = new InventoryUI(document.getElementById('inv'), icons);
// 安全屋的地圖桌：每張地圖的總覽圖（第一次看的時候才畫，之後用存起來的）
const mapImages = new Map();
let mapRenderer = null;
function mapImage(id) {
  if (mapImages.has(id)) return mapImages.get(id);
  mapImages.set(id, null); // 畫圖中
  setTimeout(() => {
    try {
      mapRenderer ??= new Renderer(document.createElement('canvas'));
      const w = createWorld(DEFAULT_SEED, null, { map: id });
      mapRenderer.setWorld(w);
      mapImages.set(id, renderOverview(mapRenderer, w, { player: true }).toDataURL('image/png'));
    } catch (err) {
      mapImages.set(id, 'error');
      if (errors.length < 50) errors.push(String(err && err.stack ? err.stack : err));
    }
    shop.sig = ''; // 重畫面板
  }, 30);
  return null;
}
// 快捷欄（4～8）：存在存檔裡；背包介面用拖曳設定，點一下也能用
inv.quick = {
  get: () => quickbar(),
  set: (bar) => {
    if (!profile) return;
    if (mode === 'test') {
      testQuick = cleanQuickbar(bar); // 測試房間：只改這一次的，不存進存檔
      return;
    }
    profile.quickbar = cleanQuickbar(bar);
    saveProfile();
  },
  use: (k) => quickUse(k),
};
hud.setWorld(world);
const settings = loadSettings();
drawTitleArt(document.querySelector('#menu .title-art')); // 標題畫面的背景（畫一次）
// 介面的聲音（0.49）：選單、商人、工作檯的按鈕
document.addEventListener('click', (e) => {
  if (!sound.ctx) sound.start(); // 瀏覽器規定要點過才能出聲：第一次點就開始（標題的配樂）
  if (e.target.closest('#menu button, #shop button')) sound.ui('click');
}, true);
// 標題畫面顯示目前的版本（連線時大家要同一個版本）
for (const e of document.querySelectorAll('.game-version')) e.textContent = `版本 ${GAME_VERSION}`;
let debug = params.has('debug');

function applySettings() {
  sound.setVolume(settings.volume / 100);
  sound.setAmbience(settings.ambience / 100);
  sound.setMusic(settings.music / 100);
  input.sensitivity = settings.sensitivity / 100;
  renderer.applySettings({ gore: settings.gore, shake: settings.shake, ripples: settings.ripples, damageNumbers: settings.damageNumbers });
  hud.setHints(settings.hints);
}

// 遊戲狀態：title 標題、playing 遊戲中（安全屋或一局裡）、paused 暫停（或開著出發畫面）、dead 死亡畫面、extracted 撤離結算
let state = 'title';
// 模式：safe 安全屋、solo 單人的一局、net 區網連線的一局
let mode = 'safe';
let net = null;
let hosting = null; // 這台電腦開的房間 { code, ips, port }
let rangeShot = false; // 在靶場開過槍了（新手指引用）
let joinSeq = 0; // 第幾次按加入（舊的連線回應晚到時，不要改到新的那一次）
let profile = null; // 存檔（錢、倉庫、身上的裝備）
let saveSig = ''; // 上次存檔的內容（沒變就不用再存）
let syncT = 0;
let raidKills = 0;
let zombieEndAt = 0; // 殭屍模式結束的時間（看一下再顯示結算）
let zombieWatching = false; // 殭屍模式（合作）死了：已經請房主讓我看隊友了
let zombieRecorded = false; // 這一場的最高紀錄已經記過了
let heistEndAt = 0; // 搶劫模式結束的時間（看一下再顯示結算）
let heistPaid = false; // 這一場的贓款已經存進存檔了（只算一次）
let raidStartMs = 0;
let medbayNote = ''; // 醫療站修了護甲：回安全屋時說一聲
let squadTicket = null; // 組隊的回隊證（0.63）：{ host 哪一台伺服器, room 哪一張地圖, raid 第幾局, key }，死掉之後出發畫面按「回到隊伍」
let netEndIns = null; // 1.48.2 全面審查：連線結束時房主告訴你的保險結果（還沒顯示死亡畫面就斷線的時候用）
let pendingClaim = false; // 連線時死了：離開這一局時要問房主保險（屍體上還在的才回得來） // 這一局開始的時間（免費補給：放棄、斷線要待滿 3 分鐘才算）
let serverStatus = []; // 出發畫面：每個伺服器的查詢結果
let trainMiles = 0; // 0.96 這一趟拿到的里程（結算畫面用）
let trainMilesSeed = null; // 這一趟的種子（換了一趟就歸零）
const predictor = new Predictor(); // 連線時自己的角色先動（0.53）
let predSeq = -1; // 上次對齊的是第幾則畫面狀態
const shop = new ShopUI(document.getElementById('shop'), icons);
// 火車模式（0.77）：路線圖、投票（點了就投：連線送給房主，單人測試直接投）
const trainUi = new TrainUi(stage, {
  onVote: (c) => {
    if (!world.zm?.train) return;
    if (mode === 'net' && net) net.sendVote(c);
    else trainVote(world, world.player.id, c);
    sound.ui('click');
  },
  // 0.81 商人：買第幾個
  onBuy: (i) => {
    if (!world.zm?.train) return;
    if (mode === 'net' && net) net.sendBuy(i);
    else trainBuy(world, world.player.id, i);
    sound.ui('ok');
  },
  // 1.25.0 商人：賣第 k 種貴重品
  onSell: (k) => {
    if (!world.zm?.train) return;
    if (mode === 'net' && net) net.sendSell(k);
    else trainSell(world, world.player.id, k);
    sound.ui('ok');
  },
  // 1.33.0 機廠：砲塔的專精選第 k 種
  onTspec: (k) => {
    if (!world.zm?.train) return;
    if (mode === 'net' && net) net.sendTspec(k);
    else depotTspec(world, world.player.id, k);
    sound.ui('ok');
  },
  // 1.32.0 機廠：窗戶的最後一級選第 k 種
  onWinBr: (k) => {
    if (!world.zm?.train) return;
    if (mode === 'net' && net) net.sendWinBr(k);
    else depotWinBr(world, world.player.id, k);
    sound.ui('ok');
  },
  // 1.7.0 機廠：第 k 種車頭升級
  onLup: (k) => {
    if (!world.zm?.train) return;
    if (mode === 'net' && net) net.sendLup(k);
    else depotLup(world, world.player.id, k);
    sound.ui('ok');
  },
  // 0.98 機廠：加掛第 k 種車廂
  onCar: (k) => {
    if (!world.zm?.train) return;
    if (mode === 'net' && net) net.sendCar(k);
    else depotCar(world, world.player.id, k);
    sound.ui('ok');
  },
  // 0.77.1 獎勵畫面：選第幾個
  onPick: (i) => {
    if (!world.zm?.train) return;
    if (mode === 'net' && net) net.sendPick(i);
    else trainPick(world, world.player.id, i);
    sound.ui('ok');
  },
  // 0.93 路線圖的「玩法說明」
  onHelp: () => {
    trainUi.close(true); // 1.31.4 看完說明還沒決定的：再自動打開
    trainIntro.show();
  },
});
// 火車模式（0.93）：開始前的玩法介紹（大家都按了「開始」第一波才開始倒數）
const trainIntro = new TrainIntro(stage, {
  onDone: () => {
    if (!world.zm?.train) return;
    if (mode === 'net') net?.sendIntro(); // 0.93.2 斷線了：不用送
    else trainIntroDone(world, world.player.id);
    sound.ui('ok');
    if (!world.player.dead && state === 'playing') input.requestLock();
  },
});
// 火車模式（0.89）：工作台（做東西、近戰武器的詞條）。連線送給房主，單人測試直接做
const craftUi = new CraftUi(stage, {
  onCraft: (r) => {
    if (!world.zm?.train) return;
    if (mode === 'net' && net) net.sendCraft(r);
    else trainCraftItem(world, world.player.id, r);
    sound.ui('ok');
  },
  onAffix: (k, off) => {
    if (!world.zm?.train) return;
    if (mode === 'net' && net) net.sendAffix(k, off);
    else trainAffix(world, world.player.id, k, off);
    sound.ui('ok');
  },
});
shop.onSay = (bad) => sound.ui(bad ? 'err' : 'ok'); // 商人、工作檯做完一件事：成功、不行的聲音
shop.onField = (a) => inv.queue.push(a); // 野外的裝彈台（0.57）：做子彈的指令跟著這一步的輸入送出去（連線時房主檢查）
shop.mapImage = mapImage; // 地圖桌：每張地圖的總覽圖
shop.onTest = (what, opt) => {
  if (what === 'zombies') startTestZombies(opt); // 測試面板：開始殭屍模式的測試
};
// 新手指引：畫面左邊列出現在可以做的事（設定裡可以關掉）
const guide = new Guide(document.getElementById('hud'), settings, () => saveSettings(settings));
let deployOpened = false; // 這次在安全屋有沒有走到出發的門（指引用）
const menu = new Menu(document.getElementById('menu'), {
  settings,
  onAction,
  onSettingsChange: () => {
    applySettings();
    saveSettings(settings);
  },
});
applySettings();

function onAction(action, data = {}) {
  if (action === 'start') enterGame();
  else if (action === 'news') openNews();
  else if (action === 'resume') resume();
  else if (action === 'title') toTitle();
  else if (action === 'toSafehouse') afterRun();
  else if (action === 'modes') openModes(); // 0.73 選擇模式
  else if (action === 'modeGo') openModeScreen(data.mode);
  else if (action === 'heistDiff') setSoloHeistDiff(Number(data.d));
  else if (action === 'spectate') enterSpectate();
  else if (action === 'giveUp') giveUp();
  else if (action === 'soloGo') startSoloRaid(data.map);
  else if (action === 'zombieGo') startZombies();
  else if (action === 'heistGo') startHeist(data.map);
  else if (action === 'heistPrep') openHeistPrep();
  else if (action === 'trainDepot') openTrainDepot();
  else if (action === 'heistQuit') quitHeist();
  else if (action === 'zombieQuit') quitZombies();
  else if (action === 'zombieOvertime') forceOvertime();
  else if (action === 'zombieSpecial') forceSpecial(document.querySelector('.sp-test-kind')?.value);
  else if (action === 'testRoom') openTestRoom();
  else if (action === 'testEnter') tryTestPassword();
  else if (action === 'testQuit') quitTest();
  else if (action === 'testPanel') openTestPanel();
  else if (action === 'netGo') joinServer(Number(data.i), data.room, data.squad === '1', data.squad === 'back');
  else if (action === 'netReset') resetServerRoom(Number(data.i), data.room);
  else if (action === 'lobbyReady' && net && net.lobby) net.setReady(!net.lobby.players.find((q) => q.you)?.ready);
  else if (action === 'lobbyStart' && net) net.start(cleanBps(profile?.train?.bps)); // 1.43.0 帶著現在解鎖了哪些藍圖（房長的才有用）
  else if (action === 'lobbyDiff' && net) net.setDiff(Number(data.d)); // 搶劫模式的難度（0.67，房長）
  else if (action === 'lobbyLoco' && net) net.setLoco(data.id, cleanLocos(profile?.train?.locos)); // 1.1.0 火車模式的車頭（房長；帶著現在解鎖了哪些）
  else if (action === 'lobbyFog' && net) net.setFog(Number(data.n), cleanFog(profile?.train?.fogMax)); // 1.2.0 火車模式的霧濃度（房長）
  else if (action === 'lobbyCar' && net) {
    net.setStart(data.k ? cleanStart({ k: data.k, id: data.id }) : null, profile?.train?.miles ?? 0); // 1.3.0 出發的時候加掛、升級一節（房長，花他的里程；1.7.1 審查：扣里程照房主送回來的大廳狀態）
  }
  else if (action === 'lobbyLeave') cancelPendingJoin();
  else if (action === 'lobbyIns' || action === 'lobbyUnins') lobbyInsure(action === 'lobbyIns', Number(data.uid));
  else if (action === 'serverAdd') addServer();
  else if (action === 'serverDel') removeServer(Number(data.i));
  else if (action === 'serverRefresh') refreshServers();
  else if (action === 'hostHere') openHost();
  else if (action === 'hostStop') stopHost();
  else if (action === 'deployBack') resume();
  else if (action === 'exportSave') exportSave();
  else if (action === 'importSave') menu.importInput.click();
  else if (action === 'resetSave') resetSave();
  else if (action === 'resetGuide') {
    guide.reset();
    menu.syncSetting('guide');
    menu.setGuideNote('好了：新手指引會重新出現');
  } else if (action === 'guideDeployOk') {
    settings.guideDeploy = true;
    saveSettings(settings);
    document.querySelector('.deploy-guide').hidden = true;
  }
}

// ---------- 存檔（存在「文件\霧嵐林場\存檔」，由本機伺服器讀寫） ----------

async function api(path, body) {
  const res = await fetch(path, body === undefined ? undefined : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return res.json();
}

// 讀存檔。讀不到（黑色視窗關掉了、檔案被鎖住）回傳 null：不能當成新存檔，不然之後會把真的存檔蓋掉
async function loadProfile() {
  try {
    const r = await api('/api/save');
    if (r.dir) menu.setSaveWhere(`存檔位置：${r.dir}`);
    if (r.error) return null;
    return r.save ? sanitizeProfile(r.save) : newProfile();
  } catch {
    return null;
  }
}

// 存檔：內容有變才寫（安全屋裡每秒檢查一次）
// 存檔一次只送一個、照順序送：後來的存檔一定比較晚寫進去（局中存的安全包不會蓋掉結束時的存檔）
let saveChain = Promise.resolve();
function saveProfile(force = false) {
  if (!profile) return saveChain;
  const text = JSON.stringify(profile);
  if (!force && text === saveSig) return saveChain;
  saveSig = text;
  const data = JSON.parse(text); // 送出去的是這一刻的內容
  saveChain = saveChain.then(async () => {
    try {
      const r = await api('/api/save', { save: data });
      if (!r.ok) throw new Error(r.error);
    } catch {
      hud.toast('存檔失敗：請確認遊戲的黑色視窗還開著', '#e0443a', 3);
      saveSig = '';
    }
  });
  return saveChain;
}

function backupProfile() {
  api('/api/save/backup', {}).catch(() => {});
}

function exportSave() {
  const p = profile ?? newProfile();
  const blob = new Blob([JSON.stringify(p, null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `霧嵐林場存檔-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  menu.setSaveStatus('存檔已經下載');
}

let resetArmed = 0;
async function resetSave() {
  // 按兩次才會清除，避免手滑
  if (performance.now() > resetArmed) {
    resetArmed = performance.now() + 3000;
    menu.setSaveStatus('確定要清除存檔？倉庫、錢、裝備全部重來。3 秒內再按一次確定', true);
    return;
  }
  resetArmed = 0;
  backupProfile();
  profile = newProfile();
  refreshTrader(profile);
  await saveProfile(true);
  menu.setSaveStatus('已經重新開始（舊的存檔有備份在 backups 資料夾）');
}

menu.importInput.addEventListener('change', async () => {
  const f = menu.importInput.files[0];
  menu.importInput.value = '';
  if (!f || f.size > 1 << 20) return menu.setSaveStatus('檔案太大或沒有選檔案', true);
  try {
    const p = sanitizeProfile(JSON.parse(await f.text()));
    backupProfile();
    p.inRaid = false;
    profile = ensureBasics(p);
    refreshTrader(profile);
    await saveProfile(true);
    menu.setSaveStatus(`已經匯入存檔（錢 ${profile.money.toLocaleString()} 元、倉庫 ${profile.stash.length} 件）`);
  } catch {
    menu.setSaveStatus('這個檔案不是霧嵐林場的存檔', true);
  }
});

// ---------- 安全屋 ----------

async function enterGame() {
  const loaded = await loadProfile();
  if (!loaded) {
    menu.setSaveWhere('讀不到存檔：請確認遊戲的黑色視窗（start.bat）還開著，再按一次「開始」');
    return;
  }
  profile = loaded;
  let notice = '';
  // 上一局沒有正常結束（關掉遊戲、當機）：當成沒撤離，身上的東西遺失（不然關掉遊戲就能保住裝備）
  if (profile.inRaid) {
    profile.inRaid = false;
    profile.loadout = emptyLoadout(profile.loadout.secure); // 安全包：局中有變動就存檔，這裡是最後存到的內容
    profile.stats.deaths++;
    settleInsurance(profile, 'all'); // 失蹤：保了險的送回來
    clearIns(profile);
    notice = profile.loadout.secure.length ? '上一局沒有正常結束，身上的東西遺失了（安全包裡的還在）' : '上一局沒有正常結束，身上的東西遺失了';
  }
  ensureBasics(profile);
  refreshTrader(profile);
  await saveProfile(true);
  toSafehouse(notice);
  if (params.get('deploy') === '1') openDeploy(); // 測試用：進遊戲直接打開出發畫面（連線的自動測試）
  else if (!params.has('autotest')) openModes(); // 0.73：先選模式（搜打撤、搶劫、殭屍）
}

function toSafehouse(notice = '') {
  if (!profile) return enterGame();
  // 這一局的免費補給還沒領：提醒一下
  if (!notice && aidReady(profile)) notice = `商人那邊可以領免費補給：${AID_TEXT}`;
  if (!notice && profile.insReturn?.length) notice = '保險送回來的東西在商人那裡，記得去領';
  if (!notice && medbayNote) notice = medbayNote;
  medbayNote = '';
  if (net) {
    const c = net;
    net = null;
    // 連線時死了：先問房主保險（屍體上還在的才回得來），問完才斷線
    if (pendingClaim) {
      pendingClaim = false;
      c.claim()
        .then((back) => {
          const n = settleInsurance(profile, back);
          saveProfile();
          if (n) hud.toast(`保險送回來 ${n} 件東西，到商人那裡領`, '#8ad4f8', 3);
        })
        .finally(() => c.leave());
    } else c.leave();
  }
  ensureBasics(profile);
  refreshTrader(profile);
  saveProfile();
  prepFromHeist = false;
  prepFromTrain = false;
  menu.setBackLabel('回到安全屋');
  // 每次用不同的種子：工作檯改造詞條的結果才不會每次進來都一樣
  world = createSafehouse(profile, crypto.getRandomValues(new Uint32Array(1))[0] & 0x7fffffff);
  mode = 'safe';
  deployOpened = false;
  renderer.setWorld(world);
  hud.setWorld(world);
  hud.reset();
  menu.setMode('safe');
  shop.close();
  state = 'playing';
  menu.close();
  hud.setVisible(true);
  sound.start();
  setPlaying(true);
  input.requestLock(false);
  if (notice) hud.toast(notice, '#e8c84a', 4);
}

// 安全屋裡的東西存回存檔（每秒一次；有變才真的寫檔）
// 一局裡安全包有變動：馬上存檔（當機、關掉遊戲時，安全包裡的東西照最後存到的算）
let secureSig = '';
function syncRaidSecure() {
  if ((mode !== 'solo' && mode !== 'net') || !profile || !profile.inRaid || world.over || world.safehouse) return;
  if (mode === 'net' && !world.invReceived) return; // 還沒收到自己的裝備：安全包還是空的，不能存
  const secure = dumpItems(world.player.secure ?? []);
  const sig = JSON.stringify(secure);
  if (sig === secureSig) return;
  secureSig = sig;
  profile.loadout.secure = secure;
  saveProfile();
}

function syncSafehouse(dt) {
  if (mode !== 'safe' || !world.safehouse || !profile) return;
  syncT -= dt;
  if (syncT > 0) return;
  syncT = 1;
  syncProfile(world, profile);
  saveProfile();
}

// 野外的裝彈台（0.57）：面前是裝彈台就打開做子彈的面板
function openReloader() {
  const p = world.player;
  if (world.safehouse || world.zm || shop.open || inv.open || !p || p.dead || p.downed || p.looting !== null) return;
  if (hasTeam(world, p) && downedMateNear(world, p)) return; // 旁邊有倒地的隊友：E 是扶他
  const t = findInteractable(world, p);
  if (t && t.kind === 'reloader') {
    shop.show('reload', t);
    if (profile || shop.mode === 'reload') shop.update(world, profile);
  }
}

// 安全屋裡按 E：商人、工作檯、出發的門
function handleUi(ev) {
  if (mode !== 'safe' || ev.id !== world.player.id || state !== 'playing') return;
  if (ev.ui === 'trader') shop.show('trade');
  else if (ev.ui === 'bench') shop.show('bench');
  else if (ev.ui === 'read') shop.show('read', ev.what);
  else if (ev.ui === 'exit') openDeploy();
}

// ---------- 出發 ----------

function gearText() {
  syncProfile(world, profile);
  return `身上的東西（價值 ${loadoutValue(profile.loadout).toLocaleString()} 元）會一起帶進去：撤離就帶回來，死了就沒了。倉庫裡的東西很安全。`;
}

function openDeploy() {
  if (state !== 'playing') return;
  deployOpened = true;
  document.querySelector('.deploy-guide').hidden = !settings.guide || settings.guideDeploy;
  openNetScreen('deploy');
}

// ---------- 選擇模式（0.73）：開始之後先選搜打撤、搶劫、殭屍；搶劫、殭屍有自己的畫面（不用走到安全屋的門口） ----------

let prepFromHeist = false; // 搶劫準備是從搶劫畫面打開的：關掉之後回到搶劫畫面
let prepFromTrain = false; // 1.0.0 機務段是從火車模式的畫面打開的：關掉之後回到火車模式的畫面
let trainStartSent = null; // 1.6.1 審查：自己（房長）在大廳送出去的「出發的時候」選擇（扣里程照這個算，不照房主送來的數字）
let trainPaidSeed = -1; // 1.6.1 審查：已經扣過里程的那一趟（一趟只扣一次）

function openModes() {
  if (!profile || mode !== 'safe' || !world.safehouse) return;
  cancelPendingJoin(); // 離開搶劫、殭屍的畫面：退出還在等的房間大廳
  shop.close();
  inv.closeAll();
  state = 'paused';
  const h = profile.heist;
  const lv = levelOf(h.xp);
  const r = loadRecords();
  menu.open('modes');
  menu.setModeStats({
    extract: `錢 ${profile.money.toLocaleString()} 元　倉庫 ${profile.stash.length} 件`,
    heist: `${lv.level} 級　贓款 ${h.cash.toLocaleString()} 元　成功 ${h.wins}/${h.runs} 場`,
    zombie: `最高紀錄　單人：${recordText(r.solo)}　合作：${recordText(r.coop)}`,
    train: '要 2 個人以上：連線清單的火車房間', // 0.76
  });
  setPlaying(false);
  input.releaseLock();
}

// 選了一個模式：搜打撤回到安全屋（走到門口出發）；搶劫、殭屍打開自己的畫面
function openModeScreen(m) {
  if (!profile || mode !== 'safe') return;
  if (m === 'extract') {
    resume();
    hud.toast('搜打撤：整理好裝備，走到出發的門按 E 選地圖', '#e8c84a', 3);
    return;
  }
  if (m !== 'heist' && m !== 'zombie' && m !== 'train') return;
  shop.close();
  if (m === 'train') showTrainMiles(); // 0.96 自己的里程
  openNetScreen(m);
}

// 搶劫畫面的單人難度（等級不夠的不能選）
function setSoloHeistDiff(d) {
  if (!profile) return;
  const i = cleanDiff(d);
  if (levelOf(profile.heist.xp).level < DIFFS[i].level) return;
  profile.heist.diff = i;
  saveProfile();
  renderDeploy();
}

// 結算畫面的「回到…」：搶劫、殭屍回到自己的畫面，其他的回安全屋
function afterRun() {
  const back = world.test ? null : world.hs ? 'heist' : world.zm?.train ? 'train' : world.zm ? 'zombie' : null; // 0.76 火車模式
  toSafehouse();
  if (back && mode === 'safe') openModeScreen(back);
}

// 有連線清單的畫面（出發、搶劫、殭屍）：打開、問一下這台電腦是不是開著伺服器、更新清單
function openNetScreen(name) {
  state = 'paused';
  menu.open(name);
  menu.setHostInfo(hosting ?? { running: false });
  // 重新整理過網頁：這台電腦可能還有房間開著，問一下
  if (!hosting) {
    api('/api/host').then((info) => {
      if (info && info.running && !hosting) {
        hosting = info;
        menu.setHostInfo(info);
        refreshServers();
      }
    }).catch(() => {});
  }
  menu.setDeployStatus('');
  setPlaying(false);
  input.releaseLock();
  renderDeploy();
  refreshServers();
}

function renderDeploy() {
  const m = menu.modeScreen ?? 'extract';
  const safe = mode === 'safe' && world.safehouse && profile;
  menu.setDeploy({ gear: m === 'extract' && safe ? gearText() : undefined, intel: m === 'extract' && safe ? intelText() : undefined, servers: serverList(), statuses: serverStatus, back: squadTicket, mode: m });
  if (m === 'zombie') showZombieBest();
  // 搶劫模式（0.64）：贓款、選的職業和槍（0.73：搶劫的畫面）
  if (m === 'heist' && profile) {
    const h = profile.heist;
    const lv = levelOf(h.xp);
    const free = lv.level - skillPoints(h.skills);
    const text = `搶劫：${lv.level} 級${lv.level < MAX_LEVEL ? `（${lv.into.toLocaleString()}/${lv.need.toLocaleString()}）` : ''}${free > 0 ? `　還有 ${free} 個技能點` : ''}　贓款 ${h.cash.toLocaleString()} 元　職業 ${CLASSES[h.pick.cls]?.name ?? ''}　帶 ${WEAPONS[h.pick.primary]?.name ?? ''}、${WEAPONS[h.pick.secondary]?.name ?? ''}、${h.pick.armor ? `${h.pick.armor} 級防彈衣` : '不穿防彈衣'}　成功 ${h.wins}/${h.runs} 場`;
    menu.setHeist({ text, diff: cleanDiff(h.diff), level: lv.level });
  }
}

// 伺服器清單：自己開的房間排第一個
function serverList() {
  const list = settings.servers.map((s) => ({ ...s }));
  if (hosting) list.unshift({ host: '127.0.0.1', code: hosting.code, own: true });
  return list;
}

async function refreshServers() {
  if (params.get('fakesv') === '1') return renderDeploy(); // 測試網址的假清單（0.73：搶劫、殭屍的畫面也看得到）
  const list = serverList();
  serverStatus = list.map(() => null);
  renderDeploy();
  const results = await Promise.all(list.map((s) => queryServer(s.host, NET_PORT, s.code)));
  if (!menu.modeScreen) return;
  serverStatus = results;
  renderDeploy();
}

function addServer() {
  const f = menu.addServerFields;
  const host = f.host.value.trim();
  const code = cleanCode(f.code.value);
  if (!/^[A-Za-z0-9.-]{1,253}$/.test(host)) return menu.setDeployStatus('請輸入伺服器的 IP（例如 192.168.1.23）', true);
  if (!code) return menu.setDeployStatus('房號是 6 位數字', true);
  if (!settings.servers.some((s) => s.host === host && s.code === code)) settings.servers.push({ host, code });
  saveSettings(settings);
  f.host.value = '';
  f.code.value = '';
  menu.setDeployStatus('');
  refreshServers();
}

function removeServer(i) {
  const list = serverList();
  const s = list[i];
  if (!s || s.own) return;
  settings.servers = settings.servers.filter((x) => !(x.host === s.host && x.code === s.code));
  saveSettings(settings);
  refreshServers();
}

// 伺服器的一張地圖：重置時間（裡面沒有活著的人才可以）
async function resetServerRoom(i, room) {
  const s = serverList()[i];
  if (!s || typeof room !== 'string') return;
  const r = await resetRoom(s.host, NET_PORT, s.code, room);
  menu.setDeployStatus(r.text || (r.ok ? '重新開始了' : '重置不了'), !r.ok);
  refreshServers();
}

// 在這台電腦開伺服器（0.52：一次開三張地圖和殭屍模式，朋友隨時可以加入）
async function openHost() {
  if (hosting) return refreshServers();
  menu.setHostInfo(null);
  try {
    const info = await api('/api/host', {});
    if (info.error || !info.running) throw new Error(info.error || '開房失敗');
    // 已經有房間了（例如重新整理過網頁）：照實顯示那個房間
    hosting = info;
    menu.setHostInfo(info);
    refreshServers();
  } catch (err) {
    hosting = null;
    menu.setHostInfo({ error: `開房失敗：${String(err.message || err).slice(0, 40)}` });
  }
}

// 結束這台電腦開的房間（裡面的人算撤離成功）
async function stopHost() {
  try {
    await api('/api/host/stop', {});
  } catch {
    // 已經關了
  }
  hosting = null;
  menu.setHostInfo({ running: false });
  refreshServers();
}

// 出發前：存檔標記「在一局裡」並備份（當機、關掉遊戲都算沒撤離）
async function beginRaid() {
  syncProfile(world, profile);
  departInsurance(profile); // 保了險的東西（出發時的樣子）
  profile.inRaid = true;
  profile.stats.raids++;
  secureSig = JSON.stringify(profile.loadout.secure ?? []);
  raidKills = 0;
  raidStartMs = performance.now();
  await saveProfile(true);
  backupProfile();
}

// 單人的種子：先擲好存起來（情報桌在出發前就看得到這一局哪些撤離點會開；重新整理網頁也不會變）
function randomSeed() {
  return (crypto.getRandomValues(new Uint32Array(1))[0] & 0x7fffffff) || 1;
}
function soloSeed() {
  if (!profile.nextSeed) {
    profile.nextSeed = randomSeed();
    saveProfile();
  }
  return profile.nextSeed;
}

// 出發畫面：情報桌告訴你這一局隨機的撤離點開不開（單人）
function intelText() {
  const u = UPGRADES.intel;
  if (upgradeBonus(profile.upgrades, 'intel') <= 0) return `蓋了${u.name}（工作檯的「升級安全屋」），出發前就知道隨機的撤離點這一局開不開`;
  const seed = soloSeed();
  const maps = MAP_IDS.map((id) => `${MAPS[id].name}：${previewExtracts(seed, id).map((e) => `${e.id} ${e.name}${e.open ? '會開' : '不開'}`).join('、')}`);
  return `${u.name}（單人）：${maps.join('　')}`;
}

async function startSoloRaid(mapId) {
  cancelPendingJoin();
  const seed = soloSeed();
  profile.nextSeed = randomSeed(); // 下一局的種子（beginRaid 會存檔）
  await beginRaid();
  world = createWorld(seed, null, { loadout: profile.loadout, upgrades: profile.upgrades, map: mapId });
  // 看地圖用：網址加 ?spawn=S3 指定出生點（見 src/data/raid.js、raid_mine.js）
  const pick = world.mapDef.spawns.find((sp) => sp.id === params.get('spawn'));
  if (pick) {
    world.player.x = world.player.px = pick.x + 0.5;
    world.player.y = world.player.py = pick.y + 0.5;
  }
  enterRaid('solo');
}

// ---------- 殭屍模式（和主遊戲完全分開：不標記「在一局裡」、不動身上的裝備，存檔不會變） ----------

async function startZombies() {
  if (mode !== 'safe' || !profile) return;
  cancelPendingJoin();
  if (net) return; // 加入連線的回應已經到了：正在進那一局
  syncProfile(world, profile); // 安全屋裡的東西先存起來（出發的時候本來就會存）
  await saveProfile(true);
  if (net || mode !== 'safe') return; // 存檔的時候進了別的地方
  world = createWorld(randomSeed(), null, { map: ZOMBIE_MAP });
  zombieStart();
  enterRaid('solo');
}

function zombieStart() {
  raidKills = 0;
  zombieEndAt = 0;
  zombieRecorded = false;
  if (world.zm?.train) hud.toast('火車模式：守住生活車廂和平車，撐過這一大波。窗戶按住 E 釘木板（一片用一塊，全隊共用），子彈打完就沒了，刀要用起來', '#f0a070', 7);
  else hud.toast('殭屍模式：窗戶按住 E 修，牆上的槍、神秘箱、堵住的門都是花分數', '#e8c84a', 5);
}

// 火車模式（0.76）：一定要 2 個人以上（伺服器的房間）；單人只有測試網址 ?autotest&train=1 會叫這裡
async function startTrainSolo() {
  if (mode !== 'safe' || !profile) return;
  cancelPendingJoin();
  if (net) return;
  // 測試網址：tcol=第幾欄（tseed 路線圖的種子、tgap 霧還差幾站）：從這一趟的那一站開始（走過的路照第一條連線）
  let run = null;
  if (params.has('tcol')) {
    run = newRun(params.has('tseed') ? Number(params.get('tseed')) : 7);
    run.seg = params.has('tseg') ? Math.max(1, Math.min(3, Number(params.get('tseg')) || 1)) : 1; // 1.7.1 照 tseg 的那一段
    const m = routeMap(run.seed, run.seg);
    const col = Math.max(0, Math.min(m.cols.length - 1, Number(params.get('tcol')) || 0));
    for (let c = 0; c < col; c++) run.path.push(m.links[c][run.path[c]][0][0]);
    Object.assign(run, { col, node: run.path[col], station: col, mist: col - (params.has('tgap') ? Number(params.get('tgap')) : 3) });
  }
  // 0.79 測試網址：tloot=1 從一個搜刮站開始（找第一張第 2 欄有搜刮站的路線圖）；0.81 ttrade=1 商人
  const want = params.get('tloot') === '1' ? 'loot' : params.get('ttrade') === '1' ? 'trade' : params.get('tevent') === '1' ? 'event' : params.get('telite') === '1' ? 'elite' : params.get('tdepot') === '1' ? 'depot' : params.get('twreck') === '1' ? 'wreck' : null; // 1.29.0 twreck=1 殘骸 // 0.97 tdepot=1 機廠 // 0.82 tevent=1 事件；0.83 telite=1 精英
  if (want === 'depot') {
    // 1.17.0 機廠：終點前一欄的補給站
    const m = routeMap(7);
    const col = ROUTE.cols - 2;
    const node = Math.max(0, m.cols[col].findIndex((n) => n.type === 'supply'));
    run = { ...newRun(7), col, node, path: [...Array(col).fill(0), node], station: col, mist: col - 3 };
  } else if (want) {
    for (let seed = 1; seed < 999 && !run; seed++) {
      const m = routeMap(seed);
      // 第 2 欄找不到就往後找（精英第 3 欄才有）：走過的路照每一站的第一條連線
      const path = [0];
      for (let c = 1; c <= 4 && !run; c++) {
        const hit = m.links[c - 1][path[c - 1]].find(([j]) => m.cols[c][j].type === want);
        if (hit && c >= 2 && !isNight(c, want)) run = { ...newRun(seed), col: c, node: hit[0], path: [...path, hit[0]], station: c, mist: c - 3 }; // 晚上的那幾欄跳過（畫面太暗）
        path.push(m.links[c - 1][path[c - 1]][0][0]);
      }
    }
  }
  // 0.78 測試網址：tdrive=檔位（0 慢、1 中、2 快）：從開車的那一段開始（開往下一欄的第一站）
  if (params.has('tdrive')) {
    run ??= newRun(params.has('tseed') ? Number(params.get('tseed')) : 7);
    const to = nextChoices(run)[0];
    run.drive = { to: to.node, cost: to.cost, gear: Math.max(0, Math.min(2, Number(params.get('tdrive')) || 0)) };
  }
  // 1.10.0 測試網址：tdrive=1&tdsec=tunnel（或 bridge）開車的時候一開始就在隧道、長橋上；troof=N 車頂多 N 隻殭屍
  // 1.3.0 測試網址：tstart=add:med（加掛哪一種）或 up:living（升級生活車廂、平車 flat）出發的時候加的
  if (params.has('tstart')) {
    run ??= newRun(params.has('tseed') ? Number(params.get('tseed')) : 7);
    const [k, id] = params.get('tstart').split(':');
    startRun(run, cleanStart({ k, id }));
  }
  // 1.8.0 測試網址：trwd=ammo（camp、bag、med、parts、coal、wood、tammo）開出那一種獎勵關卡的未知
  if (params.has('trwd')) {
    const want = params.get('trwd');
    for (let seed = 1; seed < 20000 && !run; seed++) {
      const m = routeMap(seed);
      for (let c = 2; c < m.cols.length - 1 && !run; c++) {
        for (let j = 0; j < m.cols[c].length && !run; j++) {
          if (m.cols[c][j].type !== 'mystery') continue;
          const r = { ...newRun(seed), col: c, node: j, path: [...Array(c).fill(0), j], station: c, mist: c - 4 };
          if (stationOf(r).reward === want) run = r;
        }
      }
    }
  }
  // 1.4.0 測試網址：tseg=第幾段（1～3）
  if (params.has('tseg')) {
    run ??= newRun(params.has('tseed') ? Number(params.get('tseed')) : 7);
    run.seg = Math.max(1, Math.min(3, Number(params.get('tseg')) || 1));
  }
  // 1.2.0 測試網址：tfog=霧濃度（0～10）
  // 1.43.0 測試網址：tbps=hmg,sniper 這一趟蓋得了的藍圖
  if (params.has('tbps')) {
    run ??= newRun(params.has('tseed') ? Number(params.get('tseed')) : 7);
    run.bps = cleanBps(params.get('tbps').split(','));
  }
  if (params.has('tfog')) {
    run ??= newRun(params.has('tseed') ? Number(params.get('tseed')) : 7);
    run.fog = cleanFog(Number(params.get('tfog')));
  }
  // 1.1.0 測試網址：tloco=diesel（light、armored、crane、plow）這一趟的車頭
  if (params.has('tloco')) {
    run ??= newRun(params.has('tseed') ? Number(params.get('tseed')) : 7);
    run.loco = locoId(params.get('tloco'));
    run.boiler = boilerMax(run);
  }
  // 0.98 測試網址：tcars=store（逗號分開）一開始就加掛了這幾節車廂；tstore=1 置物櫃裡先放一些東西
  if (params.has('tcars')) {
    run ??= newRun(params.has('tseed') ? Number(params.get('tseed')) : 7);
    run.cars = params.get('tcars').split(',');
  }
  // 1.34.0 測試網址：tflatx=1 一開始就裝了平車擴充（多兩個砲塔座：要在蓋世界之前，tlups 是蓋好之後才改）
  if (params.get('tflatx') === '1') {
    run ??= newRun(params.has('tseed') ? Number(params.get('tseed')) : 7);
    run.lups = [...new Set([...(run.lups ?? []), 'flatx'])];
  }
  // 0.86 測試網址：tsite=village／factory／coal／depot 指定哪一種搜刮站（配 tloot=1）
  let wseed = randomSeed();
  const tvar = params.has('tvar') ? Number(params.get('tvar')) || 0 : null; // 1.41.0 tvar=1：B 擺法（0：原本的）
  if (params.has('tsite') && LOOT_SITES.some((q) => q.id === params.get('tsite'))) for (wseed = 1; (lootSiteOf(wseed, run?.seg ?? 1).id !== params.get('tsite') || (tvar !== null && lootVariantOf(wseed, params.get('tsite')) !== tvar)) && wseed < 5000; wseed++); // 1.30.0 照這一段（配 tseg）
  // 1.30.0 tstation=street（車站的種類，配 tcol 到戰鬥站、tseg=2 市區線）
  if (params.has('tstation') && STATION_SITES.some((q) => q.id === params.get('tstation'))) for (wseed = 1; (stationSiteOf(wseed, run?.seg ?? 1).id !== params.get('tstation') || (tvar !== null && variantOf(wseed, params.get('tstation')) !== tvar)) && wseed < 5000; wseed++);
  // 1.0.0 測試網址：ttal=3,3,3,3（生命、耐力、搜刮、背包幾級；沒寫：照存檔）
  const tl = params.has('ttal') ? params.get('ttal').split(',').map(Number) : null;
  const tal = tl ? Object.fromEntries(TALENT_IDS.map((id, i) => [id, tl[i] || 0])) : profile?.train?.tal;
  world = createWorld(wseed, null, { map: TRAIN_MAP, tal, ...(run ? { run } : {}) });
  const locker = params.get('tstore') === '1' ? lockerOf(world) : null;
  if (locker) for (const [id, n] of [['med_bandage', 3], ['shotgun_pump', 1], ['ammo_12g', 24], ['loot_cloth', 4]]) {
    locker.items.push(makeItem(world, id, n));
    locker.revealed = locker.items.length;
  }
  zombieStart();
  enterRaid('solo');
}

// 火車模式（0.77）：開到下一站了（新的世界）：畫面、介面跟著換
function onTrainStation() {
  zombieWatching = false; // 換了世界：死掉的人重新請房主讓他看隊友（房主那邊也清掉了）
  renderer.setWorld(world);
  hud.setWorld(world);
  hud.reset();
  trainUi.reset();
  const st = world.zm?.train?.station;
  const D = world.zm?.train?.drive;
  if (D) {
    // 0.78 開車了
    const g = gearOf(world.zm.train);
    if (D.horde) hud.toast(`屍潮！鐵軌上都是殭屍，只能慢慢開到${D.toName}（大約 ${Math.ceil(driveLeft(world.zm.train))} 秒）　F 把扒窗戶的殭屍踹下去`, '#ff7a60', 6);
    else hud.toast(`開車了：開往${D.toName}（${g.name}速，大約 ${Math.ceil(driveLeft(world.zm.train))} 秒）　F 把扒窗戶的殭屍踹下去　平車前面的拉桿按 E 換檔`, '#f0c070', 6);
  } else if (world.zm?.train?.shop) hud.toast(`商人：${st.name}　流動商人的火車停在旁邊，用零件買東西（M 打開）；買完投票選下一站`, '#f0c070', 5);
  else if (world.zm?.train?.event) hud.toast('事件！大家一起投票決定怎麼做（M 打開）', '#f0c070', 4);
  else if (world.zm?.train?.rwd) hud.toast(`未知：原來是獎勵關卡（${REWARD_STAGE_INFO[world.zm.train.rwd.k]?.name ?? ''}）！這裡沒有殭屍：從車門下車（每一節車廂上下各一扇），打開生活車廂下面那節被丟下的車廂（E）。大家都回到車上才開車`, '#7af098', 7); // 1.8.0
  else if (world.zm?.train?.loot) hud.toast(`${world.zm.train.station?.wreck ? '殘骸' : '搜刮站'}（${[...LOOT_SITES, WRECK_SITE].find((q) => q.id === world.zm.train.lootMap?.site)?.name ?? ''}）：${st.name}　下車才開始倒數，${LOOT_STATION.time} 秒後屍潮就來（汽笛響了快回來）。車門在每一節車廂的上下兩邊（E 開）；搜完大家都回到車上才能投票選下一站。煤袋、木板帶回車上就放下`, '#f0c070', 7);
  else if (st?.type === 'horde') hud.toast(`撐過屍潮了！在${st.name}喘口氣：每個人選一個獎勵，再投票選下一站`, '#7af098', 5);
  else if (st) hud.toast(`到站了：${st.name}（${st.mystery ? `未知：原來是${nodeName(st.type)}` : st.fogzone ? '霧區：守住了獎勵加倍' : nodeName(st.type)}）${st.misty ? '　在霧裡：殭屍多三成' : ''}${st.night ? '　天黑了：看得比較近，殭屍多兩成' : ''}`, st.misty || st.night ? '#ff9a70' : '#f0a070', 4);
  if (state === 'playing' && !world.player.dead) input.requestLock();
}

// 單人測試的換站（連線的時候是房主換：net/host.js 的 nextStation）：照名字帶著東西，死掉的人醒來
function localNextStation() {
  const old = world;
  const run = nextWorldRun(old); // 0.78：站 → 開車 → 下一站
  const dropped = leftBehind(old, old.player); // 0.79 搜刮站：開車的時候不在車上
  world = createWorld(stationSeed(run), null, { map: TRAIN_MAP, run, players: 0 });
  world.player = addPlayer(world, { name: old.player.name, tal: old.player.tal, trainRec: { ...swapRec(old.player, run), ...(dropped ? { dead: true } : {}) } });
  placeAt(world, world.player, keepSpot(old.player, old)); // 站在原地（0.98 加掛了車廂：在駕駛室的跟著往前移）
  world.events.length = 0;
  if (dropped) world.events.push({ type: 'tleft', id: world.player.id });
  onTrainStation();
}

// 離開殭屍模式：直接回安全屋（存檔本來就沒動）
function quitZombies() {
  if (!world.zm) return;
  const train = Boolean(world.zm.train);
  if (net) {
    net.leave();
    net = null;
  }
  toSafehouse(train ? '離開了火車模式' : '離開了殭屍模式');
  openModeScreen(train ? 'train' : 'zombie');
}

// ---------- 搶劫模式（0.64，和主遊戲完全分開：不標記「在一局裡」、不動身上的裝備；贓款、武器庫存在存檔的 heist） ----------

async function startHeist(mapId) {
  if (mode !== 'safe' || !profile || !HEIST_MAPS.includes(mapId)) return;
  cancelPendingJoin();
  if (net) return; // 加入連線的回應已經到了：正在進那一局
  syncProfile(world, profile); // 安全屋裡的東西先存起來
  await saveProfile(true);
  if (net || mode !== 'safe') return;
  world = createWorld(randomSeed(), null, { map: mapId, heist: heistLoadout(profile.heist) });
  setHeistDiff(world, profile.heist.diff); // 0.67：搶劫準備選的難度
  heistStart();
  enterRaid('solo');
}

function heistStart() {
  raidKills = 0;
  heistEndAt = 0;
  heistPaid = false;
  hud.toast(`搶劫：${HEIST_LAYOUTS[world.mapId]?.name ?? ''}　${world.hs.diff ? `難度：${DIFFS[world.hs.diff].name}　` : ''}沒戴面具只是客人，M 戴上面具才能動手（被看到、被拍到、槍聲就會響警報）。搬夠 ${world.hs.minBags} 袋到逃亡車旁邊就能走（B 放部署物、E 撿袋子、G 丟袋子）`, '#e8c84a', 7);
}

// 安全屋的搶劫準備：職業、武器庫（贓款買槍、防彈衣）
function openHeistPrep() {
  if (mode !== 'safe' || !profile) return;
  prepFromHeist = menu.current === 'heist';
  resume();
  shop.show('heist');
  shop.update(world, profile);
}

// 1.0.0 火車模式的機務段：用自己的里程學天賦（改的是存檔的 profile.train，安全屋每秒存檔）
function openTrainDepot() {
  if (mode !== 'safe' || !profile) return;
  prepFromTrain = menu.current === 'train';
  resume();
  shop.show('tdepot');
  shop.update(world, profile);
}

// 離開搶劫：直接回安全屋（沒有錢）
function quitHeist() {
  if (!world.hs) return;
  if (world.player.result) return showHeistEnd(); // 已經結束了（上車了、失敗了）：照樣結算
  if (net) {
    net.leave();
    net = null;
  }
  toSafehouse('離開了搶劫（這一場沒有錢）');
  openModeScreen('heist');
}

// 搶劫結束（成功、失敗、連線結束）：結算畫面，贓款存進存檔（只算一次）
function showHeistEnd() {
  state = 'dead';
  const p = world.player;
  const o = p.result ?? {};
  for (const b of document.querySelectorAll('.spectate-btn')) b.hidden = true;
  menu.setDeath('', '', '', o.title || '搶劫結束', o.reason || '');
  menu.setBackLabel(world.test ? '回到安全屋' : '回到搶劫');
  renderHeistStats(menu.screens.get('death'), o.stats ?? null, o.won === true, Number.isInteger(o.pay) ? o.pay : 0, p.id); // 0.68 結算的統計
  if (profile && !heistPaid && !world.test) {
    heistPaid = true;
    const pay = Number.isInteger(o.pay) && o.pay > 0 ? Math.min(o.pay, 1e8) : 0;
    const xp = Number.isInteger(o.xp) && o.xp > 0 ? Math.min(o.xp, 1e6) : 0; // 0.65：經驗值
    const h = profile.heist;
    const before = levelOf(h.xp).level;
    h.cash = Math.min(1e9, h.cash + pay);
    h.xp = Math.min(1e9, h.xp + xp);
    h.runs++;
    if (o.won) h.wins++;
    h.best = Math.max(h.best, pay);
    saveProfile(true);
    const lv = levelOf(h.xp);
    const up = lv.level > before ? `　升到 ${lv.level} 級！多了 ${lv.level - before} 個技能點` : '';
    menu.setDeathNote(`${pay ? `贓款 +${pay.toLocaleString()} 元（現在 ${h.cash.toLocaleString()} 元）` : `這一場沒有贓款（現在 ${h.cash.toLocaleString()} 元）`}　經驗 +${xp.toLocaleString()}${up}　到搶劫畫面的「搶劫準備」買槍、學技能`, pay || up ? '#ffd24a' : '#bfb8a6');
  }
  menu.open('death');
  hud.setVisible(false);
  setPlaying(false);
  input.releaseLock();
}

// ---------- 測試房間（要密碼；只在這台電腦上跑，不標記「在一局裡」，存檔不會變。src/sim/testroom.js） ----------

let testUnlocked = false; // 這次打開遊戲輸入過密碼了（重新整理網頁要再輸入一次）
let testQuick = null; // 測試房間裡的快捷欄（進去時照存檔的；裡面改了不會存回去）

// 現在的快捷欄
function quickbar() {
  if (mode === 'test') return testQuick;
  return profile ? profile.quickbar : null;
}

// 出發畫面的「測試房間」：還沒輸入過密碼先問密碼；測試房間裡（暫停選單、殭屍模式的結算）：重新開始一間
function openTestRoom() {
  if (mode === 'test') return startTestRoom();
  if (mode !== 'safe' || !profile) return;
  if (testUnlocked) return startTestRoom();
  menu.setTestStatus('');
  const box = document.querySelector('.test-pw');
  if (box) box.value = '';
  menu.push('testpw');
  box?.focus();
}

function tryTestPassword() {
  const box = document.querySelector('.test-pw');
  if (!testPassword(box ? box.value : '')) {
    menu.setTestStatus('密碼不對');
    sound.ui('err');
    box?.select();
    return;
  }
  testUnlocked = true;
  if (box) box.value = '';
  startTestRoom();
}
document.querySelector('.test-pw')?.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  e.preventDefault();
  tryTestPassword();
});

// 帶著身上的裝備進去（和出發一樣）；裡面拿到、用掉、死掉都不會存回去
async function startTestRoom() {
  if ((mode !== 'safe' && mode !== 'test') || !profile) return;
  cancelPendingJoin();
  if (net) return; // 加入連線的回應已經到了：正在進那一局
  if (mode === 'safe') {
    testQuick = [...profile.quickbar];
    if (world.safehouse) {
      syncProfile(world, profile); // 安全屋裡的東西先存起來（出發的時候本來就會存）
      await saveProfile(true);
    }
    if (net || mode !== 'safe') return; // 存檔的時候進了別的地方
  }
  world = createTestRoom(randomSeed(), { loadout: profile.loadout, upgrades: profile.upgrades });
  enterRaid('test');
  hud.toast('測試房間：P 打開測試面板（東西帶不出去，存檔不會變）', '#8ad4f8', 5);
}

// 測試面板的「殭屍模式」：從第幾回合、幾分開始（不記最高紀錄）
function startTestZombies(opt) {
  if (mode !== 'test' || !world.test) return;
  shop.close();
  world = createTestZombies(randomSeed(), opt);
  zombieStart();
  enterRaid('test');
  hud.toast('殭屍模式的測試：P 打開測試面板（不記最高紀錄）', '#8ad4f8', 5);
}

function quitTest() {
  if (mode !== 'test') return;
  toSafehouse('離開了測試房間');
  openModes(); // 0.73：測試房間是從選擇模式進去的
}

// 暫停選單的「測試面板」：先打開面板再回到遊戲（面板開著就不會鎖滑鼠）
function openTestPanel() {
  if (mode !== 'test' || !world.test || world.player.dead) return;
  shop.show('test', world);
  resume();
}

// 測試房間裡死了：在出生點重來（帶進來的裝備；屍體留在原地）
function testRespawn() {
  respawnTester(world, { loadout: profile?.loadout, upgrades: profile?.upgrades });
  hud.toast('重來了：屍體在原地，東西可以去撿回來', '#8ad4f8', 2.5);
}

// 殭屍模式結束（全滅、撐過最後一回合、連線結束）：結算畫面，記最高紀錄（存在這個瀏覽器裡，和存檔分開）
function showZombieEnd() {
  state = 'dead';
  const o = world.over ?? {};
  const train = Boolean(world.zm?.train); // 0.76 火車模式：沒有最高紀錄
  for (const b of document.querySelectorAll('.spectate-btn')) b.hidden = true;
  menu.setDeath('', '', '', o.title || (train ? '火車模式結束' : '殭屍模式結束'), o.reason || '');
  menu.setBackLabel(world.test ? '回到安全屋' : train ? '回到火車模式' : '回到殭屍模式');
  const zm = world.zm;
  // 0.96 火車模式：這一趟拿到的里程、跑了幾趟、通關幾次
  if (train && !zombieRecorded && !world.test) {
    zombieRecorded = true;
    const won = zm.over ? zm.over.won === true : zm.overWon === 1;
    let fogOpened = 0; // 1.6.1 審查：這一趟真的開了下一級的霧濃度才寫
    if (profile && !params.has('autotest')) {
      profile.train ??= { miles: 0, runs: 0, cleared: 0 };
      const seed = world.zm.train.run?.seed ?? -1; // 0.97.1 同一趟只算一次（斷線再回來不會多算）
      if (profile.train.lastSeed !== seed) {
        profile.train.lastSeed = seed;
        profile.train.runs++;
      }
      if (won && profile.train.wonSeed !== seed) {
        profile.train.wonSeed = seed;
        profile.train.cleared++;
        const before = cleanFog(profile.train.fogMax);
        profile.train.fogMax = Math.max(before, Math.min(FOG.max, fogLv(world.zm.train.run) + 1)); // 1.2.0 通關一次開下一級的霧濃度
        if (profile.train.fogMax > before) fogOpened = profile.train.fogMax;
      }
      saveProfile();
    }
    const got = trainMilesSeed === world.zm.train.run?.seed ? trainMiles : 0; // 這一趟的（沒拿到：0）
    const fog = fogLv(world.zm.train.run); // 1.2.0 霧濃度
    const fogNote = fog ? `霧濃度 ${fog} 級（里程多 ${fog} 成）` : '';
    const fogOpen = fogOpened ? `　開了霧濃度 ${fogOpened} 級（房長在大廳選）` : '';
    menu.setDeathNote(`這一趟拿到 ${got} 里程${fogNote ? `、${fogNote}` : ''}（一共 ${profile?.train?.miles ?? got}）：在機務段學天賦、解鎖車頭${fogOpen}`, '#c8b8ff');
    showTrainMiles();
  }
  if (zm && !train && !zombieRecorded && !world.test) { // 測試房間的殭屍模式不記
    zombieRecorded = true;
    const won = zm.over ? zm.over.won === true : zm.overWon === 1;
    const { rec, isNew } = recordZombieGame({ coop: mode === 'net', round: zm.round, kills: world.player.zkills ?? 0, won });
    menu.setDeathNote(`${isNew ? '新紀錄！' : '最高紀錄'}（${mode === 'net' ? '合作' : '單人'}）：${recordText(rec)}`, isNew ? '#ffd24a' : '#bfb8a6');
    showZombieBest();
  }
  menu.open('death');
  hud.setVisible(false);
  setPlaying(false);
  input.releaseLock();
}

// 出發畫面的殭屍模式按鈕下面：單人、合作的最高紀錄
// 0.96 火車模式的畫面：自己的里程
function showTrainMiles() {
  const el = document.querySelector('.train-miles');
  if (!el) return;
  const t = profile?.train ?? { miles: 0, runs: 0, cleared: 0 };
  el.textContent = `你的里程：${t.miles}　跑了 ${t.runs} 趟、通關 ${t.cleared} 次（里程在機務段學天賦、解鎖車頭）`;
}

function showZombieBest() {
  const el = document.querySelector('.zombie-best');
  if (!el) return;
  const r = loadRecords();
  el.textContent = `殭屍模式的最高紀錄　單人：${recordText(r.solo)}　合作：${recordText(r.coop)}`;
}
showZombieBest();

function enterRaid(m, roomText = '') {
  mode = m;
  world.intel = world.zm || world.hs ? 0 : upgradeBonus(profile.upgrades, 'intel'); // 情報桌：小地圖標出保險箱（2 級再標武器箱、藏匿點）
  renderer.setWorld(world);
  hud.setWorld(world);
  hud.reset();
  menu.setMode(m, roomText, Boolean(world.zm), Boolean(world.hs));
  shop.close();
  state = 'playing';
  menu.close();
  hud.setVisible(true);
  sound.start();
  setPlaying(true);
  input.requestLock(false); // 新的一局不沿用上一局的準星
}

// ---------- 區網連線的一局 ----------

// 組隊房間（大廳）的裝備保險（0.51）：身上的槍、近戰武器、防彈衣、頭盔、背包。殭屍模式不用（裝備帶不進去）
function lobbyInsBox(l) {
  if (!l || !profile || !world.safehouse || mode !== 'safe' || MAPS[l.map]?.zombies || MAPS[l.map]?.heist) return null; // 搶劫模式也帶不進裝備
  const p = world.player;
  const locked = lobbyInsLocked(l);
  const box = document.createElement('div');
  box.className = 'lobby-ins';
  const n = insuredCount(p);
  const max = insMax(profile);
  const head = document.createElement('div');
  head.className = 'lobby-ins-title';
  head.textContent = `裝備保險（${n}/${max}）　你的錢 ${profile.money.toLocaleString()} 元：死掉、失蹤時送回來（被別人撿走就回不來），只保這一局`;
  box.append(head);
  const items = carried(p).filter(insurable);
  for (const it of items) {
    const row = document.createElement('div');
    row.className = 'lobby-ins-row';
    const name = document.createElement('span');
    name.textContent = ITEMS[it.id].name;
    name.style.color = RARITY[ITEMS[it.id].rarity].color;
    const b = document.createElement('button');
    b.className = 'small';
    b.dataset.action = it.ins ? 'lobbyUnins' : 'lobbyIns';
    b.dataset.uid = String(it.uid);
    const cost = premium(it, profile).toLocaleString();
    b.textContent = it.ins ? `取消（退 ${cost} 元）` : `保險 ${cost} 元`;
    b.disabled = locked || (!it.ins && n >= max);
    row.append(name, b);
    box.append(row);
  }
  if (!items.length) {
    const none = document.createElement('div');
    none.className = 'lobby-note';
    none.textContent = '身上沒有可以保險的東西';
    box.append(none);
  }
  if (locked && items.length) {
    const note = document.createElement('div');
    note.className = 'lobby-note';
    note.textContent = '準備好了就不能改保險（要改先按「取消準備」）';
    box.append(note);
  }
  return box;
}

// 準備好了（不是隊長）：保險不能改（改了的裝備可能比隊長按開始晚送到）
function lobbyInsLocked(l) {
  const me = l.players.find((q) => q.you);
  return Boolean(me && me.ready && !(l.lead && l.isHost));
}

function lobbyInsure(on, uid) {
  if (!net || !net.lobby || net.world || !profile || !world.safehouse || lobbyInsLocked(net.lobby)) return;
  const err = on ? insure(world, profile, uid) : uninsure(world, profile, uid);
  menu.setDeployStatus(err ?? (on ? '保好了：這一局死掉、失蹤會送回來（被別人撿走就沒有）' : '取消了，保費退還'), Boolean(err));
  sound.ui(err ? 'err' : 'ok');
  if (err) return;
  syncProfile(world, profile);
  saveProfile();
  net.setGear(profile.loadout); // 帶進去的裝備（有保險的記號）
  menu.setLobby(net.lobby, lobbyInsBox(net.lobby), heistLevel(), cleanLocos(profile?.train?.locos), cleanFog(profile?.train?.fogMax), profile?.train?.miles ?? 0);
}

// 搶劫的等級（大廳裡房長選難度：等級不夠的不能選）
function heistLevel() {
  return profile ? levelOf(profile.heist.xp).level : 0;
}

// 還在「連線中…」的加入：取消（回安全屋、改玩單人時）
function cancelPendingJoin() {
  if (net && !net.world) {
    net.leave();
    net = null;
    joinSeq++;
    menu.setDeployStatus('');
  }
  if (!net) menu.setLobby(null); // 0.73：大廳的畫面一定清掉（斷線、回標題之後不會卡在空的大廳）
}

// room：伺服器的哪一間（forest、mine、city、asylum）；squad：一般地圖選「組隊」（先進組隊房間）；back：組隊死掉了，回到這一局（0.63）
function joinServer(i, room = null, squad = false, back = false) {
  const s = serverList()[i];
  if (!s || mode !== 'safe') return;
  const rejoin = back && squadTicket && squadTicket.host === s.host && squadTicket.room === room ? squadTicket.key : null;
  if (back && !rejoin) {
    // 回隊證已經不能用了（被拒絕過）：不要變成單人進去
    renderDeploy();
    menu.setDeployStatus('回不了隊伍：這一局的隊伍已經不在了', true);
    return;
  }
  syncProfile(world, profile);
  if (net) net.leave();
  trainStartSent = null; // 1.6.1 審查：換了房間：之前選的不算
  const token = ++joinSeq;
  const c = new NetClient({ host: s.host, port: NET_PORT, code: s.code, name: settings.name || '玩家', loadout: profile.loadout, upgrades: profile.upgrades, hostKey: s.own && hosting ? hosting.hostKey : undefined, room: typeof room === 'string' ? room : null, squad, rejoin, heist: heistLoadout(profile.heist), ...(room === TRAIN_MAP ? { tal: cleanTal(profile.train?.tal), locos: cleanLocos(profile.train?.locos), bps: cleanBps(profile.train?.bps), fogMax: cleanFog(profile.train?.fogMax), ups: cleanUps(profile.train?.ups), miles: profile.train?.miles ?? 0 } : {}) }); // 1.3.0 ups：出發升級；miles：房長出發的時候花 // 1.0.0 tal：機務段的天賦；1.1.0 locos：解鎖的車頭（房長選車頭）
  net = c;
  menu.setDeployStatus('連線中…');
  c.onReject = (text) => {
    menu.setLobby(null);
    if (rejoin && text.startsWith('回不了隊伍')) {
      squadTicket = null; // 回隊證不能用了：按鈕拿掉
      renderDeploy();
    }
    menu.setDeployStatus(text, true);
  };
  // 大廳：等大家準備好、房主按開始
  c.onLobby = (l) => {
    if (net !== c) return;
    if (!c.lobbyShown) menu.setDeployStatus(''); // 第一次進大廳：「連線中…」拿掉（之後的保險訊息留著）
    c.lobbyShown = true;
    if (l.lead && l.isHost) trainStartSent = l.start ?? null; // 1.7.1 審查：自己是房長、房主確認過的選擇（扣里程照這個）
    menu.setLobby(l, lobbyInsBox(l), heistLevel(), cleanLocos(profile?.train?.locos), cleanFog(profile?.train?.fogMax), profile?.train?.miles ?? 0);
  };
  c.onWelcome = async (w) => {
    // 已經不在出發畫面了（回安全屋、改玩單人）：不進去
    if (net !== c || mode !== 'safe') {
      c.leave();
      return;
    }
    menu.setLobby(null);
    // 火車模式（0.77）：換站（房主換了世界）
    c.onStation = (w) => {
      if (net !== c || mode !== 'net') return;
      world = w;
      onTrainStation();
    };
    // 殭屍模式（0.76 火車模式也是）：不算出發（存檔不標記、裝備不會少），安全屋的東西先存起來
    if (w.zm) {
      await saveProfile(true);
      if (net !== c) return;
      world = c.world ?? w; // 0.77 火車模式：存檔的時候剛好換站了：用新的那一站
      zombieStart();
      const what = w.zm.train ? `火車模式：${MAPS[w.mapId]?.name ?? ''}` : '殭屍模式';
      enterRaid('net', hosting ? `${what}　你是房主　房號 ${hosting.code}　IP ${hosting.ips.join(' 或 ')}` : `${what}：連線中，遊戲不會暫停`);
      return;
    }
    // 搶劫模式（0.64）：一樣不算出發（存檔不標記、身上的裝備不會少）
    if (w.hs) {
      await saveProfile(true);
      if (net !== c) return;
      world = w;
      heistStart();
      enterRaid('net', `${MAPS[w.mapId]?.name ?? '搶劫'}　${hosting ? `你是房主　房號 ${hosting.code}　IP ${hosting.ips.join(' 或 ')}` : '連線中，遊戲不會暫停'}`);
      return;
    }
    await beginRaid();
    // 存檔的時候連線已經斷了（或又按了一次加入）：當作沒出發
    if (net !== c) {
      if (joinSeq === token) {
        profile.inRaid = false;
        await saveProfile(true);
      }
      return;
    }
    world = w;
    if (w.rejoinKey) squadTicket = { host: s.host, room: typeof room === 'string' ? room : null, raid: w.raidNo, key: w.rejoinKey }; // 組隊：死掉之後可以回到這一局
    if (rejoin) hud.toast('回到隊伍了：你在隊友旁邊', '#8ad4f8', 3);
    else if (w.coop) hud.toast('合作模式：同一間房的人都是隊友（打到隊友傷害減半，小地圖上和衣服同色的點是隊友）', '#8ad4f8', 4);
    else if (w.squad) hud.toast('組隊：同一隊的是隊友（打到隊友傷害減半、可以扶、小地圖上看得到），其他人都是敵人', '#8ad4f8', 4);
    enterRaid('net', hosting ? `你是房主　房號 ${hosting.code}　IP ${hosting.ips.join(' 或 ')}　連線中遊戲不會暫停` : '連線中：遊戲不會暫停');
  };
  c.onEnd = ({ reason, rejected, insBack }) => {
    if (net === c) onNetEnd(reason, rejected, insBack, c.endRes ?? null);
  };
  c.connect();
}

// 連線結束：還沒進遊戲就顯示原因；遊戲中被房主結束或斷線，算撤離成功（身上的東西保留）
function onNetEnd(reason, rejected, insBack, endRes = null) {
  net = null;
  netEndIns = Array.isArray(insBack) ? insBack : null; // 1.48.2 全面審查：房主最後告訴你的保險結果（死亡畫面還沒顯示就斷線的時候用）
  // 死了還連著的時候這一局結束（或房主關房）：房主順便告訴你保險的結果
  if (pendingClaim) {
    pendingClaim = false;
    if (settleInsurance(profile, insBack ?? [])) saveProfile();
  }
  if (state === 'spectate') return leaveSpectate('這一局結束了');
  if (mode !== 'net') {
    menu.setLobby(null); // 0.73：在大廳等的時候斷線：大廳的畫面清掉（不會卡住）
    menu.setDeployStatus(rejected || (reason === 'failed' ? '連不上：請確認 IP、房號、對方有沒有開房，以及防火牆' : '連線中斷'), true);
    return;
  }
  const inGame = state === 'playing' || state === 'paused';
  // 搶劫模式：還沒結束就斷線、房主結束了：沒有錢
  if (world.hs) {
    if (!inGame) return;
    if (!world.over) world.player.result = { heist: true, won: false, pay: 0, title: reason === 'raid' ? '這一場結束了' : '連線結束了', reason: '搶劫還沒結束就斷線了，這一場沒有錢。帶進去的裝備不會少。' };
    showHeistEnd();
    return;
  }
  // 殭屍模式：存檔沒動，結束了就顯示撐到第幾回合
  if (world.zm) {
    if (!inGame) return;
    if (!world.over) {
      world.player.result = world.zm.train
        ? { title: reason === 'raid' ? '這一站結束了' : '連線結束了', reason: `撐到第 ${world.zm.train.wave} 波，殺了 ${world.player.zkills ?? 0} 隻殭屍。火車模式不影響存檔。`, zombies: true, train: true }
        : { title: reason === 'raid' ? '這一場結束了' : '連線結束了', reason: `撐到第 ${world.zm.round} 回合，殺了 ${world.player.zkills ?? 0} 隻殭屍。殭屍模式不影響存檔。`, zombies: true };
    }
    showZombieEnd();
    return;
  }
  // 還沒收到自己的裝備就結束了（根本還沒開始）：不管什麼原因都當作沒出發，存檔裡的裝備照舊
  if (inGame && !world.over && !world.invReceived) {
    profile.inRaid = false;
    profile.stats.raids = Math.max(0, profile.stats.raids - 1);
    saveProfile(true);
    toSafehouse('連線中斷了，這一局沒有開始');
    return;
  }
  if (inGame && world.over && !world.over.extracted) showDeath(); // 倒地動畫還沒播完就斷線：直接顯示死亡畫面
  else if (inGame && world.over && world.over.extracted) showExtract();
  else if (inGame && !world.over && reason === 'raid' && endRes === 'd') {
    // 1.48.2 全面審查：最後幾秒快照卡住、沒收到自己的結果：房主說你死了或失蹤了（之前當成撤離，東西全帶回來）
    world.player.result = { killer: '', weapon: '', rarity: 'common', title: '這一局結束了', reason: '你在最後幾秒死了或失蹤了（連線卡住，畫面沒來得及顯示）：身上的東西都沒了。' };
    showDeath();
  } else if (inGame && !world.over && reason === 'lost') {
    // 連線斷了：算失蹤（和單人時關掉遊戲一樣，不能用斷線保住裝備）
    world.player.result = { killer: '', weapon: '', rarity: 'common', title: '連線中斷了', reason: '和房主的連線斷了，這一局算失蹤：身上的東西都沒了。' };
    showDeath();
  } else if (inGame && !world.over) {
    const note = reason === 'raid' ? '這一局結束了' : '房主結束了這一局，你帶著身上的東西撤離了';
    world.player.result = { extracted: true, extract: '', time: world.time, note };
    showExtract();
  }
}

function setPlaying(on) {
  input.active = on;
  input.releaseAll();
  document.body.classList.toggle('playing', on);
  if (!on) inv.showInv = false;
}

function resume() {
  cancelPendingJoin();
  state = 'playing';
  menu.close();
  sound.start();
  setPlaying(true);
  if (!inv.open && !shop.open) input.requestLock(); // 搜刮面板還開著（例如搜刮中切到別的視窗）：等關掉面板再鎖
}

// 自動測試（截圖）：加班回合的人排一排、各種預警擺在地上（時間照截圖的時候算好：自動測試跑 1 秒後畫一幀）
function otLineup(p) {
  const zm = world.zm;
  if (!zm.ot) {
    zm.state = 'active';
    zm.round = Math.max(zm.round, 8);
    startOvertime(world);
  }
  zm.bossPending = { type: 'aiwang', t: 1e9 };
  zm.ot.called = OT_STAFF.length; // 排好的就是全部了（不要再叫）
  for (const e of world.entities) if (e.horde && !e.dead) e.despawn = true;
  const row = Number(params.get('zrow') ?? 4);
  ['aiwang', ...OT_STAFF].forEach((type, i) => {
    const e = spawnStaff(world, type === 'aiwang' ? 'ot_ccw' : type, p.x - 7 + i * 2.3, p.y - row, Math.PI / 2);
    if (type === 'aiwang') {
      Object.assign(e, { type, name: ENEMIES.aiwang.name, radius: ENEMIES.aiwang.radius, zboss: 'ot', bossGroup: e.id });
      zm.bossId = e.id;
      zm.bossType = type;
    }
    Object.assign(e, { speed: 0, baseSpeed: 0, leapReady: 1e9, otNext: 1e9, otLampT: 1e9, otCheerT: 1e9, otTalkT: 0.1 + i * 0.1, pangle: Math.PI / 2 });
  });
  const mk = (m) => zm.ot.marks.push({ x2: m.x, y2: m.y, t: 0, hits: [], ...m });
  mk({ k: 'pie', x: p.x + 5, y: p.y + 2, x2: p.x - 7, y2: p.y - row, r: OT.pie.r, dur: 2, w: 2 });
  mk({ k: 'crash', x: p.x - 5, y: p.y + 3, r: OT.crash.r, dur: 1.4, w: 1.4 });
  mk({ k: 'crash', x: p.x - 3, y: p.y + 4, r: OT.crash.r, dur: 1.5, w: 1.5 });
  mk({ k: 'train', x: p.x - 20, y: p.y + 6, x2: p.x + 20, y2: p.y + 6, r: OT.train.half, dur: 3.8, w: 3 });
  mk({ k: 'train', x: p.x - 20, y: p.y - row - 3, x2: p.x + 20, y2: p.y - row - 3, r: OT.train.half, dur: 1.3, w: 0.5 });
  mk({ k: 'meeting', x: p.x + 9, y: p.y - 1, r: 3, dur: 20, w: 0.5 });
  zm.ot.pies.push({ x: p.x + 2, y: p.y + 1.5, t: 60 });
  zm.ot.lamp = { x: p.x - 9.5, y: p.y + 1.5, cx: Math.floor(p.x - 9.5), cy: Math.floor(p.y + 1.5), t: 0 };
  zm.acids.push({ x: p.x + 5, y: p.y - 1, t: 0, dur: 60, r: LCD.r, dps: 0, owner: -1, type: 'ot_maran', lcd: true });
  if (params.get('zglare') === '1') zm.ot.lamp.t = OT.lamp.grace + OT.lamp.rise * 0.6; // zglare=1：燈開太久，畫面刺眼
  if (params.get('zff') === '1') zm.ot.ff = OT.harmony.dur; // zff=1：公司和諧是不好的（紅框）
  hud.showInvite();
  hud.otInviteT = 60;
}

// 殭屍模式的彩蛋測試：下一回合直接是加班回合（0.53：只有測試房間）
function forceOvertime() {
  if (!world.zm || mode !== 'test' || world.mirror) return;
  world.zm.otForce = true;
  resume();
  hud.toast('下一回合是加班回合（測試）', '#ffd24a', 2.5);
}

// 殭屍模式的特殊回合測試：下一回合直接是選的那一種（0.53：只有測試房間）
function forceSpecial(k) {
  if (!world.zm || !SPECIALS[k] || mode !== 'test' || world.mirror) return;
  world.zm.spForce = k;
  resume();
  hud.toast(`下一回合是${SPECIALS[k].name}（測試）`, '#ffd24a', 2.5);
}

function pause() {
  if (state !== 'playing' || world.player.dead) return;
  state = 'paused';
  shop.close();
  menu.open('pause');
  const zq = document.querySelector('[data-action="zombieQuit"]'); // 0.76：火車模式也用這個按鈕
  if (zq) zq.textContent = world.zm?.train ? '離開火車模式（存檔不會變）' : '離開殭屍模式（存檔不會變）';
  const otBtn = document.querySelector('[data-action="zombieOvertime"]');
  if (otBtn) otBtn.hidden = !(world.zm && mode === 'test'); // 0.53：測試按鈕只在測試房間（一般的殭屍模式看不到）
  const spBox = document.querySelector('.sp-test');
  if (spBox) spBox.hidden = !(world.zm && mode === 'test');
  setPlaying(false);
  if (mode === 'solo' || mode === 'test') sound.suspend(); // 連線中、安全屋不暫停聲音
  else if (net) net.sendInput(emptyInput()); // 連線中：馬上放開所有按鍵
  input.releaseLock();
}

// 放棄這一局：算失蹤，身上的東西沒了
function giveUp() {
  if (world.zm) return quitZombies();
  if (world.hs) return quitHeist();
  if (mode !== 'solo' && mode !== 'net') return;
  if (world.over && world.over.extracted) return showExtract();
  if (net) {
    net.leave(); // 斷線：房主那邊人拿掉、身上的東西跟著消失（1.48.2：保險照斷線前身上還在的算，showDeath）
    net = null;
  }
  const p = world.player;
  if (!p.result) p.result = { killer: '', weapon: '', rarity: 'common', title: '你放棄了這一局', reason: '身上的東西都沒了。' };
  showDeath();
}

// 1.12.0 有沒有開著要用滑鼠點的面板（背包、商店、火車的路線圖／獎勵、工作台、玩法說明）
function panelOpen() {
  return inv.open || shop.open || trainUi.open || craftUi.open || trainIntro.open;
}

// 滑鼠鎖定被放開（按 ESC）：遊戲中又不是因為開面板，就暫停
input.onLockChange = (locked) => {
  // 鎖定晚到（這時已經又開了背包、暫停或死亡）：馬上放開，不然游標不見、點不到介面
  if (locked && (state !== 'playing' || panelOpen() || world.player.dead)) { // 1.12.0 工作台（craftUi）也算：之前漏了，點到面板旁邊滑鼠就被鎖住、游標不見
    input.releaseLock();
    return;
  }
  if (!locked && state === 'playing' && !panelOpen() && !world.player.dead) pause();
};
// 遊戲中滑鼠沒鎖住（例如剛關背包時瀏覽器拒絕重鎖）：點一下畫面就重新鎖定，這一下不會開槍
canvas.addEventListener('mousedown', () => {
  if (state === 'playing' && !panelOpen() && !input.locked && !world.player.dead) {
    const usable = input.lockUsable;
    input.requestLock();
    if (usable) input.suppressFireUntilRelease(); // 鎖不起來（不支援或一直被拒絕）時，點擊就直接開槍
  }
});

async function toTitle() {
  if (net) {
    net.leave();
    net = null;
  }
  menu.setLobby(null); // 0.73：回到標題：大廳的畫面清掉
  // 在安全屋回標題：先存檔
  if (mode === 'safe' && world.safehouse && profile) {
    syncProfile(world, profile);
    await saveProfile();
  }
  mode = 'safe';
  menu.setMode('safe');
  shop.close();
  world = createWorld(seed);
  renderer.setWorld(world);
  hud.setWorld(world);
  hud.reset();
  state = 'title';
  menu.open('title');
  hud.setVisible(false);
  setPlaying(false);
}

// 旁邊倒地的隊友（加入的人那邊用畫面上的角色找）
function downedMate(world, p) {
  for (const e of world.entities) {
    if (e === p || e.kind !== 'player' || !e.downed || e.dead) continue;
    if (world.squad && !world.coop && !(world.mates ?? []).some((m) => m.id === e.id)) continue; // 組隊：只扶得了隊友
    if (Math.hypot(e.x - p.x, e.y - p.y) <= DOWNED.range) return e;
  }
  return null;
}

// 快捷欄：用背包裡的那一種醫療用品（送出去的是「使用這一件」，連線時房主照樣會檢查）
function quickUse(k) {
  const bar = quickbar();
  const id = bar ? bar[k] : null;
  const p = world.player;
  if (!id || p.dead) return;
  const it = p.inv.find((s) => s.id === id);
  if (!it) {
    hud.toast(`背包裡沒有${ITEMS[id].name}`, '#d6cfbf', 1.4);
    return;
  }
  inv.queue.push({ op: 'use', uid: it.uid });
}

// 這一局待了幾秒（看真實時間：連線時中途加入，房主那邊的時間早就在跑了）
function raidSeconds() {
  return raidStartMs > 0 ? (performance.now() - raidStartMs) / 1000 : 0;
}

// 撤離成功：身上帶出來的東西存進存檔
function showExtract() {
  if (world.zm) return showZombieEnd();
  if (world.hs) return showHeistEnd();
  if (mode === 'net') squadTicket = null; // 撤離了：回隊證用不到了（只有死掉的人能回到隊伍）
  const o = world.over;
  const p = world.player;
  state = 'extracted';
  const items = [...p.weapons, p.melee, p.armor, p.helmet, p.backpack, ...p.inv].filter(Boolean);
  const worth = (it) => ITEMS[it.id].value * (it.n || 1);
  const top = [...items].sort((a, b) => worth(b) - worth(a)).slice(0, 6)
    .map((it) => ({ name: ITEMS[it.id].name, n: it.n || 1, color: RARITY[ITEMS[it.id].rarity].color }));
  const sec = Math.floor(o.time);
  menu.setExtract({
    extract: o.extract,
    clock: `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`,
    count: items.length, // 一疊子彈算一件
    note: o.note,
    value: items.reduce((s, it) => s + worth(it), 0),
    top,
  });
  if (profile && profile.inRaid) {
    profile.loadout = dumpLoadout(p);
    const fixed = medbayRepair(profile); // 醫療站：回來時修護甲
    if (fixed) medbayNote = `醫療站把護甲修好了 ${fixed} 點`;
    profile.inRaid = false;
    profile.stats.extracts++;
    profile.stats.kills += raidKills;
    profile.insured = []; // 撤離成功：保險這一局就結束了
    clearIns(profile);
    aidAfterRaid(profile, { extracted: Boolean(o.extract), seconds: raidSeconds() });
    ensureBasics(profile);
    saveProfile(true);
  }
  showSpectateOption();
  menu.open('extract');
  hud.setVisible(false);
  setPlaying(false);
  input.releaseLock();
}

// 連線時死掉、撤離：連線先留著，結算畫面多一個「觀戰」（回安全屋時才斷線）
function showSpectateOption() {
  const can = mode === 'net' && Boolean(net && net.world);
  for (const b of document.querySelectorAll('.spectate-btn')) b.hidden = !can;
}

// 觀戰：看還活著的人（合作模式看隊友，各自為戰看所有人）。← → 換人，ESC 離開
function enterSpectate() {
  if (!net || !net.world) return toSafehouse();
  state = 'spectate';
  menu.close();
  hud.setVisible(true);
  hud.setSpectate(true);
  setPlaying(false);
  input.releaseLock();
  net.watch(0);
}

function leaveSpectate(notice = '') {
  hud.setSpectate(false);
  world.viewer = null;
  toSafehouse(notice);
}

// 死掉、失蹤、放棄：身上的東西沒了（只留下最爛的近戰武器）
function showDeath() {
  if (world.zm) return showZombieEnd(); // 殭屍模式：存檔不動
  if (world.hs) return showHeistEnd(); // 搶劫模式：贓款另外算
  const o = world.over;
  if (o && o.extracted) return showExtract(); // 撤離成功的不能被當成死掉（不然裝備會被清掉）
  state = 'dead';
  if (profile && profile.inRaid) {
    profile.loadout = emptyLoadout(dumpItems(world.player.secure ?? []));
    profile.inRaid = false;
    profile.stats.deaths++;
    profile.stats.kills += raidKills;
    // 保險：連線時被打死 → 離開這一局時問房主（被撿走的回不來）；單人、失蹤、放棄 → 全部送回來
    if (mode === 'net' && world.player.dead && net && net.world) pendingClaim = true; // 死了還連著：離開時問房主（屍體上還在的）
    else if (mode === 'net') settleInsurance(profile, netEndIns ?? (world.player.dead ? [] : carried(world.player).map((it) => it.ins).filter(Boolean))); // 1.48.2 全面審查：連線斷了、放棄了：房主最後說的；沒有的話活著＝身上還在的（人拿掉了，東西跟著消失）、死了＝沒有（之前全部送回來：先丟給隊友再放棄、斷線會變成兩份）
    else settleInsurance(profile, 'all');
    netEndIns = null;
    clearIns(profile);
    aidAfterRaid(profile, { died: world.player.dead === true, seconds: raidSeconds() });
    saveProfile(true);
  }
  showSpectateOption();
  // 組隊死掉（0.63）：隊友還活著就能回到這一局
  const back = mode === 'net' && world.player.dead && world.rejoinKey && (world.team ?? []).some((t) => t.id !== world.player.id && t.state !== 2 && t.state !== 3);
  menu.setDeath(o.killer, o.weapon, (RARITY[o.rarity] ?? RARITY.common).color, o.title, o.reason, back ? '組隊：回安全屋重新整裝，出發畫面這張地圖按「回到隊伍」，就會出生在還活著的隊友旁邊' : '');
  menu.open('death');
  setPlaying(false);
  input.releaseLock();
}

window.addEventListener('keydown', (e) => {
  if (e.repeat) return; // 長按不要一直切換
  // 觀戰：← → 換人，ESC 離開
  if (state === 'spectate') {
    if (e.code === 'Escape') leaveSpectate();
    else if ((e.code === 'ArrowLeft' || e.code === 'KeyA') && net) net.watch(-1);
    else if ((e.code === 'ArrowRight' || e.code === 'KeyD') && net) net.watch(1);
    return;
  }
  // 殭屍模式（合作）死了：A、D（或 ← →）換一個隊友看
  if (state === 'playing' && (world.zm || world.hs) && net && world.player.dead && !world.player.result) { // 搶劫模式被捕了也一樣
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') net.watch(-1);
    else if (e.code === 'ArrowRight' || e.code === 'KeyD') net.watch(1);
  }
  // 測試房間：P 打開、關掉測試面板
  if (e.code === 'KeyP' && state === 'playing' && world.test) {
    if (shop.open && shop.mode === 'test') {
      shop.close();
      input.requestLock();
    } else if (!shop.open && !inv.open && !world.player.dead) shop.show('test', world);
    input.consume(e.code);
    return;
  }
  // 商人、工作檯的面板：ESC、E、Tab 關閉
  if (shop.open && state === 'playing' && (e.code === 'Escape' || e.code === 'KeyE' || e.code === 'Tab')) {
    const back = prepFromHeist && shop.mode === 'heist';
    const backTrain = prepFromTrain && shop.mode === 'tdepot';
    shop.close();
    input.consume(e.code);
    if (back) {
      prepFromHeist = false;
      openModeScreen('heist'); // 0.73：回到搶劫畫面
      return;
    }
    if (backTrain) {
      prepFromTrain = false;
      saveProfile(); // 學了天賦馬上存
      openModeScreen('train'); // 1.0.0 回到火車模式的畫面
      return;
    }
    if (state === 'playing') input.requestLock();
    return;
  }
  // 火車模式（0.89）：工作台的畫面開著：E、ESC 關掉（E 不送出去，不然又打開）
  if ((e.code === 'Escape' || e.code === 'KeyE') && state === 'playing' && craftUi.open) {
    craftUi.close();
    if (!world.player.dead) input.requestLock();
    input.consume(e.code);
    return;
  }
  // 火車模式（0.77）：M 打開、關掉路線圖（投票、開車的時候）；ESC 先關路線圖
  if (e.code === 'KeyM' && state === 'playing' && world.zm?.train && !inv.open && !shop.open) {
    trainUi.toggle();
    if (trainUi.open) input.releaseLock();
    else if (!world.player.dead) input.requestLock();
    input.consume(e.code);
    return;
  }
  // 0.93 玩法說明（自己打開來看的）：ESC 關掉（開始前一定要看的那一次要按「開始」）
  if (e.code === 'Escape' && state === 'playing' && trainIntro.open && trainIntro.manual) {
    trainIntro.close();
    if (!world.player.dead) input.requestLock();
    return;
  }
  if (e.code === 'Escape' && state === 'playing' && trainUi.open) {
    trainUi.close();
    if (!world.player.dead) input.requestLock();
    return;
  }
  // 背包（沒在搜刮時）：E 也可以關（在搜刮時按 E 是停止搜刮，背包跟著關）
  if (e.code === 'KeyE' && state === 'playing' && inv.open && world.player.looting === null) {
    inv.closeAll();
    input.consume(e.code);
    return;
  }
  if (e.code === 'Tab' && state === 'playing' && !world.player.dead && (!world.zm || world.zm.train) && !world.hs) { // 殭屍模式、搶劫模式沒有背包（1.0.0 火車模式有：之前只有搜箱子的時候看得到，撿到的背包換不上去）
    inv.toggle();
    return;
  }
  // 出發畫面是在門口按 E 打開的：E 也可以關掉（在名字、IP 欄位打字時不算）
  if (e.code === 'KeyE' && state === 'paused' && menu.current === 'deploy') {
    const tag = document.activeElement ? document.activeElement.tagName : '';
    if (tag !== 'INPUT' && tag !== 'SELECT' && tag !== 'TEXTAREA') {
      e.preventDefault();
      resume();
      return;
    }
  }
  // I：新手指引藏起來／顯示
  if (e.code === 'KeyI' && state === 'playing') {
    guide.toggle();
    input.consume(e.code);
    return;
  }
  if (e.code !== 'Escape') return;
  if (state === 'playing' && inv.open) inv.closeAll(); // ESC 先關背包
  else if (state === 'playing') pause();
  else if (menu.current === 'heist' || menu.current === 'zombie' || menu.current === 'train') openModes(); // 0.73（0.76 火車）
  else if (menu.current === 'modes') return;
  else if (!menu.back() && state === 'paused') resume();
});
// 切到別的視窗就自動暫停
window.addEventListener('blur', pause);

// 新手指引：看玩家現在做了什麼，做到的就打勾
function updateGuide(dt, uiOpen) {
  const p = world.player;
  const inRaid = (mode === 'solo' || mode === 'net') && (state === 'playing' || state === 'paused') && !world.zm && !world.hs;
  guide.update(dt, {
    context: mode === 'safe' && state !== 'title' ? 'safe' : inRaid ? 'raid' : null,
    visible: state === 'playing' && !uiOpen && !p.dead,
    lootingStash: Boolean(world.safehouse && world.stash && p.looting === world.stash.id),
    lootingAny: !world.safehouse && p.looting !== null,
    invOpen: inv.open && p.looting === null,
    shop: shop.open ? shop.mode : null,
    deploy: deployOpened,
    rangeShot,
    extracting: p.extractT > 0 || Boolean(p.result && p.result.extracted),
  });
}

// 畫面、音效、介面各自取用這一幀的遊戲事件
function dispatchEvents() {
  let events = world.events.splice(0);
  // 0.96 火車模式的里程：加到自己的存檔（測試、自動測試不存）
  for (const ev of events) {
    // 1.3.0 房長出發的時候花的里程（從自己的存檔扣掉）
    //   1.6.1 審查：只扣自己選的那一個的價錢、一趟一次、第一站才算（惡意的房主送一堆假的也扣不光）
    if (ev.type === 'tpay' && world.zm?.train && ev.id === world.player.id && profile && !world.test && !params.has('autotest')) {
      const n = startMatches(trainStartSent, ev) ? startPayment(trainStartSent, world.zm.train.run, trainPaidSeed) : 0; // 1.7.1 審查：事件寫的跟自己確認過的一樣才扣
      if (n > 0) {
        trainPaidSeed = world.zm.train.run.seed;
        trainStartSent = null;
        profile.train ??= { miles: 0, runs: 0, cleared: 0 };
        profile.train.miles = Math.max(0, (profile.train.miles ?? 0) - n);
        saveProfile();
      }
    }
    if (ev.type !== 'tmile' || !world.zm?.train || !(ev.n > 0)) continue;
    if (trainMilesSeed !== world.zm.train.run.seed) {
      trainMilesSeed = world.zm.train.run.seed; // 新的一趟：從 0 開始算
      trainMiles = 0;
    }
    trainMiles += ev.n;
    if (profile && !world.test && !params.has('autotest')) {
      profile.train ??= { miles: 0, runs: 0, cleared: 0 };
      profile.train.miles += ev.n;
      saveProfile();
    }
  }
  if (mode === 'net' && world.mirror && world.zm?.train) events = predictor.filter(world, events); // 0.93.1 自己先揮過的：房主那一份不要再放
  for (const ev of events) {
    if (ev.type === 'ui') handleUi(ev);
    else if (ev.type === 'tbench' && ev.id === world.player.id && state === 'playing') {
      // 0.89 火車模式：在工作台按了 E，打開製作畫面
      trainUi.close(true); // 1.31.4 做完東西還沒決定的：再自動打開
      craftUi.show();
      input.releaseLock();
    }
    else if (ev.type === 'muzzle' && world.safehouse && ev.id === world.player.id) rangeShot = true;
    // 這一局打倒了幾個（戰績）
    else if (ev.type === 'death' && ev.by === world.player.id && ev.id !== world.player.id) raidKills++;
  }
  for (const handle of [() => renderer.handleEvents(events), () => sound.handle(events, world), () => hud.handleEvents(events, world)]) {
    try {
      handle();
    } catch (err) {
      if (errors.length < 50) errors.push(String(err && err.stack ? err.stack : err));
    }
  }
}

// 更新資訊：標題畫面、暫停選單的按鈕；新版本第一次打開遊戲時自動跳出來（看過哪一版記在這個瀏覽器裡）
const SEEN_KEY = 'mist-forest.seenVersion';
function seenVersion() {
  try {
    return localStorage.getItem(SEEN_KEY);
  } catch {
    return null; // 存不了（無痕模式）：每次都當作沒看過
  }
}
// seen：上次看過的版本（比它新的標「新」）
async function fillNews(seen) {
  const { CHANGELOG } = await import('./data/changelog.js');
  renderNews(menu.screens.get('news').querySelector('.news-list'), CHANGELOG, seen);
}
function openNews() {
  menu.push('news');
  fillNews(GAME_VERSION).catch((err) => errors.push(String(err)));
}
// 新版本：在標題畫面就跳出來（已經離開標題畫面就下次再說）
function newsOnStart() {
  const seen = seenVersion();
  if (seen === GAME_VERSION) return;
  fillNews(seen)
    .then(() => {
      if (menu.current !== 'title') return;
      menu.push('news');
      try {
        localStorage.setItem(SEEN_KEY, GAME_VERSION);
      } catch {
        // 存不了：下次再跳一次
      }
    })
    .catch((err) => {
      errors.push(String(err));
      console.error(err);
    });
}

loadFaces(); // 加班回合（彩蛋）的頭像先載入
if (params.has('autotest')) loadFaces().then(runAutotest, runAutotest); // 自動測試只畫一幀：等頭像載入好
else startLoop();

function startLoop() {
  menu.open('title');
  newsOnStart();
  api('/api/save').then((r) => r.dir && menu.setSaveWhere(`存檔位置：${r.dir}`)).catch(() => {});

  // 固定 60Hz 更新遊戲邏輯，畫面依螢幕更新率內插，高刷新率螢幕也順
  let acc = 0;
  let invSound = false; // 背包上一次是開著還是關著（開關的聲音）
  let last = performance.now();
  let fps = 60;
  const report = (err) => {
    if (errors.length >= 50) return; // 同一個錯每一幀都出：記前 50 次就好
    errors.push(String(err && err.stack ? err.stack : err));
    console.error(err);
  };
  // 介面、聲音出錯：只跳過那一段，畫面照畫、遊戲照跑（0.47：提示文字出錯時整個畫面停住，遊戲卻還在跑）
  const guard = (fn) => {
    try {
      fn();
    } catch (err) {
      report(err);
    }
  };
  const frame = (now) => {
    requestAnimationFrame(frame);
    try {
      step(now);
    } catch (err) {
      report(err); // 壞掉的資料只影響這一幀（例如連線時收到奇怪的東西），下一幀照常
    }
  };
  const step = (now) => {
    // 這一幀開始時面板有沒有開（按 E 打開商人、工作檯是在下面處理遊戲事件時才打開的，要從這裡開始比）
    const wasOpen = inv.open || shop.open;
    const dt = Math.min(0.25, (now - last) / 1000);
    last = now;
    if (dt > 0) fps += (1 / dt - fps) * 0.05;
    // 連線中：暫停選單開著時遊戲照樣進行（只是站著不動）
    const running = state === 'playing' || state === 'dead' || state === 'spectate' || (mode === 'net' && state === 'paused');
    if (running) {
      input.uiOpen = inv.open || shop.open || trainUi.open || craftUi.open || trainIntro.open;
      input.uiBlocksInteract = (inv.open && world.player.looting === null) || shop.open || trainUi.open || craftUi.open || trainIntro.open;
      // 連線：收到新的畫面狀態了，自己的角色從房主算的位置對齊，再把房主還沒處理的輸入走一次（0.53）
      if (mode === 'net' && world.mirror && world.snapSeq !== predSeq) {
        predSeq = world.snapSeq;
        predictor.reconcile(world, world.ackQ);
      }
      acc += dt;
      while (acc >= SIM_DT) {
        const pressed = input.takePressed();
        if (pressed.has('F3') || pressed.has('Backquote')) debug = !debug;
        const me = world.player;
        const cmd = state === 'playing' ? input.command(renderer, pressed, me.slot, (s) => Boolean(s === 2 ? me.melee : me.weapons[s])) : emptyInput();
        if (world.hs) cmd.quick = -1; // 搶劫模式沒有快捷欄
        // 殭屍模式沒有快捷欄：4 是「多帶一把槍」和背上那把交換
        if (world.zm && cmd.quick >= 0) {
          if (cmd.quick === 0) cmd.slot = 3;
          cmd.quick = -1;
        }
        if (cmd.quick >= 0) quickUse(cmd.quick);
        cmd.actions = inv.drain();
        if (cmd.interactPressed) openReloader(); // 野外的裝彈台：面板在這台電腦開（連線也一樣，不用等房主）
        if (mode === 'net') {
          if (net) predictor.push(world, net.sendInput(cmd), cmd); // 自己的角色先走一步（不等房主）
          // 自己的面向馬上跟著滑鼠轉（房主那邊也照這個方向開槍）
          const p = world.player;
          if (Number.isFinite(cmd.aimX) && !p.dead) p.angle = p.pangle = Math.atan2(cmd.aimY - p.y, cmd.aimX - p.x);
        } else if (!world.mirror) {
          stepWorld(world, cmd); // 連線結束後留下的鏡像世界不能自己跑（角色、子彈只有畫面用的欄位）
        }
        acc -= SIM_DT;
      }
      dispatchEvents();
      syncSafehouse(dt);
      syncRaidSecure();
      if (world.zm) {
        // 殭屍模式結束：看 2.5 秒再顯示結算
        if (state === 'playing' && world.over) {
          zombieEndAt ||= now;
          if (now - zombieEndAt > 2500) showZombieEnd();
        }
      } else if (world.hs) {
        // 搶劫模式結束：看 2.5 秒再顯示結算（上車了、全滅了）
        if (state === 'playing' && world.over) {
          heistEndAt ||= now;
          if (now - heistEndAt > 2500) showHeistEnd();
        }
      } else if (world.test) {
        if (state === 'playing' && world.player.dead && world.time - world.player.deathTime > 1.5) testRespawn(); // 測試房間：死了就重來
      } else if (state === 'playing' && world.over && world.over.extracted) showExtract();
      else if (state === 'playing' && world.over && world.time - world.player.deathTime > 1.2) showDeath();
    }
    // 背景音：遊戲畫面才有（標題畫面淡出）
    guard(() => sound.update(world, dt, state !== 'title'));
    guard(() => {
      inv.update(world);
      if (profile || shop.mode === 'reload') shop.update(world, profile); // 裝彈台（0.57）不用存檔
    });
    const uiOpen = inv.open || shop.open;
    // 開背包、面板時放開滑鼠讓你點物品；關掉時再鎖回去
    if (inv.open !== invSound) {
      invSound = inv.open; // 開關背包、箱子的聲音（搜容器的時候照容器的種類：木箱、櫃子、保險箱、屍體…）
      const c = inv.open && world.player.looting !== null ? world.containerById?.get(world.player.looting) : null;
      sound.bag(inv.open, c ? c.kind : 'bag');
    }
    if (!wasOpen && uiOpen) input.releaseLock();
    if (wasOpen && !uiOpen) {
      input.suppressFireUntilRelease();
      if (state === 'playing' && !world.player.dead) input.requestLock();
    }
    document.body.classList.toggle('ui-open', uiOpen || panelOpen()); // 1.12.0 火車的路線圖、獎勵畫面、工作台、玩法說明也要看得到游標（之前只有按鈕上看得到）
    // 面前可以互動的東西：畫框線、顯示「E 搜索」提示
    const p = world.player;
    let target = null;
    guard(() => {
      // 合作模式：旁邊有倒地的隊友時，提示是「按住 E 扶起」
      const mate = state === 'playing' && (world.coop || world.squad) && !p.dead && !p.downed && !uiOpen ? downedMate(world, p) : null;
      target = mate ? { kind: 'revive', name: mate.name } : state === 'playing' && !p.dead && !p.downed && p.looting === null && !uiOpen ? findInteractable(world, p) : null;
      hud.setPrompt(target, world);
    });
    renderer.target = target;
    // 選單或背包開著時不畫準星、鏡頭也不跟滑鼠偏移
    const mouse = state === 'playing' && !uiOpen ? input.mouse : { x: input.mouse.x, y: input.mouse.y, inside: false };
    // 內插：單人用遊戲邏輯的進度；連線用「離上次收到畫面狀態過了多久」
    // 0.53：連線時每秒 30 則，照平均隔多久收到一則來內插；自己的角色是先動的位置（這台電腦的進度）
    const alpha = mode === 'net' ? Math.min(1, (performance.now() - world.snapAt) / (world.snapGap ?? SIM_DT * 1000)) : acc / SIM_DT;
    if (mode === 'net' && running && world.mirror) predictor.place(world, acc / SIM_DT, dt);
    // 觀戰中：畫面、小地圖、聲音都跟著正在看的人
    // 殭屍模式（合作）死了：等下一回合的時候也跟著還活著的隊友看（A、D 換人）
    const zdead = Boolean(world.zm || world.hs) && mode === 'net' && Boolean(net) && state === 'playing' && world.player.dead && !world.player.result; // 搶劫模式被捕了：等下一次喘息
    if (zdead && !zombieWatching) net.watch(0);
    zombieWatching = zdead;
    world.viewer = (state === 'spectate' || zdead) && world.watch ? world.byId.get(world.watch.id) ?? null : null;
    renderer.pingWheel = state === 'playing' && !uiOpen ? input.pingWheel() : null;
    renderer.render(running ? alpha : 1, running ? dt : 0, mouse, debug);
    // 火車模式（0.77）：路線圖、投票；單人測試開到下一站（換世界）
    guard(() => {
      if (world.zm?.train && state !== 'title') {
        const wasOpen = trainUi.open;
        const crafting = craftUi.open;
        craftUi.update(world); // 0.89 工作台：走開了、倒地了自動關
        if (crafting && !craftUi.open && !world.player.dead && state === 'playing') input.requestLock();
        trainUi.update(world, inv.open || shop.open || craftUi.open || trainIntro.open); // 1.31.4 開著別的面板：不自動打開、不閃提示
        if (trainUi.open && craftUi.open) craftUi.close(); // 路線圖、獎勵畫面自動打開了：工作台先關（不疊在一起）
        if (trainUi.open && !wasOpen) input.releaseLock(); // 自動打開了：放開滑鼠才點得到
        else if (wasOpen && !trainUi.open && state === 'playing' && !world.player.dead && !panelOpen()) { // 1.12.0 選完獎勵自動關掉了：鎖回去（不用再點一下畫面）
          input.suppressFireUntilRelease();
          input.requestLock();
        }
        // 0.93 開始前的玩法介紹：跳出來的時候其他面板先關、放開滑鼠
        const introWas = trainIntro.open;
        trainIntro.update(world);
        if (trainIntro.open && !introWas) {
          if (trainUi.open) trainUi.close(true); // 1.31.4 看完介紹還沒決定的：再自動打開
          if (craftUi.open) craftUi.close();
          input.releaseLock();
        }
        if (mode !== 'net' && world.zm.train.swap) localNextStation();
      } else {
        if (trainUi.autoKey || !trainUi.el.hidden) trainUi.reset(); // 離開火車模式：下一趟的路線圖照樣自動打開
        if (trainIntro.open || trainIntro.sent) trainIntro.reset();
        if (craftUi.open) craftUi.close();
      }
    });
    if (state !== 'title') guard(() => hud.update(world, { debug, fps, dt, stats: renderer.stats, ping: mode === 'net' && net && world.mirror ? net.rtt : null, money: mode === 'safe' && profile ? profile.money : null, quick: profile && !inv.open && !shop.open && !world.zm && !world.hs ? quickbar() : null, pings: renderer.pings.list }));
    guard(() => updateGuide(dt, uiOpen));
  };
  requestAnimationFrame(frame);
}

// 自動測試：網址加上 ?autotest，照固定腳本操作並把結果寫到頁面上（給無頭瀏覽器檢查用）
// 可選參數：x、y 起始位置（格），ax、ay 滑鼠在畫面上的位置（像素），aim=1 按住右鍵，fire=1 最後一段按住左鍵，
//           hold=最後一段的步數，menu=畫面名稱（截選單的圖），weapon=玩家主武器 id（近戰武器 id 就拿出近戰武器），
//           lineup=1 把 5 個拾荒者排在玩家北邊、各拿一種武器（檢查外觀用）；lineup=enemies 排各種敵人
function runAutotest() {
  // 地圖總覽（企劃用）：整張地圖畫成一張圖，圖片資料寫到頁面上
  if (params.get('mapview') === '1') {
    menu.close();
    statusEl.textContent = JSON.stringify({ ok: true, png: renderOverview(renderer, world).toDataURL('image/png') });
    return;
  }
  // audiotest=1：載音效、標題的配樂，回報哪些載好了（無頭瀏覽器聽不到，只看載得到、解得開）
  if (params.get('audiotest') === '1') {
    sound.start();
    sound.ctx?.resume?.();
    const report = () => {
      const names = Object.keys(sound.buffers).sort();
      statusEl.textContent = JSON.stringify({ ok: Boolean(sound.music) && !Object.keys(sound.loadErrors).length, loaded: names, music: sound.music?.name ?? null, ctx: sound.ctx?.state ?? null, errors: sound.loadErrors, secs: names.map((n) => Math.round(sound.buffers[n].duration * 10) / 10) });
    };
    Promise.all(Object.values(sound.loading))
      .then(() => {
        sound.update(world, 0.016, false); // 標題的配樂
        return sound.loading.music_title;
      })
      .then(() => sound.update(world, 0.016, false))
      .then(report, report);
    report();
    return;
  }
  if (params.has('menu')) menu.open(params.get('menu'));
  else menu.close();
  if (params.get('menu') === 'news') fillNews(params.get('seen')); // 更新資訊（seen=上次看過的版本）
  if (params.get('menu') === 'pause' && world.zm) menu.setMode('solo', '', true); // 殭屍模式的暫停選單（看測試開關）
  hud.setVisible(!params.has('menu'));
  let result;
  try {
    const num = (k, d) => (params.has(k) ? Number(params.get(k)) : d);
    // 安全屋：safehouse=1（shop=trade 或 bench 打開商人、工作檯的面板；tab=upgrade 工作檯的升級分頁；rich=1 有 5 萬元）
    if (params.get('safehouse') === '1') {
      profile = newProfile();
      refreshTrader(profile);
      world = createSafehouse(profile, 1);
      mode = 'safe';
      renderer.setWorld(world);
      hud.setWorld(world);
      if (params.get('shop')) shop.show(params.get('shop'), params.get('sub')); // sub：地圖桌、筆記的哪一頁
      if (['upgrade', 'affix', 'attach', 'ammo', 'med', 'dismantle'].includes(params.get('tab'))) shop.tab = params.get('tab');
      // 做醫療品的畫面：醫療站 2 級、身上有一些布、草藥、酒精
      if (params.get('tab') === 'med') {
        profile.upgrades.medbay = 2;
        world.player.inv.push(makeItem(world, 'loot_cloth', 5), makeItem(world, 'loot_herb', 4), makeItem(world, 'loot_alcohol', 1));
      }
      // 配件的畫面：配件台 3 級、手上的槍裝了紅點、背包和倉庫有幾個配件
      if (params.get('tab') === 'attach') {
        profile.upgrades.attach = 3;
        world.player.weapons[0].att = { sight: 'att_reddot' };
        world.player.inv.push(makeItem(world, 'att_suppressor'), makeItem(world, 'att_grip'), makeItem(world, 'rifle_ar'));
        world.stash.items.push(makeItem(world, 'att_laser'));
        world.stash.revealed = world.stash.items.length;
      }
      // 分解的畫面：工具組 1 級、背包裡有幾件拆得開的東西
      if (params.get('tab') === 'dismantle') {
        profile.upgrades.tools = 1;
        const gun = makeItem(world, 'rifle_ar');
        world.player.inv.push(gun, makeItem(world, 'armor_police'), makeItem(world, 'loot_camera'), makeItem(world, 'ammo_762', 60), makeItem(world, 'melee_knife'));
      }
      // 做子彈的畫面：裝彈台 2 級、身上有一些火藥和彈芯
      if (params.get('tab') === 'ammo') {
        profile.upgrades.reloader = 2;
        world.player.inv.push(makeItem(world, 'loot_powder', 5), makeItem(world, 'loot_core', 1));
      }
      if (params.get('rich') === '1') profile.money = 50000;
      if (params.has('hscash')) profile.heist.cash = num('hscash', 0); // 搶劫準備（0.64）：有多少贓款（shop=heist）
      if (params.has('hsxp')) profile.heist.xp = num('hsxp', 0); // 0.65：經驗值（看等級、技能樹）
      if (params.get('hstab') === 'skills') shop.heistTab = 'skills';
      // 1.0.0 機務段（shop=tdepot）：tmiles=有多少里程、ttal=3,1,0,2（生命、耐力、搜刮、背包學了幾級）
      if (params.has('tmiles')) profile.train.miles = num('tmiles', 0);
      if (params.has('ttal')) profile.train.tal = cleanTal(Object.fromEntries(params.get('ttal').split(',').map((v, i) => [TALENT_IDS[i], Number(v)])));
      if (params.has('tlocos')) profile.train.locos = cleanLocos(params.get('tlocos').split(',')); // 1.1.0 解鎖了哪些車頭
      if (params.get('ttab') === 'loco' || params.get('ttab') === 'fog') shop.depotTab = params.get('ttab'); // 1.1.0 機務段的車頭分頁（1.2.0 霧濃度）
      if (params.has('tfogmax')) profile.train.fogMax = cleanFog(Number(params.get('tfogmax'))); // 1.2.0 霧濃度開到第幾級
      if (params.get('ttab') === 'start') shop.depotTab = 'start'; // 1.3.0 機務段的出發分頁
      if (params.get('ttab') === 'bp') shop.depotTab = 'bp'; // 1.43.0 機務段的藍圖分頁
      if (params.has('tbpown')) profile.train.bps = cleanBps(params.get('tbpown').split(',')); // 1.43.0 解鎖了哪些藍圖
      // bigstash=1：倉庫擴建到最高級、塞 150 件東西（看倉庫很大時的畫面）
      if (params.get('bigstash') === '1') {
        profile.upgrades.stash = UPGRADES.stash.levels.length;
        world.stash.capacity = stashSlots(profile);
        const ids = Object.keys(ITEMS).filter((id) => !ITEMS[id].zombieOnly); // 殭屍模式專用的不能放進主遊戲的倉庫
        while (world.stash.items.length < 150) world.stash.items.push(makeItem(world, ids[world.stash.items.length % 90], 1));
        world.stash.revealed = world.stash.items.length;
      }
      // 0.73 選擇模式、搶劫、殭屍的畫面（safehouse=1&menu=modes／heist／zombie）
      if (params.get('menu') === 'modes') openModes();
      else if (params.get('menu') === 'heist' || params.get('menu') === 'zombie' || params.get('menu') === 'train') openModeScreen(params.get('menu'));
      // 0.76 火車模式：train=1 一個人進去（只有測試網址；遊戲裡一定要 2 個人以上）
      if (params.get('train') === '1') startTrainSolo();
    }
    // intel=1 或 2：情報桌的等級（小地圖標出保險箱等）；menu=deploy 時出發畫面寫撤離點
    if (params.has('intel')) {
      world.intel = num('intel', 0);
      if (['deploy', 'heist', 'zombie', 'train'].includes(params.get('menu'))) {
        profile = profile ?? newProfile();
        profile.upgrades.intel = world.intel;
        profile.nextSeed = 12345;
        // fakesv=1（0.63）：假的伺服器清單、組隊的回隊證（看「回到隊伍」的按鈕；不會連線）
        if (params.get('fakesv') === '1') {
          settings.servers = [{ host: '10.0.0.5', code: '123456' }];
          const room = (id, left) => ({ id, left, total: 1500, zr: null, players: 2, max: 8, phase: 'raid', lobby: 0, inside: 2, raid: 3 });
          serverStatus = [{ name: '測試伺服器', rooms: [room('forest', 1400), room('mine', 900), room('city', 700), { ...room('asylum', 99999), phase: 'lobby' }, { ...room('heist_jewelry', 99999), phase: 'lobby', lobby: 1, max: 4 }, { ...room('heist_bank', 99999), hw: 2, max: 4 }, { ...room('train_station', 99999), phase: 'lobby', lobby: 1, players: 1, max: 5 }] }];
          squadTicket = { host: '10.0.0.5', room: 'city', raid: 3, key: '0'.repeat(32) };
        }
        renderDeploy();
      }
    }
    // 測試房間：testroom=1（testpanel=items、enemies、self、zstart 打開測試面板的那一頁）；testzombie=回合：殭屍模式的測試
    if (params.get('testroom') === '1' || params.has('testzombie')) {
      profile = profile ?? newProfile();
      world = params.has('testzombie') ? createTestZombies(1, { round: num('testzombie', 10), pts: 50000, doors: true, power: true }) : createTestRoom(1, { loadout: profile.loadout, upgrades: profile.upgrades });
      mode = 'test';
      renderer.setWorld(world);
      hud.setWorld(world);
      menu.setMode('test', '', Boolean(world.zm));
    }
    const p = world.player;
    p.x = p.px = num('x', world.safehouse || world.test || world.zm?.train ? p.x : 60.5); // 0.76 火車模式：出生在車廂裡
    p.y = p.py = num('y', world.safehouse || world.test || world.zm?.train ? p.y : 62.5);
    const wid = params.get('weapon');
    if (wid && WEAPONS[wid]) {
      p.weapons[0] = makeItem(world, wid);
      p.inv.push(makeItem(world, defaultAmmo(WEAPONS[wid].caliber), 60));
      // att=laser,scope：主武器裝上這些配件（看紅外線、狙擊鏡、戰術燈的畫面）
      const att = cleanAttachments(Object.fromEntries((params.get('att') ?? '').split(',').map((k) => [ITEMS[`att_${k}`]?.slot, `att_${k}`])), wid);
      if (att) p.weapons[0].att = att;
    } else if (wid && MELEE[wid]) {
      p.melee = makeItem(world, wid);
      p.slot = 2;
    }
    // hatt=lamp,nvg（0.60）：頭盔裝上頭燈、夜視儀（沒有頭盔就先戴一頂軍用頭盔；看下水道的暗、夜視儀的畫面）
    if (params.get('spower') === '1') powerOn(world); // spower=1（0.60）：下水道一開始就有電（看拉了電閘之後的樣子）
    // mlamp=x,y,角度（0.63）：假裝那裡站著一個開著頭燈的隊友（看下水道裡隊友的燈；角度是弧度，0 朝東）
    if (params.get('mlamp')) {
      const [mx, my, ma] = params.get('mlamp').split(',').map(Number);
      if ([mx, my, ma].every(Number.isFinite)) world.mates = [{ id: -1, x: mx, y: my, angle: ma, down: false, lamp: { view: 1.2, cone: 1.15 } }];
    }
    // 搶劫模式（0.64）：hsalarm=1 警報響、hswave=N 第幾波突擊、hsbags=1 身邊擺各種袋子（背一袋）、hsdrill=比例 裝好鑽頭鑽到幾成（hsjam=1 卡住）、
    // hsdeps=1 身邊放每一種部署物、hssec=N 已經搬上車幾袋、hscops=N 身邊站幾個不會動的警察
    if (world.hs) {
      const hs = world.hs;
      if (params.get('hsalarm') === '1' || params.has('hswave')) soundAlarm(world);
      if (params.has('hswave')) Object.assign(hs, { phase: 'assault', wave: num('hswave', 1), timer: 60, pushAt: world.time }); // 0.71：推進從現在開始算
      if (params.get('hsbags') === '1') {
        ['money', 'jewel', 'gold'].forEach((k, i) => addBag(world, k, p.x - 1.2 + i * 1.2, p.y + 1.5));
        const b = addBag(world, 'money', p.x, p.y);
        b.carrier = p.id;
        p.hsBag = b.id;
      }
      if (params.has('hsdrill') && hs.drills[0]) Object.assign(hs.drills[0], { placed: true, t: hs.drills[0].need * num('hsdrill', 0.4), jam: params.get('hsjam') === '1' });
      if (params.get('hsdeps') === '1') Object.keys(DEPLOYS).forEach((kind, i) => hs.deps.push({ id: 90 + i, kind, owner: p.id, x: p.x - 3 + i * 2, y: p.y - 1.5, angle: 0, uses: DEPLOYS[kind].uses ?? 0, ammo: DEPLOYS[kind].ammo ?? 0, t: DEPLOYS[kind].dur ?? 0, cd: 1e9, pulse: 1e9 }));
      if (params.has('hssec')) hs.secured.money = num('hssec', 0);
      for (let i = 0; i < num('hscops', 0); i++) {
        const e = spawnEnemy(world, ['cop', 'swat', 'heavy'][i % 3], p.x + 3 + (i % 3) * 1.2, p.y - 2 + Math.floor(i / 3) * 1.2, Math.PI);
        if (e) Object.assign(e, { frozen: true, police: true });
      }
      // 0.72：hsbroken=1 身邊的砲塔（hsdeps=1）壞了、沒子彈；hsmark=1 每個警察、保全都標記（看隔著牆的樣子）
      if (params.get('hsbroken') === '1') for (const k of hs.deps) if (k.kind === 'sentry') Object.assign(k, { broken: true, hp: 0, hpMax: DEPLOYS.sentry.hp, ammo: 0, max: DEPLOYS.sentry.ammo });
      if (params.get('hsmark') === '1') for (const e of world.entities) if (e.kind === 'npc' && !e.civ) Object.assign(e, { marked: true, markUntil: world.time + 999 }, (world.marks ??= new Set()).add(e.id) && {});
      // 0.66 潛入：hsmask=1 戴著面具、hsseen=比例 被發現到幾成（第一台監視器也是）、hspager=1 身邊一個響著的呼叫器、
      // hstie=1 最近的平民綁起來、hsloop=1 監視器重播畫面
      if (params.get('hsmask') === '1') p.hsMasked = true;
      if (params.has('hsseen')) {
        p.hsSeen = Math.max(0, Math.min(1, num('hsseen', 0.5)));
        if (hs.cams[0]) Object.assign(hs.cams[0], { detect: p.hsSeen, target: p.id });
      }
      if (params.get('hspager') === '1') hs.pagers.push({ id: -9, x: p.x + 2, y: p.y + 1, t: 8 });
      if (params.get('hstie') === '1') {
        const civ = world.entities.filter((e) => e.civ && !e.dead).sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0];
        if (civ) civ.civState = 'tied';
      }
      if (params.get('hsloop') === '1') hs.looped = true;
      // 0.74：hsguard=x,y,角度（度）第一個巡邏的保全站在那裡一直看著那個方向（看暗處、手電筒；hsonly=1 其他的人都拿掉）；hsopdown=1 看監視器的保全倒了
      if (params.get('hsguard')) {
        const [gx, gy, gd] = params.get('hsguard').split(',').map(Number);
        const g = world.entities.find((e) => e.route);
        if (g && [gx, gy, gd].every(Number.isFinite)) {
          const a = (gd * Math.PI) / 180;
          Object.assign(g, { x: gx, y: gy, px: gx, py: gy, angle: a, pangle: a, post: a, guard: true, lookSpan: 0.001, route: null, home: { x: gx, y: gy }, goal: null, path: null, state: 'idle' });
        }
        if (g && params.get('hsonly') === '1') world.entities = world.entities.filter((e) => e.kind !== 'npc' || e === g); // hsonly=1：只留這個保全
      }
      if (params.get('hsopdown') === '1') for (const e of world.entities) if (e.op) e.dead = true;
      // 0.75：hstied=1 hsguard 那個保全被綁起來；hsbodybag=1 背著一袋屍袋、腳邊再放一袋
      if (params.get('hstied') === '1') { const g = world.entities.find((e) => e.guard && !e.op && e.type === 'guard'); if (g) g.tied = true; }
      if (params.get('hsbodybag') === '1') {
        const b = addBag(world, 'body', p.x, p.y, p.id);
        p.hsBag = b.id;
        addBag(world, 'body', p.x + 1.2, p.y + 1);
      }
      // 0.67：hsdiff=0～3 難度、hsspec=1 面前站著四種特殊警察（不會動）、hstase=1 被電擊特警電著、hsdozer=1 面前一台推土機
      if (params.has('hsdiff')) setHeistDiff(world, num('hsdiff', 0));
      if (params.get('hsspec') === '1') {
        ['hshield', 'htaser', 'hcloaker', 'hdozer'].forEach((type, i) => {
          const e = spawnEnemy(world, type, p.x - 5 - i * 1.6, p.y + (i % 2 ? 0.8 : -0.8), 0);
          if (e) Object.assign(e, { frozen: true, police: true });
        });
      }
      if (params.get('hstase') === '1') {
        const e = spawnEnemy(world, 'htaser', p.x + 4, p.y, Math.PI);
        if (e) {
          Object.assign(e, { frozen: true, police: true, tase: { phase: 'zap', t: 0, id: p.id } });
          p.hsTased = { by: e.id };
        }
      }
      // 0.68：hsfile=1 檔案室已經查過了（標出關鍵證物）、hsend=1 直接結束（成功，看結算的統計；hssec 先決定搬了幾袋）
      if (params.get('hsfile') === '1') hs.fileKnown = true;
      // 0.70：hsglass=1 玩家附近（12 格內）的窗戶都打破（看打破的窗戶的樣子、翻窗戶）
      if (params.get('hsglass') === '1') for (let y = Math.floor(p.y) - 12; y <= p.y + 12; y++) for (let x = Math.floor(p.x) - 12; x <= p.x + 12; x++) breakGlass(world, x, y, p.id);
      if (params.get('hsend') === '1') {
        if (!securedCount(hs)) hs.secured.money = hs.minBags;
        p.hsStats = { k: 23, s: 4, b: 3, d: 2, c: 1, r: 1, v: 0 };
        heistFinish(world, true);
        heistPaid = true; // 測試：不存進存檔
        showHeistEnd();
      }
      refillAmmo(world, p, 1);
    }
    if (Number.isFinite(num('rt', NaN)) && !world.safehouse && !world.test && !world.zm) world.time = Math.max(0, num('rt', 0)); // rt=秒（0.62）：這一局已經過了幾秒（看下水道重新計時、直升機飛走）
    // tracers=1（0.61）：玩家四周擺幾顆不會動的子彈，看曳光的樣子。前面：5.56 一～四階、.308 高穿甲、9mm 普通、消音的 9mm 穿甲、
    // 弩箭（鋼、穿甲、鎢鋼）；背後（視野外、黑暗裡）：朝玩家飛過來的 7.62 高穿甲、.308 穿甲
    if (params.get('tracers') === '1') {
      const put = (dx, dy, ang, ammo, extra = {}) => world.bullets.push({
        x: p.x + dx, y: p.y + dy, px: p.x + dx, py: p.y + dy, dx: Math.cos(ang), dy: Math.sin(ang), speed: 0, left: 99, traveled: 9,
        shooter: -1, weapon: 'rifle_ar', pen: 0, dmgMul: 0, hs: 0, pellets: 1, dmg: 0, shot: 0, tier: ITEMS[ammo].tier, cal: ITEMS[ammo].caliber, ...extra,
      });
      ['ammo_556', 'ammo_556_ap', 'ammo_556_hap', 'ammo_556_lg'].forEach((a, i) => put(5, -3 + i * 1.5, 0, a));
      put(9, -3, 0, 'ammo_308_hap');
      put(9, -1.5, 0, 'ammo_9mm');
      put(9, 0, 0, 'ammo_9mm_ap', { quiet: true });
      ['ammo_bolt', 'ammo_bolt_ap', 'ammo_bolt_lg'].forEach((a, i) => put(9, 1.5 + i * 1.2, 0, a, { weapon: 'crossbow' }));
      put(-6, -1.5, 0, 'ammo_762_hap');
      put(-8, 1.5, -0.2, 'ammo_308_ap');
    }
    if (params.has('hatt')) {
      p.helmet ??= makeItem(world, 'helmet_military');
      const att = cleanAttachments(Object.fromEntries(params.get('hatt').split(',').map((k) => [k === 'lamp' ? 'lamp' : 'nvg', k === 'lamp' ? 'att_headlamp' : 'att_nvg'])), p.helmet.id);
      if (att) p.helmet.att = att;
    }
    if (params.get('lineup') === '1') {
      const ids = ['pistol_old', 'smg_worn', 'shotgun_pump', 'rifle_ar', 'sniper_bolt'];
      world.entities.filter((e) => e.kind === 'npc').slice(0, 5).forEach((e, i) => {
        e.x = e.px = p.x - 4.4 + i * 2.2;
        e.y = e.py = p.y - num('dist', 6);
        e.home = { x: e.x, y: e.y };
        e.weapons = [makeItem(world, ids[i])];
        e.armor = null;
        e.angle = e.pangle = -Math.PI / 2; // 背對玩家，才不會一開始就被發現
        e.look = e.angle;
      });
    }
    // lineup=enemies：這張地圖上的各種敵人排成一排（檢查外觀用；加 map=mine 看黑石礦場的）
    if (params.get('lineup') === 'enemies') {
      ['merc', 'boss', 'foreman', 'dog', 'zombie', 'mistman', 'bear', 'elite', 'commander', 'director', 'patient', 'mutant', 'sniper', 'sniperboss', 'sewerhunter', 'sewerpouncer', 'sewerlurker', 'sewerboss'].filter((t) => world.entities.some((x) => x.type === t) && (!params.has('types') || params.get('types').split(',').includes(t))).forEach((type, i) => { // types=a,b：只排這幾種
        const e = world.entities.find((x) => x.kind === 'npc' && x.type === type && !x.lined);
        if (!e) return;
        e.lined = true;
        e.x = e.px = p.x - 4.4 + i * 2.2;
        e.y = e.py = p.y - num('dist', 5);
        e.home = { x: e.x, y: e.y };
        e.angle = e.pangle = -Math.PI / 2;
        e.look = e.angle;
        e.state = 'idle';
        e.stateT = 99;
      });
    }
    // lineup=sniper（0.56）：一個狙擊手（sniper=sniperboss 換成王牌）在玩家東北邊 dist 格（預設 20）盯著玩家，看紅外線（hold 短一點還沒開槍）
    if (params.get('lineup') === 'sniper') {
      const type = params.get('sniper') === 'sniperboss' ? 'sniperboss' : 'sniper';
      const e = world.entities.find((x) => x.type === type && !x.dead) ?? spawnEnemy(world, type, p.x + 1, p.y);
      if (e) {
        e.x = e.px = p.x + num('dist', 20);
        e.y = e.py = p.y - 3;
        e.home = { x: e.x, y: e.y };
        const a = Math.atan2(p.y - e.y, p.x - e.x);
        e.perches = [{ x: e.x, y: e.y, views: [a] }];
        e.perchI = 0;
        e.state = 'perch';
        e.angle = e.pangle = e.look = a;
        e.awareness = 0.95;
      }
    }
    // walk=0：站在原地不走（靶場試槍用）；tx、ty：瞄準地圖上的這一格；secure=1：安全包裡放一件東西
    const lineup = params.get('lineup') === '1' || params.get('lineup') === 'enemies' || params.get('lineup') === 'sniper' || params.get('walk') === '0' || params.get('tbench') === '1'; // 1.9.0 tbench：站在工作台旁邊不要走開（不然工作台的畫面自己關掉）
    if (params.get('secure') === '1') (p.secure ??= []).push(makeItem(world, 'loot_goldbar', 2));
    // 殭屍模式（map=asylum）：zround=第幾回合（先跑 zsec 秒讓殭屍走過來；玩家不會死）、zbox=1 神秘箱轉出一把槍、zpts=分數
    // mates=數字：合作模式，旁邊站幾個隊友（看每個人的顏色、左上角的隊友欄；第二個倒地、第三個血很少）
    if (params.has('mates')) {
      world.coop = true;
      const names = ['小華', '阿明', '小美', '大雄'];
      for (let i = 0; i < Math.min(4, num('mates', 2)); i++) {
        const q = addPlayer(world, { name: names[i], spawn: { x: p.x + 1.4 + i * 1.3, y: p.y - 1.2 } });
        q.angle = q.pangle = -Math.PI / 2;
        if (i === 1) q.downed = { t: 20, revive: 0 };
        if (i === 2) q.hp = 25;
      }
      p.hp = 72;
    }
    if (world.zm && params.get('zot') === '1') world.zm.otForce = true; // zot=1：加班回合（彩蛋）
    if (world.zm && SPECIALS[params.get('zsp')]) world.zm.spForce = params.get('zsp'); // zsp=fog…：下一回合是這種特殊回合（配 zround）
    if (world.zm && params.get('zpower') === '1') world.zm.power = true; // 停電回合要先有電
    if (world.zm && params.has('zround')) {
      p.hp = p.maxHp = 1e6;
      skipToRound(world, num('zround', 1));
      for (let i = 0; i < num('zsec', 20) * 60; i++) stepWorld(world, { ...emptyInput(), aimX: p.x, aimY: p.y - 1 });
      p.hp = p.maxHp = 100;
      world.events.length = 0; // 先跑的這段不要播（受傷的紅光、聲音）
    }
    // 0.77 火車模式：tphase=route／rest／depart 直接跳到那個階段（看路線圖、休息站、開車倒數）；tvote=1 自己先投第一個
    //   0.77.1：tphase=reward 剛守住這一站（獎勵畫面）；tpick=第幾個 自己先選
    if (world.zm?.train && params.has('tphase')) {
      const T = world.zm.train;
      if (params.get('tphase') === 'reward') {
        for (const e of world.entities) if (e.horde) e.despawn = true;
        stationWin(world);
        if (T.lootMap?.station) startScavenge(world); // 0.92 車站：車門打開，下車搜
        T.phase = 'route';
        world.events.length = 0;
        if (params.has('tpick')) trainPick(world, p.id, Number(params.get('tpick')));
      } else T.phase = params.get('tphase');
      world.zm.state = 'calm';
      if (T.phase === 'depart') Object.assign(T, { next: nextChoices(T.run)[0]?.node ?? 0, timer: 4 });
      if (params.get('tvote') === '1') T.votes[p.id] = T.phase === 'rest' ? 1 : nextChoices(T.run)[0]?.node ?? 0;
    }
    // 0.80 火車模式：tturret=等級 平車上先放一座砲塔（子彈滿的）
    // 1.38.0 tpasslook=1：18 種乘客排成兩排站在月台上（看每一種長什麼樣子；tpasslook=sit 坐著）
    if (world.zm?.train && params.has('tpasslook')) {
      PASS_IDS.forEach((_, i) => {
        const e = spawnPassenger(world, { t: i, dest: world.zm.train.run.station + 2 }, 12.5 + (i % 9) * 1.6, TOP - 4.5 + Math.floor(i / 9) * 1.8, 'hide');
        e.crouching = params.get('tpasslook') === 'sit';
        e.angle = Math.PI / 2;
      });
    }
    if (world.zm?.train && (params.get('tpass') || params.get('tpasshide') === '1')) testPassengers(world, (params.get('tpass') ?? '').split(',').filter(Boolean), params.get('tpasshide') === '1'); // 0.94 乘客
    if (world.zm?.train && params.has('tboiler')) world.zm.train.run.boiler = Number(params.get('tboiler')) || 0; // 0.96 鍋爐的血量（看血條）
    if (world.zm?.train && params.has('twinlv')) world.zm.train.run.winLv = Array(9).fill(Math.max(0, Math.min(2, Number(params.get('twinlv')) || 0))); // 0.97 窗戶都升到第幾級（看鐵網、鋼板）
    if (world.zm?.train && params.has('tturret')) placeTrainTurret(world, { lv: num('tturret', 1), hp: 1e9, ammo: 90, kind: params.get('tkind'), fuel: 999, mod: params.get('tmod'), aim: params.get('taim') }, num('tslot', 0)); // 1.46.0 tslot=4（車頭前面的）、tmod=eco|power、taim=tough|window // 1.26.0 tkind=shot（霰彈塔）、flame（火焰塔，燃料滿的）；1.27.0 lamp（探照燈）
    // 1.48.0 txtraps=1：平車北邊的月台上放拒馬、詭雷、油桶，平車北邊的窗外裝通電鐵網（看陷阱的樣子）
    if (world.zm?.train && params.get('txtraps') === '1') {
      world.zm.train.run.xtraps = [{ k: 'cheval', x: 27.5, y: 17.5, n: 40 }, { k: 'mine', x: 30.5, y: 17.5, n: 1 }, { k: 'barrel', x: 33.5, y: 17.5, n: 1 }];
      const wi = world.zm.windows.find((q) => q.dy < 0 && q.x >= 29)?.wi;
      if (Number.isInteger(wi)) world.zm.train.run.wires = Object.assign(Array(wi + 1).fill(0), { [wi]: 24 });
    }
    if (world.zm?.train && params.has('tshells')) world.zm.train.run.shells = num('tshells', 0); // 1.44.0 tshells=3：全隊的砲彈箱
    if (world.zm?.train && params.has('tlups')) world.zm.train.run.lups = cleanLups(params.get('tlups').split(',')); // 1.28.0 tlups=horn,vent：裝好的車頭升級（看駕駛室的汽笛、蒸汽）
    // 1.42.0 ttide=1：海港的站直接滿潮（看淹水的岸邊）
    if (world.zm?.train?.tide && params.get('ttide') === '1') world.zm.train.tide.t = MAPFX.tide.low + MAPFX.tide.rise + 1;
    // 1.37.0 taff=rail:30,cult:-60：陣營的好感度（看路線圖下面的好感條、事件的好選項、商人的價錢）
    if (world.zm?.train && params.has('taff')) {
      const v = Object.fromEntries(params.get('taff').split(',').map((kv) => kv.split(':')).map(([k, n]) => [k, Number(n)]));
      world.zm.train.run.aff = cleanAff(FAC_IDS.map((k) => v[k] ?? 0));
    }
    if (world.zm?.train && TSPEC.kinds.includes(params.get('ttspec'))) world.zm.train.run.tspec = params.get('ttspec'); // 1.33.0 ttspec=ap（rapid、fire）：砲塔的專精（配 tturret=5）
    if (world.zm?.train && WINX.kinds.includes(params.get('twinx'))) { // 1.32.0 twinx=elec（spike、thick）：每一扇窗都升到最後一級
      const R = world.zm.train.run;
      R.winBr = params.get('twinx');
      R.winLv = world.zm.windows.map(() => 2);
      R.winX = world.zm.windows.map(() => 1);
    }
    if (world.zm?.train && params.get('tspike') === '1') world.zm.train.run.spikes = world.zm.windows.map(() => TSPIKE.hp); // 1.27.0 每一扇窗外都有尖刺護欄
    if (world.zm?.train && params.get('ttool') === '1') { // 1.32.1 看工具的樣子：地上兩個釘板（一個踩過）、兩扇窗加固過
      world.zm.train.run.ntraps = [{ x: 15.5, y: TOP + 3.2, n: 5 }, { x: 19.5, y: TOP + 3.2, n: 2 }];
      world.zm.train.brace = world.zm.windows.slice(0, 2).map((w) => w.wi);
    }
    if (world.zm?.train && params.has('tcabdoor')) world.zm.train.run.cabDoor = Number(params.get('tcabdoor')) || 0; // 1.31.5 鍋爐房前面的安全門還剩多少（300 滿）
    if (world.zm?.train && params.has('tpos')) { // 1.31.5 tpos=x,y：自己站到那裡（看駕駛室、安全門）
      const [x, y] = params.get('tpos').split(',').map(Number);
      if (Number.isFinite(x) && Number.isFinite(y)) Object.assign(p, { x, y });
    }
    if (world.zm?.train && params.get('tspike') === 'wear') world.zm.train.run.spikes = world.zm.windows.map((w, i) => TSPIKE.hp * [1, 0.7, 0.4, 0.15][i % 4]); // 1.31.4 磨損不一樣的（看四種樣子）
    // 1.19.0 tevent=1&tev=事件（roadblock、caravan、flare…）：這一站是那個事件；tevc=第幾個選項：一開始就選好（看人類敵人）
    if (world.zm?.train?.event && params.has('tev')) {
      const i = TRAIN_EVENTS.findIndex((q) => q.id === params.get('tev'));
      if (i >= 0) world.zm.train.event.e = i;
      if (i >= 0 && params.has('tevc')) eventChoice(world, num('tevc', 0), true);
    }
    // 1.12.0 tleg=1：撐過這段路到站（選卡；打那一波的時候加 tmap=1 打開面板看）；tdrops=1 前面放一排殭屍掉的東西；toff=1 砲塔關著（配 tturret）
    if (world.zm?.train && params.get('tleg') === '1') {
      world.zm.train.run.leg = world.players.map((q) => q.name);
      world.zm.train.legIn = false;
    }
    if (world.zm?.train && params.get('tdrops') === '1') TDROP_KINDS.forEach((k, i) => world.zm.drops.push({ kind: k, x: p.x - 2.5 + i, y: p.y - 1, t: 30, n: 1, ...(k === 'tmat' ? { mat: 'nail' } : {}) }));
    if (world.zm?.train && params.get('toff') === '1' && trainTurret(world)) trainTurret(world).off = true;
    // 1.16.0 tempty=1：地上的箱子都清空（配 ttal=0,0,4,0 看眼尖的空箱子）
    if (world.zm?.train && params.get('tempty') === '1') lootBoxes(world).forEach(([x, y]) => { const c = world.containerAt.get(y * world.map.w + x); if (c) c.items.length = 0; });
    // 0.89 火車模式：tmelee=近戰武器 拿在手上（taff=t_sharp,t_long 詞條）；tbench=1 站在工作台旁邊（材料各 3 個、零件 60、布 2），打開製作畫面
    if (world.zm?.train && MELEE[params.get('tmelee')]) {
      p.melee = makeItem(world, params.get('tmelee'));
      if (params.has('taff')) p.melee.aff = params.get('taff').split(',').filter((k) => TAFFIX_KEYS.includes(k)).slice(0, 2).map((k) => ({ k, t: 1 }));
      p.slot = 2;
    }
    // 1.35.0 tzt=zacid,zriot：北邊的窗外放這幾隻（看每一條線自己的殭屍）
    if (world.zm?.train && params.has('tzt')) {
      const wins = world.zm.windows.filter((w) => w.dy === -1 && !w.steel);
      params.get('tzt').split(',').filter((t) => ENEMIES[t]?.horde).forEach((t, i) => {
        const w = wins[(i * 2) % wins.length];
        spawnHordeAt(world, t, w, w.ax, w.ay - 3 - (i % 2)).zstate = 'out';
      });
    }
    // 0.93 火車模式的近戰：tfight=light｜heavy｜shove｜down 前面放三隻殭屍（打不死），揮一下；tk：揮出去之後再跑幾步才畫（看刀光、動作）
    let fight = null;
    if (world.zm?.train && params.has('tfight') && p.slot === 2 && p.melee) {
      for (const e of world.entities) if (e.horde) e.despawn = true;
      const win = world.zm.windows[0];
      const zs = [[1.1, 0], [0.85, 0.75], [0.85, -0.75]].map(([dx, dy]) => {
        const z = spawnHordeAt(world, 'zombie', win, p.x + dx, p.y + dy);
        z.zstate = 'in';
        z.hp = z.maxHp = 5000;
        z.zstunUntil = 1e9; // 站著不動、不咬
        return z;
      });
      p.angle = p.pangle = 0;
      fight = { kind: params.get('tfight'), aim: { x: zs[0].x, y: zs[0].y } };
    }
    // 1.11.0 tdev=tree（train、wave、coal、crash、cache）：開車一開始就跳出那個事件（tdevc=0 直接停車）
    if (world.zm?.train?.drive && params.has('tdev')) {
      const e = DRIVE_EVENTS.findIndex((q) => q.id === params.get('tdev'));
      if (e >= 0) world.zm.train.drive.ev = { e, at: 0 };
    }
    // 1.10.0 tdsec=tunnel（或 bridge）：開車的時候一開始就在隧道、長橋上；troof=N：車頂多 N 隻殭屍
    if (world.zm?.train?.drive && ['tunnel', 'bridge'].includes(params.get('tdsec'))) world.zm.train.drive.secs = [{ k: params.get('tdsec'), a: -0.5, b: 0.95 }];
    if (world.zm?.train?.drive && params.has('troof')) {
      for (let i = 0; i < Math.min(6, num('troof', 1)); i++) roofAdd(world, 'zombie', null, null);
      for (const r of world.zm.train.drive.roof) r.t += 60; // 自動測試很慢：先不要下來（畫面上的黑影也拉長）
      for (const ev of world.events) if (ev.type === 'troof') ev.t += 60;
      dispatchEvents();
    }
    // 1.9.0 tvest=vest_work（或 vest_tactical）：穿上背心、背包裡再放另一件；tsewn=1～2：縫過幾次口袋
    if (world.zm?.train && ITEMS[params.get('tvest')]?.cat === 'armor' && ITEMS[params.get('tvest')].cls === 0) {
      p.armor = makeItem(world, params.get('tvest'));
      p.inv.push(makeItem(world, params.get('tvest') === 'vest_work' ? 'vest_tactical' : 'vest_work'));
    }
    // 1.25.0 tval=1：背包裡放幾個貴重品（看商人的「賣貴重品」），全隊鐵板 3 片（看 HUD）
    if (world.zm?.train && params.get('tval') === '1') {
      const coins = makeItem(world, 'loot_coins', 1);
      coins.n = 3;
      p.inv.push(coins, makeItem(world, 'loot_pocketwatch', 1));
      world.zm.train.run.steel = 3;
    }
    if (world.zm?.train && params.has('tsewn')) {
      p.sewn = Math.max(0, Math.min(2, num('tsewn', 0)));
      p.pocketBonus = (p.pocketBonus ?? 0) + p.sewn * 2;
    }
    if (world.zm?.train && params.get('tbench') === '1') {
      p.x = 17;
      p.y = TOP + 3.5;
      world.zm.train.run.mats = Object.fromEntries(TMAT_KEYS.map((k) => [k, 3]));
      world.zm.train.run.parts = 60;
      const cloth = makeItem(world, 'loot_cloth', 2);
      cloth.n = 2;
      p.inv.push(cloth);
      craftUi.show();
    }
    // 0.76 火車模式：tsec=秒數，先跑這麼多秒（大家打不死），看殭屍走到火車、拆窗、爬進來
    if (world.zm?.train && params.has('tsec')) {
      for (const q of world.players) q.hp = q.maxHp = 1e6;
      for (let i = 0; i < num('tsec', 30) * 60; i++) stepWorld(world, { ...emptyInput(), aimX: p.x, aimY: p.y - 1 });
      for (const q of world.players) q.hp = q.maxHp = 100;
      world.events.length = 0;
    }
    if (world.zm && params.get('zbox') === '1') world.zm.box.roll = { t: ZM.boxRoll + 1, owner: p.id, teddy: false, weapon: 'rifle_mil' };
    if (world.zm && params.has('zpts')) p.pts = num('zpts', 500);
    // zpower=1 發電機開了；zperks=jug,tap 喝了這些；zdrops=1 地上擺五種道具；zacid=1 旁邊一灘酸液；zlineup=1 各種殭屍排一排
    if (world.zm && params.has('zperks')) {
      p.perks = params.get('zperks').split(',').filter((k) => PERKS[k]);
      applyPerks(p);
    }
    if (world.zm && params.get('zdrops') === '1') DROP_KINDS.forEach((k, i) => addDrop(world, k, p.x - 4 + i * 2, p.y - 3));
    if (world.zm && params.get('zacid') === '1') world.zm.acids.push({ x: p.x + 2.5, y: p.y - 1, t: 1, dur: 6, r: 1.3, dps: 10, owner: -1, type: 'spitter' });
    if (world.zm && params.get('zacid') === '2') world.zm.acids.push({ x: p.x + 2.5, y: p.y - 1, t: 1, dur: 60, r: 1.3, dps: 0, owner: -1, type: 'crawler', gas: true }); // zacid=2：毒氣回合的毒氣
    // zgun=武器 id：手上拿這把（zpap=1、2：強化幾次）；開一槍（fire=1 的話照原本的流程）
    if (world.zm && params.has('zgun')) {
      giveWeapon(world, p, params.get('zgun'));
      if (params.has('zpap') && p.weapons[p.slot]) {
        p.weapons[p.slot].pap = Math.max(1, Math.min(PAP.length, Math.round(num('zpap', 1))));
        p.weapons[p.slot].mag = 99;
      }
      p.fireCd = 0;
    }
    if (world.zm && params.get('zlineup') === '1') {
      const types = ['zombie', 'runner', 'crawler', 'bloater', 'spitter', 'armored', 'screamer', 'dog', 'jumper', 'grabber', 'tank'];
      const lined = world.entities.filter((e) => e.horde && !e.dead).slice(0, types.length);
      lined.forEach((e, i) => {
        e.type = types[i];
        e.radius = ENEMIES[types[i]].radius ?? e.radius;
        e.zstate = 'in';
        e.x = e.px = p.x - 10 + i * 2;
        e.y = e.py = p.y - num('zrow', 4); // zrow：排在前面幾格
        e.angle = e.pangle = Math.PI / 2;
        e.speed = e.baseSpeed = 0;
        e.bite = null;
      });
      for (const e of world.entities) if (e.horde && !lined.includes(e)) e.despawn = true;
    }
    // zboss=Boss 的種類：叫一隻出來，放在面前 zbd 格（看外觀、招式）
    if (world.zm && params.has('zboss') && ENEMIES[params.get('zboss')]?.zboss) {
      world.zm.state = 'active';
      world.zm.timer = 999;
      world.zm.bossPending = { type: params.get('zboss'), t: 0, tries: 9 };
      stepWorld(world, { ...emptyInput(), aimX: p.x, aimY: p.y - 1 });
      const b = world.byId.get(world.zm.bossId);
      if (b) {
        b.x = b.px = p.x + num('zbd', 4);
        b.y = b.py = p.y;
        b.angle = b.pangle = Math.PI;
      }
    }
    // ztrap=1：門全開、有電、陷阱全部開著（看陷阱的樣子）
    if (world.zm && params.get('ztrap') === '1') {
      BUY_DOORS.forEach((_, i) => openBuyDoor(world, i, null));
      world.zm.power = true;
      for (const t of world.zm.traps) Object.assign(t, { left: 30, coolLeft: 90 });
    }
    // zturret=1：面前放一座機槍塔（看外觀）
    if (world.zm && params.get('zturret') === '1') {
      p.angle = -Math.PI / 4;
      p.zturret = 1;
      placeTurret(world, p);
    }
    // znew=1：0.42 的新東西（看外觀）：壞掉的、半血的機槍塔；近的、遠的隱形屍；會丟鉤子的勾人屍（hold 短一點看紅線，長一點看鐵鍊）
    if (world.zm && params.get('znew') === '1') {
      world.zm.timer = 1e9;
      for (const e of world.entities) if (e.horde) e.despawn = true;
      world.zm.turrets.push({ id: 90, owner: p.id, x: p.x + 3, y: p.y + 0.5, angle: 0.3, hp: 0, broken: true, cd: 0 }, { id: 91, owner: p.id, x: p.x + 4, y: p.y + 2.5, angle: -0.5, hp: TURRET.hp * 0.45, broken: false, cd: 1e9 });
      const put = (type, x, y, extra = {}) => {
        const e = addEntity(world, combatant(makeBeast(type, { x, y, angle: Math.PI }, world.zm.rng)));
        Object.assign(e, { horde: true, hp: 1e6, maxHp: 1e6, lastHp: 1e6, dmg: 0, zstate: 'in', win: -1, groanT: 99, prog: { x, y, t: world.time } }, extra);
        e.speed = e.baseSpeed = 0;
        return e;
      };
      put('shade', p.x + 1.8, p.y - 1.2);
      put('shade', p.x + 7, p.y + 1);
      put('snagger', p.x + 6, p.y - 3, { hookReady: num('zhook', 0) });
      put('snagger', p.x - 6, p.y + 1, { hookReady: 1e9 });
      world.zm.turrets.push({ id: 92, owner: p.id, kind: 'flame', x: p.x + 5, y: p.y - 0.5, angle: 0, hp: 1200, broken: false, cd: 0, fuel: 30, tickT: 0, firing: false });
      put('zombie', p.x + 8, p.y - 0.8);
      put('zombie', p.x + 9, p.y + 0.2);
    }
    // z47=1：0.47 的新東西（看外觀）：Lv1、Lv3、Lv5 的機槍塔和火焰塔，盔甲屍（有防彈衣、壞了）、防火屍；zdark=N：停電還要撐 N 回合
    if (world.zm && params.get('z47') === '1') {
      world.zm.timer = 1e9;
      for (const e of world.entities) if (e.horde) e.despawn = true;
      [1, 3, 5].forEach((lv, i) => world.zm.turrets.push(
        { id: 95 + i, owner: p.id, kind: 'mg', x: p.x + 2 + i * 1.5, y: p.y + 2, angle: 0, hp: TURRET.hp, broken: false, cd: 1e9, level: lv },
        { id: 98 + i, owner: p.id, kind: 'flame', x: p.x + 2 + i * 1.5, y: p.y + 3.5, angle: 0, hp: FLAME.hp, broken: false, cd: 0, fuel: FLAME.fuel, tickT: 0, firing: false, level: lv },
      ));
      const put = (type, x, y, extra = {}) => {
        const e = addEntity(world, combatant(makeBeast(type, { x, y, angle: Math.PI }, world.zm.rng)));
        Object.assign(e, { horde: true, hp: 1e6, maxHp: 1e6, lastHp: 1e6, dmg: 0, zstate: 'in', win: -1, groanT: 99, prog: { x, y, t: world.time } }, extra);
        e.speed = e.baseSpeed = 0;
        return e;
      };
      put('armored', p.x + 3, p.y - 3, { vest: 100 });
      put('armored', p.x + 4.5, p.y - 3, { vest: 0 });
      put('fireman', p.x + 6, p.y - 3, { fireImmune: true });
    }
    if (world.zm && params.has('zdark')) world.zm.dark = num('zdark', 0);
    // zotlineup=1：加班回合（彩蛋）的人排一排（不會動，會講話），地上擺各種預警、畫的餅、燈、液晶；zotpay=1：薪資單（截圖用）
    if (world.zm && params.get('zotlineup') === '1') otLineup(p);
    if (world.zm && params.get('zotpay') === '1') {
      hud.showPayslip(true);
      hud.otPayT = 60;
    }
    // crouch=1：蹲下；hp=數字：設定生命（看血量警告）
    if (params.get('crouch') === '1') p.crouching = true;
    // stims=med_regen,med_focus：打這幾針；sides=med_guard,overdose：加上副作用（看畫面左下角）
    if (params.has('stims')) for (const id of params.get('stims').split(',')) inject(world, p, id);
    if (params.has('sides')) for (const id of params.get('sides').split(',')) if (id === 'overdose' || isNeedle(id)) (p.sides ??= []).push({ id, t: 20, tick: 0 });
    if (params.has('hp')) p.hp = num('hp', p.hp);
    const mouse = { x: num('ax', VIEW_W / 2 - 150), y: num('ay', VIEW_H / 2 - 95), inside: true };
    const aiming = params.get('aim') === '1';
    const firing = params.get('fire') === '1';
    renderer.render(1, 0, mouse, debug); // 先畫一幀，鏡頭位置才正確（第一步就開槍時瞄準點才不會算錯）
    let plan = [
      { n: lineup ? 0 : 40, moveY: -1 },
      { n: lineup ? 0 : 30, moveX: -1, sprint: true },
      { n: num('hold', 60), aiming, fireHeld: firing },
    ];
    if (fight) {
      const k = num('tk', 6);
      const charge = Math.round((TM_MELEE.tap + feelOf(p.melee.id).charge + 0.05) * 60);
      if (fight.kind === 'heavy' || fight.kind === 'down') plan = [{ n: 1, firePressed: true, fireHeld: true }, { n: charge - 1, fireHeld: true }, { n: fight.kind === 'down' ? 40 : k }];
      else if (fight.kind === 'charge') plan = [{ n: 1, firePressed: true, fireHeld: true }, { n: charge + 5, fireHeld: true }];
      else if (fight.kind === 'shove') plan = [{ n: 1, throw: 'smoke' }, { n: k }];
      else plan = [{ n: 1, firePressed: true, fireHeld: true }, { n: k }];
    }
    let steps = 0;
    let total = 0;
    for (const { n, ...cmd } of plan) {
      for (let i = 0; i < n; i++) {
        const m = fight ? fight.aim : params.has('tx') ? { x: num('tx', 0), y: num('ty', 0) } : renderer.screenToWorld(mouse.x, mouse.y);
        // 開火時每 15 步點一下，半自動武器也會射
        const tap = cmd.firePressed ?? (cmd.fireHeld && i % 15 === 0);
        if (fight) world.zm.toSpawn = 0;
        stepWorld(world, { ...emptyInput(), ...cmd, firePressed: tap, aimX: m.x, aimY: m.y });
        dispatchEvents();
        const t0 = performance.now();
        renderer.render(1, SIM_DT, mouse, debug);
        total += performance.now() - t0;
        steps++;
      }
    }
    hud.update(world, { debug, fps: 60, dt: SIM_DT, stats: renderer.stats, money: profile && !world.zm ? profile.money : null, quick: profile && !world.zm && !world.hs ? profile.quickbar : null });
    if (world.zm?.train && params.get('tbonus') === '1') startBonusVote(world); // 0.95 出發獎勵的投票
    if (world.zm?.train && params.get('tmap') === '1') { // 1.11.0 tmap=1：打開路線圖面板（開車的時候不會自己打開）
      trainUi.update(world);
      trainUi.open = true;
    }
    if (world.zm?.train && params.has('thover')) { // 1.31.4 thover=第幾個選項：滑鼠指著下一欄那一站（看說明會不會超出畫面）
      const ch = nextChoices(world.zm.train.run);
      trainUi.view = 'map';
      trainUi.hover = ch[Math.max(0, Math.min(ch.length - 1, Number(params.get('thover')) || 0))]?.node ?? -1;
    }
    if (world.zm?.train) trainUi.update(world); // 0.77 火車模式：路線圖、投票（自動測試只畫一幀，這裡直接畫）
    if (world.zm?.train && params.get('tintro') === '1') {
      trainIntroStart(world); // 0.93 開始前的玩法介紹
      trainIntro.update(world);
    }
    if (world.zm?.train) craftUi.update(world); // 0.89 工作台
    // testpanel=items、enemies、self、zstart（殭屍模式的測試：zombie、zguns）：打開測試面板的那一頁
    if (params.has('testpanel') && world.test) {
      shop.show('test', world);
      if (['items', 'enemies', 'self', 'zstart', 'zombie', 'zguns'].includes(params.get('testpanel'))) shop.test.tab = params.get('testpanel');
      if (params.has('cat')) shop.test.cat = params.get('cat');
      shop.update(world, profile);
    }
    // 介面檢查：inv=1 打開背包；loot=N 搜最近的箱子並先揭露 N 件；allitems=1 把所有物品擺出來看圖示
    if (params.get('allitems') === '1') {
      // items=a,b,c：只擺這幾樣（看新圖示用）
      const ids = params.has('items') ? params.get('items').split(',').filter((id) => Object.hasOwn(ITEMS, id)) : Object.keys(ITEMS);
      const items = ids.map((id) => makeItem(world, id, ITEMS[id].stack > 1 ? 2 : 1));
      const c = addContainer(world, { kind: 'pile', x: p.x, y: p.y, items, revealed: items.length });
      p.looting = c.id;
    } else if (params.has('loot')) {
      let best = null;
      for (const c of world.containers) if (!best || Math.hypot(c.x - p.x, c.y - p.y) < Math.hypot(best.x - p.x, best.y - p.y)) best = c;
      p.looting = best.id;
      // live=1 遊戲會繼續跑：站到箱子旁邊，不然離太遠會自動關掉
      if (params.get('live') === '1') {
        p.x = p.px = best.x;
        p.y = p.py = best.y + 0.9;
      }
      // boxitem=物品 id：在這個箱子裡多放一件（測試拖曳用）
      const extra = params.get('boxitem');
      if (extra && Object.hasOwn(ITEMS, extra)) best.items.unshift(makeItem(world, extra));
      best.revealed = Math.min(best.items.length, num('loot', 1));
      best.searchT = 0.3;
    }
    // downed=1：合作模式倒地的樣子（被扶到一半）；spectate=1：觀戰的樣子（看最近的一個敵人）
    if (params.get('downed') === '1') {
      world.coop = true;
      p.downed = { t: 18, revive: 0.4 };
    }
    if (params.get('spectate') === '1') {
      const target = world.entities.find((e) => e.kind === 'npc' && !e.dead);
      world.watch = { id: target.id, hp: 64, max: 100, name: '測試', down: false };
      world.viewer = target;
      hud.setSpectate(true);
    }
    if (params.get('downed') === '1' || params.get('spectate') === '1') hud.update(world, { debug, fps: 60, dt: SIM_DT, stats: renderer.stats, money: null });
    // ammo=子彈 id：主武器換成這種子彈（看右下角子彈名稱的顏色）
    if (params.has('ammo') && p.weapons[0] && ITEMS[params.get('ammo')]?.cat === 'ammo') {
      p.weapons[0].ammoId = params.get('ammo');
      p.inv.push(makeItem(world, params.get('ammo'), 30));
    }
    // fire=1：玩家前面燒一團火；blind=秒數：被閃光彈閃到；frac=leg／arm／both：骨折（看畫面、HUD 用）
    if (params.get('fire') === '1') world.fires.push({ x: p.x + 2.5, y: p.y, t: 1, dur: 8, radius: 2.5, tick: 0, item: 'throw_molotov', owner: -1, ownerName: '', ox: p.x, oy: p.y });
    if (params.has('blind')) p.blind = { t: num('blind', 2), max: 4.5 };
    if (params.get('burn') === '1') p.burn = { t: 2.5, tick: 0, item: 'throw_molotov', src: { id: -1, kind: 'npc', name: '', x: p.x, y: p.y } };
    if (params.has('frac')) p.fracture = { leg: params.get('frac') !== 'arm', arm: params.get('frac') !== 'leg' };
    if (params.has('frac') || params.has('blind') || params.has('ammo') || params.has('burn')) hud.update(world, { debug, fps: 60, dt: SIM_DT, stats: renderer.stats, money: null });
    // fullbag=1：背包塞滿金條（測試背包滿了的情況）
    if (params.get('fullbag') === '1') while (p.inv.length < capacity(p)) p.inv.push(makeItem(world, 'loot_goldbar', 1));
    // ping=1：周圍放五種標記（一個是隊友的、一個在畫面外）；wheel=spot／warn／help／ask／loot：畫按住中鍵的選單
    if (params.get('ping') === '1') {
      ['spot', 'ask', 'help', 'warn', 'loot'].forEach((k, i) => world.events.push({ type: 'ping', id: i === 2 ? -5 : p.id, name: '阿華', k, x: p.x - 8 + i * 4, y: p.y + (i % 2 ? 3 : -3) }));
      world.events.push({ type: 'ping', id: -5, name: '阿華', k: 'warn', x: p.x + 60, y: p.y + 12 });
      dispatchEvents();
      hud.update(world, { debug, fps: 60, dt: SIM_DT, stats: renderer.stats, money: null, pings: renderer.pings.list });
    }
    if (params.has('wheel')) renderer.pingWheel = { x: mouse.x, y: mouse.y, sel: params.get('wheel') };
    // say=1：最近的幾個敵人搬到面前說話（最後一個在背後：看不到，只有淡淡的字）
    if (params.get('say') === '1') {
      const near = world.entities.filter((e) => e.kind === 'npc' && !e.dead).sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y)).slice(0, 4);
      // 前三個放在看得到的空地上，最後一個放在看不到的地方
      const spots = [];
      for (let r = 2; r <= 14 && spots.length < 3; r += 1) {
        for (let k = 0; k < 24 && spots.length < 3; k++) {
          const x = p.x + Math.cos((k / 24) * Math.PI * 2) * r;
          const y = p.y + Math.sin((k / 24) * Math.PI * 2) * r;
          if (!world.map.isSolid(Math.floor(x), Math.floor(y)) && renderer.isVisible(x, y) && spots.every(([sx, sy]) => Math.hypot(sx - x, sy - y) > 3)) spots.push([x, y]);
        }
      }
      spots.push([p.x - 6, p.y - 3]);
      const lines = ['spot', 'reload', 'hurt', 'search'];
      near.forEach((e, i) => {
        if (!spots[i]) return;
        e.x = e.px = spots[i][0];
        e.y = e.py = spots[i][1];
        world.events.push({ type: 'say', id: e.id, kind: e.type, line: lines[i], v: i, x: e.x, y: e.y });
      });
      dispatchEvents();
    }
    // feet=1：最後一幀當作正在大步走（看走路時的腳）
    if (params.get('feet') === '1') Object.assign(renderer.animState(p.id), { v: 0.1, ph: Math.PI / 2, mv: p.angle, f: renderer.frame + 1 });
    if (params.get('inv') === '1') inv.showInv = true;
    // qedit=N：打開背包、編輯快捷欄（選第 N 格）
    if (params.has('qedit')) {
      profile = profile ?? newProfile();
      inv.showInv = true;
      inv.qedit = num('qedit', 0);
    }
    inv.update(world);
    if (profile || shop.mode === 'reload') shop.update(world, profile);
    renderer.target = p.looting === null && !inv.open ? findInteractable(world, p) : null;
    hud.setPrompt(renderer.target, world);
    renderer.render(1, 0, mouse, debug);
    if (['1', 'zombies', 'bosses'].includes(params.get('sheet'))) {
      hud.setVisible(false);
      renderer.drawSpriteSheet(params.get('sheet') === '1' ? '' : params.get('sheet'));
    }
    const inWall = world.map.isSolid(Math.floor(p.x), Math.floor(p.y));
    const states = {};
    for (const e of world.entities) {
      if (e.kind !== 'npc') continue;
      const k = e.dead ? (e.gibbed ? 'gibbed' : 'dead') : e.state;
      states[k] = (states[k] ?? 0) + 1;
    }
    result = {
      ok: errors.length === 0 && !inWall,
      errors,
      steps,
      avgFrameMs: Number((total / steps).toFixed(2)),
      visMs: Number(renderer.stats.visMs.toFixed(2)),
      rays: renderer.stats.rays,
      bullets: world.bullets.length,
      player: { x: Number(p.x.toFixed(2)), y: Number(p.y.toFixed(2)), hp: Math.ceil(p.hp), mag: p.weapons[p.slot]?.mag ?? -1 },
      npcs: states,
    };
  } catch (err) {
    result = { ok: false, errors: [...errors, String(err && err.stack ? err.stack : err)] };
  }
  statusEl.textContent = JSON.stringify(result);
  // live=1：做完以後遊戲繼續跑（測試滑鼠拖曳這類介面操作用），身上的東西寫在 #status 的 data-live
  if (params.get('live') === '1') {
    const ids = (list) => list.map((s) => (s ? `${s.id}:${s.n}` : null));
    const loop = () => {
      requestAnimationFrame(loop);
      try {
        // 按鍵照真正的遊戲處理（快捷欄 4～8、Tab 等）
        input.uiOpen = inv.open;
        const cmd = input.command(renderer, input.takePressed(), world.player.slot);
        if (cmd.quick >= 0) quickUse(cmd.quick);
        cmd.actions = inv.drain();
        if (cmd.interactPressed) openReloader(); // 野外的裝彈台（和真正的遊戲一樣）
        stepWorld(world, cmd);
        dispatchEvents();
        inv.update(world);
        if (profile || shop.mode === 'reload') shop.update(world, profile);
        renderer.render(1, SIM_DT, { x: VIEW_W / 2, y: VIEW_H / 2, inside: false }, debug);
        const p = world.player;
        const c = p.looting !== null ? world.containerById.get(p.looting) : null;
        statusEl.dataset.live = JSON.stringify({
          inv: ids(p.inv),
          secure: ids(p.secure ?? []),
          loot: c ? ids(c.items) : null,
          stash: world.stash ? ids(world.stash.items) : null,
          w: p.weapons.map((w) => w?.id ?? null),
          slot: p.slot,
          melee: p.melee?.id ?? null,
          quick: profile ? profile.quickbar : null,
          using: p.using?.id ?? null,
          errors,
        });
      } catch (err) {
        if (errors.length < 50) errors.push(String(err && err.stack ? err.stack : err));
      }
    };
    requestAnimationFrame(loop);
  }
}
