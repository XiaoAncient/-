import { WINX, TSPEC, locoSpeedMul } from '../data/train.js';
import { FACTIONS, AFF, TIER_NAMES, tierOf } from '../data/trainfaction.js';
import { depotAt, MILE_NAMES, BOILER, CABDOOR, DEPOT, boilerMax, CAR_TYPES, CAR_IDS, START_CAR, LINES, SEG_NAMES, LOCO_UPS, LOCO_UP_IDS, fuelCap, REWARD_STAGE_INFO } from '../data/train.js';
import { locoOf, fogLv } from '../data/trainmeta.js';
import { eventDef } from '../sim/trainevent.js';
import { START_EVENT, START_BONUS } from '../data/trainevents.js';
import { PASS, PASS_TYPES } from '../data/trainpass.js';
import { fuelMul } from '../sim/trainpass.js';
import { trainIntroWait, winCards } from '../sim/trainrun.js';
import { PLAYER } from '../config.js';
import { objectives, HS_PHASES, DEP_KINDS, ownSentryNear, alarmTime } from '../sim/heist.js';
import { HEIST, DEPLOYS, BAGS, BAG_KINDS, STEALTH, HOLD_NAMES, HEIST_LAYOUTS } from '../data/heist.js';
import { maxPagers, inRestricted, litAt } from '../sim/stealth.js';
import { FLOOR_INFO, BLOCK_INFO } from '../sim/tiles.js';
import { RARITY, ITEMS, WEAPONS, MEDS, MELEE } from '../data/items.js';
import { AFFIXES } from '../data/affixes.js';
import { zombiesLeft, ownTurretNear, BOSS, FLAME } from '../sim/zombies.js';
import { TM, REWARD_INFO, DRIVE, TRADE, TTURRET, ROUTE, SEC_NAMES, TDROP_KINDS, TDROP_NAMES, THUMAN, RAID_KINDS, TVAL_IDS, TKINDS, TKIND_NAME, TBUILD, TFLAME, TSPIKE, THORN, TVENT, buildKinds, TGUNS, TSHELL_KINDS, TNAIL, TMOD, TAIM, TSUPPORT, TLURE, TRACK, TRAP_KINDS, TTRAP, TMORTAR } from '../data/train.js';
import { DRIVE_EVENTS, DRIVE_EV } from '../data/trainevents.js'; // 1.11.0
import { RECIPES, TAFFIX_KEYS, TMATS, TTOOL } from '../data/trainmelee.js';
import { gearOf, driveLeft, secAt, nextSec } from '../sim/traindrive.js';
import { outsideCount } from '../sim/trainloot.js'; // 1.9.1
import { TRAIN_EVENTS } from '../data/trainevents.js';
import { REWARD_KINDS } from '../sim/trainrun.js';
import { OT, OT_STAFF, OT_TRAIN, otClock, otValue, payslip } from '../data/overtime.js';
import { faceUrl } from '../render/otfaces.js';

// Boss 的稱呼：小 Boss、Boss、最終 Boss
function bossLabel(type) {
  const k = ENEMIES[type]?.zboss;
  return k === 'mini' ? '小 Boss' : k === 'final' ? '最終 Boss' : 'Boss';
}
import { PERKS, DROP_NAMES, TRAP, TRAPS, TURRET_FIX, FLAME_FIX, FLAME_FUEL, TURRET_MAX_LV } from '../data/asylum.js';

const TRAP_NAME = { shock: '電網', fire: '火牆' };
import { currentWeapon, currentMelee, DOWNED, reviveTime } from '../sim/combat.js';
import { PAP, papText } from '../sim/stats.js';
import { containerName } from '../sim/containers.js';
import { EXTRACT_HOLD } from '../data/raid.js';
import { timeLeft, clockReset, extractStatus, extractDefs } from '../sim/raid.js';
import { Minimap } from '../render/minimap.js';
import { carries } from '../sim/inventory.js';
import { ENEMIES } from '../data/enemies.js';
import { zoneOf, outsidePos, inSewer } from '../sim/zones.js';
import { lightOf } from '../sim/light.js';
import { sewerPowered, breakerHint, BREAKER } from '../sim/power.js';
import { nextPortal } from '../sim/portals.js';
import { SPECIALS } from '../data/specials.js';
import { PLAYER_COLORS, colorOf } from '../data/players.js';
import { teamList } from '../sim/world.js';
import { OVERDOSE } from '../sim/stims.js';
// 1.43.0 要藍圖的砲塔：蓋之前的說明（一句）
const TKIND_DESC = { hmg: '一發很重、打穿兩三隻、射得遠（一槍 2 發子彈）', sniper: '射程最遠、先打最硬的、打 Boss 不減半（一槍 3 發子彈）', gren: '榴彈打殭屍最擠的地方、一炸一片（用砲彈箱）', mortar: `越過牆打很遠、落在殭屍最多的地方，${TMORTAR.min} 格內不打（用砲彈箱，一發 ${TMORTAR.ammo} 顆）`, ballista: '一支大箭打穿一排、沒有聲音；箭七成撿得回來（一箱砲塔彈藥做 15 支）', nail: `近、射得快；釘子自己拿全隊的零件做（一個零件 ${TNAIL.per} 根）`, manual: '不會自己打：B 坐上去，滑鼠瞄準、左鍵開火（射得快、射得遠）', lure: '每 20 秒響 6 秒，把附近窗外的殭屍引到車外的一點（給別的砲塔打）', rack: '旁邊 8 格內的砲塔打完一箱自己裝下一箱；E 拿子彈' }; // 1.44.0；1.45.0；1.47.0

// 撤離點的名字（這張地圖的）
const extractName = (world, id) => extractDefs(world).find((e) => e.id === id)?.name ?? '火車';
// 定時來的撤離點：火車「進站」、船「靠岸」
const arriveWord = (world, id) => extractDefs(world).find((e) => e.id === id)?.arrive ?? '進站';

// 到撤離點的距離：在大樓裡的話，照大樓的大門外面算（同一層就直接算）
function navDist(world, p, e) {
  const pz = zoneOf(world, p.x, p.y);
  const ez = zoneOf(world, e.x, e.y);
  if (pz === ez) return Math.hypot(e.x - p.x, e.y - p.y);
  // 同一棟大樓的其他樓層：先走到這一層的樓梯
  if (pz && ez && world.zones[pz - 1].building === world.zones[ez - 1].building) {
    const hop = nextPortal(world, pz, ez);
    if (hop) return Math.hypot(hop.ax - p.x, hop.ay - p.y);
  }
  const a = outsidePos(world, p.x, p.y);
  const b = outsidePos(world, e.x, e.y);
  return Math.hypot(b.x - a.x, b.y - a.y);
}

// 到最近的下水道人孔多遠（0.57：在大樓裡就從大門外面算）
function manholeDist(world, p) {
  const a = outsidePos(world, p.x, p.y);
  let best = Infinity;
  for (const q of world.portals ?? []) if (q.kind === 'manhole' && q.zone === 0) best = Math.min(best, Math.hypot(q.ax - a.x, q.ay - a.y));
  return best;
}

// 開這個鎖的鑰匙叫什麼
const lockKeyName = (lock) => Object.values(ITEMS).find((d) => d.cat === 'key' && d.lock === lock)?.name ?? '鑰匙';

// 秒數 → 分:秒
function clock(sec) {
  const s = Math.max(0, Math.ceil(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// 介面用一般網頁元素做，中文字才會清楚
const GEAR_SLOTS = [
  ['helmet', '頭盔'],
  ['armor', '防彈衣'],
];

// 這個玩家的顏色（自己、看得到的、隊友欄裡的；都不知道：null）
function colorOfPlayer(world, id) {
  const e = id === world.player.id ? world.player : world.byId?.get(id);
  if (e && e.kind === 'player' && Number.isInteger(e.color)) return colorOf(e.color);
  const t = (world.team ?? []).find((q) => q.id === id);
  return t ? colorOf(t.color) : null;
}

// 背包裡有幾個這種東西（快捷欄用）
function countOf(p, id) {
  let n = 0;
  for (const s of p.inv) if (s.id === id) n += s.n;
  return n;
}

// 投擲物的按鍵和名稱（右下角顯示身上還有幾個）
const ALT_THROW = { throw_pipebomb: '土製炸彈', throw_noise: '噪音罐' }; // 1.32.1 火車模式工作台做的（跟手榴彈、誘餌娃娃同一個鍵）
const THROW_KEYS = [['frag', 'G', '手榴彈'], ['smoke', 'F', '煙霧彈'], ['flash', 'V', '閃光彈'], ['molotov', 'X', '汽油彈'], ['decoy', 'Z', '誘餌娃娃']];

// 1.38.0 搗蛋乘客做了什麼（sim/traintrouble.js 的 PRANKS 的順序）
const PRANK_TEXT = ['把車門打開了！', '亂拉汽笛（殭屍都聽到了）', '亂扳檔位！', '拔掉了一片窗戶的木板', '偷喝了燃料', '直播太大聲，又引來一隻殭屍', '霸佔了床邊的位子，一直抱怨'];

export class Hud {
  constructor(root, icons) {
    this.icons = icons;
    this.root = root;
    root.innerHTML = `
      <div class="hud-tl">
        <div class="bar"><div class="bar-fill stamina"></div></div>
        <span class="stance"></span>
        <div class="hs-seen" hidden><span class="label">被發現</span><div class="bar seen"><div class="bar-fill seen-fill"></div></div></div>
      </div>
      <div class="hud-team" hidden></div>
      <div class="hud-hp">
        <div class="gear">${GEAR_SLOTS.map(([k, name]) => `
          <div class="gear-slot empty" data-slot="${k}">
            <img alt=""><span class="gear-cls"></span><span class="gear-empty">${name}</span>
            <div class="gear-bar"><div class="gear-fill"></div></div><span class="gear-num"></span>
          </div>`).join('')}
        </div>
        <div class="hp-row hs-armor" hidden><span class="label">護甲</span><div class="bar armor"><div class="bar-fill armor-fill"></div></div><span class="armor-num"></span></div>
        <div class="hp-row"><span class="label">生命</span><div class="bar hp"><div class="bar-fill hp-fill"></div></div><span class="hp-num"></span></div>
        <div class="zm-perks" hidden></div>
        <div class="bleed" hidden>流血中　按 H 治療</div>
        <div class="fracture" hidden></div>
        <div class="burning" hidden>著火中！走到水裡可以滅火</div>
        <div class="hud-stims" hidden></div>
      </div>
      <div class="hud-money" hidden></div>
      <div class="hud-map">
        <div class="raid-time"></div>
        <div class="net-ping" hidden></div>
        <canvas class="minimap" width="110" height="110"></canvas>
        <div class="extracts"></div>
        <div class="zm-score" hidden></div>
        <div class="zm-gain"></div>
        <div class="zm-power" hidden></div>
        <div class="hs-panel" hidden></div>
      </div>
      <div class="hud-boss" hidden><div class="boss-name"></div><div class="boss-bar"><div class="boss-fill"></div></div><div class="boss-subs"></div></div>
      <div class="hud-ot-invite" hidden>
        <img class="ot-face" alt="">
        <div class="ot-inv-body">
          <div class="ot-inv-title">會議邀請：加班</div>
          <div class="ot-inv-line">主辦人：AI wang</div>
          <div class="ot-inv-line">時間：今天 18:00 – 00:00</div>
          <div class="ot-inv-btns"><span class="ot-btn yes">接受</span><span class="ot-btn no">拒絕</span></div>
        </div>
      </div>
      <div class="hud-ot-pay" hidden></div>
      <div class="hud-extract" hidden><span class="ex-now"></span><div class="bar"><div class="bar-fill ex-fill"></div></div></div>
      <div class="hud-prompt" hidden></div>
      <div class="hud-use" hidden><span class="use-name"></span><div class="bar"><div class="bar-fill use-fill"></div></div></div>
      <div class="hud-weapon">
        <div class="wname"></div>
        <div class="ammo"><span class="mag"></span><span class="reserve"></span></div>
        <div class="reloading" hidden>換彈中…</div>
        <div class="throws"></div>
      </div>
      <div class="hud-quick" hidden></div>
      <div class="hud-downed" hidden></div>
      <div class="hud-spectate" hidden></div>
      <div class="hud-alert"></div>
      <div class="hud-lowhp"></div>
      <div class="hud-blind"></div>
      <div class="hud-toast" hidden></div>
      <div class="hud-hint">${HINT}</div>
      <pre class="hud-debug" hidden></pre>`;
    const $ = (s) => root.querySelector(s);
    this.el = {
      stamina: $('.stamina'),
      team: $('.hud-team'),
      stance: $('.stance'),
      hpFill: $('.hp-fill'),
      hpNum: $('.hp-num'),
      hpRow: $('.hp-row'),
      gear: Object.fromEntries(GEAR_SLOTS.map(([k]) => {
        const box = $(`.gear-slot[data-slot="${k}"]`);
        return [k, { box, img: box.querySelector('img'), cls: box.querySelector('.gear-cls'), fill: box.querySelector('.gear-fill'), num: box.querySelector('.gear-num') }];
      })),
      wname: $('.wname'),
      throws: $('.throws'),
      quick: $('.hud-quick'),
      downed: $('.hud-downed'),
      spectate: $('.hud-spectate'),
      mag: $('.mag'),
      reserve: $('.reserve'),
      reloading: $('.reloading'),
      toast: $('.hud-toast'),
      alertVignette: $('.hud-alert'),
      hint: $('.hud-hint'),
      bleed: $('.bleed'),
      fracture: $('.fracture'),
      burning: $('.burning'),
      stims: $('.hud-stims'),
      blind: $('.hud-blind'),
      prompt: $('.hud-prompt'),
      use: $('.hud-use'),
      useName: $('.use-name'),
      useFill: $('.use-fill'),
      debug: $('.hud-debug'),
      time: $('.raid-time'),
      ping: $('.net-ping'),
      money: $('.hud-money'),
      map: $('.hud-map'),
      exList: $('.extracts'),
      zmScore: $('.zm-score'),
      zmGain: $('.zm-gain'),
      zmPower: $('.zm-power'),
      boss: $('.hud-boss'),
      bossName: $('.boss-name'),
      bossFill: $('.boss-fill'),
      bossSubs: $('.boss-subs'),
      zmPerks: $('.zm-perks'),
      hsArmor: $('.hs-armor'),
      hsSeen: $('.hs-seen'),
      seenFill: $('.seen-fill'),
      armorFill: $('.armor-fill'),
      armorNum: $('.armor-num'),
      hsPanel: $('.hs-panel'),
      otInvite: $('.hud-ot-invite'),
      otPay: $('.hud-ot-pay'),
      extracts: [],
      extract: $('.hud-extract'),
      exNow: $('.ex-now'),
      exFill: $('.ex-fill'),
    };
    this.minimap = new Minimap($('.minimap'));
    $('.ot-face').src = faceUrl('aiwang');
    this.root = root;
    this.last = {};
    this.toastT = 0;
    this.alertT = 0;
  }

  // 換新的一局：小地圖重新畫底圖
  // 換了一張地圖（或安全屋）：撤離點清單照這張地圖重做
  setWorld(world) {
    this.minimap.setWorld(world);
    // 下面的按鍵提示：搶劫模式（0.66）多 M 戴面具、B 部署物，G 也是丟袋子
    this.el.hint.textContent = world.hs ? `${HINT}　M 戴面具　B 部署物（背著袋子 G 丟袋子）` : world.zm?.train ? TRAIN_HINT : HINT; // 0.93 火車模式：近戰點一下、按住、推
    this.extractDefs = extractDefs(world);
    this.el.extracts = this.extractDefs.map((e) => {
      const row = document.createElement('div');
      row.className = 'ex';
      const title = document.createElement('span');
      title.className = 'ex-title';
      title.textContent = `${e.id} ${e.name}`;
      const info = document.createElement('span');
      info.className = 'ex-info';
      row.append(title, info);
      return { row, info };
    });
    this.el.exList.replaceChildren(...this.el.extracts.map((x) => x.row));
    this.el.zmScore.hidden = true; // 殭屍模式的分數（updateZombies 才打開）
    this.el.zmGain.classList.remove('show');
    this.el.zmPower.hidden = true;
    this.el.zmPower.classList.remove('low'); // 0.76 火車模式的木板快用完了（紅字）不要留到下一局
    this.el.zmPerks.hidden = true;
    this.el.hsPanel.hidden = true; // 搶劫模式的目標清單（updateHeist 才打開）
    this.el.hsArmor.hidden = !world.hs;
    this.root.querySelector('.gear').hidden = Boolean(world.hs || world.zm?.train); // 搶劫模式沒有防彈衣、頭盔（護甲條）；1.1.1 火車模式也沒有（撿不到）
    this.el.boss.hidden = true;
    delete this.last.boss;
    this.hideOvertime();
    this.el.time.classList.remove('zm-round');
    this.last.exTick = undefined;
    // 換世界（例如撤離後回到安全屋）：撤離中的進度條收起來
    this.el.extract.hidden = true;
    this.el.exFill.style.width = '0%';
    delete this.last.extracting;
  }

  setVisible(on) {
    this.root.hidden = !on;
  }

  // 加班回合：會議邀請、薪資單收起來
  hideOvertime() {
    this.otInviteT = 0;
    this.otPayT = 0;
    this.el.otInvite.hidden = true;
    this.el.otPay.hidden = true;
  }

  // 加班回合開始：會議邀請（「拒絕」按不下去，只是裝飾）
  showInvite() {
    this.el.otInvite.hidden = false;
    this.otInviteT = 6;
  }

  // 打倒 AI wang：薪資單（實領 3 分）。字都是 data/overtime.js 的，down 只決定全勤獎金那一行
  showPayslip(down, train = false) {
    const slip = payslip(down, train);
    const box = this.el.otPay;
    const title = document.createElement('div');
    title.className = 'ot-pay-title';
    title.textContent = train ? '薪資單（加班列車）' : '薪資單（加班）';
    const table = document.createElement('div');
    table.className = 'ot-pay-rows';
    for (const [label, n] of slip.rows) {
      const a = document.createElement('span');
      a.textContent = label;
      const b = document.createElement('span');
      b.textContent = n > 0 ? `+${n}` : String(n);
      table.append(a, b);
    }
    const total = document.createElement('div');
    total.className = 'ot-pay-total';
    total.textContent = slip.totalText;
    const note = document.createElement('div');
    note.className = 'ot-pay-note';
    note.textContent = slip.note;
    const gift = document.createElement('div');
    gift.className = 'ot-pay-note';
    gift.textContent = slip.gift;
    box.replaceChildren(title, table, total, note, gift);
    box.hidden = false;
    this.otPayT = 9;
  }

  setHints(on) {
    this.el.hint.hidden = !on;
  }

  reset() {
    this.last = {};
    this.toastT = 0;
    this.alertT = 0;
    this.el.toast.hidden = true;
    this.el.alertVignette.classList.remove('on');
  }

  // 護甲圖示：耐久條依剩餘比例變色（綠 → 黃 → 紅），磨光了變灰；被打到耐久下降時閃一下
  drawGear(slot, it) {
    const g = this.el.gear[slot];
    const prev = g.box.dataset.dur === undefined ? null : Number(g.box.dataset.dur);
    g.box.classList.toggle('empty', !it);
    if (!it) {
      g.img.removeAttribute('src');
      g.cls.textContent = '';
      g.num.textContent = '';
      g.fill.style.width = '0';
      delete g.box.dataset.dur;
      delete g.box.dataset.uid;
      return;
    }
    const pct = it.max > 0 ? Math.max(0, it.dur) / it.max : 0;
    g.img.src = this.icons[it.id];
    g.cls.textContent = String(it.cls);
    g.num.textContent = `${Math.ceil(it.dur)}/${it.max}`;
    g.fill.style.width = `${Math.round(pct * 100)}%`;
    g.fill.style.background = pct > 0.6 ? '#7fb069' : pct > 0.3 ? '#d8b43a' : '#d05a3a';
    g.box.classList.toggle('broken', it.dur <= 0);
    if (prev !== null && g.box.dataset.uid === String(it.uid) && it.dur < prev) {
      g.box.classList.remove('hit');
      void g.box.offsetWidth; // 重新播放動畫
      g.box.classList.add('hit');
    }
    g.box.dataset.dur = String(it.dur);
    g.box.dataset.uid = String(it.uid);
  }

  set(key, value, apply) {
    if (this.last[key] === value) return;
    this.last[key] = value;
    apply(value);
  }

  // 0.94 火車模式的乘客：帶走了、在等、上車了、下車了、死了、留在上一站、醫生看病、附近有人喊救命
  passEvent(ev, world) {
    const p = world.player;
    const name = PASS_TYPES[ev.pt]?.name ?? '乘客';
    const by = world.byId.get(ev.by)?.name ?? '隊友';
    if (ev.type === 'tpasscry') {
      if (Math.hypot(ev.x - p.x, ev.y - p.y) > PASS.cry.hint || performance.now() - (this.cryAt ?? -1e9) < 8000) return;
      this.cryAt = performance.now();
      this.toast('附近有人小聲喊救命（找到他，按 E 帶他上車）', '#ffd060', 3);
    } else if (ev.type === 'tpassgo' && ev.by === p.id) this.toast(`${name}跟著你：坐 ${ev.n} 站。你蹲他也蹲（走路殭屍聽得到），帶他回車上`, '#9ad08a', 4);
    else if (ev.type === 'tpassgo' && ev.first) this.toast(`${by}找到${name}，正帶他回車上`, '#9ad08a', 3);
    else if (ev.type === 'tpasswait' && ev.by === p.id) this.toast(`${name}在原地等你（再按 E 帶他走）`, '#ffd060', 2.5);
    else if (ev.type === 'tpasson') this.toast(`${name}上車了（坐 ${ev.n} 站）：${PASS_TYPES[ev.pt]?.help ?? ''}`, '#9ad08a', 4);
    else if (ev.type === 'taff' && FACTIONS[ev.f]) { // 1.37.0 陣營的好感度
      const t = tierOf(ev.v);
      const was = tierOf(ev.v - ev.n);
      this.toast(`${FACTIONS[ev.f].name} 好感 ${ev.n >= 0 ? '+' : '−'}${Math.abs(ev.n)}（現在 ${ev.v}${t !== was ? `，變成${TIER_NAMES[t]}` : ''}）${ev.s ? `；其他陣營各 −${ev.s}` : ''}`, ev.n >= 0 ? FACTIONS[ev.f].color : '#e07a5a', t !== was ? 5 : 3);
    } else if (ev.type === 'tgift' && FACTIONS[ev.f]) this.toast(`盟友：${AFF.gifts[FACTIONS[ev.f].id].text}`, FACTIONS[ev.f].color, 6); // 1.37.0
    else if (ev.type === 'tpassoff') this.toast(`${name}在這一站下車：留下${PASS_TYPES[ev.pt]?.giveText ?? '謝禮'}${ev.n > PASS.ride[0] ? `（坐了 ${ev.n} 站：多給 ${Math.round(PASS.rideMul * (ev.n - PASS.ride[0]) * 100)}%）` : ''}（東西在生活車廂地上）`, '#ffd060', 5);
    else if (ev.type === 'tpassdie') this.toast(`${name}被殭屍咬死了`, '#ff7a60', 4);
    else if (ev.type === 'tpasslost') this.toast(`${name}沒上車，留在上一站了`, '#ff9a70', 4);
    else if (ev.type === 'tpassheal') this.toast(`乘客幫大家看病、煮東西：回 ${ev.n}% 生命`, '#9ad08a', 3);
  }

  handleEvents(events, world) {
    const p = world.player;
    const crits = new Set(); // 這一批裡被你背刺的人
    for (const ev of events) {
      if (world.zm && this.zombieEvent(ev, world)) continue;
      if (world.hs && this.heistEvent(ev, world)) continue;
      if (ev.type === 'hit' && ev.by === p.id && ev.crit) crits.add(ev.id);
      if (ev.type === 'death' && ev.by === p.id && ev.id !== p.id) {
        if (crits.has(ev.id)) this.toast('背刺擊殺！', '#ff8a3a', 1.4);
        else this.toast('擊殺', '#e0443a');
      }
      else if (ev.type === 'hit' && ev.by === p.id && ev.id !== p.id && ev.crit) this.toast('背刺！', '#ff8a3a', 1.2);
      else if (ev.type === 'hit' && ev.by === p.id && ev.id !== p.id && ev.headshot) this.toast('爆頭！', '#e0a53a');
      else if (ev.type === 'hit' && ev.id === p.id && ev.headshot) this.toast('頭部中彈', '#c04a3a');
      else if (ev.type === 'bleedStart' && ev.id === p.id) this.toast(world.zm?.train ? '開始流血（流 5 秒）' : '開始流血', '#c04a3a');
      else if (ev.type === 'bleedStop' && ev.self && ev.id === p.id) this.toast('血止住了', '#9ad08a', 1.5); // 1.12.0 火車模式：流 5 秒自己停
      else if (ev.type === 'fracture' && ev.id === p.id) this.toast(ev.limb === 'arm' ? '手骨折了！開槍會不準（用夾板治）' : '腳骨折了！不能跑（用夾板治）', '#e0a040', 2.2);
      else if (ev.type === 'boneFixed' && ev.id === p.id) this.toast('骨折固定好了', '#7af098', 1.6);
      else if (ev.type === 'burnStart' && ev.id === p.id) this.toast('身上著火了！', '#ff7a20', 1.6);
      else if (ev.type === 'extinguish' && ev.id === p.id) this.toast('火熄了', '#8ad4f8', 1.4);
      else if (ev.type === 'notice' && ev.id === p.id) this.toast(ev.text, '#d6cfbf', 1.6);
      else if (ev.type === 'join' && ev.id !== p.id && world.mirror) this.toast(`${String(ev.name).slice(0, 12)} 加入了這一局`, '#8ad4f8', 2);
      else if (ev.type === 'extractOpen' && ev.kind === 'train') this.toast(`${extractName(world, ev.extract)}${arriveWord(world, ev.extract)}了！停 60 秒`, '#7af098', 3);
      else if (ev.type === 'extractClose' && ev.kind === 'train') this.toast(`${extractName(world, ev.extract)}開走了`, '#d6cfbf', 2);
      else if (ev.type === 'extractOpen' && ev.kind === 'generator') this.toast('流籠可以用了', '#7af098', 2.5);
      else if (ev.type === 'armorBreak' && ev.id === p.id) this.toast(ev.head ? '頭盔被打壞了！' : '防彈衣被打壞了！', '#ff8a4a', 2);
      else if (ev.type === 'powerOn') this.toast(ev.id === p.id ? '電閘拉下來了！下水道有電了，排水口開了' : '下水道來電了！排水口（E7）開了', '#7af098', 3);
      else if (ev.type === 'extractOpen' && ev.kind === 'timed') this.toast(`直升機來了！${extractName(world, ev.extract)}可以撤離`, '#7af098', 3);
      else if (ev.type === 'extractClose' && ev.kind === 'timed' && !p.dead && !p.result) this.toast('直升機飛走了', '#d6cfbf', 2.5);
      else if (ev.type === 'alerted' && ev.id === p.id) this.alert(ENEMIES[ev.beast]?.name ?? '牠');
      else if (ev.type === 'throw' && (ev.kind === 'frag' || ev.kind === 'molotov') && ev.id !== p.id && Math.hypot(ev.x - p.x, ev.y - p.y) < 22) this.toast(ev.kind === 'frag' ? '小心！有人丟手榴彈' : '小心！有人丟汽油彈', '#ff8a3a', 1.6);
      else if (ev.type === 'downed') this.toast(ev.id === p.id ? '你倒地了！等隊友來扶（30 秒）' : `${world.byId.get(ev.id)?.name ?? '隊友'} 倒地了！快去扶他（按住 E）`, '#ff5a3a', 3);
      else if (ev.type === 'revived') this.toast(ev.id === p.id ? '你被扶起來了' : ev.by === p.id ? '扶起來了' : `${world.byId.get(ev.id)?.name ?? '隊友'} 被扶起來了`, '#7af098', 2);
    }
  }

  // 殭屍模式：分數下面跳「+60」（很快連續拿到的分數加在一起）
  // 1.12.0 火車模式：撿到殭屍掉的東西（同一種一下子撿好幾個：加起來）
  tgain(name, n) {
    const el = this.el.zmGain;
    const now = performance.now();
    if (now - (this.tgainAt ?? 0) > 1400) this.tgainSum = {};
    this.tgainAt = now;
    this.tgainSum[name] = (this.tgainSum[name] ?? 0) + n;
    el.textContent = Object.entries(this.tgainSum).map(([k, v]) => `${k} +${v}`).join('　');
    el.classList.remove('show');
    void el.offsetWidth;
    el.classList.add('show');
  }

  gain(n) {
    const el = this.el.zmGain;
    const now = performance.now();
    this.gainSum = now - (this.gainAt ?? 0) < 900 ? (this.gainSum ?? 0) + n : n;
    this.gainAt = now;
    el.textContent = `+${this.gainSum}`;
    el.classList.remove('show');
    void el.offsetWidth; // 重新播放動畫
    el.classList.add('show');
  }

  // 殭屍模式的事件（回合、開門、拿到槍…）。回傳 true：這個事件處理完了（打死殭屍、爆頭不跳提示，不然一直跳）
  zombieEvent(ev, world) {
    const p = world.player;
    if (ev.type === 'zround' && ev.train && ev.ot) {
      this.toast(`加班列車：AI wang 帶著同事來加班了（打倒他拿加班費，撐到 00:00 他就下班）${ev.bless ? '（霧的祝福：這一站殭屍少一些）' : ''}`, '#ffd24a', 4); // 1.24.0；1.24.1 審查：霧的祝福也寫
      this.showInvite();
    } else if (ev.type === 'zround' && ev.train) this.toast(`第 ${ev.round} 波：屍群來了${ev.bless ? '（霧的祝福：這一站殭屍少一些）' : ''}${ev.curse ? '（詛咒：殭屍多兩成，守住了零件多三成）' : ''}`, '#f0a070', 3); // 0.76 火車模式；1.20.0 霧的祝福
    else if (ev.type === 'tswap' && CAR_TYPES[CAR_IDS[ev.a]] && CAR_TYPES[CAR_IDS[ev.b]]) this.toast(`換好了：${CAR_TYPES[CAR_IDS[ev.a]].name} → ${CAR_TYPES[CAR_IDS[ev.b]].name}（下一段路才掛上）`, '#9ad08a', 4); // 1.22.0
    else if (ev.type === 'tcarNew') this.toast(CAR_TYPES[CAR_IDS[ev.b]] ? `拆了一節${CAR_TYPES[CAR_IDS[ev.b]].name}接上（下一段路才掛上）` : '車廂掛滿了：拆下來的換成零件 +30', '#9ad08a', 4); // 1.23.0
    else if (ev.type === 'tpassGone' && PASS_TYPES[ev.t]) this.toast(`少了一個乘客：${PASS_TYPES[ev.t].name}`, '#ff9a70', 3); // 1.22.0
    else if (ev.type === 'traid' && THUMAN.groups[RAID_KINDS[ev.k]]) this.toast(ev.mix ? `${THUMAN.groups[RAID_KINDS[ev.k]].name}來報復了！${ev.n} 個跟著屍群一起過來，會開槍` : `${THUMAN.groups[RAID_KINDS[ev.k]].name}來了！${ev.n} 個，會開槍、會躲：躲在車廂裡從窗戶打，打倒了可以搜屍體`, '#ff9a70', 4.5); // 1.19.0；1.20.0 霧之教團的報復
    else if (ev.type === 'traidGone' && THUMAN.groups[RAID_KINDS[ev.k]]) this.toast(`打太久了：剩下的 ${ev.n} 個${THUMAN.groups[RAID_KINDS[ev.k]].name}撤退了${world.zm?.train?.raid?.mix ? '' : '，事件說的東西被他們帶走了'}`, '#d6cfbf', 3.5); // 1.20.1 審查
    else if (ev.type === 'zroundEnd' && ev.train && ev.last && world.zm?.train?.raid?.on && !world.zm.train.raid.mix && world.zm.train.event) this.toast(world.zm.train.exit ? '打退他們了！車門打開了（每一節車廂上下各一扇）：下車搜屍體（他們的槍、子彈），大家回到車上才開車' : '他們走了', '#7af098', 4.5); // 1.19.0 人類敵人；1.20.1 審查：事件站開車門
    else if (ev.type === 'zroundEnd' && ev.train) this.toast(ev.last ? (winCards(world.zm?.train?.station) ? '守住了！每個人選一個獎勵，接著投票選下一站（M 打開）' : '守住了！') : `撐過第 ${ev.round} 波：趁現在補木板、包紮`, ev.last ? '#7af098' : '#d6cfbf', 3.5);
    else if (ev.type === 'twhistle') this.toast(ev.go ? '決定好下一站了：活著的人都上車火車就開' : `汽笛響了：${Math.ceil(world.zm.train?.loot?.left ?? 30)} 秒後屍潮就來，快回到車上！`, '#ff9a70', 4);
    else if (ev.type === 'tboiler') this.toast(ev.hp > 0 ? `殭屍在打鍋爐！（車頭的駕駛室，剩 ${Math.round(ev.hp * 100)}%）` : '鍋爐爆了！', '#ff5a48', 3); // 0.96
    else if (ev.type === 'tdepot') this.toast('機廠：鍋爐修好了、窗戶的木板補滿了。窗戶按 E 升級（鐵網、鋼板），鍋爐按 E 加固，M 加掛車廂（都用零件）', '#9ad08a', 6); // 0.97；0.98 加掛車廂
    else if (ev.type === 'tammoRack' && ev.id === world.player.id) this.toast(`從彈藥架拿了 ${ev.n} 發${ITEMS[ev.ammo]?.name ?? '子彈'}（這一站不能再拿）`, '#9ad08a', 2.5); // 1.32.0
    else if (ev.type === 'tammoBoom') this.toast(ev.oil ? '油罐車廂被炸到了：燒起來了！' : '彈藥車廂被炸到了：彈藥架連環爆！', '#ff7a5a', 3); // 1.32.0（1.33.0 油罐）
    else if (ev.type === 'tbed' && ev.id === world.player.id) this.toast(`在醫療床上躺了一下：生命 +${ev.n}（這一站不能再躺了）`, '#9ad08a', 3); // 0.99
    else if (ev.type === 'trwd') { // 1.8.0 獎勵關卡
      const d = Object.values(REWARD_STAGE_INFO)[ev.k];
      if (d) this.toast(`${ev.id === world.player.id ? '你' : world.byId.get(ev.id)?.name ?? '隊友'}打開了被丟下的車廂：${d.name}（${d.text}）`, '#7af098', 6);
    } else if (ev.type === 'tlup') { // 1.7.0 車頭升級
      const d = LOCO_UPS[LOCO_UP_IDS[ev.k]];
      if (d) this.toast(`${ev.id === world.player.id ? '你' : world.byId.get(ev.id)?.name ?? '隊友'}升級了車頭：${d.name}（${d.desc}）`, '#9ad08a', 4);
    } else if (ev.type === 'tswitch') this.toast(ev.n > 0 ? `轉轍器：花了 ${ev.n} 個零件換軌` : '轉轍器：零件不夠了，改走還走得了的路', ev.n > 0 ? '#f0c070' : '#ff9a70', 3); // 1.6.0（1.7.1 n 0：零件不夠，沒換軌）
    else if (ev.type === 'tseg') { // 1.4.0 打完一段的 Boss
      const L = LINES[(ev.seg - 1) % LINES.length];
      this.toast(`${SEG_NAMES[ev.seg - 2] ?? '這一段'}打完了！下一段：${L?.name ?? ''}（終點：${L?.end ?? ''}）　選獎勵、投票選下一站`, '#7af098', 6);
    } else if (ev.type === 'tpay') { // 1.3.0 出發的時候：房長花里程加掛、升級一節
      const what = ev.k === 0 ? `一開始就加掛了${CAR_TYPES[CAR_IDS[ev.t]]?.name ?? '車廂'}` : `升級了${Object.values(START_CAR.upCars)[ev.t] ?? '車廂'}（窗戶都變鐵網）`;
      this.toast(ev.id === world.player.id ? `出發：花了你 ${ev.n} 里程，${what}` : `出發：房長花了 ${ev.n} 里程，${what}`, '#c8b8ff', 5);
    } else if (ev.type === 'tcar') this.toast(`${ev.id === world.player.id ? '你' : world.byId.get(ev.id)?.name ?? '隊友'}加掛了${CAR_TYPES[CAR_IDS[ev.k]]?.name ?? '車廂'}：下一段路開始掛在平車前面`, '#9ad08a', 4); // 0.98
    else if (ev.type === 'twinup') this.toast(`${ev.id === world.player.id ? '你' : world.byId.get(ev.id)?.name ?? '隊友'}把窗戶升級成${DEPOT.win.names[ev.lv] ?? ''}`, '#9ad08a', 2.5);
    else if (ev.type === 'twinbr' && WINX.kinds[ev.k]) this.toast(`${ev.id === world.player.id ? '你' : world.byId.get(ev.id)?.name ?? '隊友'}選了窗戶的最後一級：${WINX.names[WINX.kinds[ev.k]]}（鋼板的窗戶按 E 升級）`, '#9ad08a', 3.5); // 1.32.0
    else if (ev.type === 'ttspec' && TSPEC.kinds[ev.k]) this.toast(`${ev.id === world.player.id ? '你' : world.byId.get(ev.id)?.name ?? '隊友'}選了砲塔的專精：${TSPEC.names[TSPEC.kinds[ev.k]]}（Lv5 的機槍塔、霰彈塔都會變）`, '#9ad08a', 3.5); // 1.33.0
    else if (ev.type === 'twinx') this.toast(`${ev.id === world.player.id ? '你' : world.byId.get(ev.id)?.name ?? '隊友'}把窗戶升級成${WINX.names[world.zm?.train?.run?.winBr] ?? '最後一級'}`, '#9ad08a', 2.5); // 1.32.0
    else if (ev.type === 'tboilup') this.toast(`${ev.id === world.player.id ? '你' : world.byId.get(ev.id)?.name ?? '隊友'}加固了鍋爐（第 ${ev.lv} 次）`, '#9ad08a', 2.5);
    else if (ev.type === 'tboom') this.toast('鍋爐爆了！火車動不了了', '#ff5a48', 5);
    else if (ev.type === 'tmile' && ev.n > 0) this.toast(`+${ev.n} 里程（${MILE_NAMES[ev.k] ?? '火車'}）`, '#c8b8ff', 2); // 0.96
    else if (ev.type === 'tvoteopen') this.toast(ev.skip ? '不想下車搜的話，也可以直接選下一站（M）' : '大家都回到車上了：選下一站（M）', '#9ad08a', 3); // 0.93.3；1.49.0 skip
    else if (ev.type === 'tscavenge') this.toast(`清完了！車門打開了（每一節車廂上下各一扇）：可以下車搜，搜完大家都回到車上再投票（${ev.big ? '大站' : '小站'}，下車才開始倒數 ${ev.left} 秒）。殭屍看不到人、聽聲音：蹲著走、近戰聽不到`, '#7af098', 6); // 0.92
    else if (ev.type === 'talarm') this.toast(ev.go ? '警報響了！屍潮提早來，快回到車上！' : '警報屍在叫！叫完之前打倒牠就不會響', '#ff5a3a', 4); // 0.91
    else if (ev.type === 'tlootgo') this.toast(`有人下車了：${ev.left} 秒後屍潮就來。殭屍看不到人、聽聲音：蹲著走、近戰聽不到，走路、跑步、開門、開槍聽得到`, '#f0c070', 6); // 0.91
    else if (ev.type === 'thorde') this.toast('屍潮來了！快回到車上：活著的人都上車火車就開（車外的人死了也會開）', '#ff5a3a', 5); // 0.85
    else if (ev.type === 'tdeposit') { // 0.79 帶回來的煤袋、木板（0.80 零件、砲塔彈藥箱）
      const what = [ev.fuel ? `燃料 +${ev.fuel}` : '', ev.wood ? `木板 +${ev.wood}` : '', ev.parts ? `零件 +${ev.parts}` : '', ev.tammo ? `砲塔彈藥 +${ev.tammo} 箱` : '', ev.shells ? `砲彈 +${ev.shells} 箱` : '', ev.mats ? `材料 +${ev.mats}` : '', ev.steel ? `鐵板 +${ev.steel}` : ''].filter(Boolean).join('、'); // 1.25.0 鐵板；1.44.0 砲彈箱
      this.toast(ev.id === p.id ? `放下了：${what}` : `${world.byId.get(ev.id)?.name ?? '隊友'}帶回來：${what}`, '#9ad08a', 2.5);
    } else if (ev.type === 'tcraft' && ev.id === p.id) { // 0.89 工作台做好了（做好的近戰武器拿在手上）
      const r = RECIPES[ev.r];
      const id = r?.id;
      if (r?.sew) this.toast(`縫好了：背包 +2 格（每個人最多縫兩次）`, '#9ad08a', 2.5); // 1.9.0
      else this.toast(id ? `做好了：${ITEMS[id].name}${r.n > 1 ? ` ×${r.n}` : ''}${MELEE[id] ? '（拿在手上了，按 3 換近戰武器）' : WEAPONS[id] ? '（在背包裡，還沒裝子彈）' : ''}` : '做好了', '#9ad08a', 2.5);
    } else if (ev.type === 'taffix' && ev.id === p.id && AFFIXES[TAFFIX_KEYS[ev.k]]) this.toast(`${ev.off ? '拿掉了' : '加上了'}詞條【${AFFIXES[TAFFIX_KEYS[ev.k]].name}】`, '#9ad08a', 2.5);
    else if (ev.type === 'tleft') this.toast(ev.id === p.id ? '你被丟在站上了：下一站在床上醒來（東西還在身上）' : `${world.byId.get(ev.id)?.name ?? '隊友'}被丟在站上了（下一站醒來）`, '#ff7a60', 5);
    else if (ev.type === 'tevent' && ev.e === START_EVENT && START_BONUS.pool[ev.c]) this.toast(`${ev.u ? '大家都選' : '抽籤決定'}：${START_BONUS.pool[ev.c].label}（${START_BONUS.pool[ev.c].desc}）　第一波快來了！`, '#f0c070', 5); // 0.95 出發獎勵
    else if (ev.type === 'tevent' && TRAIN_EVENTS[ev.e]) { // 0.82 事件決定了
      const E = TRAIN_EVENTS[ev.e];
      const o = E.opts[ev.c];
      if (o) this.toast(`${ev.u ? '大家都選' : '抽籤決定'}：${o.label}${o.say ? `　${o.say[ev.r] ?? ''}` : ''}`, '#f0c070', 4);
    } else if (ev.type === 'tsell' && TVAL_IDS[ev.k]) this.toast(`${ev.id === p.id ? '你' : world.byId.get(ev.id)?.name ?? '隊友'}把 ${ev.n} 個${ITEMS[TVAL_IDS[ev.k]]?.name ?? ''}賣給商人：全隊零件 +${ev.parts}`, '#9ad08a', 2.5); // 1.25.0
    else if (ev.type === 'tbuy' && TRADE.goods[ev.k]) this.toast(`${ev.id === p.id ? '你' : world.byId.get(ev.id)?.name ?? '隊友'}跟商人買了：${TRADE.goods[ev.k].name}`, '#9ad08a', 2.5); // 0.81
    else if (ev.type === 'tbuild') { // 0.80 砲塔
      const who = ev.by === p.id ? '你' : world.byId.get(ev.by)?.name ?? '隊友';
      const name = TKIND_NAME[TKINDS[ev.k]] ?? '砲塔'; // 1.26.0 霰彈塔、火焰塔
      this.toast([`${who}蓋好了${name}（Lv1）`, `${who}修好了${name}`, `${who}幫${name}${ev.k === TKINDS.indexOf('ballista') ? '做了一箱箭' : TSHELL_KINDS.includes(TKINDS[ev.k]) ? '裝了一箱砲彈' : '裝了一箱子彈'}`, `${who}把${name}升到 Lv${ev.lv}`, `${name}打完一箱，自己裝上了下一箱`, `${who}幫火焰塔加滿了燃料（全隊燃料 -${TFLAME.fuel}）`, `${who}幫${name}改裝了：${TMOD.names[TMOD.kinds[ev.m]] ?? ''}（${TMOD.desc[TMOD.kinds[ev.m]] ?? ''}）`][ev.what] ?? '', '#9ad08a', 2.5);
    } else if (ev.type === 'tspike') this.toast(`${ev.by === p.id ? '你' : world.byId.get(ev.by)?.name ?? '隊友'}在窗外${ev.renew ? '換了新的' : '裝了'}尖刺護欄（零件 -${TSPIKE.cost}）：殭屍拆窗戶的時候會被刺到`, '#9ad08a', 2.5); // 1.27.0
    else if (ev.type === 'thorn') this.toast(`${ev.by === p.id ? '你' : world.byId.get(ev.by)?.name ?? '隊友'}拉了驅屍汽笛：窗外的 ${ev.n} 隻殭屍嚇跑了（${THORN.t} 秒），但遠處的聽到了`, '#f0c070', 3); // 1.28.0
    else if (ev.type === 'tvent') this.toast(`${ev.by === p.id ? '你' : world.byId.get(ev.by)?.name ?? '隊友'}開了蒸汽噴口：燙到 ${ev.n} 隻（全隊燃料 -${TVENT.fuel}）`, '#f0c070', 2.5); // 1.28.0
    else if (ev.type === 'ttool' && ev.what <= 3) { // 1.32.1 工作台做的工具
      const who = ev.by === p.id ? '你' : world.byId.get(ev.by)?.name ?? '隊友';
      const text = ['', `${who}加固了一扇窗（殭屍拆它要兩倍時間，撐到離開這一站）`, `${who}補了鍋爐（+60）`, `${who}幫乘客穿上了防咬護具（被咬扣一半）`][ev.what] || (ev.by === p.id ? `釘板陷阱放好了：殭屍踩到受傷、變慢（踩 ${TTOOL.trap.uses} 次就壞）` : ''); // 隊友放釘板：不跳
      if (text) this.toast(text, '#9ad08a', 2.5);
    }
    else if (ev.type === 'tcabdoor' && ev.what === 0) this.toast(`${ev.by === p.id ? '你' : world.byId.get(ev.by)?.name ?? '隊友'}在鍋爐房前面裝了安全門（零件 -${CABDOOR.cost}）：殭屍要先打爛它才進得去`, '#9ad08a', 3); // 1.31.5
    else if (ev.type === 'tcabdoor' && ev.what === 1) this.toast(`殭屍在打鍋爐房的安全門！（剩 ${ev.hp}%，站在門前按住 E 修）`, '#ff9a70', 2.5); // 1.31.5
    else if (ev.type === 'tcabdoor' && ev.what === 2) this.toast('鍋爐房的安全門被打爛了！殭屍要衝進駕駛室了（站在門前按 B 再裝一個）', '#ff5a48', 3.5); // 1.31.5
    else if (ev.type === 'tspikeBreak') this.toast('有一扇窗外的尖刺護欄磨壞了（站在窗邊按 B 再裝一個）', '#ff9a70', 2.5); // 1.27.0
    else if (ev.type === 'tplan' && TKINDS[ev.k]) this.toast(`砲塔座：按 E 會蓋${TKIND_NAME[TKINDS[ev.k]]}（${TBUILD[TKINDS[ev.k]]} 個零件；B 再換一種）`, '#f0c070', 2.5); // 1.26.0
    else if (ev.type === 'tturretDry') this.toast('砲塔沒子彈了：有砲塔彈藥箱的話站在旁邊按 E 裝', '#ff9a70', 3);
    else if (ev.type === 'tgear') { // 0.78 換檔
      const g = DRIVE.gears[ev.g];
      if (g) this.toast(`${ev.by === p.id ? '你' : world.byId.get(ev.by)?.name ?? '隊友'}換到${g.name}速（${g.kmh} km/h）：${g.desc}`, '#f0c070', 3);
    } else if (ev.type === 'tfuelOut') this.toast('燃料燒完了！只能慢慢開（走路的殭屍也追得上），霧追近了', '#ff7a60', 4);
    else if (ev.type === 'tdebris') {
      if (performance.now() - (this.debrisAt ?? -1e9) > 6000) this.toast('開太快：路邊的樹枝打掉了一片木板', '#ff9a70', 2.5);
      this.debrisAt = performance.now();
    } else if (ev.type === 'tkick' && ev.id === p.id && ev.heavy) this.toast('太重了，踹不動！', '#ff9a70', 1.5);
    else if (ev.type === 'tdev' && DRIVE_EVENTS[ev.e]) this.toast(`路上有狀況：${DRIVE_EVENTS[ev.e].title}！按 M 投票要不要停車（沒投、平手就不停）`, '#f0c070', 5); // 1.11.0
    else if (ev.type === 'tdevc' && DRIVE_EVENTS[ev.e]?.opts[ev.c]) this.toast(`大家決定：${DRIVE_EVENTS[ev.e].opts[ev.c].label}${DRIVE_EVENTS[ev.e].opts[ev.c].halt ? `（停 ${DRIVE_EVENTS[ev.e].opts[ev.c].halt} 秒，守住！）` : ''}`, ev.c === 0 ? '#ff9a70' : '#f0c070', 3.5);
    else if (ev.type === 'tdevfx' && DRIVE_EVENTS[ev.e]?.opts[ev.c]) {
      const o = DRIVE_EVENTS[ev.e].opts[ev.c];
      const text = ev.safe ? o.safe : o.done;
      if (text) this.toast(`${text}${o.fx?.pass && !ev.pass ? '（車上坐滿了：零件 +10）' : ''}`, ev.c === 0 || ev.safe ? '#9ad08a' : '#ff9a70', 3.5);
    } else if (ev.type === 'troof' && !this.roofSaid) { // 1.10.0 車頂的殭屍（一段路說一次）
      this.roofSaid = true;
      this.toast('車頂有腳步聲！殭屍會從平車、瞭望車廂的梯口跳下來（紅色箭頭）', '#ff9a70', 4);
    } else if (ev.type === 'tsplash' && ev.kill && performance.now() - (this.splashAt ?? -1e9) > 5000) {
      this.splashAt = performance.now();
      this.toast('踹下橋了：掉進河裡', '#9ad08a', 2);
    }
    else if (ev.type === 'tintro') this.toast('大家都看完了：第一波快來了，準備守窗戶！', '#9ad08a', 3); // 0.93
    else if (ev.type.startsWith('tpass')) this.passEvent(ev, world); // 0.94 乘客
    else if (ev.type === 'tcaralarm') this.toast('汽車警報響了！附近的殭屍都聽到了', '#ffb060', 3); // 1.42.0
    else if (ev.type === 'tcrane') this.toast(`${ev.by === p.id ? '你' : world.byId.get(ev.by)?.name ?? '隊友'}開了吊車：貨櫃 ${ev.t} 秒後砸下來（別站在紅框裡）`, '#ffb060', 3);
    else if (ev.type === 'ttide') this.toast(ev.up ? '漲潮了：岸邊變成淺水（人、殭屍都走得慢）' : '退潮了', '#8ac8d8', 3);
    else if (ev.type === 'tquarrel') this.toast(`${PASS_TYPES[ev.a]?.name ?? '乘客'}和${PASS_TYPES[ev.b]?.name ?? '乘客'}吵起來了！大家投票（M）`, '#ffb060', 5); // 1.39.0
    else if (ev.type === 'tquarrelEnd') this.toast(ev.c === 2 ? '花了零件調解，大家都冷靜下來了' : `挺${PASS_TYPES[ev.c === 0 ? ev.a : ev.b]?.name ?? '乘客'}${ev.off >= 0 ? `：${PASS_TYPES[ev.off]?.name ?? '乘客'}氣得提早下車（留下一半的報酬）` : ''}`, '#ffb060', 5);
    else if (ev.type === 'tallyhelp' && FACTIONS[ev.f]) this.toast(`盟友：${FACTIONS[ev.f].name}的人上車幫忙守這一波！`, FACTIONS[ev.f].color, 5);
    else if (ev.type === 'tallybye') this.toast('幫忙的盟友下車了', '#c8c0a8', 3);
    else if (ev.type === 'tprank' && PASS_TYPES[ev.pt]) this.toast(`${PASS_TYPES[ev.pt].name}${PRANK_TEXT[ev.k] ?? '在搗蛋'}`, '#ff9a70', 3.5); // 1.38.0 搗蛋乘客
    else if (ev.type === 'ttroubleoff' && PASS_TYPES[ev.pt]) this.toast(`${PASS_TYPES[ev.pt].name}終於下車了：${PASS_TYPES[ev.pt].giveText.replace(/^沒有（|）$/g, '')}`, '#ff9a70', 5);
    else if (ev.type === 'tsteal' && PASS_TYPES[ev.pt]) this.toast(`${PASS_TYPES[ev.pt].name}下車順手拿走了${ITEMS[ev.item]?.name ?? '一樣東西'}`, '#ff9a70', 4);
    else if (ev.type === 'tnurse') this.toast(`護士幫${ev.id === p.id ? '你' : world.byId.get(ev.id)?.name ?? '隊友'}止血、回 ${ev.n}% 生命`, '#9ad08a', 3);
    else if (ev.type === 'tmtired' && ev.id === p.id) this.toast('沒力了：揮得慢、不能重擊（停下來喘一下）', '#ff8a70', 1.8); // 0.93 火車模式的近戰
    else if (ev.type === 'tmlost' && ev.id === p.id) this.toast('被打到，蓄力散了', '#ffb070', 0.9);
    else if (ev.type === 'treward') this.toast(ev.supply ? `補給站：燃料 +${ev.fuel}、木板 +${ev.wood}` : `全隊：燃料 +${ev.fuel}、木板 +${ev.wood}${ev.parts ? `、零件 +${ev.parts}` : ''}${ev.tammo ? `、砲塔彈藥 +${ev.tammo} 箱` : ''}${ev.shells ? `、砲彈 +${ev.shells} 箱` : ''}${ev.mats ? `、材料 +${ev.mats}` : ''}${ev.noCard ? '' : '；每個人選一個獎勵'}`, '#9ad08a', 3); // 1.12.0 一般的戰鬥站：只拿全隊的（選卡在到站的時候）
    else if (ev.type === 'tleg') this.toast(ev.fight ? '撐過這段路了！按 M 選一個獎勵（打完這一波再選也可以）' : '撐過這段路了！每個人選一個獎勵', '#9ad08a', 3.5); // 1.12.0
    else if (ev.type === 'tturretOff') this.toast(TSUPPORT.includes(TKINDS[ev.k]) ? `${ev.by === p.id ? '你' : world.byId.get(ev.by)?.name ?? '隊友'}把${TKIND_NAME[TKINDS[ev.k]]}${ev.on ? '打開了' : '關掉了'}` : `${ev.by === p.id ? '你' : world.byId.get(ev.by)?.name ?? '隊友'}把砲塔${ev.on ? `換成：${TAIM.names[TAIM.kinds[ev.a]] ?? '自動'}` : '關掉了：不開火（省子彈）'}`, ev.on ? '#9ad08a' : '#f0c070', 2.5); // 1.48.1 審查：探照燈、誘餌喇叭、彈藥架寫開、關 // 1.12.0 B 開關；1.46.0 攻擊目標
    else if (ev.type === 'txtrap' && (ev.what === 0 ? ev.by === p.id : ev.what === 1 && Math.hypot(ev.x - p.x, ev.y - p.y) < 25)) { // 1.48.0 陷阱：放好了（自己）、壞了（附近）
      const k = TRAP_KINDS[ev.k];
      const what = { wire: '殭屍拆這扇窗的時候會被電', cheval: '殭屍擠過去很慢、一直被刺', mine: '殭屍靠近就爆（炸不到人）', barrel: '殭屍撞倒、被炸到就燒起來（燒不到人）' }[k];
      if (k) this.toast(ev.what === 0 ? `放好了：${TTRAP[k].name}（${what}）` : `${TTRAP[k].name}壞了`, ev.what === 0 ? '#9ad08a' : '#f0c070', 2.5);
    }
    else if (ev.type === 'tlure' && world.zm?.train && Math.hypot(ev.hx - p.x, ev.hy - p.y) < 30 && (this.lureToastT ?? 0) < performance.now()) { // 1.47.0 誘餌喇叭（30 秒說一次）
      this.lureToastT = performance.now() + 30000;
      this.toast('誘餌喇叭響了：附近窗外的殭屍被引到車外', '#f0c070', 2);
    }
    else if (ev.type === 'tmodpick' && ev.by === p.id) this.toast(`改裝選「${TMOD.names[TMOD.kinds[ev.m]] ?? ''}」：${TMOD.desc[TMOD.kinds[ev.m]] ?? ''}（按 E 決定）`, '#f0c070', 2.5); // 1.46.0
    else if (ev.type === 'tloot' && ev.id === p.id && TDROP_KINDS[ev.k]) this.tgain(TDROP_KINDS[ev.k] === 'tmat' ? TMATS.find((m) => m.k === ev.m)?.name ?? TDROP_NAMES.tmat : TDROP_NAMES[TDROP_KINDS[ev.k]], ev.n ?? 1); // 1.12.0 撿到殭屍掉的
    else if (ev.type === 'tpick' && REWARD_KINDS[ev.k] && (!ev.auto || ev.id === p.id)) { // 0.77.1 獎勵畫面：誰選了什麼（隊友自動拿的不跳）
      const info = REWARD_INFO[REWARD_KINDS[ev.k]];
      const what = `${info.name} +${ev.n}${info.unit}`;
      const who = world.byId.get(ev.id)?.name ?? (world.team ?? []).find((q) => q.id === ev.id)?.name ?? '隊友';
      this.toast(ev.id === p.id ? `${ev.auto ? '沒選獎勵：自動拿了' : '你拿到'} ${what}${ev.ground ? '（背包滿了：放在腳邊地上）' : ''}` : `${who} 選了 ${what}`, '#9ad08a', 2.5);
    }
    else if (ev.type === 'tvoted') this.toast(ev.rest ? (ev.c === 1 ? '決定睡覺：全隊回滿，霧追近了一站' : '決定休息：全隊回五成生命') : `${ev.u ? '大家都選一樣的' : '意見不一樣：抽籤決定'}，準備開車${ev.crawl ? '（燃料不夠：開到一半會燒完，只能慢慢開）' : `（中速大約燒 ${ev.cost} 燃料）`}`, ev.crawl ? '#ff9a70' : '#f0a070', 3);
    else if (ev.type === 'zover' && ev.train) this.toast(ev.won ? '守住了！' : '全隊倒下了', ev.won ? '#7af098' : '#e0302a', 3);
    else if (ev.type === 'zround') {
      const S = SPECIALS[ev.sp];
      this.toast(ev.ot ? `第 ${ev.round} 回合：加班` : S ? `第 ${ev.round} 回合：${S.name}！\n${S.hint}` : ev.dogs ? `第 ${ev.round} 回合：野狗！` : `第 ${ev.round} 回合`, '#e0302a', S ? 5 : 3);
      if (ev.ot) this.showInvite();
    } else if (ev.type === 'zotCast') {
      const text = {
        pie: ['畫大餅！別被砸到（掉在地上的餅是畫的）', '#f0c060'],
        train: ['高鐵來了！快離開橘色的線', '#ff8a3a'],
        crash: [world.zm?.train ? '市值崩盤！躲開綠色的圈（打到一個人全隊零件 -' + OT_TRAIN.parts + '）' : '市值崩盤！躲開綠色的圈（會扣分）', '#5adc78'], // 1.24.0 火車模式沒有分數
        harmony: ev.ff ? [`公司和諧是不好的：${OT.harmony.dur} 秒內隊友的子彈會打到彼此！`, '#ff5a4a'] : ['公司和諧是不好的：同事們一起撲過來了！', '#ff5a4a'],
        meeting: ['臨時會議！快離開藍色的圈', '#8ab0ff'],
        turn: ['明年營運一定轉正：AI wang 回了一半的血（出招變快）', '#ffd24a'],
      }[ev.k];
      if (text) this.toast(text[0], text[1], 2.5);
    } else if (ev.type === 'zotLamp') this.toast(ev.on ? '朱老師：那個燈我不會關你幫我關（去關燈，按 E；不關畫面會越來越亮）' : ev.by === p.id ? '燈關掉了（做白工）' : '燈關掉了', '#ffe890', ev.on ? 3.5 : 2);
    else if (ev.type === 'zotRehire') this.toast('CCW 被回聘了（血剩一半）', '#c8c0b0', 2.5);
    else if (ev.type === 'zotCall' && ENEMIES[ev.kind]) this.toast(`AI wang 叫 ${ENEMIES[ev.kind].name} 來加班了`, '#ffb070', 2.5);
    else if (ev.type === 'zotPie' && ev.id === p.id) this.toast('餅是畫的', '#f0c860', 2);
    else if (ev.type === 'zotEnd') {
      if (ev.how === 'pay') this.showPayslip(ev.down, Boolean(world.zm?.train));
      else this.toast(world.zm?.train ? '00:00 AI wang 下班了：明、明天繼續（加班費沒有，責任制）' : '00:00 AI wang 下班了：明、明天繼續（這一回合什麼都沒有）', '#d6cfbf', 4);
    } else if (ev.type === 'zboss' && ENEMIES[ev.kind]?.ot) this.toast(world.zm?.train ? 'AI wang 下車了：他爬進車廂才開始出招、叫同事' : 'AI wang 進來了：開始加班', '#ffd24a', 3);
    else if (ev.type === 'zperk' && ev.id === p.id && PERKS[ev.perk]) this.toast(`喝了${PERKS[ev.perk].name}：${PERKS[ev.perk].desc}`, PERKS[ev.perk].color, 3);
    else if (ev.type === 'downed' && ev.id === p.id && world.zm && !world.coop) this.toast('倒下了：自救中…（能力飲料都沒了）', '#ff5a3a', 2.5);
    else if (ev.type === 'zammo' && ev.id === p.id && WEAPONS[ev.weapon]) this.toast(`${WEAPONS[ev.weapon].name}：子彈補滿了`, '#d6cfbf', 2);
    else if (ev.type === 'zpower') this.toast(!ev.back ? '發電機開了：能力飲料機可以用了' : ev.on ? '電來了！燈亮了，能力飲料機、強化台、陷阱又可以用了' : '停電結束了：燈亮了（發電機還沒開）', '#e8c84a', 3);
    else if (ev.type === 'zpowerOff') this.toast(`停電了！連 ${SPECIALS.blackout.rounds} 回合都沒有電（發電機修不好）`, '#ff6a4a', 4);
    else if (ev.type === 'zpickup' && DROP_NAMES[ev.kind]) this.toast(`${DROP_NAMES[ev.kind]}！`, '#7af098', 2.5);
    else if (ev.type === 'revived' && ev.id === p.id && ev.by === p.id) this.toast('自救：你自己站起來了（能力飲料都沒了）', '#7af098', 2.5);
    else if (ev.type === 'zroundEnd') this.toast(ev.sp === 'horde' ? `撐過去了！殭屍退回霧裡（第 ${ev.round} 回合結束）` : `第 ${ev.round} 回合結束`, ev.sp === 'horde' ? '#8ad4a0' : '#d6cfbf', ev.sp === 'horde' ? 3 : 2.5);
    else if (ev.type === 'zdoor') this.toast(ev.area ? `門打開了：${ev.area}` : '門打開了', '#e8c84a', 2.5);
    else if (ev.type === 'zgun' && ev.id === p.id && ITEMS[ev.weapon]) this.toast(ITEMS[ev.weapon].cat === 'throw' ? `拿到 ${ITEMS[ev.weapon].name}（按 Z 丟）` : `拿到 ${ITEMS[ev.weapon].name}`, RARITY[ITEMS[ev.weapon].rarity].color, 2);
    else if (ev.type === 'zpap' && ev.id === p.id && WEAPONS[ev.weapon]) {
      const k = PAP[(ev.level ?? 1) - 1] ?? PAP[0];
      this.toast(`${WEAPONS[ev.weapon].name}${k.name}好了：${papText(ev.level ?? 1)}`, k.color ?? RARITY.legendary.color, 3);
    }
    else if (ev.type === 'zrespawn' && ev.id === p.id) this.toast('你回來了', '#7af098', 2);
    else if (ev.type === 'zgrab') {
      // 纏人屍抓住了人：被抓的人、隊友都要知道
      const who = world.byId.get(ev.id)?.name ?? world.zm.players?.find((q) => q.id === ev.id)?.name ?? '隊友';
      this.toast(ev.id === p.id ? '被纏人屍抓住了！等隊友把牠打死' : `${who} 被纏人屍抓住了！快去把牠打死`, '#c86eff', 3);
    } else if (ev.type === 'zhook') {
      // 勾人屍勾到人：隊友要知道
      const who = world.byId.get(ev.id)?.name ?? world.zm.players?.find((q) => q.id === ev.id)?.name ?? '隊友';
      if (ev.id !== p.id) this.toast(`${who} 被勾人屍勾走了！快打那隻勾人屍`, '#ff9a3c', 3); // 自己：畫面中間有提示
    } else if (ev.type === 'zturret' && ev.id === p.id) this.toast(ev.flame ? '火焰塔放好了：會噴火燒附近的殭屍（燃料用完按 E 加）' : '機槍塔放好了：會一直打，被殭屍打壞了按 E 修理', '#8ad4a0', 2.5);
    else if (ev.type === 'zturretBreak' && ev.train) this.toast(`${ev.flame ? '火焰塔' : '砲塔'}被打壞了！站在旁邊按 E 修（${TTURRET.fix} 個零件）`, '#ff8a5a', 3); // 0.84 審查
    else if (ev.type === 'zturretBreak') {
      // 機槍塔、火焰塔被打壞了：放的人、隊友都要知道（誰都可以修）
      const who = world.byId.get(ev.id)?.name ?? world.zm.players?.find((q) => q.id === ev.id)?.name ?? '隊友';
      const name = ev.flame ? '火焰塔' : '機槍塔';
      const fix = ev.flame ? FLAME_FIX : TURRET_FIX;
      this.toast(ev.id === p.id ? `你的${name}被打壞了！走過去按 E 修理（${fix} 分）` : `${who} 的${name}被打壞了（按 E 修理 ${fix} 分）`, '#ff8a5a', 3);
    } else if (ev.type === 'zfuelOut' && world.zm?.train) this.toast(`火焰塔沒燃料了：站在旁邊按 E 加滿（全隊燃料 -${TFLAME.fuel}）`, '#ffb050', 3); // 1.26.0
    else if (ev.type === 'zfuelOut') {
      const who = world.byId.get(ev.id)?.name ?? world.zm.players?.find((q) => q.id === ev.id)?.name ?? '隊友';
      this.toast(ev.id === p.id ? `你的火焰塔沒燃料了：走過去按 E 加燃料（${FLAME_FUEL} 分）` : `${who} 的火焰塔沒燃料了（按 E 加燃料 ${FLAME_FUEL} 分）`, '#ffb050', 3);
    } else if (ev.type === 'stimEnd' && ev.id === p.id && MEDS[ev.item]?.side) {
      const f = MEDS[ev.item].side;
      this.toast(`${ITEMS[ev.item].name}的藥效過了：${f.name} ${f.time} 秒`, '#e0a040', 2.5);
    } else if (ev.type === 'zturretFix' && ev.id === p.id) this.toast(ev.fuel ? '燃料加滿了' : '修好了', '#8ad4a0', 2);
    else if (ev.type === 'zturretUp' && ev.id === p.id) this.toast(`${ev.flame ? '火焰塔' : '機槍塔'}升到 Lv${ev.level}${ev.level >= TURRET_MAX_LV ? '（最高了）' : ''}`, '#e8c84a', 2.5);
    else if (ev.type === 'zboss' && ENEMIES[ev.kind] && world.zm?.train) this.toast(`${bossLabel(ev.kind)} 出現了：${ENEMIES[ev.kind].name}！誰打它就追誰；車門打得開，可以下車把它引開`, '#ff4a3a', 5); // 1.12.0
    else if (ev.type === 'zboss' && ENEMIES[ev.kind]) this.toast(`${bossLabel(ev.kind)} 出現了：${ENEMIES[ev.kind].name}！`, '#ff4a3a', 3.5);
    else if (ev.type === 'zbossDown' && ENEMIES[ev.kind]) {
      const team = ENEMIES[ev.kind].zboss !== 'mini' ? BOSS.team : 0; // 大 Boss：每個人都有
      const mine = world.zm?.train ? 0 : (ev.by === p.id ? BOSS.kill : 0) + team; // 1.48.2 全面審查：火車模式沒有分數
      this.toast(`打倒了${ENEMIES[ev.kind].name}！${mine ? `（+${mine}）` : ''}`, '#ffd24a', 3.5);
    } else if (ev.type === 'zsplit') this.toast('縫合怪裂開了！3 隻碎塊全部打死才算', '#ff8a5a', 2.5);
    else if (ev.type === 'ztrap' && ev.on && TRAPS[ev.i]) this.toast(`${TRAP_NAME[TRAPS[ev.i].kind]}開了（${TRAP.dur} 秒）`, '#e8c84a', 2);
    else if (ev.type === 'zpts' && ev.id === p.id && ev.n > 0) this.gain(ev.n);
    else if (ev.type === 'zover') this.toast(ev.won ? '撐過了最後一回合！' : '全滅了', ev.won ? '#7af098' : '#e0302a', 3);
    else if (ev.type === 'death' || (ev.type === 'hit' && ev.by === p.id && ev.id !== p.id) || ev.tur) return true;
    else return false;
    return true;
  }

  // 搶劫模式的事件（警報、突擊、喘息、搬上車、鑽頭…）。回傳 true：這個事件處理完了
  heistEvent(ev, world) {
    const p = world.player;
    const hs = world.hs;
    const who = (id) => world.byId.get(id)?.name ?? '隊友';
    if (ev.type === 'hsAlarm') this.toast(`警報響了！${ALARM_TEXT[ev.why] ? `（${ALARM_TEXT[ev.why]}）` : ''}警察 ${alarmTime(hs)} 秒後到`, '#ff4a3a', 3.5);
    else if (ev.type === 'hsMask' && ev.id === p.id) this.toast('戴上面具了：現在可以開槍、拿東西，被看到就會被發現', '#e8d070', 2.5);
    else if (ev.type === 'hsPager') this.toast(`保全的呼叫器響了！${STEALTH.pager} 秒內到屍體旁邊按住 E 回，不然警報會響`, '#ff8a3a', 3.5);
    else if (ev.type === 'hsPagerOk') this.toast(`呼叫器回好了（這一局回了 ${ev.n} 次，最多 ${ev.max ?? maxPagers(world)} 次）`, '#7af098', 2.5);
    else if (ev.type === 'hsScream') this.toast(`有平民看到你了！${STEALTH.call} 秒內把他綁起來（按住 E），不然他會報警`, '#ff8a3a', 3);
    else if (ev.type === 'hsLoop') this.toast('監視器在重播畫面了：這一局監視器都看不到你們', '#7af098', 3);
    else if (ev.type === 'hsCode') this.toast('問出金庫密碼了：到金庫門按住 E 輸入（不用鑽）', '#7af098', 3);
    else if (ev.type === 'hsCamDead' && !hs.looped && !hs.alarm) this.toast(`打壞了一台監視器（打壞 ${STEALTH.broken} 台保全室就會發現）`, '#e8d070', 2.5);
    else if (ev.type === 'hsTie' && ev.id === p.id) this.toast('綁起來了：他不會報警', '#d6cfbf', 1.4);
    // 0.74 潛入改版
    else if (ev.type === 'hsEscort' && ev.id === p.id) this.toast('保全發現你在員工區：走過來要請你出去（被抓到之前出去就沒事）', '#e8d070', 3);
    else if (ev.type === 'hsWarn' && ev.id === p.id) this.toast(`保全：「這裡是員工區，請你出去。」${ev.t} 秒內離開；再被抓到一次就會響警報`, '#ff9a5a', 4);
    else if (ev.type === 'hsCamCall' && ev.id === p.id) this.toast(ev.ok ? '監視器拍到你在員工區：保全室叫保全過來看了' : '監視器拍到你在員工區', '#e8d070', 3);
    else if (ev.type === 'hsOpDown') this.toast('看監視器的保全倒了：監視器沒人看了（拍到、打壞都不會響）', '#7af098', 3.5);
    else if (ev.type === 'hsPick' && ev.id === p.id) this.toast('撬開了：門輕輕推開，沒有聲音', '#7af098', 2);
    // 0.75 屍袋、制伏
    else if (ev.type === 'hsBody' && ev.id === p.id) this.toast(`裝進屍袋了（還有 ${ev.n} 個）：背著很重；丟進垃圾子母車、逃亡車藏好，放在亮的地方被看到一樣會響`, '#e8d070', 3.5);
    else if (ev.type === 'hsDump' && ev.id === p.id) this.toast('屍袋藏好了', '#7af098', 1.6);
    else if (ev.type === 'hsSubdue' && ev.id === p.id) this.toast('制伏了：綁起來不會有呼叫器；被別的保全、平民看到一樣會響', '#7af098', 3);
    else if (ev.type === 'hsPhase' && HS_PHASES[ev.phase] === 'assault') this.toast(`第 ${ev.wave} 波突擊！警察衝進來了`, '#ff4a3a', 3);
    else if (ev.type === 'hsPhase' && HS_PHASES[ev.phase] === 'break') this.toast(world.players.some((q) => q.dead) || world.team?.some((q) => q.state === 2) ? '喘息：警察退了一下，被抓的人回來了' : '喘息：警察退了一下（等一下還會再來）', '#8ad4f8', 3);
    else if (ev.type === 'hsSecure') this.toast(`${BAGS[ev.kind]?.name ?? '袋子'}搬上車了（一共 ${ev.n} 袋）${ev.n === hs.minBags ? '：可以走了！大家到車旁邊就出發' : ''}`, '#7af098', ev.n === hs.minBags ? 3.5 : 2);
    else if (ev.type === 'hsOpen') this.toast(ev.kind === 2 ? '資料室打開了！把硬碟搬上車' : ev.kind === 0 ? '金庫門打開了！把錢袋、金條搬上車' : ev.kind === 3 ? '運鈔車的後門鑽開了！把袋子搬上車' : '保險櫃鑽開了！', '#ffd24a', 3);
    // 0.68 警察局
    else if (ev.type === 'hsLocker' && BAG_KINDS[ev.kind - 1] === 'file') this.toast(ev.id === p.id ? '找到關鍵證物了！（一袋 20,000 元）' : `${who(ev.id)} 找到關鍵證物了！`, '#ffd24a', 3);
    else if (ev.type === 'hsLocker' && ev.id === p.id) this.toast(ev.kind ? `拿到${BAGS[BAG_KINDS[ev.kind - 1]]?.name ?? '袋子'}` : '這一櫃是空的', ev.kind ? '#e8d070' : '#bfb8a6', 1.6);
    else if (ev.type === 'hsFile') this.toast(ev.id === p.id ? '查到了：關鍵證物在標出來的那一個證物櫃' : `${who(ev.id)} 查出關鍵證物在哪一櫃了（畫面上標出來）`, '#7af098', 3);
    // 0.67 特殊警察、人質
    else if (ev.type === 'hsTase') this.toast(ev.id === p.id ? '被電擊了！不能動：隊友打倒電擊特警、用閃光彈，或躲到他看不到的地方' : `${who(ev.id)} 被電擊了！快打倒電擊特警`, '#8ad4f8', 3);
    else if (ev.type === 'hsKick') this.toast(ev.id === p.id ? '被隱形人踢倒了！' : `${who(ev.id)} 被隱形人踢倒了`, '#ff8a3a', 2.5);
    else if (ev.type === 'hsTrade') this.toast(ev.who === p.id ? '隊友用人質把你換回來了' : `用人質換回了 ${who(ev.who)}`, '#7af098', 2.5);
    else if (ev.type === 'hsCard') this.toast(ev.id === p.id ? `拿到門禁卡了：去開${HEIST_LAYOUTS[world.mapId]?.card?.to ?? ''}的門禁門` : `${who(ev.id)} 拿到門禁卡了`, '#8ad4f8', 2.5);
    else if (ev.type === 'hsCardDoor') this.toast(`門禁門打開了：${HEIST_LAYOUTS[world.mapId]?.card?.open ?? ''}`, '#8ad4f8', 2.5);
    else if (ev.type === 'hsJam') this.toast('鑽頭卡住了！過去按住 E 修', '#ff8a4a', 3);
    else if (ev.type === 'hsDrill') this.toast(ev.id === p.id ? '鑽頭裝好了：守住它，卡住了要去修' : `${who(ev.id)} 裝好鑽頭了`, '#e8d070', 2.5);
    else if (ev.type === 'hsFix' && ev.id === p.id) this.toast('鑽頭修好了', '#7af098', 1.6);
    else if (ev.type === 'hsBack') this.toast(ev.id === p.id ? '你回來了（裝備、護甲、倒地次數都重來）' : `${who(ev.id)} 回來了`, '#7af098', 2.5);
    else if (ev.type === 'hsBag' && ev.id === p.id) this.toast(`背起${BAGS[ev.kind]?.name ?? '袋子'}：走到逃亡車旁邊就搬上車，G 丟出去${BAGS[ev.kind] && !BAGS[ev.kind].sprint ? '（很重：不能跑）' : ''}`, '#e8d070', 2.5);
    else if (ev.type === 'hsDep') this.toast(ev.id === p.id ? `${DEPLOYS[DEP_KINDS[ev.kind]]?.name ?? '部署物'}放好了` : `${who(ev.id)} 放了${DEPLOYS[DEP_KINDS[ev.kind]]?.name ?? '部署物'}`, '#8ad4a0', 2);
    else if (ev.type === 'hsUse' && ev.id === p.id) this.toast(`${DEP_KINDS[ev.kind] === 'medbag' ? '生命補滿、倒地次數歸零' : '子彈補滿了'}（還剩 ${ev.left} 次）`, '#7af098', 2);
    else if (ev.type === 'hsSentry' && (ev.id === p.id || ev.kind === 3)) this.toast(['收回砲塔（B 再放下）', '砲塔補好子彈了', '砲塔修好了', ev.id === p.id ? '你的砲塔被打壞了：按住 E 修' : '砲塔被打壞了：按住 E 修'][ev.kind] ?? '', ev.kind === 3 ? '#e07a5a' : '#8ad4a0', 2); // 0.72
    else if (ev.type === 'hsAmmo' && ev.id === p.id) this.toast(ev.kind === 1 ? '撿到閃光彈' : '撿到子彈', '#d6cfbf', 1);
    else if (ev.type === 'hsDodge' && ev.id === p.id) this.toast('閃過了', '#8ad4f8', 0.6);
    else if (ev.type === 'hsOver') this.toast(ev.won ? `搶劫成功！每個人分到 ${ev.pay.toLocaleString()} 元` : '任務失敗：大家都被抓了', ev.won ? '#7af098' : '#e0302a', 3);
    else if (ev.type === 'downed' && ev.id === p.id) {
      const alone = !world.players.some((q) => q !== p && !q.dead && !q.downed && !q.result) && !(world.team ?? []).some((q) => q.id !== p.id && q.state === 0);
      this.toast(alone ? '你倒地了！沒有隊友站著：H 用急救包自己爬起來' : '你倒地了！等隊友來扶（還可以用手槍開槍）', '#ff5a3a', 3);
    } else return false;
    return true;
  }

  // 搶劫模式：右上角的階段（警報前、警察快到了、第幾波突擊、喘息）和目標清單
  updateHeist(world) {
    const el = this.el;
    const hs = world.hs;
    const t = Math.ceil(hs.timer);
    const me = world.player;
    const text = hs.phase === 'calm' ? (me.hsMasked ? '潛入中：還沒被發現' : '沒戴面具：M 戴上（戴了才能開槍、拿東西）')
      : hs.phase === 'arrive' ? `警報！警察 ${t} 秒後到`
        : hs.phase === 'assault' ? `第 ${hs.wave} 波突擊　${clock(t)}`
          : hs.phase === 'break' ? `喘息　${clock(t)} 後第 ${hs.wave + 1} 波`
            : hs.over?.won ? '搶劫成功' : '結束';
    this.set('time', `hs|${text}`, () => {
      el.time.textContent = text;
      el.time.classList.toggle('low', hs.phase === 'assault' || hs.phase === 'arrive');
      el.time.classList.toggle('zm-round', true);
      el.time.classList.toggle('hs-calm', hs.phase === 'calm'); // 0.66：還沒響警報不用紅字
    });
    const list = objectives(world);
    this.set('hsPanel', JSON.stringify(list), () => {
      el.hsPanel.hidden = !list.length;
      el.hsPanel.replaceChildren(...list.map(([line, done]) => {
        const d = document.createElement('div');
        d.className = `hs-obj${done ? ' done' : ''}`;
        d.textContent = `${done ? '✔' : '・'} ${line}`;
        return d;
      }));
    });
    this.minimap.draw(world, this.pings);
  }

  renderQuick(p, bar) {
    const box = this.el.quick;
    box.hidden = !bar;
    if (!bar) return;
    box.replaceChildren(...bar.map((id, k) => {
      const c = document.createElement('div');
      c.className = 'q-slot';
      const key = document.createElement('span');
      key.className = 'q-key';
      key.textContent = String(k + 4);
      c.append(key);
      if (!id) {
        c.classList.add('blank');
        return c;
      }
      const n = countOf(p, id);
      const img = document.createElement('img');
      img.src = this.icons[id];
      img.alt = '';
      const num = document.createElement('span');
      num.className = 'q-n';
      num.textContent = String(n);
      c.append(img, num);
      c.classList.toggle('none', n === 0);
      c.classList.toggle('using', p.using?.id === id);
      return c;
    }));
  }

  // 被野獸 Boss 盯上：畫面中間的紅字，邊緣閃一下紅色
  alert(name) {
    this.toast(`你已被${name}察覺！`, '#ff4a3a', 3);
    this.el.toast.classList.add('alert');
    this.alertT = 3;
    const v = this.el.alertVignette;
    if (v) {
      v.classList.remove('on');
      void v.offsetWidth; // 重新播放動畫
      v.classList.add('on');
    }
  }

  toast(text, color, dur = 0.9) {
    if (this.alertT > 0 && dur < 3) return; // 警告還在顯示：別的小提示不要蓋掉它
    this.el.toast.classList.remove('alert');
    this.el.toast.textContent = text;
    this.el.toast.style.color = color;
    this.el.toast.hidden = false;
    this.toastT = dur;
  }

  // 左上角的隊友欄（合作、兩個人以上才有）：每個人的顏色、名字、血條（倒地、死了、撤離了寫字）。
  // 各自為戰不顯示（房主也不會送別人的血）
  updateTeam(world) {
    const p = world.player;
    const team = world.mirror ? world.team ?? [] : world.coop ? teamList(world) : [];
    const show = Boolean(world.coop || world.squad) && team.length >= 2; // 組隊（0.52）：同一隊的
    const sig = show ? team.map((t) => `${t.id}|${t.name}|${t.color}|${Math.round(t.hp * 100)}|${t.state}`).join(',') : '';
    this.set('team', sig, () => {
      const el = this.el.team;
      el.hidden = !show;
      this.root.style.setProperty('--team-rows', show ? String(team.length) : '0'); // 新手指引放在隊友欄下面
      if (!show) return;
      el.replaceChildren(...team.map((t) => {
        const c = PLAYER_COLORS[colorOf(t.color)];
        const row = document.createElement('div');
        row.className = `tm-row${t.id === p.id ? ' me' : ''}${t.state ? ' out' : ''}`;
        const dot = document.createElement('span');
        dot.className = 'tm-dot';
        dot.style.background = c.css;
        const name = document.createElement('span');
        name.className = 'tm-name';
        name.style.color = c.css;
        name.textContent = `${t.name}${t.id === p.id && t.name !== '你' ? '（你）' : ''}`;
        const bar = document.createElement('div');
        bar.className = 'tm-bar';
        const fill = document.createElement('div');
        fill.className = `tm-fill${t.hp < 0.35 ? ' low' : ''}`;
        fill.style.width = `${t.state >= 2 ? 0 : Math.round(t.hp * 100)}%`;
        bar.append(fill);
        row.append(dot, name, bar);
        if (t.state) {
          const st = document.createElement('span');
          st.className = 'tm-state';
          st.textContent = ['', '倒地', '死了', '撤離了'][t.state];
          row.append(st);
        }
        return row;
      }));
    });
  }

  // 火車模式（0.76）的右上角：第幾波、還剩幾隻（或下一波倒數）、小地圖、全隊的木板；隊友（沒有分數：殺了幾隻）
  updateTrain(world) {
    const el = this.el;
    const zm = world.zm;
    const T = zm.train;
    // 0.77：投票、開車、休息站的時候寫這個（M 打開路線圖）
    const name = T.station?.name ?? '';
    const D = T.phase === 'drive' ? T.drive : null; // 0.78 開車
    const g = D ? gearOf(T) : null;
    const L = T.loot; // 0.79 搜刮站
    const text = zm.state === 'over' ? `結束：${D ? `開往${D.toName}的路上` : name}`
      : L && L.horde && T.phase === 'route' ? '屍潮來了！快回到車上（M 投票）'
      : L && T.phase === 'route' && !L.started ? `${T.lootMap?.station ? '車站' : T.station?.wreck ? '殘骸' : '搜刮站'} ${name}：下車才開始倒數（${Math.ceil(L.left)} 秒）　車門在每一節車廂上下兩邊` // 0.91；0.93.3 先下車搜
      : L && T.phase === 'route' ? `${T.lootMap?.station ? '車站' : T.station?.wreck ? '殘骸' : '搜刮站'} ${name}：${Math.ceil(L.left)} 秒後屍潮就來${L.alarm ? '（警報響了！）' : ''}${L.voteOpen ? '（M 投票）' : '（回到車上才能投票）'}`
      : (L || T.rwd || T.exit) && T.phase === 'depart' && outsideCount(world) > 0 ? `等還沒上車的人（${outsideCount(world)} 個）${L?.horde ? '　屍潮來了！' : ''}` // 1.9.1 審查：獎勵關卡也是（1.12.0 審查：精英站、終點站的車門也是）
      : L && (T.phase === 'depart' || T.phase === 'done') ? `大家都上車了：${Math.ceil(T.timer)} 秒後開車`
      : D && D.evOpen && DRIVE_EVENTS[D.ev?.e] ? `路上有狀況：${DRIVE_EVENTS[D.ev.e].title}　按 M 投票要不要停車（${Math.ceil(T.timer)} 秒）` // 1.11.0
      : D && D.halt > 0 && DRIVE_EVENTS[D.ev?.e] ? `停車：${DRIVE_EVENTS[D.ev.e].opts[D.evc]?.label ?? ''}（還有 ${Math.ceil(D.halt)} 秒）　殭屍圍過來了！`
      : D ? `${D.horde ? '屍潮！' : ''}開往 ${D.toName}：還有 ${Math.ceil(driveLeft(T))} 秒${secText(T)}` // 1.10.0 隧道、長橋
      : T.phase === 'route' && depotAt(T.station) ? `機廠 ${name}：窗戶、鍋爐按 E 升級（M 加掛車廂、投票）` // 0.97（0.97.1：放在前面才會出現；0.98 加掛車廂）
      : T.phase === 'route' ? `${name}：選下一站（M）`
        : T.phase === 'rest' ? `休息站 ${name}：投票（M）${depotAt(T.station) ? '　投完可以用機廠' : ''}`
        : T.phase === 'event' ? `${T.event?.e === START_EVENT ? '出發準備' : '事件'}：${eventDef(T)?.title ?? ''}（M 投票）`
          : T.phase === 'depart' || T.phase === 'done' ? `開車：${Math.ceil(T.timer)} 秒`
            : T.phase === 'fight' && T.raid && !T.raid.on && zm.state === 'pre' ? `${THUMAN.groups[T.raid.k]?.name ?? ''}${Math.ceil(zm.timer)} 秒後過來：躲在車廂裡從窗戶打` // 1.19.0 人類敵人
            : T.phase === 'fight' && T.raid?.on && T.raid.mix && zm.state === 'active' ? `第 ${T.wave}／${T.waves} 波　剩 ${zombiesLeft(world)} 隻${T.raid.left > 0 ? `　${THUMAN.groups[T.raid.k]?.name ?? ''}還剩 ${T.raid.left} 個` : ''}` // 1.20.0 跟著屍群一起來
            : T.phase === 'fight' && T.raid?.on && zm.state === 'active' ? `${THUMAN.groups[T.raid.k]?.name ?? ''}：還剩 ${T.raid.left} 個（打倒了可以搜屍體）`
            : T.phase === 'fight' && zm.ot && !zm.ot.end && zm.state === 'active' ? `加班列車　${otClock(zm.ot.t)}　剩 ${zombiesLeft(world)} 隻` // 1.24.0
            : zm.state === 'pre' && T.intro ? `${name}：等大家看完玩法介紹（還有 ${(T.intro.wait ?? trainIntroWait(world)).length} 個人）`
            : zm.state === 'pre' ? `${name}：${Math.ceil(zm.timer)} 秒後第 1 波（一共 ${T.waves} 波）`
              : zm.state === 'break' ? `第 ${T.wave + 1} 波　${Math.ceil(zm.timer)} 秒後`
                : `第 ${T.wave}／${T.waves} 波　剩 ${zombiesLeft(world)} 隻`;
    this.set('time', text, (v) => {
      el.time.textContent = v;
      el.time.classList.toggle('zm-round', true);
    });
    // 1.10.0 進出隧道、長橋（照開了多遠算：加入的人一樣）
    const sk = D ? secAt(T)?.k ?? null : null;
    if (!D) {
      this.secK = null;
      this.roofSaid = false;
    } else if (sk !== this.secK) {
      if (sk === 'tunnel') this.toast('進隧道了：只能慢慢開、很暗；殭屍從前後兩頭、車和牆中間的縫過來', '#f0c070', 4);
      else if (sk === 'bridge') this.toast('上長橋了：不能換檔；田裡的殭屍追不上來，踹下去的掉進河裡。小心鋼架上跳到車頂的！', '#f0c070', 4.5);
      else if (this.secK === 'tunnel') this.toast('出隧道了：換回原本的檔位', '#9ad08a', 2.5);
      this.secK = sk;
    }
    this.minimap.draw(world, this.pings);
    const gap = T.run.col - T.run.mist;
    const fuel = `${Number.isInteger(T.run.fuel) ? T.run.fuel : T.run.fuel.toFixed(1)}/${fuelCap(T.run)}`; // 0.88 燃料有上限（1.7.0 煤水車擴充）
    const gear = g && D.halt > 0 ? '停車中　' : g ? `${g.name}${D.crawl ? '' : '速'} ${Math.round(g.kmh * locoOf(T.run).speed * locoSpeedMul(T.run))} km/h（${D.crawl ? '燃料燒完了' : g.desc.split('，')[0]}）　` : ''; // 1.1.0 速度照車頭
    const parts = `　零件 ${T.run.parts ?? 0}${T.run.tammo ? `　砲塔彈藥 ${T.run.tammo} 箱` : ''}${T.run.shells ? `　砲彈 ${T.run.shells} 箱` : ''}`; // 0.80（1.44.0 砲彈箱）
    const night = T.station?.night ? '　晚上' : ''; // 0.84
    const pl = (world.mirror ? T.pass : null) ?? world.entities.filter((o) => o.tpass && !o.dead && o.tpass.s !== 'hide').map((o) => o.tpass);
    const pass = pl.length ? `　乘客：${pl.map((r) => `${PASS_TYPES[r.t]?.name ?? '乘客'}${r.s === 'aboard' ? `（再 ${Math.max(1, r.dest - T.run.station)} 站）` : '（還沒上車）'}`).join('、')}` : ''; // 0.94
    const cars = T.run.cars?.length ? `　車廂：${T.run.cars.map((t) => (CAR_TYPES[t]?.name ?? '').replace('車廂', '')).join('、')}` : ''; // 0.98 加掛的車廂
    const fm = fuelMul(world);
    const fmTxt = Math.abs(fm - 1) > 0.001 ? `（燃料 ×${fm.toFixed(1)}）` : '';
    const bo = T.run.boiler !== undefined ? `鍋爐 ${Math.round(T.run.boiler)}/${boilerMax(T.run)}　` : ''; // 0.96
    const loco = `${fogLv(T.run) ? `霧濃度 ${fogLv(T.run)}　` : ''}${(T.run.loco ?? 'steam') !== 'steam' ? `${locoOf(T.run).name}　` : ''}`; // 1.1.0 車頭（舊蒸汽不寫）；1.2.0 霧濃度（0 級不寫）
    const wood = `${loco}${gear}${bo}木板 ${T.wood}${T.wood <= 0 ? '（用完了）' : ''}${T.run.steel ? `　鐵板 ${T.run.steel}` : ''}　燃料 ${fuel}${parts}　${T.misty ? '在霧裡：殭屍多三成' : gap <= 0 ? '霧追上來了' : `霧：再 ${gap} 站`}${night}${pass}${cars}${fmTxt}`;
    this.set('zmPower', wood, (v) => {
      el.zmPower.hidden = false;
      el.zmPower.textContent = v;
      el.zmPower.classList.toggle('low', T.wood <= 2 || T.misty || gap <= 1 || Boolean(D?.crawl));
    });
    if (zm.ot) this.bossBars(world); // 1.24.0 加班列車：AI wang、同事的血條
    else {
      el.boss.hidden = true;
      this.last.boss = null;
    }
    const rows = world.mirror
      ? zm.players ?? []
      : world.players.map((q) => ({ id: q.id, name: q.name, kills: q.zkills ?? 0, state: q.dead ? 1 : q.downed ? 2 : 0 }));
    this.set('zmScore', JSON.stringify(rows.map((q) => [q.name, q.kills, q.state])), () => {
      el.zmScore.hidden = !rows.length;
      el.zmScore.replaceChildren(...rows.map((q) => {
        const row = document.createElement('div');
        row.className = 'zm-row';
        row.textContent = `${q.name}　殺了 ${q.kills} 隻${q.state === 1 ? '（死了，下一站醒來）' : q.state === 2 ? '（倒地）' : ''}`;
        return row;
      }));
    });
  }

  // Boss：畫面上方的名字和血條（殭屍模式；1.24.0 火車模式的加班列車也用）
  bossBars(world) {
    const el = this.el;
    const zm = world.zm;
    const bb = zm.bossBar;
    const ot = ENEMIES[bb?.type]?.ot === true;
    this.set('boss', bb ? `${bb.type}|${Math.ceil((bb.hp / bb.max) * 200)}|${ot ? otValue(bb.hp, bb.max).toFixed(1) : ''}` : '', () => {
      el.boss.hidden = !bb;
      if (!bb) return;
      // 加班回合：血條寫幾成、「市值」（滿血 87 塊）
      el.bossName.textContent = ot ? `AI wang　生命 ${Math.ceil((bb.hp / bb.max) * 100)}%　市值 $${otValue(bb.hp, bb.max).toFixed(1)}` : `${bossLabel(bb.type)}：${ENEMIES[bb.type]?.name ?? ''}`;
      el.bossFill.style.width = `${Math.max(0, Math.min(100, (bb.hp / bb.max) * 100)).toFixed(1)}%`;
    });
    // 加班回合：AI wang 的血條下面，場上的小 Boss（同事）各一條；還有幾個沒來
    const subs = zm.ot ? (world.mirror ? zm.ot.staff ?? [] : world.entities.filter((e) => e.ot && e.type !== 'aiwang' && !e.dead && !e.despawn).map((e) => ({ type: e.type, hp: Math.max(0, e.hp) / Math.max(1, e.maxHp) }))) : [];
    const left = zm.ot && !zm.ot.end ? OT_STAFF.length - (zm.ot.called ?? 0) : 0;
    this.set('bossSubs', `${subs.map((q) => `${q.type}:${Math.ceil(q.hp * 50)}`).join(',')}|${left}`, () => {
      const rows = subs.map((q) => {
        const row = document.createElement('div');
        row.className = 'boss-sub';
        const name = document.createElement('span');
        name.textContent = ENEMIES[q.type]?.name ?? '';
        const bar = document.createElement('div');
        bar.className = 'boss-sub-bar';
        const fill = document.createElement('div');
        fill.className = 'boss-sub-fill';
        fill.style.width = `${Math.max(0, Math.min(100, q.hp * 100)).toFixed(1)}%`;
        bar.append(fill);
        row.append(name, bar);
        return row;
      });
      if (left > 0 && zm.ot) {
        const more = document.createElement('div');
        more.className = 'boss-sub-more';
        more.textContent = `還有 ${left} 個同事沒來（AI wang 的血每掉一段叫一個）`;
        rows.push(more);
      }
      el.bossSubs.replaceChildren(...rows);
    });
  }

  // 殭屍模式的右上角：第幾回合、還剩幾隻（或下一回合倒數）、小地圖、每個人的分數
  updateZombies(world) {
    const el = this.el;
    const zm = world.zm;
    const text = zm.ot && !zm.ot.end && zm.state === 'active' ? `第 ${zm.round} 回合：加班　${otClock(zm.ot.t)}　剩 ${zombiesLeft(world)} 隻`
      : zm.sp === 'horde' && zm.state === 'active' ? `第 ${zm.round} 回合：屍潮　撐過 ${Math.ceil(zm.hordeT)} 秒`
      : SPECIALS[zm.sp] && zm.state === 'active' ? `第 ${zm.round} 回合：${SPECIALS[zm.sp].name.replace('回合', '')}　剩 ${zombiesLeft(world)} 隻`
      : zm.state === 'pre' ? `${Math.ceil(zm.timer)} 秒後第 1 回合`
      : zm.state === 'break' ? `第 ${zm.round + 1} 回合　${Math.ceil(zm.timer)} 秒後開始`
        : zm.state === 'over' ? `結束：第 ${zm.round} 回合`
          : `第 ${zm.round} 回合　剩 ${zombiesLeft(world)} 隻`;
    this.set('time', text, (v) => {
      el.time.textContent = v;
      el.time.classList.toggle('zm-round', true);
    });
    this.minimap.draw(world, this.pings);
    const power = [zm.dark > 0 ? `停電：還要撐 ${zm.dark} 回合` : '', zm.insta > 0 ? `一擊必殺 ${Math.ceil(zm.insta)}` : '', zm.double > 0 ? `雙倍分數 ${Math.ceil(zm.double)}` : ''].filter(Boolean).join('　');
    this.set('zmPower', power, (v) => {
      el.zmPower.hidden = !v;
      el.zmPower.textContent = v;
    });
    this.bossBars(world);
    const perks = (world.player.perks ?? []).filter((k) => PERKS[k]);
    const pies = world.player.otPies ?? 0; // 加班回合拿到的大餅（沒有任何效果）
    this.set('zmPerks', `${perks.join(',')}|${pies}`, () => {
      el.zmPerks.hidden = !perks.length && !pies;
      const list = perks.map((k) => {
        const b = document.createElement('span');
        b.className = 'zm-perk';
        b.style.background = PERKS[k].color;
        b.textContent = PERKS[k].name;
        return b;
      });
      if (pies) {
        const b = document.createElement('span');
        b.className = 'zm-perk';
        b.style.background = '#e0a848';
        b.textContent = pies > 1 ? `大餅 ×${pies}` : '大餅';
        b.title = '看起來很好吃，沒有任何效果';
        list.push(b);
      }
      el.zmPerks.replaceChildren(...list);
    });
    const rows = world.mirror
      ? zm.players ?? []
      : world.players.map((q) => ({ id: q.id, name: q.name, pts: q.pts ?? 0, kills: q.zkills ?? 0, state: q.dead ? 1 : q.downed ? 2 : 0 }));
    this.set('zmScore', JSON.stringify(rows), () => {
      el.zmScore.hidden = !rows.length;
      el.zmScore.replaceChildren(...rows.map((q) => {
        const row = document.createElement('div');
        row.className = `zm-row${q.id === world.player.id ? ' me' : ''}${q.state ? ' out' : ''}`;
        const name = document.createElement('span');
        name.textContent = `${q.id === world.player.id ? '▶ ' : ''}${q.name}${q.state === 1 ? '（死了）' : q.state === 2 ? '（倒地）' : ''}`;
        const c = colorOfPlayer(world, q.id);
        if (c !== null) name.style.color = PLAYER_COLORS[c].css; // 每個人的顏色
        const pts = document.createElement('span');
        pts.className = 'zm-pts';
        pts.textContent = `${q.pts.toLocaleString()} 分`;
        row.append(name, pts);
        return row;
      }));
    });
  }

  // 右上角：剩餘時間、小地圖、撤離點清單
  updateRaid(world) {
    if (world.zm?.train) return this.updateTrain(world); // 0.76 火車模式
    if (world.zm) return this.updateZombies(world);
    if (world.hs) return this.updateHeist(world);
    const el = this.el;
    const p = world.player;
    const left = Math.ceil(timeLeft(world));
    this.set('time', world.test ? -1 : left, (v) => {
      el.time.textContent = v < 0 ? '測試房間　P 打開測試面板' : `剩餘 ${clock(v)}`; // 測試房間：沒有時間限制
      el.time.classList.toggle('low', v >= 0 && v <= 180);
    });
    this.set('warn5', left <= 300, (v) => v && left > 0 && this.toast('剩下 5 分鐘', '#e8c84a', 2.5));
    this.set('warn1', left <= 60, (v) => v && left > 0 && this.toast('剩下 1 分鐘！', '#e0443a', 2.5));
    // 下水道（0.60）：沒有電的時候，沒有燈、夜視儀幾乎什麼都看不到；排水口要先拉電閘。剛下去的時候兩個合成一個提示
    const unlit = !p.dead && inSewer(world, p.x, p.y) && !sewerPowered(world);
    const darkNow = unlit && lightOf(p) === 'dark';
    const fresh = unlit && this.last.sewerUnlit !== true;
    // 這一局第一次有人進下水道（0.62）：整局的時間重新計算。自己剛下去的時候和下水道的提示合成一個（第一行）；中途加入的不提示
    const reset = clockReset(world);
    const clockNote = reset && this.last.sewerClock !== true && world.time - world.raid.clockAt < 3 && !p.dead && !p.result
      ? `${inSewer(world, p.x, p.y) ? '進了下水道' : '有人進了下水道'}：這一局的時間重新計算，大家還有 ${clock(left)}（一局只算一次）`
      : '';
    this.set('sewerClock', reset, (v) => v && clockNote && !fresh && this.toast(clockNote, '#7af098', 4));
    this.set('sewerDark', darkNow, (v) => v && !fresh && this.toast('下水道太暗了：拿裝了戰術燈的槍、頭盔裝頭燈，或戴夜視儀才看得清楚', '#c8d080', 4));
    this.set('sewerUnlit', unlit, (v) => v && this.toast(`${clockNote ? `${clockNote}\n` : ''}${darkNow ? '下水道太暗了，要有燈或夜視儀。' : ''}排水口沒有電：要先到抽水站拉電閘（在下水道的${breakerHint(world)}）`, '#c8d080', clockNote ? 6 : 5));
    this.minimap.draw(world, this.pings);
    if (world.tick % 15 === 0 || this.last.exTick === undefined) {
      this.last.exTick = world.tick;
      extractDefs(world).forEach((e, i) => {
        const s = extractStatus(world, i);
        const dist = Math.round(navDist(world, p, e));
        let info = '';
        if (s.state === 'open' && e.via === 'sewer' && !inSewer(world, p.x, p.y)) info = `在下水道裡（人孔 ${Math.round(manholeDist(world, p))} m）`; // 0.57
        else if (s.state === 'open') info = s.left !== null ? `${dist} m　剩 ${Math.ceil(s.left)} 秒` : e.type === 'key' ? `${dist} m（有鑰匙）` : `${dist} m`;
        else if (s.state === 'closed') info = e.type === 'random' ? '這一局沒開' : '今天沒有了';
        else if (e.type === 'train') info = `${clock(s.at - world.time)} 後${e.arrive ?? '進站'}`;
        else if (e.type === 'timed') info = `${clock(s.at - world.time)} 後直升機來`;
        else if (e.type === 'generator') info = s.state === 'soon' ? `暖機中 ${Math.ceil(s.left)} 秒` : '要先啟動發電機';
        else if (e.type === 'power') info = `要先拉電閘（抽水站，在下水道的${breakerHint(world)}）`; // 0.60
        else if (e.type === 'key') info = carries(p, e.key) ? `${dist} m（有鑰匙）` : `要「${ITEMS[e.key]?.name ?? '鑰匙'}」`;
        const row = el.extracts[i];
        if (!row) return;
        row.info.textContent = info;
        row.row.className = `ex ${s.state}`;
      });
    }
    // 站在撤離點裡：畫面中間顯示進度
    const inside = p.extractT > 0 && !p.dead ? extractDefs(world).find((e) => e.id === p.extractId) : null;
    this.set('extracting', inside ? inside.id : '', (v) => {
      el.extract.hidden = !v;
      el.exNow.textContent = v ? `撤離中　${inside.name}` : '';
    });
    if (inside) el.exFill.style.width = `${Math.min(100, (p.extractT / EXTRACT_HOLD) * 100)}%`;
  }

  // 面前可以互動的東西：「E 開門」「E 搜索 木箱」
  // 觀戰：只顯示「在看誰」、小地圖和提示
  setSpectate(on) {
    this.spectating = on;
    this.root.classList.toggle('spectating', on);
  }

  setPrompt(target, world) {
    const text = promptText(target, world);
    this.set('prompt', text, (v) => {
      this.el.prompt.textContent = v;
      this.el.prompt.hidden = !v;
    });
  }

  update(world, info) {
    this.pings = info.pings ?? []; // 標記（小地圖上也畫）
    const p = world.player;
    const el = this.el;
    const r = world.range;
    this.set('inRange', Boolean(r) && p.x >= r.x0 && p.x <= r.x1 && p.y >= r.y0 && p.y <= r.y1, (v) => v && this.toast('靶場：可以開槍試槍，不耗子彈', '#d6cfbf', 2.5));
    // 右上角：一局裡是小地圖和剩餘時間；安全屋裡是錢
    this.set('hasRaid', Boolean(world.raid), (v) => {
      el.map.hidden = !v;
    });
    if (world.raid) this.updateRaid(world);
    this.set('money', info.money ?? null, (v) => {
      el.money.hidden = v === null;
      if (v !== null) el.money.textContent = `錢　${v.toLocaleString()} 元`;
    });
    // 連線延遲（0.53）：按下按鍵到房主處理完、送回來（每 10 毫秒換一次數字，不會一直跳）
    const ping = Number.isFinite(info.ping) ? Math.round(info.ping / 10) * 10 : null;
    this.set('ping', ping, (v) => {
      el.ping.hidden = v === null;
      if (v === null) return;
      el.ping.textContent = `延遲 ${v} ms`;
      el.ping.classList.toggle('mid', v >= 100 && v < 200);
      el.ping.classList.toggle('bad', v >= 200);
    });
    if (this.alertT > 0) this.alertT -= info.dt;
    if (this.otInviteT > 0 && (this.otInviteT -= info.dt) <= 0) el.otInvite.hidden = true;
    if (this.otPayT > 0 && (this.otPayT -= info.dt) <= 0) el.otPay.hidden = true;
    if (this.toastT > 0) {
      this.toastT -= info.dt;
      if (this.toastT <= 0) el.toast.hidden = true;
    }

    this.updateTeam(world);
    this.set('stamina', Math.round((p.stamina / (p.staminaMax ?? PLAYER.staminaMax)) * 100), (v) => {
      el.stamina.style.width = `${v}%`;
    });
    this.set('exhausted', p.exhausted, (v) => el.stamina.classList.toggle('low', v));
    // 提神中（腎上腺素、能量飲料）：體力條變成金色
    this.set('boost', Boolean(p.boost) || (p.stims ?? []).some((s) => MEDS[s.id]?.stim?.free), (v) => el.stamina.classList.toggle('boost', v)); // 跑不會累：體力條變金色
    // 快捷欄 4～8：放了哪一種、背包裡還有幾個
    const bar = info.quick && !p.dead ? info.quick : null;
    const qsig = bar ? JSON.stringify([bar, bar.map((id) => (id ? countOf(p, id) : 0)), p.using?.id ?? null]) : '';
    this.set('quick', qsig, () => this.renderQuick(p, bar));
    const moving = Math.hypot(p.vx, p.vy) > 0.3;
    // 0.74 員工區：還沒被請出去過（保全抓到會請你出去）、正在被請出去（幾秒內離開）、被請出去過（會被懷疑）；暗處（保全看不到你）
    const hsCalm = world.hs && !world.hs.alarm && !p.dead;
    const staff = hsCalm && !p.hsMasked && inRestricted(world.hs, p.x, p.y) ? (p.hsEscortT > 0 ? `・被請出去：${Math.ceil(p.hsEscortT)} 秒內離開員工區` : p.hsWarned ? '・在員工區（被請出去過：會被懷疑）' : '・在員工區（被保全抓到會請你出去）') : '';
    const shade = hsCalm && !litAt(world, p.x, p.y) ? '・在暗處' : '';
    const mask = (hsCalm ? (p.hsMasked ? '・戴著面具' : p.hsMaskT > 0 ? '・戴面具中…' : `・沒戴面具（M 戴上）${staff}`) + shade : '') + (p.hsTased && !p.dead ? '・被電擊了！' : ''); // 搶劫模式（0.66；0.67 被電擊）
    const stance = p.dead ? '' : (p.sprinting ? '奔跑' : p.crouching ? '蹲下' : moving ? '行走' : '站立') + (p.aiming ? '・瞄準' : '') + mask;
    // 被發現到幾成（保全、平民、監視器看你）
    const seen = world.hs && !world.hs.alarm && !p.dead ? Math.round((p.hsSeen ?? 0) * 20) : 0;
    this.set('hsSeen', seen, (v) => {
      el.hsSeen.hidden = v <= 0;
      el.seenFill.style.width = `${v * 5}%`;
      el.seenFill.classList.toggle('low', v >= 14);
    });
    this.set('stance', stance, (v) => {
      el.stance.textContent = v;
    });

    const hp = Math.max(0, Math.ceil(p.hp));
    this.set('hp', hp, (v) => {
      el.hpFill.style.width = `${(v / p.maxHp) * 100}%`;
      el.hpNum.textContent = String(v);
      el.hpFill.classList.toggle('low', v <= p.maxHp * 0.3);
    });
    // 血量警告：低於一半、低於 1/4 各跳一次（補回來之後再掉下去會再跳）；低於 1/4 畫面邊緣一直閃紅
    const ratio = p.dead ? 1 : p.hp / (p.maxHp || 100);
    const warn = ratio < 0.25 ? 2 : ratio < 0.5 ? 1 : 0;
    const prevWarn = this.last.hpWarn ?? 0;
    this.set('hpWarn', warn, (v) => {
      this.root.classList.toggle('hp-crit', v === 2);
      el.hpRow.classList.toggle('warn', v >= 1);
      if (v > prevWarn && world.raid) this.toast(v === 2 ? (world.zm?.train ? '生命危險！快治療（H）：不會自己回血' : world.zm ? '生命危險！先躲開（一陣子沒受傷會回血）' : '生命危險！快治療（H）') : '生命低於一半！', '#ff4a3a', 2.2);
    });
    // 搶劫模式：護甲條（被打到先扣這個，3 秒沒被打到回滿）、還能倒地幾次
    if (world.hs) {
      const max = p.hsArmorMax ?? 0;
      const a = Math.max(0, Math.ceil(p.hsArmor ?? 0));
      const downs = Math.max(0, (p.hsDownMax ?? HEIST.downs) - (p.hsDowns ?? 0));
      this.set('hsArmor', `${a}|${max}|${downs}`, () => {
        el.armorFill.style.width = `${max ? (a / max) * 100 : 0}%`;
        el.armorNum.textContent = `${a}　倒地還剩 ${downs} 次`;
        el.armorNum.classList.toggle('low', downs === 0);
      });
    }
    for (const [slot] of GEAR_SLOTS) {
      const it = p[slot];
      this.set(`gear-${slot}`, it ? `${it.uid}|${Math.ceil(it.dur)}|${it.max}` : '', () => this.drawGear(slot, it));
    }

    const cw = currentWeapon(p);
    const cm = currentMelee(p);
    // 武器名稱用武器的稀有度顏色，子彈名稱用子彈的稀有度顏色（一眼看得出裝的是普通彈還是穿甲彈）
    this.set('wname', cw ? `${cw.inst.id}|${cw.inst.ammoId}|${cw.def.name}` : cm ? cm.inst.id : '', () => {
      const name = document.createElement('span');
      const sub = document.createElement('span');
      name.textContent = cw ? cw.def.name : cm ? cm.def.name : '沒有武器';
      name.style.color = cw ? cw.def.papColor ?? RARITY[cw.def.rarity].color : cm ? RARITY[cm.def.rarity].color : '#9d9d9d'; // 強化兩次的槍：橘紅色
      const ammo = cw ? ITEMS[cw.inst.ammoId] : null;
      sub.textContent = ammo ? `　${ammo.name}` : cm ? '　近戰' : '';
      sub.style.color = ammo ? RARITY[ammo.rarity].color : '#9d9d9d';
      el.wname.replaceChildren(name, sub);
    });
    this.set('mag', cw ? cw.inst.mag : -1, (v) => {
      el.mag.textContent = v < 0 ? '' : String(v);
      el.mag.classList.toggle('empty', v === 0);
    });
    // 背包裡還有幾發「現在裝的這一種」子彈（按 T 換子彈種類，數字會跟著變）
    this.set('reserve', cw ? (p.infiniteAmmo ? Infinity : countOf(p, cw.inst.ammoId)) : -1, (v) => { // 測試房間的「子彈無限」
      el.reserve.textContent = v < 0 ? '' : v === Infinity ? ' / ∞' : ` / ${v}`;
    });
    this.set('reloading', p.reloadT > 0, (v) => {
      el.reloading.hidden = !v;
    });
    // 身上的投擲物：G 手榴彈 ×2　F 煙霧彈 ×1　V 閃光彈　X 汽油彈
    const count = { frag: 0, smoke: 0, flash: 0, molotov: 0, decoy: 0 };
    const alt = {}; // 1.32.1 同一個鍵的另一種（土製炸彈、噪音罐）：照第一個丟得出去的寫名字
    for (const it of p.inv ?? []) {
      const d = ITEMS[it.id];
      if (d && d.cat === 'throw' && Object.hasOwn(count, d.kind)) {
        if (!count[d.kind]) alt[d.kind] = ALT_THROW[it.id] ?? null;
        count[d.kind] += it.n || 1;
      }
    }
    const near = world.zm && !(p.zturret > 0) ? ownTurretNear(world, p) : null;
    // 殭屍模式：身上帶著機槍塔（1）、火焰塔（2）；站在自己的機槍塔（3）、火焰塔（4）旁邊（可以收回）
    const turret = world.zm && p.zturret > 0 ? p.zturret : near && !near.broken ? (near.kind === 'flame' ? 4 : 3) : 0;
    const back = world.zm && p.weapons[2] ? ITEMS[p.weapons[2].id]?.name ?? '' : ''; // 「多帶一把槍」：背上那把
    // 搶劫模式：還沒放的部署物（B）、背著袋子的時候 G 是丟袋子
    const dep = world.hs && p.hsDep ? `B ${DEPLOYS[p.hsDep]?.name ?? ''}${(p.hsDepN ?? 1) > 1 ? ` ×${p.hsDepN}` : ''}` : world.hs && ownSentryNear(world, p) ? 'B 收回砲塔' : ''; // 0.72
    const bag = world.hs && p.hsBag !== null && p.hsBag !== undefined ? 'G 丟袋子' : '';
    this.set('throws', `${THROW_KEYS.map(([k]) => `${count[k]}${alt[k] ?? ''}`).join('|')}|${turret}|${back}|${dep}|${bag}`, () => {
      el.throws.textContent = [bag, ...THROW_KEYS.filter(([k]) => count[k] && !(bag && k === 'frag')).map(([k, key, name]) => `${key} ${alt[k] ?? name} ×${count[k]}`), ['', 'B 機槍塔', 'B 火焰塔', 'B 收回機槍塔', 'B 收回火焰塔'][turret] ?? '', back ? `4 換成 ${back}` : '', dep].filter(Boolean).join('　');
    });
    this.set('bleed', p.bleeding ? (world.zm?.train ? 2 : 1) : 0, (v) => {
      el.bleed.hidden = !v;
      el.bleed.textContent = v === 2 ? `流血中（流不死，最少剩 ${TM.bleedFloor}）　按 H 治療` : '流血中　按 H 治療'; // 0.76.1 火車模式
    });
    // 骨折：腳不能跑、手開槍不準
    const fr = p.fracture ? `${p.fracture.leg ? 'L' : ''}${p.fracture.arm ? 'A' : ''}` : '';
    this.set('fracture', fr, (v) => {
      el.fracture.hidden = !v;
      el.fracture.textContent = v ? `${[v.includes('L') ? '腳骨折（不能跑）' : '', v.includes('A') ? '手骨折（開槍不準）' : ''].filter(Boolean).join('、')}　用夾板治療` : '';
    });
    this.set('burning', Boolean(p.burn), (v) => {
      el.burning.hidden = !v;
    });
    // 針劑：作用中的（綠）、副作用（紅），還剩幾秒
    const stims = p.stims ?? [];
    const sides = p.sides ?? [];
    this.set('stims', [...stims.map((s) => `+${s.id}:${Math.ceil(s.t)}`), ...sides.map((s) => `-${s.id}:${Math.ceil(s.t)}`)].join('|'), (v) => {
      el.stims.hidden = !v;
      const chip = (cls, name, t) => {
        const d = document.createElement('span');
        d.className = `st ${cls}`;
        d.textContent = `${name} ${Math.ceil(t)}`;
        return d;
      };
      el.stims.replaceChildren(
        ...stims.map((s) => chip('good', ITEMS[s.id]?.name ?? '', s.t)),
        ...sides.map((s) => chip('bad', s.id === 'overdose' ? OVERDOSE.name : MEDS[s.id]?.side?.name ?? '', s.t)),
      );
    });
    // 閃光彈：HUD 也一起變白（小地圖、撤離點都看不到）
    const me = world.player;
    const blind = !world.viewer && me && me.blind && me.blind.t > 0 ? Math.min(1, me.blind.t / Math.min(1.5, me.blind.max)) : 0;
    this.set('blind', blind.toFixed(2), (v) => {
      el.blind.style.opacity = v;
    });
    // 使用醫療品；扶隊友也用同一條進度條
    const reviving = !p.using && (p.reviveFrac ?? (p.reviving ? p.reviving.t / reviveTime(p) : 0)) > 0;
    const pulling = !p.using && !reviving && world.raid?.pullId === p.id && world.raid.pull > 0; // 拉電閘（0.60）
    const hold = !p.using && !reviving && world.hs && p.hsHold ? p.hsHold : null; // 搶劫模式：按住 E 裝鑽頭、修鑽頭、打破珠寶櫃、炸門
    this.set('using', p.using ? p.using.id : reviving ? '#revive' : pulling ? '#breaker' : hold ? `#${hold.kind}` : '', (v) => {
      el.use.hidden = !v;
      el.useName.textContent = v === '#revive' ? '扶起隊友' : v === '#breaker' ? '拉電閘' : v.startsWith('#hs') ? HOLD_NAMES[v.slice(1)] ?? '' : v ? `${ITEMS[v].stim ? '打' : '使用'} ${ITEMS[v].name}` : '';
    });
    if (p.using) el.useFill.style.width = `${Math.round((p.using.t / p.using.total) * 100)}%`;
    else if (reviving) el.useFill.style.width = `${Math.round((p.reviveFrac ?? p.reviving.t / reviveTime(p)) * 100)}%`;
    else if (pulling) el.useFill.style.width = `${Math.round(Math.min(1, world.raid.pull / BREAKER.time) * 100)}%`;
    else if (hold) el.useFill.style.width = `${Math.round(Math.min(1, hold.f ?? hold.t / hold.need) * 100)}%`;
    // 自己倒地了：剩幾秒、隊友扶到哪裡。殭屍模式死了：等下一回合重來
    const dn = p.downed && !p.dead ? p.downed : null;
    const zdead = Boolean(world.zm || world.hs) && p.dead && !p.result; // 殭屍模式死了、搶劫模式被捕了：等下一回合、下一次喘息
    const pinned = Boolean(world.zm) && !p.dead && !dn && Boolean(p.pinned);
    const hooked = Boolean(world.zm) && !p.dead && !dn && !pinned && Boolean(p.hooked);
    // 殭屍模式死了：畫面跟著還活著的隊友（A、D 換人）
    const zw = zdead && world.viewer ? world.viewer.name : '';
    this.set('downed', dn ? `${Math.ceil(dn.t)}|${Math.round((dn.revive ?? 0) * 10)}` : zdead ? `zdead|${zw}` : pinned ? 'pinned' : hooked ? 'hooked' : '', () => {
      el.downed.hidden = !dn && !zdead && !pinned && !hooked;
      const shoot = world.zm || world.hs ? '　還可以用手槍開槍' : ''; // 殭屍模式的最後一搏（搶劫模式也是）
      if (dn && dn.self) el.downed.textContent = `自救中…（${Math.ceil(dn.t)} 秒後站起來）${shoot}`;
      else if (dn) el.downed.textContent = dn.revive > 0 ? `隊友正在扶你…（剩 ${Math.ceil(dn.t)} 秒）${shoot}` : `你倒地了！等隊友來扶（剩 ${Math.ceil(dn.t)} 秒）${shoot}${world.hs ? (p.hsSelfRev > 0 ? `　H 自己爬起來（不屈，還有 ${p.hsSelfRev} 次）` : '　沒有隊友站著：H 用急救包爬起來') : ''}`;
      else if (zdead && world.hs) el.downed.textContent = `你被抓了：下一次喘息的時候回來（在隊友旁邊）${zw ? `　觀戰中：${zw}（A、D 換人）` : ''}`;
      else if (zdead && world.zm?.train) el.downed.textContent = `你死了：${world.zm.train.phase === 'drive' ? '撐到下一站' : '守住這一站'}，下一站在床上醒來（兩成生命）${zw ? `　觀戰中：${zw}（A、D 換人）` : ''}`; // 0.77
      else if (zdead) el.downed.textContent = `你死了：下一回合開始時用老舊手槍回來（分數保留）${zw ? `　觀戰中：${zw}（A、D 換人）` : ''}`;
      else if (pinned) el.downed.textContent = '被纏人屍抓住了！不能動、不能開槍：等隊友把牠打死';
      else if (hooked) el.downed.textContent = '被勾人屍勾住了！不能走：打牠（打夠痛就會鬆開）';
    });
    // 觀戰中：看誰、他的生命
    const w = this.spectating ? world.watch : null;
    this.set('spectate', this.spectating ? (w ? `${w.name}|${w.hp}|${w.max}|${w.down}` : '-') : '', () => {
      el.spectate.hidden = !this.spectating;
      el.spectate.textContent = w ? `觀戰中：${w.name}${w.down ? '（倒地）' : ''}　生命 ${w.hp}/${w.max}　← → 換人　ESC 離開` : '沒有可以看的人了　ESC 離開';
    });

    this.set('debugOn', info.debug, (v) => {
      el.debug.hidden = !v;
    });
    if (info.debug && world.tick % 10 === 0) {
      const tx = Math.floor(p.x);
      const ty = Math.floor(p.y);
      const floor = FLOOR_INFO[world.map.getFloor(tx, ty)].name;
      const block = BLOCK_INFO[world.map.getBlock(tx, ty)].name;
      const states = {};
      for (const e of world.entities) if (e.kind === 'npc') states[e.dead ? '死亡' : e.state] = (states[e.dead ? '死亡' : e.state] ?? 0) + 1;
      el.debug.textContent = [
        `FPS ${Math.round(info.fps)}`,
        `視線計算 ${info.stats.visMs.toFixed(2)} ms（${info.stats.rays} 條射線）`,
        `位置 ${p.x.toFixed(1)}, ${p.y.toFixed(1)}`,
        `腳下 ${floor}${block ? '・' + block : ''}`,
        `腳步聲半徑 ${p.noise.toFixed(1)} 格`,
        `拾荒者 ${Object.entries(states).map(([k, v]) => `${k}×${v}`).join(' ')}`,
        `地圖種子 ${world.seed}`,
      ].join('\n');
    }
  }
}

// 畫面下面的按鍵提示
// 1.10.0 開車那一行的後面：在隧道、長橋上；前面 12 秒內有隧道、長橋
function secText(T) {
  const s = secAt(T);
  if (s) return s.k === 'tunnel' ? '　隧道裡' : '　長橋上';
  const n = nextSec(T);
  return n && n.t <= 12 ? `　前面有${SEC_NAMES[n.k]}（${Math.ceil(n.t)} 秒）` : '';
}

const HINT = 'WASD 移動　Shift 奔跑　C 蹲下　左鍵 射擊　右鍵 瞄準　中鍵 標記　R 換彈　T 換子彈　1/2/3/Q 換武器　4～8 快捷欄　E 互動　G 手榴彈　F 煙霧彈　V 閃光彈　X 汽油彈　Tab 背包　H 治療　ESC 暫停';
// 0.93 火車模式：近戰點一下輕擊、按住蓄力重擊；右鍵（拿著近戰）、F 推（開車的時候窗邊有殭屍：踹下車）
const TRAIN_HINT = 'WASD 移動　Shift 奔跑　C 蹲下　左鍵 射擊（近戰：點一下輕擊、按住蓄力重擊）　右鍵 瞄準（近戰：推）　F 推（開車：踹下車）　中鍵 標記　R 換彈　1/2/3/Q 換武器　E 互動　G 手榴彈　X 汽油彈　Tab 背包　H 治療（自己挑藥）　ESC 暫停'; // 1.1.1 火車模式沒有快捷欄

// 警報為什麼響（stealth.js 的 ALARM_WHY 的順序）
export const ALARM_TEXT = ['', '有人聽到槍聲', '保全發現你們', '監視器拍到你們', '平民報警了', '有人發現屍體', '呼叫器沒人回', '監視器壞太多台', '爆炸', '有人發現被綁起來的保全'];

// 面前可以互動的東西的提示：「E 開門」「E 搜索 木箱」（world：這一局，殭屍模式要看自己身上帶的、誰的砲塔、有沒有停電）
export function promptText(target, world) {
  // 1.45.0 坐在手動機槍座上：怎麼打、還有幾發
  if (world?.player?.manning && world.zm?.train) {
    const me = world.player;
    const at = (q) => Math.hypot((q.ux ?? q.x) - me.x, (q.uy ?? q.y) - me.y); // 1.46.1 審查：車頭前面的照操作盤
    const k = (world.zm.turrets ?? []).filter((q) => q.kind === 'manual').sort((a, b) => at(a) - at(b))[0];
    return `手動機槍座：滑鼠瞄準、按著左鍵開火（子彈 ${k?.ammo ?? 0} 發）　B 下來`;
  }
  if (!target) return '';
  const p = world?.player ?? null;
  const zm = world?.zm ?? null;
  const dark = zm?.dark > 0 ? `停電中，還要撐 ${zm.dark} 回合` : ''; // 停電回合（連 3 回合）：發電機修不好
  const noPower = (name) => `${name}：沒有電（${dark || '先去停屍間開發電機'}）`;
  let text = '';
  if (target.kind === 'revive') text = `按住 E　扶起 ${target.name}`;
  else if (target.kind === 'door') text = target.open ? 'E　關門' : 'E　開門';
  else if (target.kind === 'locked' && world?.hs) text = '員工區的後門鎖著：戴上面具（M）按住 E 撬開'; // 0.74
  else if (target.kind === 'locked') text = target.key ? `E　開鎖（${ITEMS[target.key].name}）` : `鎖住了：要「${lockKeyName(target.lock)}」`;
  else if (target.kind === 'generator') text = target.started ? '發電機運轉中' : 'E　啟動發電機（很吵）';
  else if (target.kind === 'breaker') text = target.on ? '電閘拉下來了（下水道有電）' : '按住 E　拉電閘（3 秒，很大聲）'; // 0.60
  else if (target.kind === 'portal' && target.locked) text = target.key ? `E　打開人孔蓋下去（${ITEMS[target.key].name}，用掉）` : `人孔蓋鎖住了：要「${lockKeyName(target.portal.lock)}」`; // 下水道（0.57）
  else if (target.kind === 'portal') text = target.portal.zone === 0 ? `E　進入${target.portal.label}` : `E　${target.portal.label}`;
  else if (target.kind === 'trader') text = 'E　和商人交易';
  else if (target.kind === 'bench') text = 'E　工作檯（修理・改造・配件・做子彈・分解・升級）';
  else if (target.kind === 'reloader') text = 'E　裝彈台（用身上的火藥做子彈）';
  else if (target.kind === 'exit') text = 'E　出發';
  else if (target.kind === 'read') text = target.what === 'maps' ? 'E　看地圖' : 'E　看牆上的筆記（基礎知識）';
  else if (target.kind === 'container') text = `E　搜索 ${containerName(target.c)}`;
  // 搶劫模式（0.64）
  else if (target.kind === 'hsbag') text = `E　背起${BAGS[target.bag]?.name ?? '袋子'}${BAGS[target.bag] && !BAGS[target.bag].sprint ? '（很重：走得慢、不能跑）' : ''}`;
  else if (target.kind === 'hscard') text = 'E　拿門禁卡';
  else if (target.kind === 'hscdoor') text = target.has ? 'E　用門禁卡開門' : `門禁門：要門禁卡（在${HEIST_LAYOUTS[world?.mapId]?.card?.at ?? '辦公室'}）`;
  // 警察局（0.68）
  else if (target.kind === 'hslocker') text = `按住 E　打開證物櫃${target.file ? '（關鍵證物在這一櫃！）' : '（可能是空的）'}`;
  else if (target.kind === 'hsrack') text = '按住 E　拿一箱槍（很重：走得慢、不能跑）';
  else if (target.kind === 'hsfile') text = '按住 E　查檔案（找出關鍵證物在哪一個證物櫃）';
  else if (target.kind === 'hsc4') text = `按住 E　用炸藥炸開門禁門（${target.t} 秒，很大聲）`;
  // 潛入（0.66）
  else if (target.kind === 'hstie') text = world?.hs?.alarm ? '按住 E　綁起來當人質（喘息久一點、可以換回被抓的隊友）' : '按住 E　把他綁起來（就不會報警）';
  else if (target.kind === 'hscode') text = `按住 E　問出${world?.mapId === 'heist_tower' ? '伺服器' : '金庫'}密碼`;
  else if (target.kind === 'hstrade') text = '按住 E　用這個人質換回被抓的隊友'; // 0.67
  else if (target.kind === 'hspager') text = `按住 E　回呼叫器（剩 ${Math.ceil(target.t)} 秒）`;
  else if (target.kind === 'hsconsole') text = '按住 E　讓監視器重播畫面（這一局都看不到你們）';
  else if (target.kind === 'hspick') text = '按住 E　撬鎖（很安靜：不會發出聲音）'; // 0.74 員工區的後門
  else if (target.kind === 'hsbody') text = target.left > 0 ? `按住 E　裝進屍袋（還有 ${target.left} 個）` : '屍袋用完了：拖不走，別讓人看到'; // 0.75
  else if (target.kind === 'hsdump') text = '按住 E　把屍袋丟進垃圾子母車（藏好了）';
  else if (target.kind === 'hssubdue') text = '按住 E　從背後制伏、綁起來（不會有呼叫器；按到一半放開他會反擊）';
  else if (target.kind === 'hsshelf') text = '按住 E　拿一袋名牌包';
  else if (target.kind === 'hsvault') text = world?.mapId === 'heist_tower' ? '按住 E　輸入伺服器密碼（不用駭，資料室直接打開）' : '按住 E　輸入金庫密碼（不用鑽，很安靜）';
  else if (target.kind === 'hsdrill' && target.drill === 'hack') text = target.state === 'fix' ? '按住 E　重新連線' : '按住 E　在伺服器裝駭客程式（很安靜，會斷線）'; // 0.67 公司大樓
  else if (target.kind === 'hsdrill') text = target.state === 'fix' ? '按住 E　修鑽頭' : `按住 E　在${target.drill === 'vault' ? '金庫門' : target.drill === 'truck' ? '運鈔車的後門' : '保險櫃'}裝鑽頭（很吵：聽到的人會過來看）`;
  else if (target.kind === 'hscase') text = '按住 E　打破珠寶櫃（拿走一袋珠寶）';
  else if (target.kind === 'hsmed') text = `E　用醫療包：生命補滿、倒地次數歸零（還剩 ${target.uses} 次）`;
  else if (target.kind === 'hsammo') text = `E　用彈藥包：子彈、投擲物補滿（還剩 ${target.uses} 次）`;
  else if (target.kind === 'hsload') text = `按住 E　用手上這把槍的備用子彈補砲塔（${target.ammo}/${target.max}）`; // 0.72
  else if (target.kind === 'hsfix') text = '按住 E　修好砲塔';
  // 殭屍模式
  else if (target.kind === 'twinup') text = target.lv >= DEPOT.win.tear.length - 1 ? winxPrompt(target) : `E　窗戶升級成${DEPOT.win.names[target.lv + 1]}（${target.steel ? `鐵板 ${target.steel} 片（全隊有 ${target.has ?? 0} 片）＋` : ''}${target.cost} 個零件，全隊有 ${target.parts} 個）：殭屍拆得慢 ${DEPOT.win.tear[target.lv + 1]} 倍`; // 0.97 機廠；1.25.0 鋼板要鐵板
  else if (target.kind === 'tboilup') text = target.lv >= (target.cap ?? DEPOT.boiler.max) ? `鍋爐已經加固到最好了（${target.max}${target.lv < DEPOT.boiler.max + DEPOT.boiler.more ? '；第三段的機廠可以再加固兩次' : ''}）` : `E　加固鍋爐（${target.cost} 個零件，全隊有 ${target.parts} 個）：最大血量 +${DEPOT.boiler.hp}（第 ${target.lv + 1}/${target.cap ?? DEPOT.boiler.max} 次）`; // 1.36.1 審查：第三段 5 次
  else if (target.kind === 'tcabdoor') text = target.hp <= 0 ? `B　在鍋爐房前面裝安全門（${target.cost} 個零件，全隊有 ${target.parts} 個）：人走過去自己開，殭屍要先打爛它`
    : target.hp >= target.max ? `安全門（${target.hp}/${target.max}）：好好的（人走過去自己開）`
      : `按住 E　修安全門（${target.hp}/${target.max}；每 ${CABDOOR.repair.every} 秒 ${CABDOOR.repair.parts} 個零件 +${CABDOOR.repair.hp}，全隊還有 ${target.parts} 個零件）`; // 1.31.5
  else if (target.kind === 'tboiler') text = target.hp >= target.max ? `鍋爐（${target.hp}/${target.max}）：好好的` : `按住 E　修鍋爐（${Math.round(target.hp)}/${target.max}；每 ${BOILER.repair.every} 秒 ${BOILER.repair.parts} 個零件 +${target.add ?? BOILER.repair.hp}，全隊還有 ${target.parts} 個零件）`; // 0.96；1.1.0 工程車頭一次修兩倍
  else if (target.kind === 'tclimb') text = 'E　翻過矮牆（殭屍翻不過去，要繞路）'; // 1.42.0
  else if (target.kind === 'tcrane') text = 'E　開吊車：吊著的貨櫃砸在吊臂下面殭屍最多的地方（2 秒後砸下來，自己別站在下面；一站一次）'; // 1.42.0
  else if (target.kind === 'tsit') text = `E　叫${PASS_TYPES[target.t]?.name ?? '乘客'}坐這裡`; // 1.38.0 換位子
  else if (target.kind === 'tpass') { // 0.94 火車模式的乘客
    const d = PASS_TYPES[target.t] ?? PASS_TYPES[0];
    const n = Math.max(1, target.dest - (zm?.train?.run?.station ?? 0));
    text = d.trouble ? `${d.name}（搗蛋乘客）：趕不走，到站才會下車。${d.help}` // 1.38.0
      : target.s === 'aboard' ? `E　叫${d.name}跟你走（換位子：走到想讓他坐的地方再按 E）　還坐 ${n} 站${d.quirk ? `；${d.quirk}` : ''}` // 1.38.0
      : target.move && target.lead === p?.id ? `E　叫${d.name}坐在他站的地方`
      : target.move ? `${d.name}正跟著隊友換位子` // 1.39.1 審查
      : target.s === 'follow' && target.lead === p?.id ? `E　叫${d.name}在這裡等（他跟著你走：你蹲他也蹲）`
      : target.s === 'follow' ? `E　換你帶${d.name}走`
        : `E　帶${d.name}走：坐 ${n} 站（在車上：${d.help}；下車給：${d.giveText}）`;
  } else if (target.kind === 'thorn') { // 1.28.0 驅屍汽笛
    text = target.wait > 0 ? `驅屍汽笛：還要等 ${Math.ceil(target.wait)} 秒` : target.calm ? '驅屍汽笛：外面的殭屍還沒圍過來（現在拉只會把牠們叫過來）' : `E　拉驅屍汽笛：窗外的殭屍嚇跑 ${THORN.t} 秒（但會引來更多殭屍）`;
  } else if (target.kind === 'tvent') { // 1.28.0 蒸汽噴口
    text = target.wait > 0 ? `蒸汽噴口：還要等 ${Math.ceil(target.wait)} 秒` : target.fuel < TVENT.fuel ? `蒸汽噴口：燃料不夠（噴一次要 ${TVENT.fuel}）` : `E　開蒸汽閥：燙傷煤水車、駕駛室、車頭附近的殭屍（全隊燃料 -${TVENT.fuel}，現在 ${target.fuel}）`;
  } else if (target.kind === 'tlever') { // 0.78 火車模式：換檔的拉桿
    const now = DRIVE.gears[target.gear] ?? DRIVE.gears[1];
    const next = DRIVE.gears[(target.gear + 1) % DRIVE.gears.length];
    text = !target.drive ? '換檔的拉桿（開車的時候才能換）' : target.crawl ? '燃料燒完了：只能慢慢開' : target.horde ? '屍潮：鐵軌上都是殭屍，只能慢慢開' : `E　換檔：${now.name} → ${next.name}（${next.kmh} km/h：${next.desc}）`;
  } else if (target.kind === 'trwd') text = target.open ? '被丟下的車廂（打開過了）' : `E　打開被丟下的車廂：${REWARD_STAGE_INFO[target.k]?.name ?? ''}（全隊的）`; // 1.8.0 獎勵關卡
  else if (target.kind === 'tammoRack') text = target.took ? '彈藥架（這一站拿過了）' : `E　從彈藥架拿子彈（手上那把槍的，大約 ${CAR_TYPES.ammo.rack} 發 9mm 的量；每一站一次）`; // 1.32.0
  else if (target.kind === 'tbed') text = target.hp >= target.max ? '醫療床（生命是滿的）' : 'E　躺下休息：回兩成生命（每一站每個人一次）'; // 0.99 醫療車廂
  else if (target.kind === 'tturret') { // 0.80 平車的砲塔（0.99 slot 1：裝甲車廂的）
    const have = `（全隊零件 ${target.parts}）`;
    const name = TKIND_NAME[target.tk] ?? '砲塔'; // 1.26.0 霰彈塔、火焰塔
    const flame = target.tk === 'flame';
    const shellT = TSHELL_KINDS.includes(target.tk); // 1.44.0 榴彈塔、迫擊砲：砲彈箱
    const nailT = target.tk === 'nail'; // 1.45.0 釘槍塔：零件做的釘子（自己裝）
    const [noun, cls] = target.tk === 'ballista' ? ['箭', '支'] : nailT ? ['釘子', '根'] : shellT ? ['砲彈', '顆'] : ['子彈', '發'];
    const left = flame ? `燃料 ${Math.round(((target.fuel ?? 0) / FLAME.fuel) * 100)}%` : `${noun} ${target.ammo} ${cls}`;
    text = target.act === 'build' ? `E　蓋一座${name}：${target.cost} 個零件${have}　B 換一種（${buildKinds(world?.zm?.train?.run).map((k) => TKIND_NAME[k].replace('塔', '')).join('／')}）${TKIND_DESC[target.tk] ? `　${TKIND_DESC[target.tk]}` : ''}` // 1.43.0 有藍圖的才換得到；重機槍塔、狙擊塔寫一句說明
      : target.act === 'fix' ? `E　修好${name}：${target.cost} 個零件${have}`
        : target.act === 'load' ? (shellT ? `E　裝一箱砲彈（${name}裡 ${target.ammo} 顆；還有 ${target.shells} 箱）` : target.tk === 'ballista' ? `E　拆一箱砲塔彈藥做成 15 支箭（弩砲裡 ${target.ammo} 支；還有 ${target.tammo} 箱）` : `E　裝一箱砲塔子彈（${name}裡 ${target.ammo} 發；還有 ${target.tammo} 箱）`)
          : target.act === 'mod' ? `Lv3 改裝二選一：E 選「${TMOD.names[target.pick]}」（${TMOD.desc[target.pick]}）　B 換「${TMOD.names[TMOD.kinds.find((m) => m !== target.pick)]}」` // 1.46.0
          : target.act === 'fuel' ? `E　火焰塔加滿燃料：全隊燃料 -${TFLAME.fuel}（現在 ${target.teamFuel}）　${left}`
            : target.tk === 'lamp' ? '探照燈：照到的殭屍走得慢、隱形屍現形，晚上照得到一大塊（不用子彈、不能升級）' // 1.27.0
            : target.tk === 'lure' ? `誘餌喇叭：每 ${TLURE.every} 秒響 ${TLURE.on} 秒，把附近窗外的殭屍引到車外（不用子彈、不能升級）` // 1.47.0
            : target.act === 'take' ? (target.took ? '彈藥架（這一站拿過了）' : 'E　從彈藥架拿子彈（手上那把槍的；每一站一次）') + `　旁邊 ${TRACK.near} 格內的砲塔打完一箱自己裝下一箱` // 1.47.0
            : target.act === 'up' ? `E　${name}升到 Lv${target.lv + 1}${target.lv + 1 >= 5 && !flame ? '（最高：打完一箱自己裝下一箱）' : ''}：${target.cost} 個零件${have}　${left}`
              : `${name} Lv${target.lv}（最高${target.spec ? `・${TSPEC.names[target.spec]}` : ''}）　${left}${flame ? '（燃料剩一半以下按 E 加滿）' : nailT ? '（釘子用完自己拿零件）' : (shellT ? target.shells : target.tammo) ? '（打完一箱自己裝下一箱）' : shellT ? '（沒有砲彈箱）' : '（沒有砲塔彈藥箱）'}`; // 1.33.0 專精；1.45.0 釘槍塔
    if (target.built && nailT && target.act !== 'fix') text += `（全隊零件剩 ${TNAIL.keep} 個以下就不拿）`;
    const nextAim = TAIM.kinds[TAIM.kinds.indexOf(target.aim ?? 'auto') + 1]; // 1.46.0 攻擊目標：B 輪流換（最後是停火）
    if (target.built && target.act !== 'mod') text += target.tk === 'manual' ? '　B 坐上去自己打（滑鼠瞄準、左鍵開火）' : TSUPPORT.includes(target.tk) ? (target.off ? '　B 打開（現在關著）' : '　B 關掉') : target.off ? '　B 打開（現在停火）' : `　${TAIM.names[target.aim ?? 'auto']}（B ${nextAim ? `換「${TAIM.names[nextAim]}」` : '停火'}）`;
    if (target.built && target.lv >= 5 && !TSUPPORT.includes(target.tk)) text += '　裝甲護盾：被打只扣一半'; // 1.46.0 Lv5
    if (target.mod) text += `　${TMOD.names[target.mod]}`; // 1.46.0
    if (target.slot === 4) text = `車頭前面的砲塔座：${text}`; // 1.46.0 // 1.12.0 開關；1.27.0 探照燈；1.45.0 手動機槍座
    if (target.slot === 1) text = `裝甲車廂：${text}`; // 0.99
  } else if (target.kind === 'tbench') text = 'E　工作台：做近戰武器、繃帶、汽油彈，幫近戰武器加詞條'; // 0.79（0.89 打開製作畫面）
  else if (target.kind === 'zwindow' && world?.zm?.train) {
    text = target.boards >= 6 ? '' : world.zm.train.wood > 0 ? `按住 E　${target.steel ? '補鐵門（一片用一塊木板）' : '釘一片木板'}（${target.boards}/6 片；全隊還有 ${world.zm.train.wood} 塊）` : `木板用完了（${target.boards}/6 片）`; // 0.76 火車模式；0.96 駕駛室的鐵門
    // 1.27.0 窗外的尖刺護欄（B）
    const sp = target.spikeAct === 'new' ? `B　窗外裝尖刺護欄（${TSPIKE.cost} 個零件，全隊有 ${target.parts ?? 0} 個）`
      : target.spikeAct === 'renew' ? `B　尖刺護欄快磨壞了（${Math.round((target.spike ?? 0) * 100)}%）：換新的（${TSPIKE.cost} 個零件）`
        : target.spike > 0 ? `窗外有尖刺護欄（${Math.round(target.spike * 100)}%）` : '';
    text = [text, sp].filter(Boolean).join('　');
  }
  else if (target.kind === 'zwindow') text = target.boards < 6 ? `按住 E　修窗戶（${target.boards}/6 片木板）` : '';
  else if (target.kind === 'zbuy') text = target.has ? `E　補子彈：${WEAPONS[target.weapon].name}（${target.price} 分）` : `E　買 ${WEAPONS[target.weapon].name}（${target.price} 分）`;
  else if (target.kind === 'zdoor') text = `E　打開門，往${target.area}（${target.price} 分）`;
  else if (target.kind === 'zperk') {
    const k = PERKS[target.perk];
    text = target.has ? `已經喝過${k.name}了` : !target.power ? noPower(k.name) : `E　喝${k.name}（${target.price} 分）：${k.desc}`;
  } else if (target.kind === 'zammo') {
    text = !target.weapon ? '彈藥箱：手上要拿著槍' : target.used ? '彈藥箱：這一回合用過了' : `E　彈藥箱：補滿 ${WEAPONS[target.weapon].name}（${target.price} 分，每回合一次）`;
  } else if (target.kind === 'zpap') {
    const lv = target.level ?? 0;
    text = !target.power ? noPower('強化台') : !target.weapon ? '強化台：手上要拿著槍' : target.done ? '這把已經強化到最高了（兩次）'
      : `E　${lv ? '再強化一次' : '強化'} ${WEAPONS[target.weapon].name}（${target.price} 分）：${papText(lv + 1)}`;
  } else if (target.kind === 'ztrap') {
    const name = TRAP_NAME[target.trap] ?? '陷阱';
    text = !target.open ? `${name}：門還沒打開` : !target.power ? noPower(name) : target.left > 0 ? `${name}開著（剩 ${Math.ceil(target.left)} 秒）`
      : target.cool > 0 ? `${name}冷卻中（${Math.ceil(target.cool)} 秒後可以再開）` : `E　開${name}（${target.price} 分）：門口的殭屍走過去會一直扣血，開 ${TRAP.dur} 秒（人走過去也會受傷）`;
  } else if (target.kind === 'zturret') {
    const flame = target.tkind === 'flame';
    const name = flame ? '火焰塔' : '機槍塔';
    text = target.has ? `身上已經帶著一座${p?.zturret === 2 ? '火焰塔' : '機槍塔'}了（按 B 放在面前）` : target.placed ? `你已經有一座${name}了（站在旁邊按 B 收回、按 E 升級；壞了按 E 修理）`
      : flame ? `E　買火焰塔（${target.price} 分）：按 B 放在面前，噴火燒附近的殭屍（著火、變慢）；站在旁邊按 E 升級（最高 Lv${TURRET_MAX_LV}），燃料用完按 E 加（${FLAME_FUEL} 分），壞了按 E 修理（${FLAME_FIX} 分）`
        : `E　買機槍塔（${target.price} 分）：按 B 放在面前，自動打附近的殭屍；站在旁邊按 E 升級（最高 Lv${TURRET_MAX_LV}），會被殭屍打壞，壞了按 E 修理（${TURRET_FIX} 分）`;
  } else if (target.kind === 'zfix' || target.kind === 'zfuel' || target.kind === 'zup') {
    const who = target.owner === p?.id ? '' : `（${world?.byId?.get(target.owner)?.name ?? zm?.players?.find((q) => q.id === target.owner)?.name ?? '隊友'} 的）`;
    const name = target.tkind === 'flame' ? '火焰塔' : '機槍塔';
    text = target.kind === 'zfuel' ? `E　幫火焰塔${who}加燃料（${target.price} 分）　燃料還有 ${Math.round((target.fuel ?? 0) * 100)}%`
      : target.kind === 'zup' ? `E　升級${name}${who}：Lv${target.level} → Lv${target.level + 1}（${target.price} 分）　轉得更快、${target.tkind === 'flame' ? '噴得更快' : '射得更快'}、傷害更高`
        : `E　修理${name}${who}（${target.price} 分）`;
  } else if (target.kind === 'zpower') text = target.on ? '發電機運轉中' : dark ? `停電中：發電機修不好（還要撐 ${zm.dark} 回合）` : 'E　開啟發電機（能力飲料機要有電才能用）';
  else if (target.kind === 'zlamp') text = 'E　幫朱老師關燈';
  else if (target.kind === 'zbox') {
    if (!target.rolling) text = `E　神秘箱：隨機一把槍（${target.price} 分）`;
    else if (!target.mine) text = '神秘箱：別人在抽';
    else if (target.ready && target.weapon) text = `E　拿 ${ITEMS[target.weapon].name}`;
    else text = target.signing ? '神秘箱：簽核中…（加班回合要等主管簽）' : '神秘箱轉動中…';
  }
  return text;
}

// 1.32.0 機廠：鋼板的窗戶（最後一級）
function winxPrompt(t) {
  if (!t.ok) return '這扇窗已經是鋼板了（第二段的機廠開始可以再升一級）';
  const br = WINX.kinds[t.br];
  if (t.fin) return `這扇窗已經是${WINX.names[br] ?? '最後一級'}了`;
  if (!br) return '鋼板：窗戶的最後一級（電網、尖刺窗、厚鋼板）先在機廠的面板（路線圖那一頁）選一種';
  return `E　窗戶升級成${WINX.names[br]}（鐵板 ${t.steel} 片（全隊有 ${t.has ?? 0} 片）＋${t.cost} 個零件，全隊有 ${t.parts} 個）：${WINX.desc[br]}`;
}
