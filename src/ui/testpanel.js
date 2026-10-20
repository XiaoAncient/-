import { ITEMS, WEAPONS } from '../data/items.js';
import { ENEMIES } from '../data/enemies.js';
import { PERKS, TURRET_MAX_LV } from '../data/asylum.js';
import { SPECIALS, SPECIAL_KINDS } from '../data/specials.js';
import { DROP_KINDS, DROP_NAMES } from '../sim/zombies.js';
import {
  testItems, giveItem, giveAmmoForGuns, clearBag, spawnTestEnemy, clearEnemies, restock, healTester, hurtTester, toSpawn, setInfiniteAmmo,
  TEST_ENEMIES, TEST_ZOMBIES, TEST_BOSSES, TEST_ZGUNS, zSkip, zPoints, zBoss, zDrop, zGun, zPap, zPerk, zTurret, zPower, zDoors, zSpecial, zOvertime, zStop,
} from '../sim/testroom.js';

// 測試房間的面板（P 打開）：畫在商人面板的框裡（src/ui/shop.js 的 mode 'test'，開關、滑鼠都照商人面板的規矩）。
// 測試房間只在這台電腦上跑：按鈕直接改這台電腦的世界（src/sim/testroom.js），不經過連線

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

// 按鈕：kind 是點下去做什麼，data 是附帶的資料；on：開著的開關（亮起來）
function btn(text, kind, data = {}, on = false) {
  const b = el('button', `bench-go test-btn${on ? ' on' : ''}`, text);
  b.dataset.kind = kind;
  Object.assign(b.dataset, data);
  return b;
}

function row(title, ...children) {
  const r = el('div', 'test-row');
  if (title) r.append(el('span', 'test-label', title));
  const box = el('div', 'test-btns');
  box.append(...children);
  r.append(box);
  return r;
}

const ITEM_CATS = [['weapon', '槍'], ['melee', '近戰武器'], ['ammo', '子彈'], ['gear', '防彈衣、頭盔、背包'], ['med', '醫療品'], ['throw', '投擲物'], ['attachment', '配件'], ['repair', '修理工具'], ['valuable', '貴重品'], ['material', '素材'], ['key', '鑰匙']];
const ROUNDS = [1, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50];
const POINTS = [0, 5000, 50000, 500000];

export class TestPanel {
  constructor(shop) {
    this.shop = shop;
    this.tab = 'items';
    this.cat = 'weapon';
    this.zopt = { round: 10, pts: 50000, doors: true, power: true }; // 殭屍模式的測試：從第幾回合、幾分開始
    this.lv = 1; // 給機槍塔、火焰塔時是幾級
  }

  // 打開面板：留在上次的分頁；殭屍模式的世界和一般的分頁不一樣，換了就回到第一個分頁
  reset(world) {
    const tabs = world.zm ? ['zombie', 'zguns', 'self'] : ['items', 'enemies', 'self', 'zstart'];
    if (!tabs.includes(this.tab)) this.tab = tabs[0];
  }

  sig(world) {
    const p = world.player;
    const zm = world.zm;
    return JSON.stringify([this.tab, this.cat, this.zopt, this.lv, world.test, p.id, p.perks ?? [], p.zturret ?? 0, zm ? [zm.round, zm.state, zm.power, zm.dark, zm.spForce, zm.otForce, zm.doors] : 0]);
  }

  tabs(world) {
    const bar = el('div', 'bench-tabs');
    const list = world.zm ? [['zombie', '殭屍模式'], ['zguns', '武器、能力飲料'], ['self', '自己']] : [['items', '物品'], ['enemies', '敵人'], ['self', '自己'], ['zstart', '殭屍模式']];
    for (const [k, name] of list) {
      const b = el('button', `bench-tab${this.tab === k ? ' on' : ''}`, name);
      b.dataset.kind = 'ttab';
      b.dataset.tab = k;
      bar.append(b);
    }
    return bar;
  }

  render(E, world) {
    const t = world.test;
    E.title.textContent = world.zm ? '測試房間：殭屍模式' : '測試房間';
    E.money.textContent = `無敵 ${t.god ? '開' : '關'}　子彈無限 ${t.ammo ? '開' : '關'}`;
    const wrap = el('div', 'bench-wrap test-wrap');
    const body = this.tab === 'items' ? this.items() : this.tab === 'enemies' ? this.enemies(world) : this.tab === 'zstart' ? this.zstart() : this.tab === 'zombie' ? this.zombie(world) : this.tab === 'zguns' ? this.zguns(world) : this.self(world);
    wrap.append(this.tabs(world), body);
    E.body.replaceChildren(wrap);
    E.help.textContent = '這裡的東西帶不出去，存檔不會變　死了會在出生點重來　P、ESC 或 E 關閉　離開：ESC 暫停選單的「離開測試房間」';
  }

  items() {
    const box = el('div', 'test-col');
    const cats = el('div', 'test-btns');
    for (const [k, name] of ITEM_CATS) cats.append(btn(name, 'tcat', { cat: k }, this.cat === k));
    const grid = el('div', 'grid test-grid');
    for (const d of testItems(this.cat)) grid.append(this.shop.cell({ id: d.id, n: d.stack, uid: -1, ...(d.cat === 'weapon' ? { mag: d.mag } : {}) }, { kind: 'tgive', id: d.id }));
    box.append(cats, el('h4', '', '點一下放進背包（一整疊；槍的彈匣是滿的）　背包滿了放在腳下'), grid);
    box.append(row('', btn('身上的槍各補一疊子彈', 'tammo'), btn('清空背包', 'tclearbag')));
    return box;
  }

  enemies(world) {
    const box = el('div', 'test-col');
    box.append(row('叫出來', ...TEST_ENEMIES.map((k) => btn(ENEMIES[k].name, 'tenemy', { type: k }))));
    box.append(row('選項', btn('叫出來的站著不動', 'tfrozen', {}, world.test.frozen)));
    box.append(row('', btn('清掉敵人、屍體和地上的東西', 'tclear'), btn('箱子重新裝滿', 'trestock')));
    box.append(el('div', 'test-note', '靶場在大廳東邊的門出去（防彈衣 0～6 級各一個靶子，打不死）　大廳東北角上鎖的小房間要「雷達站機房鑰匙」（物品 → 鑰匙）'));
    return box;
  }

  self(world) {
    const t = world.test;
    const box = el('div', 'test-col');
    box.append(row('開關', btn('無敵', 'tgod', {}, t.god), btn('子彈無限', 'tinf', {}, t.ammo), btn('全亮（沒有視野錐，四周 30 格都看得到）', 'tsee', {}, Boolean(t.see))));
    const hurt = [['扣 30 血', 'hp'], ['閃光 3 秒', 'blind']];
    if (!world.zm) hurt.splice(1, 0, ['流血', 'bleed'], ['腳骨折', 'leg'], ['手骨折', 'arm']); // 殭屍模式沒有流血、骨折
    box.append(row('', btn('回滿（生命、體力，清掉流血、骨折、針劑）', 'theal'), btn('回到出生點', 'thome')));
    box.append(row('受傷', ...hurt.map(([name, what]) => btn(name, 'thurt', { what }))));
    return box;
  }

  zstart() {
    const o = this.zopt;
    const box = el('div', 'test-col');
    box.append(row('從第幾回合', ...ROUNDS.map((r) => btn(String(r), 'tzr', { r: String(r) }, o.round === r))));
    box.append(row('分數', ...POINTS.map((n) => btn(n.toLocaleString(), 'tzp', { n: String(n) }, o.pts === n))));
    box.append(row('一開始', btn('堵住的門全開', 'tzo', { k: 'doors' }, o.doors), btn('有電', 'tzo', { k: 'power' }, o.power)));
    box.append(row('', btn('開始殭屍模式的測試', 'tzstart')));
    box.append(el('div', 'test-note', '和平常的殭屍模式一樣，只是不記最高紀錄；裡面一樣按 P 打開測試面板（跳回合、叫 Boss、特殊回合、給槍、能力飲料、機槍塔）'));
    return box;
  }

  zombie(world) {
    const zm = world.zm;
    const box = el('div', 'test-col');
    box.append(el('div', 'test-note', `現在：第 ${zm.round} 回合（${zm.state === 'active' ? '進行中' : zm.state === 'over' ? '結束了' : '回合之間'}）　${zm.power ? '有電' : '沒電'}${zm.dark > 0 ? `　停電還有 ${zm.dark} 回合` : ''}`));
    box.append(row('跳到第幾回合', ...ROUNDS.map((r) => btn(String(r), 'tzskip', { r: String(r) }))));
    box.append(row('', btn('下一回合', 'tzskip', { r: String(zm.round + 1) }), btn('這一回合不再出殭屍', 'tzstop'), btn('清掉場上的殭屍', 'tclear'), btn('+5,000 分', 'tzpts', { n: '5000' }), btn('+50,000 分', 'tzpts', { n: '50000' })));
    box.append(row('叫一隻', ...TEST_ZOMBIES.map((k) => btn(ENEMIES[k].name, 'tenemy', { type: k })), btn('叫出來的站著不動', 'tfrozen', {}, world.test.frozen)));
    box.append(row('叫 Boss', ...TEST_BOSSES.map((k) => btn(ENEMIES[k].name, 'tzboss', { type: k }))));
    box.append(row('下一回合', ...SPECIAL_KINDS.map((k) => btn(SPECIALS[k].name, 'tzsp', { k }, zm.spForce === k)), btn('加班回合（彩蛋）', 'tzot', {}, zm.otForce)));
    box.append(row('掉落道具', ...DROP_KINDS.map((k) => btn(DROP_NAMES[k], 'tzdrop', { k }))));
    box.append(row('', btn('有電（停電也結束）', 'tzpower', {}, zm.power && !(zm.dark > 0)), btn('堵住的門全開', 'tzdoors', {}, zm.doors.every(Boolean))));
    return box;
  }

  zguns(world) {
    const p = world.player;
    const box = el('div', 'test-col');
    const grid = el('div', 'grid test-grid');
    for (const id of TEST_ZGUNS) grid.append(this.shop.cell({ id, n: 1, uid: -1, ...(WEAPONS[id] ? { mag: WEAPONS[id].mag } : {}) }, { kind: 'tzgun', id }));
    box.append(el('h4', '', '點一下拿這把槍（神秘箱抽得到的全部；子彈補滿）'), grid);
    box.append(row('', btn('手上那把強化一次', 'tzpap')));
    box.append(el('div', 'test-note', '叫出來的敵人、掉落道具都在面前（看滑鼠的方向）　能力飲料：點一下喝、再點一下吐掉（不限種數）　機槍塔、火焰塔：先選等級再給，按 B 放下'));
    box.append(row('能力飲料', ...Object.entries(PERKS).map(([k, d]) => btn(d.name, 'tzperk', { k }, (p.perks ?? []).includes(k)))));
    const lv = [];
    for (let i = 1; i <= TURRET_MAX_LV; i++) lv.push(btn(`Lv${i}`, 'tzlv', { lv: String(i) }, this.lv === i));
    box.append(row('機槍塔、火焰塔', ...lv, btn('給一座機槍塔', 'tzturret', { k: 'mg' }), btn('給一座火焰塔', 'tzturret', { k: 'flame' })));
    return box;
  }

  // 點了按鈕、格子（t 是有 data-kind 的元素）
  click(t, world) {
    const p = world.player;
    const say = (text, bad = false) => this.shop.say(text, bad);
    const k = t.dataset.kind;
    const d = t.dataset;
    if (k === 'ttab') {
      if (['items', 'enemies', 'self', 'zstart', 'zombie', 'zguns'].includes(d.tab)) this.tab = d.tab;
      return;
    }
    if (k === 'tcat') {
      if (ITEM_CATS.some(([c]) => c === d.cat)) this.cat = d.cat;
      return;
    }
    if (k === 'tgod') {
      world.test.god = !world.test.god;
      return say(world.test.god ? '無敵：開（照樣會被打中，只是不扣血）' : '無敵：關');
    }
    if (k === 'tinf') {
      setInfiniteAmmo(world, !world.test.ammo);
      return say(world.test.ammo ? '子彈無限：開（換彈不用子彈）' : '子彈無限：關');
    }
    if (k === 'tsee') {
      world.test.see = !world.test.see;
      return say(world.test.see ? '全亮：開' : '全亮：關（照平常的視野）');
    }
    if (k === 'tfrozen') {
      world.test.frozen = !world.test.frozen;
      return say(world.test.frozen ? '之後叫出來的會站著不動' : '之後叫出來的會照平常行動');
    }
    if (k === 'tclear') return say(`清掉了 ${clearEnemies(world)} 個`);
    if (k === 'theal') {
      healTester(world, p);
      return say('回滿了');
    }
    if (k === 'thurt') {
      hurtTester(world, p, d.what);
      return say(t.textContent);
    }
    if (k === 'thome') {
      toSpawn(world, p);
      return say('回到出生點了');
    }
    if (k === 'tzstart') return this.shop.onTest?.('zombies', { ...this.zopt });
    if (k === 'tzr') this.zopt.round = Number(d.r) || 1;
    else if (k === 'tzp') this.zopt.pts = Number(d.n) || 0;
    else if (k === 'tzo' && (d.k === 'doors' || d.k === 'power')) this.zopt[d.k] = !this.zopt[d.k];
    else if (k === 'tzlv') this.lv = Number(d.lv) || 1;
    if (['tzr', 'tzp', 'tzo', 'tzlv'].includes(k)) return;
    if (!world.zm) return this.roomClick(t, world, say);
    return this.zombieClick(t, world, say);
  }

  roomClick(t, world, say) {
    const p = world.player;
    const k = t.dataset.kind;
    if (k === 'tgive') {
      const r = giveItem(world, p, t.dataset.id);
      if (!r) return say('拿不了', true);
      const n = r.n > 1 ? ` ×${r.n}` : '';
      return say(r.lost ? `${r.name}${n}：背包滿了，地上也放不下` : r.dropped ? `${r.name}${n}：背包滿了，放在腳下` : `拿了 ${r.name}${n}`, Boolean(r.lost));
    }
    if (k === 'tammo') {
      const n = giveAmmoForGuns(world, p);
      return say(n ? `補了 ${n} 種子彈` : '身上沒有槍', !n);
    }
    if (k === 'tclearbag') return say(`背包清掉了 ${clearBag(p)} 格`);
    if (k === 'tenemy') {
      const e = spawnTestEnemy(world, p, t.dataset.type);
      return e ? say(`叫出來了：${e.name}`) : say('叫不出來', true);
    }
    if (k === 'trestock') return say(`${restock(world)} 個箱子重新裝滿了`);
  }

  zombieClick(t, world, say) {
    const p = world.player;
    const k = t.dataset.kind;
    const d = t.dataset;
    if (k === 'tzskip') {
      const r = Math.max(1, Math.min(50, Number(d.r) || 1));
      zSkip(world, r);
      return say(`跳到第 ${r} 回合`);
    }
    if (k === 'tzstop') {
      zStop(world);
      return say('這一回合不再出新的殭屍');
    }
    if (k === 'tzpts') {
      zPoints(world, p, Number(d.n) || 0);
      return say(`+${(Number(d.n) || 0).toLocaleString()} 分`);
    }
    if (k === 'tenemy') {
      const e = spawnTestEnemy(world, p, d.type);
      return e ? say(`叫出來了：${e.name}`) : say('叫不出來', true);
    }
    if (k === 'tzboss') {
      const err = zBoss(world, d.type);
      return say(err ?? `${ENEMIES[d.type].name}出來了`, Boolean(err));
    }
    if (k === 'tzsp') {
      zSpecial(world, d.k);
      return say(`下一回合是${SPECIALS[d.k]?.name ?? ''}`);
    }
    if (k === 'tzot') {
      zOvertime(world);
      return say('下一回合是加班回合');
    }
    if (k === 'tzdrop') {
      zDrop(world, p, d.k);
      return say(`面前放了「${DROP_NAMES[d.k] ?? ''}」，走過去撿`);
    }
    if (k === 'tzpower') {
      zPower(world, p);
      return say('有電了');
    }
    if (k === 'tzdoors') {
      zDoors(world);
      return say('堵住的門全開了');
    }
    if (k === 'tzgun') {
      zGun(world, p, d.id);
      return say(`拿了 ${ITEMS[d.id]?.name ?? ''}`);
    }
    if (k === 'tzpap') {
      const err = zPap(world, p);
      return say(err ?? '強化好了', Boolean(err));
    }
    if (k === 'tzperk') {
      const had = (p.perks ?? []).includes(d.k);
      zPerk(world, p, d.k);
      return say(`${had ? '吐掉' : '喝了'}${PERKS[d.k]?.name ?? ''}`);
    }
    if (k === 'tzturret') {
      const err = zTurret(p, d.k, this.lv);
      return say(err ?? `給了一座 Lv${this.lv} 的${d.k === 'flame' ? '火焰塔' : '機槍塔'}：按 B 放下`, Boolean(err));
    }
  }
}
