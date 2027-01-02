// 安全屋和一局之間的流程（純資料，不碰畫面）：和原版 src/main.js 一樣，什麼時候存檔、死了剩什麼、撤離帶回什麼
import { newProfile, sanitizeProfile, ensureBasics, emptyLoadout, dumpLoadout, dumpItems, loadoutValue } from '../../src/sim/profile.js';
import { refreshTrader, aidReady, aidAfterRaid, AID_TEXT } from '../../src/sim/trader.js';
import { carried, departInsurance, settleInsurance, clearIns } from '../../src/sim/insurance.js';
import { medbayRepair } from '../../src/sim/upgrades.js';
import { UPGRADES, upgradeBonus } from '../../src/data/upgrades.js';
import { previewExtracts } from '../../src/sim/raid.js';
import { CASE } from './fitems.js';
import { TEST } from './fdata.js';
import { cleanMaid } from './fmaidtalk.js';
import { ITEMS } from '../../src/data/items.js';

export const randomSeed = () => (crypto.getRandomValues(new Uint32Array(1))[0] & 0x7fffffff) || 1;

// 測試房間的密碼：只存雜湊（和原版一樣，原始碼裡看不到密碼）。這只是一道門：裡面的東西帶不出去，存檔不會變
export function passHash(s) {
  let h = 0x811c9dc5;
  for (const c of `mist-forest-fps-test:${s.trim()}`) h = Math.imul(h ^ c.codePointAt(0), 0x01000193) >>> 0;
  return h;
}
export const passOk = (s) => typeof s === 'string' && s.length <= 32 && passHash(s) === TEST.pass;

// 存檔只留搜打撤的：搶劫、火車的不帶
function lean(profile) {
  delete profile.heist;
  delete profile.train;
  return profile;
}
const tidy = (profile) => {
  ensureBasics(profile);
  refreshTrader(profile);
  return lean(profile);
};
// 見面禮：每個存檔送一次 G胖的私密箱箱，放在倉庫，第一把鑰匙免費。之前就在玩的存檔也有
// gift：還有幾把免費的鑰匙（沒有這一欄就是還沒送過）
// school：新手教學玩過了沒（沒有這一欄就是還沒，之前就在玩的存檔也要玩一次）：done 撤離過、skip 按了跳過
// maid：和吳小刻的關係（fmaidtalk.js）
function welcome(profile, { gift, school, maid } = {}) {
  profile.maid = cleanMaid(maid);
  if (['done', 'skip'].includes(school)) profile.school = school;
  profile.gift = Number.isInteger(gift) && gift >= 0 && gift <= CASE.gift ? gift : CASE.gift;
  if (gift === undefined) profile.stash.push({ id: CASE.id, n: 1 });
  return profile;
}
// raw：存檔檔案的內容，null 是第一次玩
export const load = (raw) => tidy(welcome(raw ? sanitizeProfile(raw) : newProfile(), raw ?? {}));
// 匯入的檔案：不是存檔就回傳 null
export function importSave(text) {
  try {
    const raw = JSON.parse(text);
    if (!raw || typeof raw !== 'object' || !Number.isInteger(raw.version) || typeof raw.loadout !== 'object' || !Array.isArray(raw.stash)) return null;
    return tidy(welcome({ ...sanitizeProfile(raw), inRaid: false }, raw));
  } catch {
    return null;
  }
}

// 打開遊戲：上一局沒有正常結束（關掉網頁）算失蹤，不然關掉就能保住裝備。回傳要說的話
export function resume(profile) {
  if (!profile.inRaid) return '';
  profile.inRaid = false;
  profile.loadout = emptyLoadout(profile.loadout.secure);
  profile.stats.deaths++;
  settleInsurance(profile, 'all');
  clearIns(profile);
  tidy(profile);
  return profile.loadout.secure.length ? '上一局沒有正常結束，身上的東西遺失了（安全包裡的還在）' : '上一局沒有正常結束，身上的東西遺失了';
}

// 走進安全屋要說什麼
export function greeting(profile, note = '') {
  if (profile.gift > 0 && profile.stash.some((it) => it.id === CASE.id)) return `見面禮：倉庫裡有一箱「${ITEMS[CASE.id].name}」，鑰匙免費，找商人按「開箱」${aidReady(profile) ? '。免費補給也可以領' : ''}`;
  const ins = [profile.insReturn?.length ? `保險送回來 ${profile.insReturn.length} 件，在商人那裡領：${names(profile.insReturn)}` : '', note].filter(Boolean).join('。');
  if (profile.insReturn?.length) return `${ins}${aidReady(profile) ? '。免費補給也可以領' : ''}`;
  if (aidReady(profile)) return `${note ? `${note}。` : ''}商人那邊可以領免費補給：${AID_TEXT}`;
  return note;
}

// 下一局的種子：先擲好存起來，情報桌才說得出哪些撤離點會開
export function seedOf(profile) {
  profile.nextSeed ||= randomSeed();
  return profile.nextSeed;
}
// map：哪一張地圖（src/data/maps.js 的 id）
export function intelText(profile, map = 'forest') {
  const u = UPGRADES.intel;
  if (upgradeBonus(profile.upgrades, 'intel') <= 0) return `蓋了${u.name}（工作檯的「升級安全屋」），出發前就知道隨機的撤離點這一局開不開`;
  return `${u.name}：${previewExtracts(seedOf(profile), map).map((e) => `${e.id} ${e.name}${e.open ? '會開' : '不開'}`).join('、')}`;
}
export const gearText = (profile) => `身上的東西（價值 ${loadoutValue(profile.loadout).toLocaleString()} 元）會一起帶進去：撤離就帶回來，死了就沒了。倉庫裡的東西很安全。`;

// 出發：標記「在一局裡」，記下保了險的東西。回傳這一局的種子
export function depart(profile) {
  const seed = seedOf(profile);
  profile.nextSeed = randomSeed();
  departInsurance(profile);
  profile.inRaid = true;
  profile.stats.raids++;
  return seed;
}

// 局裡安全包有變：馬上記下來（關掉網頁也還在）。回傳有沒有變
export function keepSecure(profile, p) {
  if (!profile.inRaid || p.result?.extracted) return false;
  const now = dumpItems(p.secure ?? []);
  if (JSON.stringify(now) === JSON.stringify(profile.loadout.secure ?? [])) return false;
  profile.loadout.secure = now;
  return true;
}

// 一局結束（撤離、死掉、失蹤、放棄）。回傳回到安全屋要說的話
// tokens：保了險的哪些送得回來。'all' 全部；連線的時候是房主說的那些；null 還不知道（之後再用 settleLate）
export function settle(profile, w, tokens = 'all') {
  if (!profile.inRaid) return '';
  const p = w.player;
  const out = Boolean(p.result?.extracted);
  let note = '';
  profile.inRaid = false;
  profile.stats.kills += w.kills;
  if (out) {
    profile.loadout = dumpLoadout(p);
    const fixed = medbayRepair(profile);
    if (fixed) note = `醫療站把護甲修好了 ${fixed} 點`;
    profile.stats.extracts++;
    profile.insured = [];
  } else {
    profile.loadout = emptyLoadout(dumpItems(p.secure ?? []));
    profile.stats.deaths++;
    if (tokens !== null) note = settleLate(profile, tokens); // 單人沒有人會撿：一定送得回來
  }
  clearIns(profile);
  aidAfterRaid(profile, { extracted: out, died: p.dead === true && !out, seconds: w.time - (w.since ?? 0) }); // since：連線時幾秒之後才進來的
  tidy(profile);
  return note;
}

// 連線：這一局根本沒開始就斷了，當作沒出發（東西照舊）
export function undepart(profile) {
  if (!profile.inRaid) return;
  profile.inRaid = false;
  profile.stats.raids = Math.max(0, profile.stats.raids - 1);
  profile.insured = [];
}
// 連線死掉之後，離開的時候房主才說保險的東西有沒有被撿走
// 回傳哪幾件沒有送回來（都回來了是空的）
export function settleLate(profile, tokens) {
  const lost = tokens === 'all' ? [] : (profile.insured ?? []).filter((d) => !Array.isArray(tokens) || !tokens.includes(d.ins));
  settleInsurance(profile, tokens);
  return lost.length ? `保險沒送回來的：${names(lost)}（被隊友拿走了，或是沒來得及收）` : '';
}
const names = (list) => list.map((d) => ITEMS[d.id]?.name ?? d.id).join('、');
// 在商人那裡領保險送回來的：放到哪裡說清楚（was：領之前的清單，left：還沒領到的，had：領之前背包裡有哪些）
export function claimText(was, left, inv, had) {
  const bag = inv.filter((it) => !had.has(it.uid));
  const rest = was.map((d) => d.id);
  for (const d of [...bag, ...left]) {
    const i = rest.indexOf(d.id);
    if (i >= 0) rest.splice(i, 1);
  }
  const part = (title, list) => (list.length ? `${title}：${names(list)}` : '');
  return ['領回來了', part('放進背包', bag), part('放進倉庫（背包滿了）', rest.map((id) => ({ id }))), part('都放不下，下次再領', left)].filter(Boolean).join('。');
}
// 身上保了險的東西（放棄、斷線的時候都送得回來，沒有人撿得到）
export const insuredOn = (p) => carried(p).map((it) => it.ins).filter(Boolean);
