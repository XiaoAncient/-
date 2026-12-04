// 火車模式的路線圖、投票、獎勵畫面（0.77、0.77.1）：蓋在遊戲畫面上的面板。
//   獎勵畫面（守住一站之後）：全隊拿到的燃料、木板；每個人選一個（2～3 張選項卡）；隊友選了什麼
//   route：路線圖，點下一欄可以去的站就是投票（要等每個人都投了才會走）；rest：休息站的兩個選項；depart：決定了，開車倒數
//   每一站進到這些階段時自動打開（打完先看獎勵）；M 打開／關掉（ESC 也可以關），關掉之後還是可以在車上走動、補木板、包紮
//   一律用 textContent 畫字（名字是別人送來的）
import { eventDef, optionOk, reqParts, hostileOnly, fightOpt } from '../sim/trainevent.js';
import { FACTIONS, FAC_NAME, AFF, TIER_NAMES, affOf, tierOf, tierFor, priceMul, priceOf, friendlyTo } from '../data/trainfaction.js';
import { START_EVENT } from '../data/trainevents.js';
import { passList, fuelMul, passHas } from '../sim/trainpass.js';
import { PASS, PASS_TYPES } from '../data/trainpass.js';
import { drawRouteMap, hitRoute, RW, RH } from '../render/routemap.js';
import { nextChoices, nodeName, ammoCard, cardGun, winCards } from '../sim/trainrun.js';
import { ITEMS } from '../data/items.js';
import { gearOf, driveLeft } from '../sim/traindrive.js';
import { outsideCount } from '../sim/trainloot.js'; // 1.9.1
import { WRECK_SITE, WINX, TSPEC, carOpen, lupOpen, SEG_NAMES } from '../data/train.js';
import { depotAt, ROUTE, REWARD_INFO, TRADE, LOOT_SITES, STATION_SITES, CAR_TYPES, CAR_IDS, XCAR, layOf, maxCars, LOCO_UPS, LOCO_UP_IDS, TVAL, TVAL_IDS } from '../data/train.js';
import { locoOf } from '../data/trainmeta.js';
import { TRAIN_EVENTS, DRIVE_EVENTS, DRIVE_EV } from '../data/trainevents.js';
import { PLAYER_COLORS, colorOf } from '../data/players.js';

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};
const optText = (o) => `${REWARD_INFO[o.k]?.name ?? ''} +${o.n}${REWARD_INFO[o.k]?.unit ?? ''}`;

export class TrainUi {
  constructor(root, { onVote, onPick, onBuy, onSell, onCar, onLup, onWinBr, onTspec, onHelp }) {
    this.onVote = onVote;
    this.onTspec = onTspec; // 1.33.0 機廠：砲塔的專精
    this.onWinBr = onWinBr; // 1.32.0 機廠：窗戶的最後一級
    this.onCar = onCar; // 0.98 機廠：加掛車廂
    this.onLup = onLup; // 1.7.0 機廠：車頭升級
    this.onHelp = onHelp; // 0.93 玩法說明
    this.onPick = onPick;
    this.onBuy = onBuy; // 0.81 商人
    this.onSell = onSell; // 1.25.0 賣貴重品
    this.el = el('div', 'train-ui');
    this.el.hidden = true;
    this.title = el('div', 'tu-title');
    this.canvas = el('canvas', 'tu-map');
    this.canvas.width = RW;
    this.canvas.height = RH;
    this.aff = el('div', 'tu-aff'); // 1.37.0 陣營的好感度（路線圖下面）
    this.reward = el('div', 'tu-reward');
    this.shop = el('div', 'tu-reward tu-shop'); // 0.81 商人的貨架（樣子跟獎勵畫面一樣）
    this.rest = el('div', 'tu-rest');
    this.status = el('div', 'tu-status');
    const nav = el('div', 'tu-nav');
    this.switchBtn = el('button', 'tu-switch');
    this.switchBtn.addEventListener('click', () => {
      const T = this.world?.zm?.train;
      const other = T && this.hasReward(T) ? 'reward' : 'shop'; // 獎勵畫面、商人跟路線圖換來換去
      this.view = this.view === 'map' ? other : 'map';
      this.rewardKey = '';
      this.shopKey = '';
    });
    this.shopBtn = el('button', 'tu-switch'); // 1.13.1 審查：商人、機廠的站也有這段路的獎勵（1.12.0）：切換鈕只在獎勵、路線圖之間換，另外一個按鈕去商人、機廠
    this.shopBtn.addEventListener('click', () => {
      this.view = 'shop';
      this.rewardKey = '';
      this.shopKey = '';
    });
    const close = el('button', 'small', '先在車上整理（M 再打開）');
    close.addEventListener('click', () => this.close());
    const help = el('button', 'small', '玩法說明');
    help.addEventListener('click', () => this.onHelp?.());
    nav.append(this.switchBtn, this.shopBtn, close, help);
    this.el.append(this.title, this.canvas, this.aff, this.reward, this.shop, this.rest, this.status, nav);
    root.append(this.el);
    // 1.31.4 還有事要自己決定、面板關著：畫面上方一直閃的提示（nudge）
    this.nag = el('div', 'tu-nag');
    this.nag.hidden = true;
    root.append(this.nag);
    this.nagged = ''; // 自動打開過的那一件事（一件事只自動打開一次；自己關掉的不會再跳）
    this.ctx = this.canvas.getContext('2d');
    this.open = false;
    this.autoKey = '';
    this.view = 'map';
    this.hover = -1;
    this.world = null;
    const toMap = (e) => {
      const r = this.canvas.getBoundingClientRect();
      return [((e.clientX - r.left) / r.width) * RW, ((e.clientY - r.top) / r.height) * RH];
    };
    this.canvas.addEventListener('mousemove', (e) => {
      const T = this.world?.zm?.train;
      this.hover = T && T.phase === 'route' ? hitRoute(...toMap(e), T.run) : -1;
      this.canvas.style.cursor = this.hover >= 0 ? 'pointer' : 'default';
    });
    this.canvas.addEventListener('mouseleave', () => (this.hover = -1));
    this.canvas.addEventListener('click', (e) => {
      const T = this.world?.zm?.train;
      if (!T || T.phase !== 'route' || (T.loot && !T.loot.voteOpen)) return; // 0.93.3 先下車搜：還不能投
      const n = hitRoute(...toMap(e), T.run);
      if (n >= 0) this.onVote(n);
    });
  }

  // 換了一站、離開火車模式：重新開始（下一個階段會自動打開）
  reset() {
    this.open = false;
    this.autoKey = '';
    this.nagged = '';
    this.nag.hidden = true;
    this.hover = -1;
    this.view = 'map';
    this.rewardKey = '';
    this.restKey = '';
    this.el.hidden = true;
  }

  // sys：不是自己關的（1.31.4 玩法介紹蓋上來）：那一件事之後還會自動打開
  close(sys = false) {
    this.open = false;
    this.el.hidden = true;
    if (sys) this.nagged = '';
  }

  toggle() {
    if (!this.wanted()) return;
    this.open = !this.open;
    this.el.hidden = !this.open;
  }

  // 現在是不是投票、開車的時候
  wanted() {
    const T = this.world?.zm?.train;
    return Boolean(T) && !this.world.zm.over && (T.phase === 'route' || T.phase === 'rest' || T.phase === 'depart' || T.phase === 'drive' || (T.phase === 'event' && Boolean(T.event)) || (T.phase === 'fight' && this.pending(T))); // 0.78 開車：M 打開看（不會自動打開）；0.82 事件；1.12.0 打那一波的時候：還沒選這段路的獎勵（M 打開）
  }

  // 這一站有沒有商人（0.81：還在選路線的時候；0.98 機廠：加掛車廂也用這一頁）
  hasShop(T) {
    return T.phase === 'route' && (Array.isArray(T.shop) || depotAt(T.station)); // 1.17.0 終點前一站也有機廠
  }

  // 這一站有沒有獎勵畫面（1.12.0 撐過這段路的：到站就有；守住了才選的：守住了才有）
  hasReward(T) {
    return T.phase !== 'drive' && T.phase !== 'depart' && T.phase !== 'done' && Boolean(T.rewards) && Object.keys(T.rewards).length > 0;
  }

  // 1.12.0 自己的獎勵還沒選（活著、沒倒地）
  pending(T) {
    const me = this.world?.player;
    const mine = me ? T.rewards?.[me.id] : null;
    return Boolean(mine) && !mine.dead && mine.pick === null && !me.dead && !me.downed;
  }

  // 1.31.4 使用者：事件、獎勵的視窗有時候不會跳出來，很容易漏選
  //   以前：打那一波的時候、開車的時候（路上的狀況）不自動打開；換階段的那一刻倒地、死掉、玩法介紹蓋著，錯過了就不會再跳
  //   現在：自己還有要決定的事（下面這幾種）→ ① 面板關著：畫面上方一直閃提示；② 身邊 6 格內沒有敵人（打那一波的時候不算）、
  //         沒開著背包、工作台…：自動打開一次（一件事一次；打開過、自己關掉的不會再跳，提示照樣閃）
  //   回傳 { key 哪一件事, text 提示 }，沒有：null
  decision(T) {
    const me = this.world?.player;
    if (!T || !me || me.dead || me.downed || this.world.zm.over) return null;
    const at = `${T.run.seed}:${T.run.station}`;
    const voted = Number.isInteger(T.votes?.[me.id]);
    const dev = driveEv(T);
    if (dev && !voted) return { key: `dev:${at}:${T.drive.ev?.e}`, text: `路上有狀況：${dev.title}　按 M 投票要不要停車（還有 ${Math.ceil(T.timer)} 秒）` };
    if (T.phase === 'event' && T.event && !voted) return { key: `ev:${at}:${T.event.e}`, text: `${T.event.e === START_EVENT ? '出發準備' : '事件'}：${eventDef(T)?.title ?? ''}　按 M 投票` };
    if (this.pending(T)) return { key: `rwd:${at}`, text: '還沒選獎勵：按 M 選一個（開車的時候還沒選的自動拿子彈）' };
    if (T.phase === 'rest' && !voted) return { key: `rest:${at}`, text: '休息站：按 M 投票（休息或睡覺）' };
    return null;
  }

  // 身邊沒有敵人、不是打那一波的時候：可以自動打開
  calm(world) {
    const p = world.player;
    const zm = world.zm;
    if (zm.train.phase === 'fight' && zm.state === 'active') return false;
    for (const e of world.entities) if ((e.horde || e.traid) && !e.dead && !e.despawn && Math.abs(e.x - p.x) < 6 && Math.abs(e.y - p.y) < 6 && Math.hypot(e.x - p.x, e.y - p.y) < 6) return false;
    return true;
  }

  // 提示（內容變了才改）
  showNag(text) {
    const hide = !text;
    if (this.nag.hidden !== hide) this.nag.hidden = hide;
    if (text && this.nag.textContent !== text) this.nag.textContent = text;
  }

  // 每一幀（main.js）：要不要打開、畫路線圖、獎勵、投票的狀況
  //   busy：開著背包、工作台、商店、玩法介紹（不自動打開、不閃提示）
  update(world, busy = false) {
    this.world = world;
    const T = world.zm?.train;
    if (!this.wanted()) {
      if (this.open || !this.el.hidden) this.close();
      this.showNag(null);
      return;
    }
    const need = this.decision(T);
    if (need && !this.open && !busy && this.nagged !== need.key && this.calm(world)) {
      this.open = true; // 1.31.4 還沒打開過的事：身邊沒有敵人就自動打開
      this.view = need.key.startsWith('rwd:') ? 'reward' : 'map';
      this.rewardKey = '';
      this.shopKey = '';
    }
    const key = `${T.run.seed}:${T.run.station}:${T.phase}:${T.loot?.voteOpen ? 1 : 0}`; // 新的一趟（種子不一樣）也會自動打開；0.93.3 大家回到車上可以投票了也打開
    if (key !== this.autoKey) {
      this.autoKey = key; // 進到新的階段：自動打開（打完先看獎勵；開車的時候不自動打開）
      const back = T.loot && T.loot.voteOpen && T.loot.started && !T.loot.horde && !T.loot.alarm && T.loot.left > 0; // 0.93.3 搜完大家都回到車上了（屍潮、警報的時候不自動打開：擋住開槍）
      this.open = T.phase !== 'drive' && T.phase !== 'fight' && (!T.loot || this.pending(T) || back); // 0.92 審查：車站守住了（同時開始下車搜）照樣先看獎勵 // 0.79 搜刮站：先去搜（M 打開投票）；0.84 審查：決定了也不自動打開（不然擋住開槍、開門）；1.12.0 打那一波的時候不自動打開（M 打開選）
      this.view = this.pending(T) ? 'reward' : this.hasShop(T) ? 'shop' : 'map'; // 1.12.0 選過了（打那一波的時候選的）：直接看路線圖
      this.rewardKey = '';
      this.shopKey = '';
    }
    if ((this.view === 'reward' && !this.hasReward(T)) || (this.view === 'shop' && !this.hasShop(T))) this.view = 'map';
    if (T.phase === 'fight') this.view = 'reward'; // 1.12.0 打那一波的時候只看得到選獎勵
    // 1.12.0 打那一波的時候選完了：自動關掉（回去守車廂）
    if (this.open && T.phase === 'fight' && !this.pending(T)) {
      this.close();
      this.showNag(need && !busy ? need.text : null);
      return;
    }
    // 0.93.3 車站：選完獎勵還不能投票（要先下車搜）：自動關掉（一站只關一次）
    if (this.open && this.view === 'reward' && T.loot && !T.loot.voteOpen && this.pickClosed !== key) {
      const mine = T.rewards?.[world.player.id];
      if (mine && (mine.dead || mine.pick !== null)) {
        this.pickClosed = key;
        this.close();
        this.showNag(need && !busy ? need.text : null);
        return;
      }
    }
    if (this.open && need) this.nagged = need.key; // 1.31.4 打開過了：不再自動打開（提示照樣閃）
    this.showNag(need && !this.open && !busy ? need.text : null);
    this.el.hidden = !this.open;
    if (!this.open) return;
    const people = voters(world);
    const color = (id) => PLAYER_COLORS[colorOf(people.find((q) => q.id === id)?.color ?? 0)].css;
    const here = T.station;
    const showReward = this.view === 'reward';
    const showShop = this.view === 'shop';
    this.canvas.hidden = showReward || showShop || T.phase === 'event' || driveEv(T) !== null; // 0.82 事件：只看事件卡（1.11.0 開車途中的事件也是）
    this.reward.hidden = !showReward;
    this.shop.hidden = !showShop;
    this.aff.hidden = this.canvas.hidden; // 1.37.0 跟路線圖一起
    if (!this.aff.hidden) this.renderAff(T);
    this.switchBtn.hidden = (!this.hasReward(T) && !this.hasShop(T)) || T.phase === 'fight';
    const sw = showReward || showShop ? (T.phase === 'rest' || T.phase === 'event' ? '去投票 →' : '選下一站 →') : this.hasReward(T) ? '← 看獎勵' : depotAt(T.station) ? '← 加掛車廂' : '← 商人';
    if (this.switchBtn.textContent !== sw) this.switchBtn.textContent = sw;
    this.shopBtn.hidden = !this.hasReward(T) || !this.hasShop(T) || showShop || T.phase === 'fight'; // 1.13.1 審查
    const sb = depotAt(T.station) ? '← 加掛車廂' : '← 商人';
    if (this.shopBtn.textContent !== sb) this.shopBtn.textContent = sb;
    if (showReward) this.renderReward(T, people, world.player.id);
    else if (showShop && depotAt(T.station)) this.renderCars(T, world);
    else if (showShop) this.renderShop(T, world);
    else if (!this.canvas.hidden) { // 1.31.4 事件卡、路上的狀況：路線圖藏起來了，不用畫
      const votes = Object.entries(T.votes).map(([id, c]) => ({ node: c, color: color(Number(id)) }));
      drawRouteMap(this.ctx, {
        run: T.run, choosing: T.phase === 'route' && (!T.loot || T.loot.voteOpen), next: T.phase === 'depart' || T.phase === 'drive' ? T.next : null,
        votes: T.phase === 'route' ? votes : [], hover: this.hover, fuel: T.run.fuel, wood: T.wood, fuelMul: fuelMul(world), parts: T.run.parts ?? 0, // 0.94 乘客多燒的燃料；1.6.0 轉轍器要零件
        scout: layOf(world).cars.some((c) => c.type === 'look'), // 0.99 瞭望車廂（這一段路掛著的）
        riders: passList(world).filter((r) => (r.s === 'aboard' || r.s === 'follow') && !PASS_TYPES[r.t]?.trouble).map((r) => r.dest), // 1.38.0 搗蛋乘客不算 // 0.99.1 車上坐滿了就沒有人躲著
      });
    }
    const title = showShop ? `${depotAt(here) ? '機廠' : '商人'}：${here.name}　全隊有 ${T.run.parts ?? 0} 個零件` // 0.98 機廠：加掛車廂
      : showReward ? (winCards(here) ? `守住了${here.name}！選一個獎勵` : `撐過這段路，到了${here.name}！選一個獎勵`) // 1.12.0
      : driveEv(T) ? `路上：${driveEv(T).title}　要不要停車？（還有 ${Math.ceil(T.timer)} 秒；沒投、平手就不停）` // 1.11.0
      : T.phase === 'drive' && T.drive ? `開往${T.drive.toName}（還有 ${Math.ceil(driveLeft(T))} 秒）`
      : T.loot && T.phase === 'route' && !T.loot.voteOpen ? `${T.lootMap?.station ? '車站' : T.station?.wreck ? '殘骸' : '搜刮站'}：${here.name}　先下車搜刮，搜完大家都回到車上才能投票選下一站`
      : T.loot && T.phase === 'route' ? (T.loot.horde ? `屍潮來了！選下一站（大家都上車就開）` : `${T.lootMap?.station ? '車站' : T.station?.wreck ? '殘骸' : '搜刮站'}（${[...LOOT_SITES, ...STATION_SITES, WRECK_SITE].find((q) => q.id === T.lootMap?.site)?.name ?? ''}）：${here.name}　${T.loot.started ? `${Math.ceil(T.loot.left)} 秒後屍潮就來` : `下車才開始倒數（${Math.ceil(T.loot.left)} 秒）`}（點亮起來的站投票）`)
      : T.phase === 'rest' ? `休息站：${here.name}　選一個（大家都投了才算）`
      : T.phase === 'event' ? `${T.event?.e === START_EVENT ? '出發準備' : '事件'}：${eventDef(T)?.title ?? ''}　選一個（大家都投了才算）`
        : T.phase === 'depart' ? '開車了'
          : depotAt(here) ? `${here.type === 'depot' ? '機廠' : `${here.type === 'rest' ? '休息站' : '補給站'}＋機廠`}：${here.name}　窗戶、鍋爐按 E 升級，上面「← 加掛車廂」加掛車廂、車頭升級；選下一站（點路線圖上亮起來的站）` // 0.97（1.17.0 終點前一站）
          : here.type === 'rest' || here.type === 'supply' ? `${here.name}：選下一站（點路線圖上亮起來的站）` : `守住了${here.name}！選下一站（點路線圖上亮起來的站）`;
    if (this.title.textContent !== title) this.title.textContent = title;
    this.renderRest(T, color, showReward);
    const missing = people.filter((q) => !Number.isInteger(T.votes[q.id]));
    let status;
    if (T.phase === 'drive' && T.drive) {
      const g = gearOf(T);
      status = T.drive.halt > 0 ? `停車中：還有 ${Math.ceil(T.drive.halt)} 秒，守住！（停完才拿到東西）` // 1.13.1 審查：停車的時候不寫檔位的速度
        : `${g.name}${T.drive.crawl ? '' : '速'} ${g.kmh} km/h：${g.desc}　（平車前面的拉桿按 E 換檔）`;
    } else if (T.phase === 'depart') {
      const to = nextChoices(T.run).find((o) => o.node === T.next);
      const out = outsideCount(this.world ?? null); // 1.9.1 審查：有人在車外：等他回來
      status = `決定了：開往 ${to?.name ?? ''}（${nodeName(to?.type)}）　${out > 0 ? `等還沒上車的人（${out} 個）` : `${Math.ceil(T.timer)} 秒後出發`}`;
    } else if (showShop) {
      status = '用全隊的零件買（誰買都可以）；買完按「選下一站 →」投票';
    } else if (T.loot && T.phase === 'route' && !T.loot.voteOpen) {
      status = `每一節車廂上下都有車門（E 開門）。${T.loot.started ? '還有人在車外：大家都回到車上就能投票' : '還沒有人下車：下車才開始倒數'}（不想搜：有人走出車門再回來就可以投）`;
    } else if (showReward && T.phase === 'fight') {
      status = '選完自動關掉；M 關掉，打完這一波再選也可以（開車的時候還沒選的自動拿子彈）'; // 1.12.0
    } else if (showReward) {
      const mine = T.rewards[world.player.id];
      const voted = Number.isInteger(T.votes[world.player.id]);
      status = mine && !mine.dead && mine.pick === null ? '可以一邊選獎勵、一邊投票選下一站；開車的時候還沒選的自動拿子彈'
        : voted ? `你投了下一站。${missing.length ? `還有 ${missing.length} 個人沒投` : '大家都投了'}` : '好了！按「選下一站 →」去投票';
    } else {
      const mine = Number.isInteger(T.votes[world.player.id]);
      const pl = passList(world).filter((r) => r.s === 'aboard');
      const nc = T.run.cars?.length ?? 0;
      const pass = pl.length || nc ? `${pl.length ? `乘客 ${pl.length} 個` : ''}${pl.length && nc ? '、' : ''}${nc ? `加掛 ${nc} 節車廂` : ''}：燃料 ×${fuelMul(world).toFixed(2).replace(/0$/, '')}。` : ''; // 0.94；0.98 加掛的車廂
      status = pass + (missing.length ? `${mine ? '你投了。' : ''}還有 ${missing.length} 個人沒投：${missing.map((q) => q.name).join('、')}　（意見不一樣就從大家的票裡抽一張）` : '大家都投了');
    }
    if (this.status.textContent !== status) this.status.textContent = status;
  }

  // 獎勵畫面：全隊拿到的、自己的選項卡、隊友選了什麼（內容變了才重畫）
  renderReward(T, people, myId) {
    const me = this.world.player;
    const key = JSON.stringify([T.rewards, people.map((q) => [q.id, q.name]), myId, Boolean(me.dead), Boolean(me.downed), T.won ?? null, cardGun(me), T.station?.type ?? '']); // 0.90 換槍：子彈卡跟著變
    if (key === this.rewardKey) return;
    this.rewardKey = key;
    const W = ROUTE.win;
    const teamPicks = Object.values(T.rewards).filter((r) => r.pick !== null && REWARD_INFO[r.opts[r.pick]?.k]?.team).map((r) => r.opts[r.pick]);
    const extra = teamPicks.reduce((m, o) => ({ ...m, [o.k]: (m[o.k] ?? 0) + o.n }), {});
    const won = T.won ?? {};
    const leg = !winCards(T.station); // 1.12.0 撐過這段路的選卡：全隊那一行只寫隊友選的全隊獎勵
    const team = leg
      ? el('div', 'tu-team', `撐過這段路：每個人選一個${extra.fuel || extra.wood ? `（隊友選的全隊獎勵：${extra.fuel ? `燃料 +${extra.fuel}` : ''}${extra.fuel && extra.wood ? '　' : ''}${extra.wood ? `木板 +${extra.wood}` : ''}）` : ''}`)
      : el('div', 'tu-team', `全隊：燃料 +${W.fuel + (extra.fuel ?? 0)}　木板 +${W.wood + (extra.wood ?? 0)}${won.parts ? `　零件 +${won.parts}` : ''}${won.tammo ? `　砲塔彈藥 +${won.tammo} 箱` : ''}${won.mats ? `　材料 +${won.mats}` : ''}${teamPicks.length ? '（含隊友選的全隊獎勵）' : ''}`);
    const mine = T.rewards[myId];
    const cards = el('div', 'tu-cards');
    if (!mine) cards.append(el('div', 'tu-note', leg ? '你是到站之後才來的：這一段路沒有你的獎勵' : '你是打完才來的：這一站沒有你的獎勵'));
    else if (mine.dead && leg && !me.dead) cards.append(el('div', 'tu-note', mine.bandage ? '你在路上死了（在床上醒來）：沒有選項，但身上多了一個繃帶' : '你在路上死了（在床上醒來）：這一段路沒有獎勵')); // 1.12.0
    else if (mine.dead) cards.append(el('div', 'tu-note', mine.bandage ? '你死了：沒有子彈，但醒來的時候身上多一個繃帶' : '你死了：這一站沒有獎勵（下一站在床上醒來）'));
    else if (me.dead && mine.pick === null) cards.append(el('div', 'tu-note', '你死了：這一站的獎勵換成「醒來的時候有機會多一個繃帶」'));
    else if (me.downed && mine.pick === null) cards.append(el('div', 'tu-note', '你倒地了：被扶起來才能選（開車的時候還倒著，就算死掉、下一站醒來）'));
    else {
      mine.opts.forEach((o, i) => {
        const info = REWARD_INFO[o.k] ?? {};
        const b = el('button', `tu-card${info.team ? ' team' : ''}${mine.pick === i ? ' picked' : ''}`);
        const c = o.k === 'ammo' || o.k === 'bigammo' ? ammoCard(me, o.n) : null; // 0.90 子彈卡：照拿著的槍（12 號、槓桿步槍、弩箭比較少）
        b.append(el('div', 'tu-card-name', c ? `${ITEMS[c.ammo]?.name ?? '子彈'} +${c.n}` : optText(o)), el('div', 'tu-card-desc', c ? `給${ITEMS[c.gun]?.name ?? '手上的槍'}（換槍，這張卡跟著變）` : info.desc ?? ''));
        if (i >= 2) b.append(el('div', 'tu-card-tag', '稀有')); // 1.48.2 全面審查：霧區、盟友多給的也是稀有的
        b.disabled = mine.pick !== null;
        b.addEventListener('click', () => this.onPick(i));
        cards.append(b);
      });
    }
    const list = el('div', 'tu-mates');
    for (const q of people) {
      if (q.id === myId) continue;
      const r = T.rewards[q.id];
      const o = r && r.pick !== null ? r.opts[r.pick] : null;
      const s = !r ? (leg ? '到站之後才來的' : '打完才來的') : r.dead ? (r.bandage ? '死了：醒來多一個繃帶' : '死了') : r.pick === null ? '還在選…' : o.k === 'ammo' || o.k === 'bigammo' ? '選了 子彈' : `選了 ${optText(o)}`;
      list.append(el('div', 'tu-mate', `${q.name}　${s}`));
    }
    this.reward.replaceChildren(team, cards, list);
  }

  // 0.81 商人的貨架：名字、幾個零件、還有幾個（內容變了才重畫）
  renderShop(T, world) {
    const parts = T.run.parts ?? 0;
    const dead = Boolean(world.player.dead);
    // 1.25.0 身上的貴重品（每一種幾個）
    const vals = TVAL_IDS.map((id, k) => [k, id, world.player.inv.filter((it) => it.id === id).reduce((s, it) => s + it.n, 0)]).filter((v) => v[2] > 0);
    const key = JSON.stringify([T.shop, parts, dead, vals, T.run.aff ?? null, passHas(world, 'accountant')]); // 1.38.0 帳房 // 1.37.0 商隊的好感度
    if (key === this.shopKey) return;
    this.shopKey = key;
    const cards = el('div', 'tu-cards');
    T.shop.forEach((s, i) => {
      const g = TRADE.goods[s.k];
      if (!g) return;
      const b = el('button', `tu-card${g.team ? ' team' : ''}`);
      const price = priceOf(T.run, 'caravan', g.price); // 1.37.0 商隊冷淡貴兩成、友好九折
      b.append(el('div', 'tu-card-name', g.name), el('div', 'tu-card-desc', `${price} 個零件${price !== g.price ? `（原價 ${g.price}）` : ''}　${s.left > 0 ? `還有 ${s.left} 個` : '賣完了'}`));
      b.disabled = dead || s.left <= 0 || parts < price;
      b.addEventListener('click', () => this.onBuy?.(i));
      cards.append(b);
    });
    const note = dead ? [el('div', 'tu-note', '你死了：等下一站醒來再買')] : [];
    // 1.25.0 賣貴重品：身上有的才列出來（同一種一次全部賣掉）
    const sell = el('div', 'tu-cards');
    for (const [k, id, n] of vals) {
      const b = el('button', 'tu-card team');
      const acc = passHas(world, 'accountant') ? PASS.accountant : 1; // 1.38.0 帳房在車上：多兩成
      b.append(el('div', 'tu-card-name', `賣 ${ITEMS[id].name} ×${n}`), el('div', 'tu-card-desc', `全隊零件 +${Math.round(n * TVAL[id][0] * acc)}（一個 ${TVAL[id][0]} 個${acc > 1 ? '，帳房幫你談：多兩成' : ''}）`));
      b.disabled = dead;
      b.addEventListener('click', () => this.onSell?.(k));
      sell.append(b);
    }
    const sellPart = vals.length ? [el('div', 'tu-team', '賣貴重品（商人用零件收）'), sell] : [];
    const cv = tierFor(T.run, 'caravan');
    const cNote = el('div', 'tu-note', `商隊 好感 ${affOf(T.run, 'caravan')}（${TIER_NAMES[cv]}）：${priceMul(T.run, 'caravan') > 1 ? '價錢貴兩成' : priceMul(T.run, 'caravan') < 1 ? '價錢九折' : '照原價'}；買一樣商隊好感 +${AFF.buy}`); // 1.37.0
    this.shop.replaceChildren(el('div', 'tu-team', `全隊零件：${parts} 個（蓋砲塔、升級也要用）`), cNote, cards, ...note, ...sellPart);
  }

  // 0.98 機廠：加掛車廂（全隊的零件；買了下一段路開始掛在車上，接在平車前面）
  renderCars(T, world) {
    const parts = T.run.parts ?? 0;
    const cars = T.run.cars ?? [];
    const dead = Boolean(world.player.dead);
    const max = maxCars(T.run); // 1.1.0 照車頭
    const lups = T.run.lups ?? []; // 1.7.0 車頭升級
    const key = JSON.stringify(['car', cars, parts, dead, max, lups, T.run.seg ?? 1, T.run.winBr ?? null, T.run.tspec ?? null]);
    if (key === this.shopKey) return;
    this.shopKey = key;
    const cards = el('div', 'tu-cards');
    CAR_IDS.forEach((id, k) => {
      const d = CAR_TYPES[id];
      const have = cars.includes(id);
      const b = el('button', 'tu-card team');
      const open = carOpen(T.run, id); // 1.32.0 後面幾段才開放的
      b.append(el('div', 'tu-card-name', d.name), el('div', 'tu-card-desc', d.desc), el('div', 'tu-card-desc', have ? '已經掛上了' : !open ? `${SEG_NAMES[(d.seg ?? 1) - 1] ?? ''}的機廠開始有` : `${d.cost} 個零件`));
      b.disabled = dead || have || !open || cars.length >= max || parts < d.cost;
      b.addEventListener('click', () => this.onCar?.(k));
      cards.append(b);
    });
    const now = cars.length ? `加掛了：${cars.map((t) => CAR_TYPES[t]?.name ?? '').join('、')}（${cars.length}/${max} 節；${locoOf(T.run).name}最多 ${max} 節）` : `還沒有加掛車廂（${locoOf(T.run).name}最多 ${max} 節）`;
    const note = [el('div', 'tu-note', `${now}。每多一節燃料多燒一成；買了之後，下一段路開始掛在平車前面。`)];
    if (dead) note.push(el('div', 'tu-note', '你死了：等下一站醒來再買'));
    // 1.7.0 車頭升級：一種一次，這一趟都有
    const ups = el('div', 'tu-cards');
    LOCO_UP_IDS.forEach((id, k) => {
      const d = LOCO_UPS[id];
      const have = lups.includes(id);
      const b = el('button', 'tu-card team');
      const open = lupOpen(T.run, id); // 1.34.0 第三段才開放、要先裝前一級的
      const why = (T.run.seg ?? 1) < (d.seg ?? 1) ? `${SEG_NAMES[(d.seg ?? 1) - 1] ?? ''}的機廠開始有` : `要先裝${LOCO_UPS[d.need]?.name ?? ''}`;
      b.append(el('div', 'tu-card-name', d.name), el('div', 'tu-card-desc', d.desc), el('div', 'tu-card-desc', have ? '已經裝好了' : !open ? why : `${d.cost} 個零件`));
      b.disabled = dead || have || !open || parts < d.cost;
      b.addEventListener('click', () => this.onLup?.(k));
      ups.append(b);
    });
    // 1.32.0 窗戶的最後一級：第二段的機廠開始，三選一（整列火車都一樣，這一趟不能換）；選了之後鋼板的窗戶按 E 升級
    const wx = el('div', 'tu-cards');
    const segOk = (T.run.seg ?? 1) >= WINX.seg;
    WINX.kinds.forEach((id, k) => {
      const b = el('button', 'tu-card team');
      const mine = T.run.winBr === id;
      b.append(el('div', 'tu-card-name', WINX.names[id]), el('div', 'tu-card-desc', WINX.desc[id]), el('div', 'tu-card-desc', mine ? '選了這一種' : T.run.winBr ? '' : `每一扇 ${WINX.cost} 零件 + ${WINX.steel} 鐵板`));
      b.disabled = dead || !segOk || Boolean(T.run.winBr);
      if (mine) b.classList.add('picked');
      b.addEventListener('click', () => this.onWinBr?.(k));
      wx.append(b);
    });
    const wxNote = el('div', 'tu-note', !segOk ? '第二段的機廠開始開放。' : T.run.winBr ? `選好了：鋼板的窗戶按 E 升級成${WINX.names[T.run.winBr]}。` : '選一種（整列火車都一樣，這一趟不能換），之後鋼板的窗戶按 E 升級。');
    // 1.33.0 砲塔 Lv5 的專精：第二段的機廠開始，三選一（整列火車都一樣，這一趟不能換；Lv5 的機槍塔、霰彈塔都會變）
    const sp = el('div', 'tu-cards');
    const spOk = (T.run.seg ?? 1) >= TSPEC.seg;
    TSPEC.kinds.forEach((id, k) => {
      const b = el('button', 'tu-card team');
      const mine = T.run.tspec === id;
      b.append(el('div', 'tu-card-name', TSPEC.names[id]), el('div', 'tu-card-desc', TSPEC.desc[id]), el('div', 'tu-card-desc', mine ? '選了這一種' : T.run.tspec ? '' : `${TSPEC.cost} 個零件`));
      b.disabled = dead || !spOk || Boolean(T.run.tspec) || parts < TSPEC.cost;
      if (mine) b.classList.add('picked');
      b.addEventListener('click', () => this.onTspec?.(k));
      sp.append(b);
    });
    const spNote = el('div', 'tu-note', !spOk ? '第二段的機廠開始開放。' : T.run.tspec ? `選好了：Lv5 的機槍塔、霰彈塔、重機槍塔、狙擊塔都是${TSPEC.names[T.run.tspec]}。` : '選一種（整列火車都一樣，這一趟不能換）：Lv5 的機槍塔、霰彈塔都會變（火焰塔、探照燈不算）。');
    this.shop.replaceChildren(el('div', 'tu-team', `全隊零件：${parts} 個（升級窗戶、加固鍋爐也要用）`), cards, ...note, el('div', 'tu-team', '車頭升級（一種一次，這一趟都有）'), ups, el('div', 'tu-team', '窗戶的最後一級（鋼板之後，三選一）'), wx, wxNote, el('div', 'tu-team', '砲塔 Lv5 的專精（三選一）'), sp, spNote);
  }

  // 1.37.0 陣營的好感度：每一個陣營一條（−100～+100，中間是 0），寫等級
  renderAff(T) {
    const key = JSON.stringify(T.run.aff ?? null);
    if (this.affKey === key) return;
    this.affKey = key;
    const rows = FACTIONS.map((f) => {
      const v = affOf(T.run, f.id);
      const t = tierOf(v);
      const row = el('div', `tu-aff-row ${t}`);
      row.title = `${f.name}：${f.who}`;
      const bar = el('div', 'tu-aff-bar');
      const fill = el('div', 'tu-aff-fill');
      fill.style.background = f.color;
      fill.style.left = `${50 + Math.min(0, v) / 2}%`;
      fill.style.width = `${Math.abs(v) / 2}%`;
      bar.append(fill);
      const top = el('div', 'tu-aff-top');
      top.append(el('span', 'tu-aff-name', f.name), el('span', 'tu-aff-v', `${v > 0 ? '+' : ''}${v} ${TIER_NAMES[t]}`));
      row.append(top, bar);
      return row;
    });
    const head = el('div', 'tu-aff-head', `陣營好感（這一趟）：冷淡 ≤ ${AFF.cold} 交易貴兩成・友好 ≥ ${AFF.friendly} 九折＋事件好選項・盟友 ≥ ${AFF.ally} 多一張稀有卡、送東西・敵對 ≤ ${AFF.hostile} 不上車`);
    head.title = `送到一個乘客 +${AFF.deliver}、乘客死在車上 ${AFF.die}、在商人買一樣東西商隊 +${AFF.buy}；事件的選項也會加減。拉攏霧之教團，其他陣營都會降`;
    const grid = el('div', 'tu-aff-grid');
    grid.append(...rows);
    this.aff.replaceChildren(head, grid);
  }

  // 休息站、事件（0.82）的選項：按了就是投票（點的人的顏色標在選項下面）
  renderRest(T, color, hide = false) {
    const ev = T.phase === 'event' ? eventDef(T) : driveEv(T); // 0.95 出發獎勵也是；1.11.0 開車途中的事件
    const show = !hide && (T.phase === 'rest' || Boolean(ev)); // 1.12.0 看獎勵的時候不疊在一起（按「選下一站 →」回來投）
    this.rest.hidden = !show;
    if (!show) return;
    const key = JSON.stringify([T.phase, T.votes, T.event ?? null, T.run.parts ?? 0, T.run.fuel ?? 0, T.drive?.ev ?? null, T.drive?.evOpen ?? false, T.run.aff ?? null]); // 1.37.0 好感度 // 1.21.0 燃料（選項要燃料）
    if (this.restKey === key) return;
    this.restKey = key;
    const fac = T.phase === 'event' ? ev?.fac : null; // 1.37.0 這個事件是哪一個陣營的
    const optText = (o) => {
      if (!fac) return [o.label, o.desc];
      const t = TIER_NAMES[tierFor(T.run, fac)];
      const price = o.req?.parts && priceMul(T.run, fac) !== 1 ? `（${FAC_NAME[fac]}${t}：零件 ${priceMul(T.run, fac) > 1 ? '貴兩成' : '九折'}，要 ${reqParts(T.run, ev, o)} 個）` : '';
      if (hostileOnly(T.run, ev) && !fightOpt(o)) return [o.label, `（${FAC_NAME[fac]}敵對：他們一看到你們就開打）${o.desc}`]; // 1.39.0
      if (!o.fr) return [o.label, o.desc + price];
      return [`★ ${o.label}`, `${friendlyTo(T.run, fac) ? '' : `（${FAC_NAME[fac]}友好才選得了）`}${o.desc}${price}`];
    };
    const opts = ev ? ev.opts.map((o, i) => [...optText(o), T.phase === 'event' && !optionOk(T, i)]) : [['休息', '全隊回五成生命'], ['睡覺', '全隊回滿生命，但霧追近一站']];
    const facNote = fac ? [el('div', `tu-note tu-facnote ${tierFor(T.run, fac)}`, `${FAC_NAME[fac]}的事件　好感 ${affOf(T.run, fac)}（${TIER_NAMES[tierFor(T.run, fac)]}）　★ 友好才選得了；付零件的選項：冷淡貴兩成、友好九折`)] : [];
    const story = ev ? [el('div', 'tu-note tu-story', ev.text), ...facNote] : [];
    this.rest.replaceChildren(...story, ...opts.map(([name, desc, off], c) => {
      const b = el('button', 'tu-opt');
      b.disabled = Boolean(off);
      const dots = el('div', 'tu-dots');
      for (const [id, v] of Object.entries(T.votes)) {
        if (v !== c) continue;
        const s = el('span', 'tu-dot');
        s.style.background = color(Number(id));
        dots.append(s);
      }
      b.append(el('div', 'tu-opt-name', name), el('div', 'tu-opt-desc', desc), dots);
      b.addEventListener('click', () => this.onVote(c));
      return b;
    }));
  }
}

// 1.11.0 開車途中的事件正在投票：那一張卡（沒有：null）
function driveEv(T) {
  return T?.phase === 'drive' && T.drive?.evOpen ? DRIVE_EVENTS[T.drive.ev?.e] ?? null : null;
}

// 要投票、選獎勵的人：房主、單人看 world.players；加入的人看隊友欄（每個人都在裡面）
function voters(world) {
  if (world.mirror && world.team?.length) return world.team.filter((q) => q.state !== 3).map((q) => ({ id: q.id, name: q.name, color: q.color }));
  return world.players.filter((p) => !p.result).map((p) => ({ id: p.id, name: p.name, color: p.color ?? 0 }));
}
