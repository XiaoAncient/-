import { ITEMS } from '../data/items.js';
import { addItem } from './inventory.js';
import { putInStash } from './containers.js';
import { buildStash, dumpItems } from './profile.js';
import { upgradeBonus } from '../data/upgrades.js';
import { attValue } from '../data/attachments.js';

// 裝備保險：出發前在商人那裡保，最多 3 件（槍、近戰武器、防彈衣、頭盔、背包），保費是價值的 15%，只保這一局。
// 死掉、失蹤時保了險的東西會送回來（到商人那裡領，槍的彈匣是空的）；但被別人撿走的就回不來了。
//   單人：沒有人會撿，一定回得來
//   連線：離開這一局時，房主把屍體上還在的收回來送給你（已經被撿走的不會回來，也就不會變成兩份）
export const INSURANCE = { max: 3, rate: 0.15, min: 50, wear: 0.8 }; // 1.49.0 試玩 wear：送回來的護甲、頭盔耐久剩幾成（之前照出發的時候：死掉拿回好好的，撤離反而帶回打壞的）
// 保險顧問（安全屋升級）0、1、2 級：最多保幾件、保費幾成。cap：存檔、連線最多認幾件（最高級的件數）
export const BROKER = [{ max: 3, rate: 0.15 }, { max: 4, rate: 0.12 }, { max: 5, rate: 0.1 }];
export const INS_CAP = 5;

function broker(profile) {
  return BROKER[profile ? upgradeBonus(profile.upgrades, 'broker') : 0] ?? BROKER[0];
}
export function insMax(profile) {
  return broker(profile).max;
}
export function insRate(profile) {
  return broker(profile).rate;
}
const CATS = new Set(['weapon', 'melee', 'armor', 'helmet', 'backpack']);
const TOKEN = /^[\w-]{1,32}$/;

export function insurable(it) {
  return Boolean(it) && CATS.has(ITEMS[it.id]?.cat);
}

// 保費（profile：看保險顧問幾級；沒給就是 15%）
export function premium(it, profile) {
  const d = ITEMS[it.id];
  const aff = 1 + 0.12 * (it.aff ?? []).reduce((s, a) => s + a.t, 0); // 有詞條的比較貴
  return Math.max(INSURANCE.min, Math.round((d.value * aff + attValue(it)) * insRate(profile))); // 槍上的配件也一起保
}

// 身上的東西（裝備欄、背包）
export function carried(p) {
  return [...p.weapons, p.melee, p.armor, p.helmet, p.backpack, ...p.inv].filter(Boolean);
}

export function insuredCount(p) {
  return carried(p).filter((it) => it.ins).length;
}

export function validToken(t) {
  return typeof t === 'string' && TOKEN.test(t);
}

// 保險（安全屋裡）：回傳錯誤訊息，成功是 null
export function insure(world, profile, uid) {
  const p = world.player;
  const it = carried(p).find((s) => s.uid === uid);
  if (!it || !insurable(it)) return '只能保身上的槍、近戰武器、防彈衣、頭盔、背包';
  if (it.ins) return '已經保過了';
  if (insuredCount(p) >= insMax(profile)) return `最多只能保 ${insMax(profile)} 件`;
  const cost = premium(it, profile);
  if (profile.money < cost) return '錢不夠';
  profile.money -= cost;
  it.ins = `r${profile.stats.raids}-${world.nextUid++}`;
  return null;
}

// 取消保險（出發前）：照現在的保費退錢（保了之後才升級保險顧問的話，退的會少一點）
export function uninsure(world, profile, uid) {
  const it = carried(world.player).find((s) => s.uid === uid);
  if (!it || !it.ins) return '這件沒有保險';
  delete it.ins;
  profile.money += premium(it, profile);
  return null;
}

// 出發：記下保了險的東西（出發時的樣子）
export function departInsurance(profile) {
  const L = profile.loadout;
  const all = [...L.weapons, L.melee, L.armor, L.helmet, L.backpack, ...L.inv].filter(Boolean);
  profile.insured = all.filter((d) => validToken(d.ins)).slice(0, insMax(profile)).map((d) => ({ ...d, ...(d.att ? { att: { ...d.att } } : {}) }));
}

// 這一局結束：tokens 是回得來的那幾件（'all' 全部）。回來的先放在商人那裡，回傳幾件。
// 槍送回來時彈匣是空的：出發時記下的彈匣不算（局裡退彈、換子彈退出來的子彈才不會變兩份）
export function settleInsurance(profile, tokens) {
  const list = profile.insured ?? [];
  const back = tokens === 'all' ? list : list.filter((d) => Array.isArray(tokens) && tokens.includes(d.ins));
  const empty = ({ ins, ...rest }) => {
    const out = rest.mag !== undefined ? { ...rest, mag: 0 } : rest;
    return out.dur > 0 ? { ...out, dur: Math.max(0.1, Math.round(out.dur * INSURANCE.wear * 10) / 10) } : out; // 1.49.0 磨損
  };
  profile.insReturn = [...(profile.insReturn ?? []), ...back.map(empty)].slice(0, 20);
  profile.insured = [];
  return back.length;
}

// 保險只保一局：身上、倉庫的東西都拿掉保險
export function clearIns(profile) {
  const L = profile.loadout;
  for (const d of [...L.weapons, L.melee, L.armor, L.helmet, L.backpack, ...L.inv, ...(L.secure ?? []), ...profile.stash]) if (d) delete d.ins;
}

// 領回保險送回來的東西：放進背包，放不下放倉庫；都放不下的下次再領
export function claimInsurance(world, profile) {
  const p = world.player;
  const items = buildStash(world, profile.insReturn ?? []);
  if (!items.length) return '沒有東西可以領';
  const left = [];
  for (const it of items) if (addItem(world, p, it) > 0 && !(world.stash && putInStash(world.stash, it))) left.push(it);
  if (world.stash) world.stash.revealed = world.stash.items.length;
  profile.insReturn = dumpItems(left);
  return left.length ? '背包和倉庫放不下，剩下的下次再領' : null;
}
