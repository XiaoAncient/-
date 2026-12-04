import { PASS_TYPES, PASS_IDS } from '../data/trainpass.js';
import { MAPFX, tideTiles } from '../sim/trainmapfx.js';
import { AFF, FAC_IDS, FACTIONS } from '../data/trainfaction.js';
import { VIEW_W, VIEW_H, TILE, VISION, CAMERA, LIGHT } from '../config.js';
import { carries } from '../sim/inventory.js';
import { B, OPAQUE, OPAQUE_NO_BUSH, CONTAINER_KIND, isStructure, BULLETPROOF, boardsAt } from '../sim/tiles.js';
import { buildTrainArt, CHIMNEY, prewarmDriveGround, spikeSprite } from './trainart.js';
import { NIGHT, BOILER, CABDOOR, trainDoors, boilerMax, layOf, nightView, tunnelView, DRIVE_SECS, TOP as TOP_ROW, TLAMP, TSPIKE, hasLup, TGUN_KINDS, turretSpots, TSUPPORT, TTRAP } from '../data/train.js';
import { cabTools } from '../sim/trainloco.js';
import { lootBoxes, boxLooksEmpty } from '../sim/trainloot.js';
import { trainSpeed, inTunnel, driveMid } from '../sim/traindrive.js';
import { trainDay, hiddenRects, trainRooms } from '../sim/trainsight.js';
import { locoOf } from '../data/trainmeta.js';

// 紅外線停在哪些格子上：擋子彈的（沙袋除外：子彈會從自己的沙袋上面飛過去）
const LASER_STOP = Uint8Array.from(BULLETPROOF, (v, i) => (i === B.BARRIER || i === B.BARRIER_DMG || i === B.PLANTER || i === B.TELLER ? 0 : v));
import { computeVisibility, inViewShape, pointInPolygon, lineClear, castRay, castRayMask, rayCircle, hasLineOfSight } from '../sim/visibility.js';
import { TRACER_COLOR, BOLT_HEAD, QUIET_ALPHA, tracerTail } from '../data/tracers.js';
import { currentWeapon, currentMelee, currentSpread } from '../sim/combat.js';
import { ITEMS, MELEE, WEAPONS, RARITY } from '../data/items.js';
import { ENEMIES } from '../data/enemies.js';
import { smokeRadius, smokeBlocks } from '../sim/throwables.js';
import { extractDefs, extractStatus } from '../sim/raid.js';
import { BOX_SPOTS, PERKS, PERK_SPOTS, BUY_DOORS, TRAPS, trapZone } from '../data/asylum.js';

const DROP_SHORT = { ammo: '彈', insta: '殺', double: '倍', nuke: '爆', carpenter: '修', tparts: '零', ttammo: '砲', tshell: '榴', tbolt: '箭', twood: '木', tcloth: '布', tmat: '材', tband: '繃' }; // 地上的掉落道具（1.12.0 t…：火車模式打死殭屍掉的）
import { ZM, BOX_POOL, TURRET, rollTime, FLAME, turretMaxHp, turretLevel } from '../sim/zombies.js';
import { OT } from '../data/overtime.js';
import { faceOf } from './otfaces.js';

const BOX_NAMES = Object.keys(BOX_POOL); // 神秘箱轉動時輪流閃過的槍

// 飛行中的是弩箭還是子彈（連線時房主只送 bolt 旗標）
const isBolt = (b) => b.bolt ?? WEAPONS[b.weapon]?.type === 'bow';
import { hash2, fbm } from '../sim/rng.js';
import { securedCount, fileLocker } from '../sim/heist.js';
import { DEPLOYS, STEALTH, HEIST_LAYOUTS } from '../data/heist.js';
import { buildSprites, makeCanvas, DECOR_CHANCE } from './sprites.js';
import { Effects, drawDigits } from './effects.js';
import { tmPose, drawLiveSmear, drawChargeUi, downView, zapOn, drawDownStars, drawZap } from './tmfx.js';
import { TM_MELEE, TTOOL } from '../data/trainmelee.js';
import { Pings } from './pings.js';
import { Speech } from './speech.js';
import { SPECIALS } from '../data/specials.js';
import { colorOf } from '../data/players.js';
import { QUIET_SHOT } from '../sim/noise.js';
import { stimMul } from '../sim/stims.js';
import { zoneOf, inSewer } from '../sim/zones.js';
import { lightOf, lightFx } from '../sim/light.js';
import { sewerView } from '../sim/power.js';

// 1.31.3 火車模式白天看不到的室內：蓋這個顏色（幾乎全黑）
const DAY_INDOOR = 'rgba(4, 4, 8, 0.93)';

const CHUNK = 32; // 地面與牆每 32×32 格快取成一張圖
const TAU = Math.PI * 2;

function lerp(a, b, t) {
  return a + (b - a) * t;
}

// 下水道（0.63）：隊友的燈。MATE_FAR：自己看得到多遠的燈光（格）；MATE_GLOW：隊友身邊被自己的燈照亮的一圈
const MATE_FAR = 26;
const MATE_GLOW = 1;

// 這一盞隊友的燈照不照得到這個點（燈照的範圍 + 燈的視線）
function lampLit(m, x, y) {
  return inViewShape(m.x, m.y, m.angle, m.half, m.range, MATE_GLOW, x, y) && pointInPolygon(m.vis.points, m.vis.count, x, y);
}

function lerpAngle(a, b, t) {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return a + d * t;
}

// 煙霧的霧團：幾張不同深淺的柔邊圓（畫一次，之後一直重複用）
function makePuffs() {
  return [86, 96, 104].map((shade) => {
    const c = makeCanvas(64, 64);
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, `rgba(${shade},${shade},${shade - 3},0.62)`);
    grad.addColorStop(0.7, `rgba(${shade},${shade},${shade - 3},0.4)`);
    grad.addColorStop(1, `rgba(${shade},${shade},${shade - 3},0)`);
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    return c;
  });
}

// 角色用哪一套圖：拾荒者 npc、玩家照自己的顏色 pc0～pc5、商人 trader，其他敵人用種類（merc、dog…）
// 有腳的（人、走路的殭屍）：走路時畫兩隻腳。野狗、爬屍、大隻的殭屍、Boss 的圖本身就會動
const FEET_BEASTS = new Set(['zacid', 'zriot', 'zwater', 'zsoak', 'zombie', 'patient', 'director', 'sewerhunter', 'sewerpouncer', 'sewerlurker', 'runner', 'bloater', 'spitter', 'armored', 'screamer', 'jumper', 'grabber', 'shade', 'snagger', 'fireman', 'zcop', 'zsoldier', 'zalarm', 'ot_ccw', 'ot_cto', 'ot_maran', 'ot_sch', 'ot_zhu', 'ot_boss']);
function hasFeet(e) {
  return e.kind === 'player' || (e.kind === 'npc' && (!e.beast || FEET_BEASTS.has(e.type)));
}

// 贓款袋的顏色：袋子、上面那一條、中間的小標籤
const BAG_COL = {
  money: ['#3a3c3a', '#5e625c', '#9ae08a'], jewel: ['#4a1a22', '#8a3040', '#ffb0c0'], gold: ['#8a6a1a', '#d8b040', '#fff0a0'], goods: ['#2a2a40', '#e8d070', '#9ae08a'], data: ['#1a2a3a', '#4ac8e8', '#9ae08a'],
  evidence: ['#6a5a3a', '#a8946a', '#e8e0c8'], file: ['#d8ceb0', '#f0e8d0', '#d83a3a'], guns: ['#24272a', '#4a5248', '#c8a040'],
  body: ['#16181a', '#3a3e42', '#8a9096'], // 0.75 屍袋：長長的黑袋子、拉鍊
};

function lookOf(e, world) {
  if (e.kind === 'merchant') return 'trader';
  if (e.kind !== 'npc') return `pc${colorOf(e.color, 1)}`;
  if (e.type === 'armored' && (e.vestOff || e.vest === 0)) return 'armoredBare'; // 防彈衣被打壞了
  if (e.type === 'civilian') return `civ${Math.abs(e.id) % 4}`; // 搶劫模式的平民：四種便服
  if (e.type === 'tpass') return PASS_IDS[e.tpass?.t] ? `pass_${PASS_IDS[e.tpass.t]}` : 'civ0';
  if (e.type === 'tally') return AFF.help.look[FAC_IDS[e.tally?.f]] ?? 'pass_police'; // 1.39.0 來幫忙的盟友（照陣營） // 0.94 火車模式的乘客（1.38.0 每一種長得不一樣：sprites.js 的 PASS_LOOKS）
  if (e.type === 'guard' && HEIST_LAYOUTS[world?.mapId]?.officers) return 'cop'; // 0.68 警察局值班的是警察
  return e.type && e.type !== 'scav' && ENEMIES[e.type] ? e.type : 'npc';
}

// 飛行中的投擲物的顏色
const THROW_COLOR = { frag: '#3e4a2e', smoke: '#8a8c88', flash: '#9a9c8a', molotov: '#4a6a3a', shell: '#5a6a3a', ray: '#9af090', decoy: '#e890b0' };

// 0.94 火車模式的乘客：頭上名字的顏色（照狀態）
const PASS_TAG = { hide: '#ffd060', wait: '#ffd060', follow: '#9ad08a', aboard: '#d8e4ee' };

// 搶劫模式的特殊警察（0.67）：身上多畫的東西（drawCopGear）
const COP_GEAR = new Set(['hshield', 'hcloaker', 'htaser', 'zriot']); // 1.35.0 防暴屍的盾牌

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.ctx.imageSmoothingEnabled = false;
    this.dark = makeCanvas(VIEW_W, VIEW_H);
    this.dctx = this.dark.getContext('2d');
    this.sprites = buildSprites();
    this.chunks = new Map();
    this.look = { x: 0, y: 0 };
    this.ox = 0;
    this.oy = 0;
    this.frame = 0;
    this.stats = { visMs: 0, rays: 0 };
    this.anims = new Map(); // 角色的小動作（0.49）：id → { 走路的步伐、開槍、中彈的時間 }
    this.whites = new WeakMap(); // 中彈閃白用的白色剪影（每張圖做一次）
    this.lights = []; // 槍口的火光、爆炸：照亮附近的地面一下
    this.now = 0;
    this.alpha = 1;
    this.world = null;
    this.fx = new Effects();
    this.view = null; // 上一幀的視野，給「這個位置看不看得到」用
    this.settings = { gore: true, shake: true, ripples: true };
    this.target = null; // 面前可以互動的東西（由 main 每幀設定）
    this.pings = new Pings(); // 標記（滑鼠中鍵）
    this.speech = new Speech(); // 敵人說話的字
    this.pingWheel = null; // 按住中鍵時的選單（由 main 每幀設定）
    this.otHit = new Map(); // 加班回合：誰剛被打到（頭像閃紅）：id → 第幾幀
    this.otTexts = []; // 加班回合：地上跳的字（餅是畫的）
  }

  applySettings(s) {
    Object.assign(this.settings, s);
    this.fx.settings = this.settings;
  }

  setWorld(world) {
    this.world = world;
    this.chunks.clear();
    // 火車模式（0.76）：整張地圖先畫成一張大圖（render/trainart.js）；窗戶的木板另外畫（直的牆上是橫的木板）
    this.trainArt = world.mapDef?.train ? buildTrainArt(world) : null;
    this.trainVert = new Set((world.mapDef?.train ? world.zm?.windows ?? [] : []).filter((w) => w.dx !== 0).map((w) => w.y * world.map.w + w.x));
    this.trainSteel = new Set((world.mapDef?.train ? world.zm?.windows ?? [] : []).filter((w) => w.steel).map((w) => w.y * world.map.w + w.x)); // 0.96 駕駛室的鐵門
    this.driveScroll = null; // 0.78 開車：地面捲了多少像素（每一幀照速度往前推，再慢慢對齊房主送來的路程）
    if (this.trainArt && !this.trainArt.ground) {
      // 在站上：閒的時候先把開車的地面畫好
      const H = world.map.h * TILE;
      const idle = globalThis.requestIdleCallback ?? ((fn) => setTimeout(fn, 4000));
      idle(() => prewarmDriveGround(H), { timeout: 8000 });
    }
    this.trainPuffs = []; // 0.78 開車：車頭冒的煙
    this.spikeSeen = []; // 1.31.4 尖刺護欄：上一幀每一扇窗還剩多少（變少了：刺到殭屍，晃一下）
    this.spikeJab = [];
    this.puffT = 0;
    this.look = { x: 0, y: 0 };
    this.fx.reset();
    this.pings.reset();
    this.speech.reset();
    this.craneDrops = []; // 1.42.0 換站：吊車砸下來的貨櫃、警報、影子清掉
    this.carAlarms = [];
    this.craneWarn = null;
    this.otHit.clear();
    this.otTexts = [];
    this.view = null;
  }

  screenToWorld(sx, sy) {
    return { x: (sx + this.ox) / TILE, y: (sy + this.oy) / TILE };
  }

  handleEvents(events) {
    this.fx.handle(events, this.world, (x, y) => this.isVisible(x, y));
    // 角色的小動作（開槍往後縮、中彈閃白）、槍口的火光和爆炸照亮地面（0.49）
    const now = performance.now();
    for (const ev of events) {
      if (ev.type === 'muzzle') {
        if (ev.id > 0) this.animState(ev.id).kickAt = now;
        const quiet = ev.sup || ev.bow || (Number.isFinite(ev.noise) && ev.noise <= QUIET_SHOT); // 消音的槍、弓：沒有火光（和 effects.js 一樣）
        if (!quiet && Number.isFinite(ev.x) && Number.isFinite(ev.y)) this.lights.push({ x: ev.x, y: ev.y, t: now, dur: 70, r: 3.2, a: 0.45 });
      } else if (ev.type === 'hit' && ev.id > 0 && !ev.fire) this.animState(ev.id).hitAt = now;
      else if (ev.type === 'tmhit' && ev.id > 0 && !ev.pred) Object.assign(this.animState(ev.id), { tmHitAt: now, tmFl: ev.fl, tmAng: ev.ang, tmSide: ev.side });
      else if (ev.type === 'explode' && Number.isFinite(ev.x) && Number.isFinite(ev.y)) this.lights.push({ x: ev.x, y: ev.y, t: now, dur: 320, r: Math.max(3, Math.min(10, (ev.radius ?? 3) * 1.5)), a: 0.75 });
      else if (ev.type === 'tcaralarm') (this.carAlarms ??= []).push({ x: ev.x, y: ev.y, w: ev.w, h: ev.h, until: now + MAPFX.alarm.dur * 1000 }); // 1.42.0
      else if (ev.type === 'tcrane') this.craneWarn = { x: ev.x, y: ev.y, t0: now, until: now + ev.t * 1000 }; // 1.42.0
      else if (ev.type === 'tturretOff' && !ev.on && this.lureMarks?.length) this.lureMarks = this.lureMarks.filter((m) => Math.hypot(m.hx - ev.x, m.hy - ev.y) > 0.2); // 1.48.1 審查：誘餌喇叭關掉了：聲波也停
      else if (ev.type === 'tlure' && (this.lureMarks ??= []).length < 8) this.lureMarks.push({ x: ev.x, y: ev.y, hx: ev.hx, hy: ev.hy, t0: now, until: now + ev.t * 1000 }); // 1.47.0 誘餌喇叭
      else if (ev.type === 'tmortar' && (this.mortarMarks ??= []).length < 16) this.mortarMarks.push({ x: ev.x, y: ev.y, r: ev.r || 3, t0: now, until: now + ev.t * 1000 }); // 1.44.0 迫擊砲的落點
      else if (ev.type === 'tcranedrop') {
        (this.craneDrops ??= []).push({ x: ev.x, y: ev.y });
        this.craneWarn = null;
      } else if (ev.type === 'troof' && (this.roofWalk ??= []).length < 12) this.roofWalk.push({ x: ev.x, y: ev.y, tx: ev.tx, ty: ev.ty, t: Math.min(10, ev.t), t0: now }); // 1.10.0 車頂的殭屍
    }
    if (this.lights.length > 48) this.lights.splice(0, this.lights.length - 48);
    this.pings.handle(events, this.world);
    this.speech.handle(events, this.world, (x, y) => this.isVisible(x, y));
    if (!this.world.zm) return;
    for (const ev of events) {
      if (ev.type === 'hit' && ENEMIES[this.world.byId.get(ev.id)?.type]?.ot) this.otHit.set(ev.id, this.frame);
      else if (ev.type === 'zotPie') this.otTexts.push({ x: ev.x, y: ev.y, text: '餅是畫的', age: 0, life: 1.8, color: '#f0c860' });
    }
    if (this.otHit.size > 64) this.otHit.clear();
    if (this.otTexts.length > 12) this.otTexts.splice(0, this.otTexts.length - 12);
  }

  // own：只算自己的視野（不算下水道裡隊友的燈照到的地方）
  isVisible(x, y, own = false) {
    const v = this.view;
    if (!v) return false;
    if (v.day) {
      // 1.31.3 火車模式的白天：外面全亮，別的室內看不到（煙照樣擋）
      if (v.day.some((r) => x >= r.x0 && x < r.x1 && y >= r.y0 && y < r.y1)) return false;
      const sm = this.world.smokes;
      return !(sm && sm.length && Math.hypot(x - v.px, y - v.py) > VISION.nearRadius && smokeBlocks(this.world, v.px, v.py, x, y));
    }
    const mine = inViewShape(v.px, v.py, v.pa, v.half, v.range, VISION.nearRadius, x, y) && pointInPolygon(v.vis.points, v.vis.count, x, y);
    if (!mine && (own || !this.litByMate(x, y))) return false;
    // 煙後面、煙裡面：看不到（貼身的除外）
    const sm = this.world.smokes;
    return !(sm && sm.length && Math.hypot(x - v.px, y - v.py) > VISION.nearRadius && smokeBlocks(this.world, v.px, v.py, x, y));
  }

  // 下水道（0.63）：隊友的燈照到、自己也看得到（沒被牆擋住）的地方
  litByMate(x, y) {
    const L = this.lamps;
    return Boolean(L) && L.list.some((m) => lampLit(m, x, y)) && (L.share || pointInPolygon(L.far.points, L.far.count, x, y));
  }

  // 下水道（0.63）：組隊、合作的隊友開著燈（頭燈、戰術燈）：每一盞燈照得到哪裡，自己這裡看得多遠。沒有就是 null
  // 搶劫模式（0.69）：隊友的視野共享：每個隊友看得到的地方（平常的視野）都算，隔著牆也看得到（share：不用自己也看得到）
  mateLamps(px, py) {
    const world = this.world;
    const me = world.viewer ?? world.player;
    const share = Boolean(world.hs);
    const tunnel = inTunnel(world.zm?.train); // 1.10.0 隧道裡跟晚上一樣
    const night = Boolean(world.zm?.train?.station?.night) || tunnel; // 0.93.3 火車模式的晚上：隊友照得到的地方
    const mates = night && !world.mirror && !world.mates?.length ? world.players.filter((o) => o !== me && !o.dead && !o.result).map((o) => ({ id: o.id, x: o.x, y: o.y, angle: o.angle })) : world.mates;
    // 1.27.0 火車模式的探照燈（亮著的：沒壞、沒關）：晚上、隧道裡照得到的地方
    const beams = night ? (world.zm?.turrets ?? []).filter((k) => k.train && k.kind === 'lamp' && !k.broken && !k.off) : [];
    if ((!mates?.length && !beams.length) || (!share && !night && !inSewer(world, px, py))) return null;
    const list = [];
    let far = 0;
    for (const k of beams) {
      const d = Math.hypot(k.x - px, k.y - py);
      if (d - TLAMP.range > MATE_FAR || !this.onScreen(k.x, k.y, TLAMP.range)) continue;
      far = Math.max(far, Math.min(MATE_FAR, d + TLAMP.range));
      list.push({ id: `lamp${k.id}`, x: k.x, y: k.y, angle: k.angle, range: TLAMP.range, half: TLAMP.half });
    }
    for (const m of mates ?? []) {
      if (m.id === me?.id) continue;
      if (night) {
        // 隊友在晚上看得到的範圍（拿著火把照得遠一點），自己這裡沒被牆擋住就看得到
        const e = world.byId.get(m.id);
        const x = e && !e.dead ? lerp(e.px, e.x, this.alpha) : m.x;
        const y = e && !e.dead ? lerp(e.py, e.y, this.alpha) : m.y;
        const angle = e && !e.dead ? lerpAngle(e.pangle, e.angle, this.alpha) : m.angle;
        const torch = Boolean(e && e.slot === 2 && MELEE[e.melee?.id]?.light);
        const range = VISION.range * (tunnel ? tunnelView(world, torch) : nightView(world, torch)); // 0.99 瞭望車廂：遠一點；1.10.0 隧道
        const d = Math.hypot(x - px, y - py);
        if (d - range > MATE_FAR || !this.onScreen(x, y, range)) continue;
        far = Math.max(far, Math.min(MATE_FAR, d + range));
        list.push({ id: m.id, x, y, angle, range, half: (VISION.coneDeg * Math.PI) / 360 });
        continue;
      }
      if (share) {
        const e = world.byId.get(m.id);
        const x = e && !e.dead ? lerp(e.px, e.x, this.alpha) : m.x;
        const y = e && !e.dead ? lerp(e.py, e.y, this.alpha) : m.y;
        if (!this.onScreen(x, y, VISION.range)) continue;
        list.push({ id: m.id, x, y, angle: e && !e.dead ? lerpAngle(e.pangle, e.angle, this.alpha) : m.angle, range: VISION.range, half: (VISION.coneDeg * Math.PI) / 360 });
        continue;
      }
      if (!m.lamp || !inSewer(world, m.x, m.y)) continue;
      // 看得到的隊友：用畫面上的位置、面向（和畫他的一樣）；看不到的用小地圖的位置
      const e = world.byId.get(m.id);
      const x = e && !e.dead ? lerp(e.px, e.x, this.alpha) : m.x;
      const y = e && !e.dead ? lerp(e.py, e.y, this.alpha) : m.y;
      const angle = e && !e.dead ? lerpAngle(e.pangle, e.angle, this.alpha) : m.angle;
      const range = VISION.range * m.lamp.view * sewerView(world, 'lamp');
      const d = Math.hypot(x - px, y - py);
      if (d - range > MATE_FAR) continue;
      if (!this.onScreen(x, y, range)) continue;
      far = Math.max(far, Math.min(MATE_FAR, d + range));
      list.push({ id: m.id, x, y, angle, range, half: (VISION.coneDeg * m.lamp.cone * Math.PI) / 360 });
    }
    if (!list.length) return null;
    const t0 = performance.now();
    const rev = world.map.rev;
    const cache = (this.lampCache ??= new Map());
    if (cache.size > 16) cache.clear();
    for (const m of list) {
      const key = `${m.id}|${Math.round(m.x * 4)}|${Math.round(m.y * 4)}|${m.range.toFixed(2)}|${rev}`; // 1.48.2 全面審查：1/4 格才重算（之前 1/8 格：走路幾乎每兩格畫面就重算一次）
      let c = cache.get(m.id);
      if (!c || c.key !== key) cache.set(m.id, (c = { key, vis: computeVisibility(world.map, Math.round(m.x * 4) / 4, Math.round(m.y * 4) / 4, m.range) }));
      m.vis = c.vis;
    }
    if (share) return { list, far: null, share: true };
    const fkey = `${Math.round(px * 8)}|${Math.round(py * 8)}|${Math.ceil(far)}|${rev}`;
    if (this.farCache?.key !== fkey) this.farCache = { key: fkey, vis: computeVisibility(world.map, Math.round(px * 8) / 8, Math.round(py * 8) / 8, Math.ceil(far)) };
    this.stats.visMs += (performance.now() - t0) * 0.1; // 除錯畫面的視線時間也算進去
    return { list, far: this.farCache.vis };
  }

  // 這個圓（格）有沒有碰到畫面
  onScreen(x, y, r) {
    const R = r * TILE;
    const sx = x * TILE - this.ox;
    const sy = y * TILE - this.oy;
    return sx + R >= 0 && sy + R >= 0 && sx - R <= VIEW_W && sy - R <= VIEW_H;
  }

  // 活著的角色（at：畫面上的位置、面向）
  drawLiving(e, at) {
    const ctx = this.ctx;
    const v = this.view;
    const train = Boolean(this.world.zm?.train);
    if (train && e.horde) {
      const dv = downView(e, this.world);
      if (dv && dv.left > 0) return this.drawDownZombie(e, at, dv);
    }
    if (e.vanish) ctx.globalAlpha = 0.14; // 瘋院長、霧之母消失在霧裡：只看得到一點影子
    if (e.cloaked) ctx.globalAlpha = this.cloakAlpha(e, v.px, v.py); // 隱形屍：幾乎看不見
    const tmScale = train ? this.tmScaleOf(e) : 1; // 0.93 火車模式的近戰：往下劈、砸地舉起來（大一點）、殭屍爬起來（小一點）
    this.drawCharacter(this.soldierSprite(e, lookOf(e, this.world)), ...at, !e.vanish && !e.cloaked, (e.leapS?.phase === 'air' ? 1.3 : e.type === 'hdozer' ? 1.25 : 1) * tmScale, e); // 跳屍在空中、推土機（0.67）：畫大一點
    ctx.globalAlpha = 1;
    if (COP_GEAR.has(e.type)) this.drawCopGear(e, ...at); // 0.67 特殊警察：盾牌、夜視鏡、電擊槍
    if (ENEMIES[e.type]?.ot) this.drawFace(e, ...at); // 加班回合：頭是照片
    if (e.burn) this.drawBurning(...at); // 身上著火
    if (e.spitW) this.drawSpitting(...at); // 吐酸屍準備吐：嘴邊發綠光
    if (train && e.horde && zapOn(e, this.world) && this.frame % 3 === 0) drawZap(ctx, at[0], at[1]); // 被電擊棍電到
  }

  // 0.93 火車模式的近戰：拿著近戰的人的動作；殭屍被打往後仰、退一點、爬起來。回傳 { dx, dy, ang, scale }（沒有就照原本的畫）
  tmPoseOf(e, a) {
    if (!this.world.zm?.train) return null;
    const now = performance.now();
    if (e.kind === 'player') {
      const s = this.animState(e.id);
      const ps = tmPose(e, a);
      if (!ps) {
        s.tmRot = NaN;
        s.tmPose = null;
        return null;
      }
      const dt = Math.min(0.1, Math.max(0, (now - (s.tmT ?? now)) / 1000));
      s.tmT = now;
      if (ps.snap || !Number.isFinite(s.tmRot)) s.tmRot = ps.rot;
      else s.tmRot += (ps.rot - s.tmRot) * (1 - Math.exp(-28 * dt)); // 不是在揮的時候：動作平滑一點
      s.tmPose = { dx: Math.cos(ps.base) * ps.fwd + ps.jx, dy: Math.sin(ps.base) * ps.fwd + ps.jy, ang: ps.base + s.tmRot, scale: ps.scale, f: this.frame };
      return s.tmPose;
    }
    if (!e.horde) return null;
    const s = this.anims.get(e.id);
    let dx = 0;
    let dy = 0;
    let ang = a;
    let scale = 1;
    if (s && s.tmHitAt && s.tmFl > 0) {
      const k = 1 - (now - s.tmHitAt) / 1000 / s.tmFl;
      if (k > 0) {
        ang += (s.tmSide || 1) * 0.38 * k;
        dx = Math.cos(s.tmAng) * 2.5 * k;
        dy = Math.sin(s.tmAng) * 2.5 * k;
      }
    }
    const dv = downView(e, this.world);
    if (dv && dv.left <= 0) scale = 0.86 + 0.14 * (1 - dv.up / TM_MELEE.getUp);
    if (s) s.tmPose = { scale, f: this.frame };
    if (!dx && !dy && ang === a && scale === 1) return null;
    return { dx, dy, ang, scale };
  }

  tmScaleOf(e) {
    const s = this.anims.get(e.id)?.tmPose;
    return s && s.f === this.frame ? s.scale : 1;
  }

  // 被打倒在地的殭屍：屍體的圖（亮一點：還活著）、偶爾抽一下、頭上轉圈的星星
  drawDownZombie(e, at, dv) {
    const ctx = this.ctx;
    const body = this.sprites.corpse[lookOf(e, this.world)] ?? this.sprites.corpse.zombie;
    ctx.save();
    ctx.translate(Math.round(at[0]), Math.round(at[1]));
    ctx.rotate(dv.a + Math.sin(this.frame * 0.6 + e.id) * 0.03);
    ctx.drawImage(body, -(body.cx ?? 13), -(body.cy ?? 13));
    ctx.globalAlpha = Math.max(0.22, this.animOf(e).flash);
    ctx.drawImage(this.whiteOf(body), -(body.cx ?? 13), -(body.cy ?? 13));
    ctx.restore();
    drawDownStars(ctx, at[0], at[1], dv.a, this.frame);
  }

  // 搶劫模式的特殊警察（0.67）：盾牌特警拿著一面盾牌（前面）、隱形人的綠色夜視鏡、電擊特警舉槍時槍口的藍色電光
  drawCopGear(e, x, y, a) {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(Math.round(x), Math.round(y));
    ctx.rotate(a);
    if (e.type === 'hshield' || e.type === 'zriot') {
      ctx.fillStyle = '#1e242c';
      ctx.fillRect(5, -9, 4, 18);
      ctx.fillStyle = '#8a9aaa';
      ctx.fillRect(8, -9, 1, 18);
      ctx.fillStyle = '#8ac0e0';
      ctx.fillRect(8, -3, 1, 4); // 小窗
      ctx.fillStyle = '#e8e8e8';
      ctx.fillRect(6, 3, 2, 4); // POLICE 的白字
    } else if (e.type === 'hcloaker') {
      const glow = 0.75 + 0.25 * Math.sin(this.frame * 0.2 + e.id);
      ctx.fillStyle = `rgba(90,255,120,${glow.toFixed(3)})`;
      ctx.fillRect(2, -2, 2, 1);
      ctx.fillRect(2, 1, 2, 1);
    } else if (e.type === 'htaser' && e.tase && this.frame % 6 < 4) {
      ctx.fillStyle = '#9ad8ff';
      ctx.fillRect(9, -1, 2, 2);
    }
    ctx.restore();
  }

  // 電擊特警電著人（0.67）：一條一直跳的藍色電線（蓋在黑暗上面）
  drawTasers(ox, oy) {
    const ctx = this.ctx;
    const world = this.world;
    for (const e of world.entities) {
      if (e.dead || e.tase?.phase !== 'zap') continue;
      const t = world.byId.get(e.tase.id);
      if (!t || t.dead) continue;
      const x0 = e.x * TILE - ox;
      const y0 = e.y * TILE - oy;
      const x1 = t.x * TILE - ox;
      const y1 = t.y * TILE - oy;
      ctx.strokeStyle = this.frame % 4 < 2 ? '#bfe6ff' : '#5ab0ff';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      for (let i = 1; i < 6; i++) {
        const f = i / 6;
        ctx.lineTo(x0 + (x1 - x0) * f + Math.sin(this.frame * 1.7 + i * 2.3) * 2, y0 + (y1 - y0) * f + Math.cos(this.frame * 1.3 + i * 1.9) * 2);
      }
      ctx.lineTo(x1, y1);
      ctx.stroke();
      ctx.fillStyle = 'rgba(150,210,255,0.35)';
      ctx.beginPath();
      ctx.arc(x1, y1, 6 + (this.frame % 3), 0, TAU);
      ctx.fill();
    }
  }

  // 下水道（0.63）：自己視野外、隊友的燈照到的人、屍體、地上的袋子（每個只畫在照到它的第一盞燈裡），還有丟出去的東西
  drawMateLit(npcs, pos, alpha, ox, oy) {
    const L = this.lamps;
    const ctx = this.ctx;
    const lit = (x, y) => !this.isVisible(x, y, true) && this.litByMate(x, y);
    const left = new Set(npcs.filter((e) => lit(e.x, e.y)));
    const bags = new Set(this.world.containers.filter((c) => c.kind === 'pile' && lit(c.x, c.y)));
    const thrown = this.world.throwables?.length > 0;
    for (const m of L.list) {
      if (!left.size && !bags.size && !thrown) return;
      const here = [...left].filter((e) => lampLit(m, e.x, e.y));
      const sacks = [...bags].filter((c) => lampLit(m, c.x, c.y));
      if (!here.length && !sacks.length && !thrown) continue;
      for (const e of here) left.delete(e);
      for (const c of sacks) bags.delete(c);
      ctx.save();
      try {
        if (!L.share) {
          this.polygonPath(ctx, L.far, ox, oy);
          ctx.clip();
        }
        this.polygonPath(ctx, m.vis, ox, oy);
        ctx.clip();
        this.viewShapePath(ctx, m.x * TILE - ox, m.y * TILE - oy, m.angle, m.half, m.range, MATE_GLOW);
        ctx.clip();
        for (const c of sacks) ctx.drawImage(this.sprites.sack, Math.round(c.x * TILE - ox) - 6, Math.round(c.y * TILE - oy) - 6);
        for (const e of here) if (e.dead && !e.bagged) this.drawDead(e, lookOf(e, this.world), ox, oy);
        for (const e of here) if (!e.dead) this.drawLiving(e, pos(e));
        if (thrown) this.drawThrowables(alpha, ox, oy);
      } finally {
        ctx.restore();
      }
    }
  }

  // 下水道（0.63）：隊友的燈在黑暗裡挖出亮的地方（只有自己看得到的部分），照到的牆面也亮起來
  cutMateLamps(d, ox, oy) {
    const L = this.lamps;
    for (const m of L.list) {
      const mx = m.x * TILE - ox;
      const my = m.y * TILE - oy;
      d.save();
      if (!L.share) {
        this.polygonPath(d, L.far, ox, oy);
        d.clip();
      }
      this.polygonPath(d, m.vis, ox, oy);
      d.clip();
      const g = d.createRadialGradient(mx, my, 0, mx, my, m.range * TILE);
      g.addColorStop(0, 'rgba(0,0,0,0.95)');
      g.addColorStop(0.6, 'rgba(0,0,0,0.85)');
      g.addColorStop(1, `rgba(0,0,0,${L.share ? LIGHT.heistEdge : LIGHT.edgeKeep})`);
      d.fillStyle = g;
      this.viewShapePath(d, mx, my, m.angle, m.half, m.range, MATE_GLOW);
      d.fill();
      d.restore();
    }
    const map = this.world.map;
    const w = map.w;
    const { px, py } = this.view;
    d.fillStyle = `rgba(0,0,0,${(LIGHT.wallLit * 0.75).toFixed(3)})`;
    if (L.share) { // 搶劫模式：隊友看得到的牆面（不管自己看不看得到）
      for (const m of L.list) {
        const hits = m.vis.hits;
        for (let i = 0; i < hits.length; i += 2) if (inViewShape(m.x, m.y, m.angle, m.half + 0.1, m.range + 1, MATE_GLOW + 0.8, hits[i] + 0.5, hits[i + 1] + 0.5)) d.fillRect(hits[i] * TILE - ox, hits[i + 1] * TILE - oy, TILE, TILE);
      }
      return;
    }
    const seen = new Set();
    for (let i = 0; i < L.far.hits.length; i += 2) seen.add(L.far.hits[i + 1] * w + L.far.hits[i]);
    for (const m of L.list) {
      const hits = m.vis.hits;
      for (let i = 0; i < hits.length; i += 2) {
        const tx = hits[i];
        const ty = hits[i + 1];
        if (!seen.has(ty * w + tx) || !inViewShape(m.x, m.y, m.angle, m.half + 0.1, m.range + 1, MATE_GLOW + 0.8, tx + 0.5, ty + 0.5)) continue;
        // 這一格朝向自己的那一面（離自己最近的邊外面一點點）燈照不照得到
        const qx = Math.min(tx + 1, Math.max(tx, px));
        const qy = Math.min(ty + 1, Math.max(ty, py));
        if (!lineClear(map, OPAQUE, m.x, m.y, qx + Math.sign(px - qx) * 0.05, qy + Math.sign(py - qy) * 0.05)) continue;
        d.fillRect(tx * TILE - ox, ty * TILE - oy, TILE, TILE);
      }
    }
  }

  // 貼身範圍內，躲在灌木裡的人也看得到（和 NPC 的規則一樣）
  isNearRevealed(e, px, py) {
    return Math.hypot(e.x - px, e.y - py) <= VISION.nearRadius && lineClear(this.world.map, OPAQUE_NO_BUSH, px, py, e.x, e.y);
  }

  render(alpha, frameDt, mouse, debug) {
    const world = this.world;
    const map = world.map;
    const p = world.viewer ?? world.player; // 觀戰中：跟著正在看的人
    const ctx = this.ctx;
    const fx = this.fx;
    this.frame++;
    this.now = performance.now();
    this.alpha = alpha;
    if (this.frame % 600 === 0 && this.anims.size > 200) for (const id of this.anims.keys()) if (!world.byId.has(id)) this.anims.delete(id);

    for (const i of map.changes) this.invalidateTile(i % map.w, Math.floor(i / map.w));
    map.changes.length = 0;

    const px = lerp(p.px, p.x, alpha);
    const py = lerp(p.py, p.y, alpha);
    const pa = lerpAngle(p.pangle, p.angle, alpha);

    // 手上的槍（配件：狙擊鏡瞄準時看得更遠、戰術燈平常看得更遠更寬）
    const gun = currentWeapon(p)?.def ?? null;
    const scope = p.aiming ? gun?.aimRangeMul ?? 1 : 1;

    // 鏡頭：以玩家為中心，往滑鼠方向偏移（瞄準時偏更多；狙擊鏡再更多）
    let tx = 0;
    let ty = 0;
    if (mouse.inside) {
      // 滑鼠座標已經限制在畫面範圍內（見 input.js）
      const k = p.aiming ? CAMERA.aimLookAhead : CAMERA.lookAhead;
      const max = (p.aiming ? CAMERA.aimMaxOffset : CAMERA.maxOffset) * scope;
      tx = ((mouse.x - VIEW_W / 2) / TILE) * k;
      ty = ((mouse.y - VIEW_H / 2) / TILE) * k;
      const len = Math.hypot(tx, ty);
      if (len > max) {
        tx *= max / len;
        ty *= max / len;
      }
      // 自己一定留在畫面裡（離邊緣至少 24 像素）
      const mx = (VIEW_W / 2 - 24) / TILE;
      const my = (VIEW_H / 2 - 24) / TILE;
      tx = Math.max(-mx, Math.min(mx, tx));
      ty = Math.max(-my, Math.min(my, ty));
    }
    const s = 1 - Math.exp(-CAMERA.smooth * frameDt);
    this.look.x += (tx - this.look.x) * s;
    this.look.y += (ty - this.look.y) * s;
    // 玩家位置和鏡頭偏移分開取整數，玩家在畫面上才不會抖動 1 像素；開槍時鏡頭輕微後座
    const ox = Math.round(px * TILE) + Math.round(this.look.x * TILE + fx.kick.x + fx.shake.x) - VIEW_W / 2;
    const oy = Math.round(py * TILE) + Math.round(this.look.y * TILE + fx.kick.y + fx.shake.y) - VIEW_H / 2;
    this.ox = ox;
    this.oy = oy;

    // 1) 地面與牆
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    if (this.trainArt?.ground) this.drawDriveGround(ox, oy, frameDt); // 0.78 火車模式開車：往後捲的地面（火車畫在上面的區塊裡）
    const cs = CHUNK * TILE;
    for (let cy = Math.floor(oy / cs); cy <= Math.floor((oy + VIEW_H) / cs); cy++) {
      for (let cx = Math.floor(ox / cs); cx <= Math.floor((ox + VIEW_W) / cs); cx++) {
        if (cx < 0 || cy < 0 || cx * CHUNK >= map.w || cy * CHUNK >= map.h) continue;
        ctx.drawImage(this.getChunk(cx, cy), cx * cs - ox, cy * cs - oy);
      }
    }
    fx.drawDecals(ctx, ox, oy, this.driveDecals(world)); // 1.31.4 開車：火車外面的血跡跟著地面往後捲
    this.drawExtracts(ox, oy);
    if (world.zm?.train && this.trainArt) this.drawFrontMount(ox, oy); // 1.46.0 車頭前面的砲塔座（底座、駕駛室的操作盤；畫在砲塔下面）
    this.drawZombieBits(ox, oy);
    if (world.zm?.train && this.trainArt) this.drawWindowUpgrades(ox, oy); // 0.97 機廠升級過的窗戶
    if (world.zm?.train) this.drawSpikes(ox, oy); // 1.27.0 窗外的尖刺護欄
    if (world.zm?.train) this.drawCabDoor(ox, oy); // 1.31.5 鍋爐房前面的安全門
    if (world.zm?.train) this.drawBraces(ox, oy); // 1.32.1 臨時加固板
    if (world.zm?.train) this.drawNailTraps(ox, oy); // 1.32.1 釘板陷阱
    if (world.zm?.train) this.drawXTraps(ox, oy); // 1.48.0 拒馬、詭雷、油桶、窗外的通電鐵網
    if (world.zm?.train?.lootMap) this.drawMapFx(ox, oy, world); // 1.42.0 漲潮、吊車、汽車警報
    if (world.zm?.train) this.drawCabTools(ox, oy); // 1.28.0 駕駛室的汽笛拉繩、蒸汽閥門
    if (world.zm?.train?.lootMap && ((world.player?.tfin ?? 0) & 4)) this.drawEmptyBoxes(ox, oy, false); // 1.16.0 眼尖：空的箱子變暗（叉畫在黑暗上面）
    this.drawHeistBits(ox, oy); // 搶劫模式（0.64）：車旁邊、地上的袋子、鑽頭、部署物、子彈盒、門禁卡
    this.drawFires(ox, oy); // 汽油彈的火：地面上（角色站在火裡；看不到的地方被黑暗蓋住）

    // 2) 視線
    // 安全屋：自己家裡整間都看得到（沒有視野錐）；測試房間的「全亮」也是
    const open = world.safehouse || world.test?.see;
    const narrow = open ? 1 : stimMul(p, 'view'); // 專注針的副作用：視野變窄
    const lf = lightFx(p); // 手上的戰術燈、頭盔的頭燈（取比較大的）
    const range = (open ? 30 : p.aiming ? VISION.aimRange * scope : VISION.range * lf.view) * this.specialView() * narrow; // 濃霧、停電、下水道：看得比較近
    const half = open ? Math.PI : ((p.aiming ? VISION.aimConeDeg : VISION.coneDeg * lf.cone) * Math.PI * narrow) / 360;
    const t0 = performance.now();
    const vis = computeVisibility(map, px, py, range);
    this.stats.visMs = this.stats.visMs * 0.9 + (performance.now() - t0) * 0.1;
    this.stats.rays = vis.count;
    const sx = px * TILE - ox;
    const sy = py * TILE - oy;
    // 1.31.3 火車模式的白天：沒有扇形，外面全亮；day 是看不到的室內（不是自己那一間）
    const day = !open && trainDay(world) ? hiddenRects(world, px, py) : null;
    this.view = { px, py, pa, half, range, vis, day };
    this.lamps = this.mateLamps(px, py); // 下水道（0.63）：隊友的燈

    // 3) 其他角色與彈道：只畫在「看得到」的範圍內，視野外的人直接消失
    // 敵人和別的玩家（區網連線時）
    // 煙霧後面（或裡面）的人看不到（貼身的除外）
    const veiled = (e) => world.smokes && world.smokes.length > 0 && Math.hypot(e.x - px, e.y - py) > VISION.nearRadius && smokeBlocks(world, px, py, e.x, e.y);
    const npcs = world.entities.filter((e) => e !== p && (e.kind === 'npc' || e.kind === 'player' || e.kind === 'merchant') && !veiled(e));
    const pos = (e) => {
      const a = lerpAngle(e.pangle, e.angle, alpha);
      const lunge = this.biteOffset(e);
      const x = lerp(e.px, e.x, alpha) * TILE - ox + Math.cos(a) * lunge;
      const y = lerp(e.py, e.y, alpha) * TILE - oy + Math.sin(a) * lunge;
      const tp = this.tmPoseOf(e, a); // 0.93 火車模式的近戰：揮、戳、劈、推、蓄力；殭屍被打往後仰、爬起來
      if (tp) return [x + tp.dx, y + tp.dy, tp.ang];
      return [x, y, a + this.swingAngle(e)];
    };
    const train = Boolean(world.zm?.train);
    ctx.save();
    // 中間出錯（例如收到壞掉的資料）也一定要還原裁切，不然之後每一幀都畫壞
    try {
      if (day) {
        // 1.31.3 白天：整個畫面，挖掉看不到的室內
        ctx.beginPath();
        ctx.rect(0, 0, VIEW_W, VIEW_H);
        for (const r of day) ctx.rect(r.x0 * TILE - ox, r.y0 * TILE - oy, (r.x1 - r.x0) * TILE, (r.y1 - r.y0) * TILE);
        ctx.clip('evenodd');
      } else {
        this.polygonPath(ctx, vis, ox, oy);
        ctx.clip();
        this.viewShapePath(ctx, sx, sy, pa, half, range, VISION.nearRadius);
        ctx.clip();
      }
      for (const e of npcs) if (e.dead && !e.bagged) this.drawDead(e, lookOf(e, this.world), ox, oy); // 0.75 裝進屍袋的不畫
      for (const c of world.containers) {
        if (c.kind === 'pile') ctx.drawImage(this.sprites.sack, Math.round(c.x * TILE - ox) - 6, Math.round(c.y * TILE - oy) - 6);
      }
      for (const e of world.entities) if (e.kind === 'target') this.drawRangeTarget(e, ox, oy);
      for (const e of npcs) {
        if (e.dead) continue;
        this.drawLiving(e, pos(e));
        if (train && e.kind === 'player') {
          // 隊友正在劃過去的刀光、蓄滿了的圈
          const cx = lerp(e.px, e.x, alpha) * TILE - ox;
          const cy = lerp(e.py, e.y, alpha) * TILE - oy;
          drawLiveSmear(ctx, e, cx, cy);
          drawChargeUi(ctx, e, cx, cy, this.frame, false);
        }
      }
      this.drawThrowables(alpha, ox, oy);
      fx.drawInView(ctx, ox, oy);
    } finally {
      ctx.restore();
    }
    if (this.lamps) this.drawMateLit(npcs, pos, alpha, ox, oy); // 下水道（0.63）：隊友的燈照到的人
    // 貼身的人就算躲在灌木裡也看得到
    const shown = [];
    for (const e of npcs) {
      if (e.dead) continue;
      if (e.cloaked) {
        // 隱形屍：不算看得到（紅外線穿過去）；貼身躲在灌木裡也只畫淡淡的輪廓
        if (!this.isVisible(e.x, e.y) && this.isNearRevealed(e, px, py)) {
          ctx.globalAlpha = this.cloakAlpha(e, px, py);
          this.drawCharacter(this.soldierSprite(e, lookOf(e, this.world)), ...pos(e), false, 1, e);
          ctx.globalAlpha = 1;
        }
        continue;
      }
      if (this.isVisible(e.x, e.y)) shown.push(e);
      else if (this.isNearRevealed(e, px, py)) {
        const at = pos(e);
        this.drawCharacter(this.soldierSprite(e, lookOf(e, this.world)), ...at, true, 1, e);
        if (ENEMIES[e.type]?.ot) this.drawFace(e, ...at);
        if (e.burn) this.drawBurning(at[0], at[1]); // 貼身躲在灌木裡也看得到身上的火
        shown.push(e);
      }
    }

    // 4) 自己
    if (p.dead) this.drawDead(p, `pc${colorOf(p.color)}`, ox, oy);
    else {
      const tp = this.tmPoseOf(p, pa); // 0.93 火車模式的近戰
      if (tp) this.drawCharacter(this.soldierSprite(p, `pc${colorOf(p.color)}`), sx + tp.dx, sy + tp.dy, tp.ang, true, tp.scale, p);
      else this.drawCharacter(this.soldierSprite(p, `pc${colorOf(p.color)}`), sx, sy, pa + this.swingAngle(p), true, 1, p); // 自己：自己的顏色（單人是綠色）
      if (p.burn) this.drawBurning(sx, sy);
      this.drawMeleeReach(p, sx, sy, p.tm?.act?.kind === 'attack' && Number.isFinite(p.tm.act.a0) && p.tm.act.t >= p.tm.act.windup ? p.tm.act.a0 : pa);
      if (train) {
        drawLiveSmear(ctx, p, sx, sy);
        drawChargeUi(ctx, p, sx, sy, this.frame, true);
      }
    }

    // 倒地的人（合作模式）：腳下一圈紅色，被扶的時候變綠
    for (const e of [p, ...shown]) if (e && e.kind === 'player' && e.downed && !e.dead) this.drawDowned(e, ox, oy);
    // 被纏人屍抓住的人（殭屍模式）：腳下一圈紫色，一直閃
    for (const e of [p, ...shown]) if (e && e.kind === 'player' && e.pinned && !e.dead) this.drawPinned(e, ox, oy);
    for (const e of [p, ...shown]) if (e && e.kind === 'player' && e.hooked && !e.dead) this.drawPinned(e, ox, oy, '255,150,60'); // 被勾人屍勾住：橘色
    if (world.hs) this.drawCarried([p, ...shown], (e) => (e === p ? [sx, sy, pa] : pos(e))); // 搶劫模式：背在身上的贓款袋
    if (world.hs) this.drawHeistPeople([p, ...shown], (e) => (e === p ? [sx, sy, pa] : pos(e))); // 面具、綁起來的平民

    // 5) 樹與灌木（會蓋住角色邊緣，所以後畫），然後是煙霧（蓋住煙裡面、後面的人）
    this.drawFoliage(ox, oy, px, py);
    this.drawSmoke(ox, oy);
    if (this.mortarMarks?.length) this.drawMortarMarks(ox, oy); // 1.44.0 迫擊砲的落點（紅圈）
    if (this.lureMarks?.length) this.drawLureMarks(ox, oy); // 1.47.0 誘餌喇叭響的那一點（一圈一圈的聲波）
    if (world.zm?.train?.misty) this.drawTrainMist(ox, oy); // 0.77 火車模式：被霧追上的那一站

    // 6) 黑暗
    if (world.hs) this.drawHeistShade(ox, oy); // 0.74 搶劫模式的暗處、保全的手電筒
    this.drawDarkness(vis, px, py, pa, half, range, ox, oy);
    if (this.trainArt?.ground) this.drawTrainSmoke(ox, oy, frameDt); // 0.78 火車模式開車：車頭的煙往後飄（在天上：黑暗蓋不住）
    if (world.zm?.train) this.drawRoofWalkers(ox, oy); // 1.10.0 車頂的殭屍（1.36.1 審查：停在站上的水鬼也畫；之前只有開車的時候）
    ctx.drawImage(this.dark, 0, 0);
    if (world.zm?.train?.lootMap && ((world.player?.tfin ?? 0) & 4)) this.drawEmptyBoxes(ox, oy, true); // 1.16.0 眼尖：空的箱子的叉（黑暗蓋不住：遠遠就看得出來）
    const viewer = world.viewer ?? p;
    if (!world.viewer && inSewer(world, viewer.x, viewer.y) && lightOf(viewer) === 'nvg') this.drawNightVision(); // 夜視儀（0.60）：綠色的畫面（觀戰中照有燈畫，不畫）
    this.drawOvertime(ox, oy, frameDt);
    this.drawBullets(alpha, ox, oy); // 曳光（0.61）：蓋在黑暗上面（視野外、背後也看得到，隔著牆看不到）
    this.drawHooks(alpha, ox, oy); // 勾人屍的紅線、鐵鍊：蓋在黑暗上面（背後的也看得到，才躲得掉）
    if (world.hs) this.drawTasers(ox, oy); // 0.67 電擊特警的電線
    this.drawSniperLasers(ox, oy); // 狙擊手的紅外線：一樣蓋在黑暗上面（從看不到的地方瞄過來也看得到）
    this.drawHeistOverlay(ox, oy); // 搶劫模式：鑽頭的進度、逃亡車（隔著牆也看得到）
    this.drawMarks(npcs, pos); // 0.72 被標記的敵人（隔著牆也看得到）
    if (world.zm?.train?.loot || world.zm?.train?.rwd || (world.zm?.train?.exit && world.zm.bossBar)) this.drawTrainDoor(ox, oy); // 0.93.3 火車模式：下車的門（1.8.0 獎勵關卡也是；1.12.0 精英站、終點站 Boss 出來的時候也是）
    if (world.zm?.train) this.drawBoilerBar(ox, oy); // 0.96 鍋爐被打了：血條
    if (world.zm?.train) this.drawCabDoorBar(ox, oy); // 1.31.5 安全門被打了：血條
    // 紅外線：只有自己看得到（觀戰時不畫別人的）
    if (p === world.player && !world.viewer && !p.dead && !p.downed && gun?.laser) this.drawLaser(px, py, pa, range, shown, ox, oy);

    // 7) 氛圍：暗角與底片顆粒
    ctx.drawImage(this.sprites.vignette, 0, 0);
    ctx.drawImage(this.sprites.grain[Math.floor(this.frame / 3) % this.sprites.grain.length], 0, 0);
    this.drawOvertimeScreen();

    // 8) 提示：看得到的 NPC 頭上的 ！／？、聲音漣漪、受擊方向
    for (const e of shown) {
      if (e.tally && !e.dead) this.otLabel(`盟友・${FACTIONS[e.tally.f]?.name ?? ''}`, pos(e)[0], pos(e)[1] - 13, FACTIONS[e.tally.f]?.color ?? '#9ad08a'); // 1.39.0
      if (e.tpass && !e.dead) this.passTag(e, pos(e)); // 0.94 乘客：頭上寫是誰（蓋在黑暗上面，不會被視野裁掉）
      const icon = this.npcIcon(e);
      if (icon) {
        const [x, y] = pos(e);
        this.drawIcon(Math.round(x), Math.round(y) - 13, icon);
      }
    }
    // 敵人說話：看得到的人頭上跳字（倒下的人也算：最後一句）
    const talkers = new Map();
    for (const e of shown) talkers.set(e.id, pos(e));
    for (const e of npcs) if (e.dead && this.isVisible(e.x, e.y)) talkers.set(e.id, pos(e));
    this.speech.draw(ctx, ox, oy, talkers);
    fx.drawOverlay(ctx, ox, oy, sx, sy);
    this.pings.draw(ctx, ox, oy, p);
    this.drawBlind(); // 閃光彈：連聲音漣漪、傷害數字都蓋掉（準星還在）

    if (this.target) this.drawTargetMarker(this.target, ox, oy);
    if (debug) this.drawDebug(vis, sx, sy, p, ox, oy);
    if (mouse.inside && !p.dead && !world.viewer) { // 觀戰中不畫準星
      this.drawCrosshair(mouse.x, mouse.y, this.crosshairGap(p));
      fx.drawMarker(ctx, mouse.x, mouse.y);
    }
    this.pings.drawWheel(ctx, this.pingWheel);
    // 特效最後才計時：這一幀剛產生的火光、火花至少會被畫到一次（低幀率也看得到）
    fx.update(frameDt);
    this.pings.update(frameDt);
    this.speech.update(frameDt);
  }

  // 除錯用：把角色、武器、屍體、肉塊的圖放大排出來（網址加 ?autotest&sheet=1；sheet=zombies 只看殭屍模式的殭屍）
  drawSpriteSheet(only = '') {
    const ctx = this.ctx;
    const S = this.sprites;
    ctx.fillStyle = '#3a3d34';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    const z = 2;
    const put = (img, x, y) => ctx.drawImage(img, x, y, img.width * z, img.height * z);
    if (only === 'zombies' || only === 'bosses') {
      // 殭屍模式的殭屍：兩格動作和屍體，放大兩倍
      // only === 'bosses'：只看 Boss
      const list = ['zombie', 'runner', 'crawler', 'bloater', 'spitter', 'armored', 'screamer', 'dog', 'jumper', 'grabber', 'tank', 'shade', 'snagger', 'fireman', 'butcher', 'plague', 'summoner', 'zcop', 'zsoldier', 'zalarm'];
      const bosses = ['giant', 'stitch', 'stitchling', 'burner', 'warden', 'mistmother'];
      (only === 'bosses' ? bosses : list).forEach((k, i) => {
        const x = 8 + (i % (only === 'bosses' ? 3 : 6)) * (only === 'bosses' ? 210 : 104);
        const y = 6 + Math.floor(i / (only === 'bosses' ? 3 : 6)) * (only === 'bosses' ? 175 : 118);
        S.beast[k].forEach((img, f) => put(img, x + f * (only === 'bosses' ? 100 : 50), y));
        put(S.corpse[k], x, y + 70);
      });
      return;
    }
    // 每種武器：拿在手上的樣子（玩家、別的玩家）和掉在地上的樣子，一排 12 種
    const types = Object.keys(S.soldier.pc0).filter((k) => k !== 'unarmed');
    types.forEach((t, i) => {
      const x = 4 + (i % 12) * 52;
      const y = 4 + Math.floor(i / 12) * 118;
      put(S.soldier.pc0[t], x, y); // 自己（綠）
      put(S.soldier.pc1[t], x, y + 40); // 別的玩家（藍）
      if (S.dropped[t]) put(S.dropped[t], x, y + 80);
    });
    put(S.corpse.player, 8, 300);
    put(S.corpse.rival, 70, 300);
    put(S.corpse.npc, 132, 300);
    S.gib.forEach((g, i) => put(g, 220 + i * 30, 312));
    // 各種敵人：傭兵、祠主拿步槍的樣子，野獸的兩格動作，和屍體
    const row2 = [S.soldier.merc.rifle, S.soldier.boss.rifle, S.soldier.foreman.shotgun, ...S.beast.dog, ...S.beast.zombie, ...S.beast.mistman, ...S.beast.bear, S.soldier.elite.rifle, S.soldier.commander.riflemil, ...S.beast.director, ...S.beast.patient, ...S.beast.mutant];
    row2.forEach((img, i) => ctx.drawImage(img, 400 + (i % 6) * 38, 250 + Math.floor(i / 6) * 30));
    ['merc', 'boss', 'foreman', 'dog', 'zombie', 'mistman', 'bear', 'elite', 'commander', 'director', 'patient', 'mutant'].forEach((k, i) => ctx.drawImage(S.corpse[k], 230 + i * 34, 326));
  }

  // 面前可以互動的東西（門、容器）四個角加上小框線
  drawTargetMarker(t, ox, oy) {
    const ctx = this.ctx;
    const cx = Math.round((t.c ? t.c.x : t.x + 0.5) * TILE - ox);
    const cy = Math.round((t.c ? t.c.y : t.y + 0.5) * TILE - oy);
    const h = 9;
    ctx.fillStyle = 'rgba(232,220,180,0.8)';
    for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const x = cx + sx * h;
      const y = cy + sy * h;
      ctx.fillRect(sx < 0 ? x : x - 2, y, 3, 1);
      ctx.fillRect(x, sy < 0 ? y : y - 2, 1, 3);
    }
  }

  // 角色手上拿什麼武器，就用那種武器的圖；野獸用牠自己的圖（移動中兩格輪流）
  soldierSprite(e, kind) {
    const frames = this.sprites.beast[kind];
    if (frames) {
      const moving = Math.hypot(e.x - e.px, e.y - e.py) > 0.004;
      const n = frames.length;
      return frames[moving ? (((Math.floor(this.frame / 7) + e.id) % n) + n) % n : 0];
    }
    const hs = this.world.hs;
    const hidden = hs && e.kind === 'player' && !e.hsMasked && !hs.alarm; // 搶劫模式（0.69）：還沒戴面具的人看不到槍（只是客人）
    const inst = hidden ? null : e.slot === 2 ? e.melee : e.weapons[e.slot];
    const d = inst ? ITEMS[inst.id] : null;
    const crouchSet = e.crouching ? this.sprites.soldierCrouch?.[kind] : null;
    const set = crouchSet ?? this.sprites.soldier[kind] ?? this.sprites.soldier.npc;
    return set[d ? d.art ?? d.type : 'unarmed'] ?? set.unarmed ?? this.sprites.soldier.npc.unarmed;
  }

  // 野獸撲咬（往前的位移，像素）：準備時往後縮，撲下去時往前衝，再慢慢收回
  biteOffset(e) {
    // 巨熊準備衝撞：往後縮、一直抖；跳屍蹲低準備撲：一樣
    if (e.charge && e.charge.phase === 'windup') return -2 + Math.sin(this.frame * 1.7) * 1.2;
    if (e.leapS && e.leapS.phase === 'windup') return -3 + Math.sin(this.frame * 1.9) * 1;
    if (e.otSkill && !e.otSkill.done) return Math.sin(this.frame * 2.1) * 1.5; // AI wang 結巴（準備出招）：一直抖
    const b = e.bite ?? e.tbite; // tbite：殭屍在打機槍塔
    const def = b && ENEMIES[e.type]?.attack;
    if (!def) return 0;
    if (b.t < def.windup) return -2 * (b.t / def.windup);
    const k = (b.t - def.windup) / 0.08;
    if (k < 1) return -2 + 7 * k;
    return 5 * Math.max(0, 1 - (b.t - def.windup - 0.08) / Math.max(0.01, def.recover * 0.6));
  }

  // 揮砍動作（角色轉動的角度）：準備時往後拉，砍下去時快速揮到另一邊，再慢慢收回
  swingAngle(e) {
    const s = e.swing;
    if (!s) return 0;
    const def = s.def ?? MELEE[s.weapon];
    if (s.t < def.windup) return -0.9 * (s.t / def.windup);
    const k = (s.t - def.windup) / 0.07;
    if (k < 1) return -0.9 + 1.7 * k;
    const back = Math.min(1, (s.t - def.windup - 0.07) / Math.max(0.01, def.recover - 0.07));
    return 0.8 * (1 - back);
  }

  // 拿著近戰武器時，面前畫一道淡淡的弧線：這個距離內才砍得到
  // 紅外線指示器的紅線：從槍口打到牆或看得到的人身上（看不到的人不會擋住紅線，不然就露出他的位置了）
  // 狙擊手的紅外線（0.56）：一條紅線從狙擊手打到牆、樹或人身上，指著人的時候紅點比較大、會閃。
  // 蓋在黑暗和煙上面：被瞄的人一定看得到（也看得出從哪個方向瞄過來）
  drawSniperLasers(ox, oy) {
    const list = this.world.lasers;
    if (!list || !list.length) return;
    const ctx = this.ctx;
    const flick = 0.8 + 0.2 * Math.sin(this.frame * 0.7);
    ctx.save();
    for (const l of list) {
      // 單人：指著看不到的人（牆後面、黑暗裡）就畫到牆（連線時房主已經處理好，沒有 wx）
      const t = l.on >= 0 && l.wx !== undefined && l.on !== this.world.player?.id ? this.world.byId.get(l.on) : null;
      const hid = Boolean(t) && !this.isVisible(t.x, t.y);
      const ex = hid ? l.wx : l.x1;
      const ey = hid ? l.wy : l.y1;
      const len = Math.hypot(ex - l.x0, ey - l.y0);
      if (len < 0.8) continue;
      const k = 0.7 / len; // 從槍口開始
      const x0 = (l.x0 + (ex - l.x0) * k) * TILE - ox;
      const y0 = (l.y0 + (ey - l.y0) * k) * TILE - oy;
      const x1 = ex * TILE - ox;
      const y1 = ey * TILE - oy;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.strokeStyle = `rgba(255,30,30,${(0.16 * flick).toFixed(3)})`;
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.strokeStyle = `rgba(255,55,45,${(0.62 * flick).toFixed(3)})`;
      ctx.lineWidth = 1;
      ctx.stroke();
      const on = l.on >= 0 && !hid;
      if (on) {
        ctx.fillStyle = `rgba(255,40,40,${(0.35 * flick).toFixed(3)})`;
        ctx.fillRect(Math.round(x1) - 3, Math.round(y1) - 3, 6, 6);
      }
      ctx.fillStyle = 'rgba(255,90,80,0.95)';
      ctx.fillRect(Math.round(x1) - (on ? 1.5 : 1), Math.round(y1) - (on ? 1.5 : 1), on ? 3 : 2, on ? 3 : 2);
    }
    ctx.restore();
  }

  drawLaser(px, py, angle, range, shown, ox, oy) {
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    const start = 0.7;
    const wall = castRay(this.world.map, px, py, dx, dy, range);
    let end = wall.hit ? wall.dist : range;
    const solid = castRayMask(this.world.map, LASER_STOP, px, py, dx, dy, end);
    if (solid.hit) end = Math.min(end, solid.dist);
    const targets = this.world.entities.filter((e) => e.kind === 'target' && this.isVisible(e.x, e.y));
    for (const e of [...shown, ...targets]) {
      if (e.dead || e.hp === undefined) continue;
      const t = rayCircle(px, py, dx, dy, e.x, e.y, e.radius ?? 0.4);
      if (t > start && t < end) end = t;
    }
    if (end <= start) return;
    const ctx = this.ctx;
    const x0 = px * TILE - ox + dx * start * TILE;
    const y0 = py * TILE - oy + dy * start * TILE;
    const x1 = px * TILE - ox + dx * end * TILE;
    const y1 = py * TILE - oy + dy * end * TILE;
    ctx.save();
    ctx.strokeStyle = 'rgba(255,40,40,0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,70,60,0.9)';
    ctx.fillRect(Math.round(x1) - 1, Math.round(y1) - 1, 2, 2);
    ctx.restore();
  }

  drawMeleeReach(p, sx, sy, angle) {
    const cm = currentMelee(p);
    if (!cm) return;
    const ctx = this.ctx;
    const r = (p.radius + cm.def.reach) * TILE;
    const half = ((cm.def.arc / 2) * Math.PI) / 180;
    ctx.strokeStyle = p.swing ? 'rgba(235,228,200,0.28)' : 'rgba(235,228,200,0.13)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(sx, sy, r, angle - half, angle + half);
    ctx.stroke();
  }

  // 撤離點：地上畫一個圈（開著的綠色、快開的黃色；要鑰匙但身上沒有的不畫成綠色）
  drawExtracts(ox, oy) {
    const world = this.world;
    if (!world.raid) return;
    const ctx = this.ctx;
    const p = world.player;
    extractDefs(world).forEach((e, i) => {
      const s = extractStatus(world, i);
      const needKey = e.type === 'key' && !carries(p, e.key);
      const color = s.state === 'open' && !needKey ? '90,220,120' : s.state === 'soon' || (s.state === 'open' && needKey) ? '232,200,74' : null;
      if (!color) return;
      const x = e.x * TILE - ox;
      const y = e.y * TILE - oy;
      const r = e.radius * TILE;
      if (x < -r || y < -r || x > VIEW_W + r || y > VIEW_H + r) return;
      ctx.save();
      ctx.fillStyle = `rgba(${color},0.08)`;
      ctx.strokeStyle = `rgba(${color},0.55)`;
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 3]);
      ctx.lineDashOffset = -this.frame * 0.2;
      ctx.beginPath();
      ctx.arc(Math.round(x), Math.round(y), r, 0, TAU);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    });
  }

  // 飛行中、掉在地上的投擲物：手榴彈是深綠色（地上的會閃紅燈），煙霧彈是灰色
  drawThrowables(alpha, ox, oy) {
    const ctx = this.ctx;
    for (const g of this.world.throwables ?? []) {
      const x = Math.round(lerp(g.px ?? g.x, g.x, alpha) * TILE - ox);
      const y = Math.round(lerp(g.py ?? g.y, g.y, alpha) * TILE - oy);
      // 榴彈：飛很快，後面拖一條白煙
      if (g.kind === 'shell') {
        const dx = (g.x - (g.px ?? g.x)) * TILE;
        const dy = (g.y - (g.py ?? g.y)) * TILE;
        const len = Math.hypot(dx, dy);
        if (len > 0.5) {
          ctx.strokeStyle = 'rgba(220,220,210,0.45)';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x - (dx / len) * 10, y - (dy / len) * 10);
          ctx.stroke();
        }
      }
      // 霧光槍的能量彈：一顆發光的綠球
      if (g.kind === 'ray') {
        ctx.fillStyle = 'rgba(120,255,110,0.35)';
        ctx.beginPath();
        ctx.arc(x, y, 5, 0, TAU);
        ctx.fill();
        ctx.fillStyle = '#d8ffd0';
        ctx.fillRect(x - 1, y - 1, 3, 3);
        continue;
      }
      ctx.fillStyle = '#0c0c0e';
      ctx.fillRect(x - 2, y - 2, 5, 5);
      ctx.fillStyle = THROW_COLOR[g.kind] ?? THROW_COLOR.smoke;
      ctx.fillRect(x - 1, y - 1, 3, 3);
      if (g.kind === 'frag' && this.frame % 20 < 10) {
        ctx.fillStyle = '#ff4030';
        ctx.fillRect(x, y - 1, 1, 1);
      }
      // 誘餌娃娃：落地之後頭上一閃一閃
      if (g.kind === 'decoy' && g.landed && this.frame % 16 < 8) {
        ctx.fillStyle = '#ffe070';
        ctx.fillRect(x, y - 4, 1, 2);
      }
      // 汽油彈：瓶口的布在燒
      if (g.kind === 'molotov') {
        ctx.fillStyle = this.frame % 6 < 3 ? '#ff9a30' : '#ffd060';
        ctx.fillRect(x, y - 2, 1, 1);
      }
    }
  }

  // 汽油彈的火：地上一片燒焦的痕跡，上面一簇一簇跳動的火苗（位置照雜湊固定，不會每一幀亂跳；牆上不畫）
  drawFires(ox, oy) {
    const ctx = this.ctx;
    const map = this.world.map;
    for (const f of this.world.fires ?? []) {
      const r = f.radius * TILE;
      const cx = f.x * TILE - ox;
      const cy = f.y * TILE - oy;
      if (cx < -r || cy < -r || cx > VIEW_W + r || cy > VIEW_H + r) continue;
      const fade = Math.max(0, Math.min(1, (f.dur - f.t) / 1.5, f.t / 0.3));
      if (!(fade > 0)) continue;
      ctx.save();
      // 燒焦的地面：一格一格畫（牆後面、火燒不到的格子不畫）
      ctx.globalAlpha = 0.45 * fade;
      ctx.fillStyle = '#1a1208';
      const R = Math.ceil(f.radius);
      for (let ty = Math.floor(f.y) - R; ty <= Math.floor(f.y) + R; ty++) {
        for (let tx = Math.floor(f.x) - R; tx <= Math.floor(f.x) + R; tx++) {
          if (Math.hypot(tx + 0.5 - f.x, ty + 0.5 - f.y) > f.radius || map.isSolid(tx, ty)) continue;
          if (!lineClear(map, BULLETPROOF, f.x, f.y, tx + 0.5, ty + 0.5)) continue;
          ctx.fillRect(tx * TILE - ox, ty * TILE - oy, TILE, TILE);
        }
      }
      ctx.globalAlpha = fade;
      for (let i = 0; i < 18; i++) {
        const a = hash2(i, Math.floor(f.x * 7), 71) * TAU;
        const d = Math.sqrt(hash2(i, Math.floor(f.y * 7), 72)) * r * 0.92;
        const x = Math.round(cx + Math.cos(a) * d);
        const y = Math.round(cy + Math.sin(a) * d);
        const wx = (x + ox) / TILE;
        const wy = (y + oy) / TILE;
        if (map.isSolid(Math.floor(wx), Math.floor(wy)) || !lineClear(map, BULLETPROOF, f.x, f.y, wx, wy)) continue;
        const h = 3 + Math.round(2 * (1 + Math.sin(this.frame * 0.35 + i * 1.7)));
        ctx.fillStyle = i % 3 === 0 ? '#ffd060' : '#ff8a2a';
        ctx.fillRect(x - 1, y - h, 3, h);
        ctx.fillStyle = '#c0401a';
        ctx.fillRect(x - 1, y, 3, 1);
      }
      ctx.restore();
    }
  }

  // 身上著火：角色身上幾簇跳動的火苗
  drawBurning(x, y) {
    const ctx = this.ctx;
    for (let i = 0; i < 5; i++) {
      const fx = Math.round(x) - 5 + i * 2.5;
      const h = 3 + Math.round(2 * (1 + Math.sin(this.frame * 0.45 + i * 2.1)));
      ctx.fillStyle = i % 2 ? '#ffd060' : '#ff7a20';
      ctx.fillRect(Math.round(fx), Math.round(y) - 2 - h, 2, h);
    }
  }

  // 被閃光彈閃到：整個畫面變白，最後 1.5 秒慢慢恢復（只看自己的狀態；觀戰時不畫）
  drawBlind() {
    const me = this.world.player;
    if (this.world.viewer || !me || me.dead || !me.blind || !(me.blind.t > 0)) return;
    const a = Math.min(1, me.blind.t / Math.min(1.5, me.blind.max));
    this.ctx.fillStyle = `rgba(255,255,250,${a.toFixed(3)})`;
    this.ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  }

  // 煙霧：一團一團的灰色，慢慢飄動（霧團的圖開局時先畫好，每一幀只是縮放貼上）
  drawSmoke(ox, oy) {
    const ctx = this.ctx;
    const puffs = (this.puffs ??= makePuffs());
    for (const s of this.world.smokes ?? []) {
      const r = smokeRadius(s) * TILE;
      const fade = Math.max(0, Math.min(1, (s.dur - s.t) / 4, s.t / 0.6));
      if (!(r > 0) || !(fade > 0)) continue;
      const cx = s.x * TILE - ox;
      const cy = s.y * TILE - oy;
      if (cx < -r * 2 || cy < -r * 2 || cx > VIEW_W + r * 2 || cy > VIEW_H + r * 2) continue;
      ctx.save();
      ctx.globalAlpha = fade;
      for (let i = 0; i < 12; i++) {
        const a = hash2(i, Math.floor(s.x * 7), 91) * TAU + s.t * 0.08 * (i % 2 ? 1 : -1);
        const d = hash2(i, Math.floor(s.y * 7), 92) * r * 0.55;
        const pr = r * (0.45 + hash2(i, 3, 93) * 0.3);
        ctx.drawImage(puffs[i % puffs.length], cx + Math.cos(a) * d - pr, cy + Math.sin(a) * d - pr, pr * 2, pr * 2);
      }
      ctx.restore();
    }
  }

  // 飛行中的子彈（0.61 曳光）：顏色照子彈的階級、拖尾照口徑，消音的淡很多（data/tracers.js）。
  // 畫在黑暗上面：視野外、背後打過來的也看得到；隔著牆（擋視線的東西）、煙霧看不到（和煙裡的人一樣，貼身的除外）
  drawBullets(alpha, ox, oy) {
    const ctx = this.ctx;
    const world = this.world;
    const bullets = world.bullets;
    if (!bullets.length) return;
    const eye = world.viewer ?? world.player;
    const lines = new Map(); // 同一種樣子的一起畫：'階級|消音' → [x, y, 拖尾的起點 x, y]
    const bolts = [];
    const heads = [];
    for (const b of bullets) {
      const x = lerp(b.px, b.x, alpha) * TILE - ox;
      const y = lerp(b.py, b.y, alpha) * TILE - oy;
      if (x < -60 || y < -60 || x > VIEW_W + 60 || y > VIEW_H + 60) continue;
      if (eye && !hasLineOfSight(world.map, eye.x, eye.y, b.x, b.y)) continue;
      if (eye && world.smokes?.length && Math.hypot(b.x - eye.x, b.y - eye.y) > VISION.nearRadius && smokeBlocks(world, eye.x, eye.y, b.x, b.y)) continue;
      const tier = Object.hasOwn(TRACER_COLOR, b.tier) ? b.tier : 0;
      if (isBolt(b)) {
        bolts.push([x, y, b.dx, b.dy, tier]);
        continue;
      }
      const tail = Math.min(b.traveled, tracerTail(b.cal, tier)) * TILE;
      const key = `${tier}|${b.quiet ? 1 : 0}`;
      if (!lines.has(key)) lines.set(key, []);
      lines.get(key).push([x, y, x - b.dx * tail, y - b.dy * tail]);
      if (!b.quiet) heads.push([x, y]);
    }
    ctx.save();
    ctx.lineCap = 'butt';
    for (const [key, list] of lines) {
      const [t, q] = key.split('|');
      const rgb = TRACER_COLOR[t];
      const a = q === '1' ? QUIET_ALPHA : 1;
      // 金色：外面一圈淡淡的光暈，線粗一點
      const passes = t === '4' ? [[4, 0.3], [2, 1]] : [[1, 1]];
      for (const [w, al] of passes) {
        ctx.strokeStyle = `rgba(${rgb},${(al * a).toFixed(3)})`;
        ctx.lineWidth = w;
        ctx.beginPath();
        for (const [x, y, sx, sy] of list) {
          ctx.moveTo(sx, sy);
          ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    }
    // 弩箭：咖啡色的箭身、箭頭照階級
    if (bolts.length) {
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(200,170,120,0.95)';
      ctx.beginPath();
      for (const [x, y, dx, dy] of bolts) {
        ctx.moveTo(x - dx * 9, y - dy * 9);
        ctx.lineTo(x, y);
      }
      ctx.stroke();
      for (const [x, y, dx, dy, t] of bolts) {
        ctx.fillStyle = `rgb(${BOLT_HEAD[t]})`;
        ctx.fillRect(Math.round(x - dx), Math.round(y - dy), 2, 2);
      }
    }
    ctx.fillStyle = '#fff6d8';
    for (const [x, y] of heads) ctx.fillRect(Math.round(x), Math.round(y), 1, 1);
    ctx.restore();
  }

  // 死掉的人：一般是倒地的屍體；一瞬間受到重擊就是散落的肉塊（設定裡可以關掉）
  drawDowned(e, ox, oy) {
    const ctx = this.ctx;
    const x = e.x * TILE - ox;
    const y = e.y * TILE - oy;
    const pulse = 0.5 + 0.5 * Math.sin(this.frame * 0.15);
    ctx.save();
    ctx.lineWidth = 2;
    ctx.strokeStyle = `rgba(255,70,50,${0.45 + pulse * 0.4})`;
    ctx.beginPath();
    ctx.arc(Math.round(x), Math.round(y), TILE * 0.75, 0, Math.PI * 2);
    ctx.stroke();
    const r = e.downed.revive ?? 0;
    if (r > 0) {
      ctx.strokeStyle = 'rgba(120,240,140,0.95)';
      ctx.beginPath();
      ctx.arc(Math.round(x), Math.round(y), TILE * 0.75, -Math.PI / 2, -Math.PI / 2 + r * Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawPinned(e, ox, oy, rgb = '200,110,255') {
    const ctx = this.ctx;
    const pulse = 0.5 + 0.5 * Math.sin(this.frame * 0.3);
    ctx.save();
    ctx.lineWidth = 2;
    ctx.strokeStyle = `rgba(${rgb},${(0.5 + pulse * 0.45).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(Math.round(e.x * TILE - ox), Math.round(e.y * TILE - oy), TILE * (0.7 + pulse * 0.1), 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // 特殊回合：濃霧回合看得到的範圍剩一半；停電（連 3 回合，中間休息也算）剩 65%。城市下水道（0.57）：很暗，剩 SEWER_VIEW（戰術燈照得比較遠）
  specialView() {
    const me = this.world.viewer ?? this.world.player;
    if (me && inSewer(this.world, me.x, me.y)) return sewerView(this.world, this.world.viewer ? 'lamp' : lightOf(me)); // 0.60：沒電超暗、拉了電閘和關燈回合一樣（power.js）；觀戰中不知道隊友戴什麼：照有燈畫
    const zm = this.world.zm;
    if (!zm) return 1;
    let v = zm.state === 'active' && zm.sp === 'fog' ? SPECIALS.fog.view : 1;
    if (zm.dark > 0) v = Math.min(v, SPECIALS.blackout.view);
    if (zm.train?.station?.night) v = Math.min(v, nightView(this.world, Boolean(me && me.slot === 2 && MELEE[me.melee?.id]?.light))); // 0.99 瞭望車廂：遠一點 // 0.84 火車模式的晚上（0.89 手上拿著火把：看得比較遠）
    if (inTunnel(zm.train)) v = Math.min(v, tunnelView(this.world, Boolean(me && me.slot === 2 && MELEE[me.melee?.id]?.light))); // 1.10.0 隧道：比晚上暗
    return v;
  }

  // 視野外的顏色：平常是很暗的夜色；濃霧回合是灰白的霧；停電幾乎全黑
  outsideColor() {
    const me = this.world.viewer ?? this.world.player;
    if (me && inSewer(this.world, me.x, me.y)) return 'rgba(3, 4, 4, 0.96)'; // 下水道：幾乎全黑
    const zm = this.world.zm;
    if (zm?.dark > 0) return 'rgba(2, 2, 5, 0.95)';
    if (inTunnel(zm?.train)) return 'rgba(3, 3, 4, 0.95)'; // 1.10.0 隧道：幾乎全黑
    if (zm?.train?.station?.night) return 'rgba(2, 2, 5, 0.95)'; // 0.84 火車模式的晚上（1.31.3 使用者：跟停電回合一樣幾乎全黑；之前 0.92 很深的藍黑）
    if (zm?.state === 'active' && zm.sp === 'fog') return 'rgba(118, 124, 130, 0.93)';
    if (this.world.hs) return LIGHT.heistOutside;
    return LIGHT.outside;
  }

  // 隱形屍有多透明：平常只看得到一點點扭曲的影子（一直閃），貼近了（near 格內）看得到淡淡的輪廓
  cloakAlpha(e, px, py) {
    const near = ENEMIES[e.type]?.cloak?.near ?? 2.5;
    const flick = 0.5 + 0.5 * Math.sin(this.frame * 0.37 + e.id * 1.7);
    return Math.hypot(e.x - px, e.y - py) <= near ? 0.3 + 0.08 * flick : 0.04 + 0.05 * flick;
  }

  // 勾人屍：舉手的時候地上一條往前的紅線（鉤子會飛過去的路）；丟出去、勾到人的時候畫鐵鍊和鉤子
  drawHooks(alpha, ox, oy) {
    const ctx = this.ctx;
    const world = this.world;
    const me = world.viewer ?? world.player;
    for (const e of world.entities) {
      const k = e.hook;
      if (!k || e.dead || e.kind !== 'npc') continue;
      if (!(k.phase === 'pull' && k.id === me?.id) && me && !lineClear(world.map, OPAQUE, me.x, me.y, e.x, e.y)) continue; // 隔著牆的不畫（和加入的人一樣）
      const ex = lerp(e.px, e.x, alpha) * TILE - ox;
      const ey = lerp(e.py, e.y, alpha) * TILE - oy;
      ctx.save();
      if (k.phase === 'windup') {
        const a = lerpAngle(e.pangle, e.angle, alpha);
        const len = (ENEMIES[e.type]?.hook?.max ?? 10) * TILE;
        ctx.strokeStyle = `rgba(255,60,40,${(0.35 + 0.25 * Math.sin(this.frame * 0.5)).toFixed(3)})`;
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 5]);
        ctx.beginPath();
        ctx.moveTo(ex, ey);
        ctx.lineTo(ex + Math.cos(a) * len, ey + Math.sin(a) * len);
        ctx.stroke();
        ctx.restore();
        continue;
      }
      let hx;
      let hy;
      if (k.phase === 'fly') {
        hx = k.x * TILE - ox;
        hy = k.y * TILE - oy;
      } else {
        const t = world.byId.get(k.id);
        if (!t) {
          ctx.restore();
          continue;
        }
        hx = lerp(t.px, t.x, alpha) * TILE - ox;
        hy = lerp(t.py, t.y, alpha) * TILE - oy;
      }
      // 鐵鍊：深灰、亮灰一節一節
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#3a3a40';
      ctx.beginPath();
      ctx.moveTo(ex, ey);
      ctx.lineTo(hx, hy);
      ctx.stroke();
      ctx.strokeStyle = '#a8acb4';
      ctx.setLineDash([2, 3]);
      ctx.lineDashOffset = -this.frame * (k.phase === 'pull' ? 1 : 0);
      ctx.beginPath();
      ctx.moveTo(ex, ey);
      ctx.lineTo(hx, hy);
      ctx.stroke();
      ctx.setLineDash([]);
      // 鉤子
      const a = Math.atan2(hy - ey, hx - ex);
      ctx.translate(hx, hy);
      ctx.rotate(a);
      ctx.strokeStyle = '#c8ccd4';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 2, 3, -Math.PI / 2, Math.PI * 0.9);
      ctx.stroke();
      ctx.restore();
    }
  }

  drawDead(e, kind, ox, oy) {
    const ctx = this.ctx;
    const S = this.sprites;
    const cx = e.x * TILE - ox;
    const cy = e.y * TILE - oy;
    const a = e.deathAngle;
    // 武器掉在旁邊（被撿走就沒有了）
    const corpse = this.world.containerById.get(e.corpse);
    const inst = e.slot === 2 ? e.melee : e.weapons[e.slot];
    const dropped = inst && ITEMS[inst.id] ? S.dropped[ITEMS[inst.id].art ?? ITEMS[inst.id].type] : null;
    if (dropped && (!corpse || corpse.items.includes(inst))) {
      const side = hash2(e.id, 1, 5) < 0.5 ? 1 : -1;
      const wx = cx + Math.cos(a + side * 1.6) * 9;
      const wy = cy + Math.sin(a + side * 1.6) * 9;
      ctx.save();
      ctx.translate(Math.round(wx), Math.round(wy));
      ctx.rotate(a + hash2(e.id, 2, 5) * 6.28);
      ctx.drawImage(dropped, -10, -10);
      ctx.restore();
    }
    if (e.gibbed && this.settings.gore) {
      for (let i = 0; i < 8; i++) {
        const ga = a + (hash2(e.id, i, 11) - 0.5) * 2.4;
        const gd = (0.2 + hash2(e.id, i, 12) * 1.4) * TILE;
        const g = S.gib[Math.floor(hash2(e.id, i, 13) * S.gib.length)];
        ctx.drawImage(g, Math.round(cx + Math.cos(ga) * gd - g.width / 2), Math.round(cy + Math.sin(ga) * gd - g.height / 2));
      }
      // 一塊破布（衣服的顏色）
      ctx.fillStyle = S.bodyColor[kind];
      ctx.fillRect(Math.round(cx + Math.cos(a) * 5) - 2, Math.round(cy + Math.sin(a) * 5) - 1, 4, 3);
      return;
    }
    ctx.save();
    ctx.translate(Math.round(cx), Math.round(cy));
    ctx.rotate(a);
    const body = S.corpse[kind] ?? S.corpse.npc;
    ctx.drawImage(body, -(body.cx ?? 13), -(body.cy ?? 13));
    // 加班回合：照片變灰，躺在頭的位置
    const face = ENEMIES[e.type]?.ot ? faceOf(e.type, e.type === 'aiwang' ? 'b' : 's') : null;
    if (face) {
      ctx.translate(6, 0);
      ctx.rotate(Math.PI / 2);
      ctx.drawImage(face.dead, -face.dead.width / 2, -face.dead.height / 2);
    }
    ctx.restore();
  }

  // 加班回合：頭是照片（一直正面朝著你，浮在身體上面；走路一晃一晃、被打到閃紅、結巴時抖、在空中變大）
  drawFace(e, x, y) {
    const big = e.type === 'aiwang';
    const f = faceOf(e.type, big ? 'b' : 's');
    if (!f) return;
    const ctx = this.ctx;
    const img = (this.otHit.get(e.id) ?? -99) > this.frame - 6 ? f.hit : f.n;
    const moving = Math.hypot(e.x - e.px, e.y - e.py) > 0.004;
    const ph = (this.frame + e.id * 7) * 0.25;
    const bob = moving ? Math.abs(Math.sin(ph)) * 2 : 0;
    const tilt = moving ? Math.sin(ph * 0.5) * 0.12 : 0;
    const shake = e.otSkill && !e.otSkill.done ? Math.sin(this.frame * 2.1) * 1.5 : 0;
    const k = e.leapS?.phase === 'air' ? 1.3 : 1;
    ctx.save();
    if (e.vanish) ctx.globalAlpha = 0.14;
    ctx.translate(Math.round(x + shake), Math.round(y - (big ? 12 : 7) - bob));
    ctx.rotate(tilt);
    if (k !== 1) ctx.scale(k, k);
    ctx.drawImage(img, -img.width / 2, -img.height / 2);
    ctx.restore();
    this.drawOtBar(e, x, y - (big ? 12 : 7) - img.height / 2 - 3, big);
  }

  // 加班回合：頭上的血條（AI wang 金色、比較長；同事紅色）。加入的人看房主送來的幾成
  drawOtBar(e, x, y, big) {
    const frac = this.world.mirror ? e.otHp ?? 1 : Math.max(0, e.hp) / Math.max(1, e.maxHp);
    const ctx = this.ctx;
    const w = big ? 32 : 20;
    const bx = Math.round(x - w / 2);
    const by = Math.round(y);
    ctx.fillStyle = 'rgba(0,0,0,0.75)';
    ctx.fillRect(bx - 1, by - 1, w + 2, 4);
    ctx.fillStyle = big ? '#ffc840' : '#e8402a';
    ctx.fillRect(bx, by, Math.max(0, Math.round(w * Math.min(1, frac))), 2);
  }

  // 加班回合的預警（畫在黑暗上面：看不到的地方也知道要躲）：大餅、K 棒、高鐵、會議室；燈的光；跳的字
  drawOvertime(ox, oy, dt) {
    const ot = this.world.zm?.ot;
    for (const t of this.otTexts) t.age += dt;
    this.otTexts = this.otTexts.filter((t) => t.age < t.life);
    if (!ot) return;
    const ctx = this.ctx;
    const X = (x) => x * TILE - ox;
    const Y = (y) => y * TILE - oy;
    ctx.save();
    for (const m of ot.marks) {
      const f = Math.max(0, Math.min(1, m.t / Math.max(0.01, m.w)));
      if (m.k === 'pie') {
        // 落點一圈金色，越來越滿；餅從 AI wang 那裡拋過來
        ctx.fillStyle = `rgba(255,190,80,${(0.1 + 0.15 * f).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(X(m.x), Y(m.y), m.r * TILE * f, 0, TAU);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,200,90,0.7)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(X(m.x), Y(m.y), m.r * TILE, 0, TAU);
        ctx.stroke();
        const px = m.x2 + (m.x - m.x2) * f;
        const py = m.y2 + (m.y - m.y2) * f;
        ctx.fillStyle = 'rgba(0,0,0,0.3)';
        ctx.beginPath();
        ctx.ellipse(X(px), Y(py), 4, 2, 0, 0, TAU);
        ctx.fill();
        this.drawPie(X(px), Y(py) - Math.sin(Math.PI * f) * 30, 5);
      } else if (m.k === 'crash') {
        // 往下的綠色 K 棒（台股跌是綠的）從天上掉下來，地上一圈綠色
        ctx.fillStyle = `rgba(60,220,110,${(0.1 + 0.18 * f).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(X(m.x), Y(m.y), m.r * TILE * f, 0, TAU);
        ctx.fill();
        ctx.strokeStyle = 'rgba(80,240,130,0.75)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(X(m.x), Y(m.y), m.r * TILE, 0, TAU);
        ctx.stroke();
        if (f > 0.25) {
          const cx = Math.round(X(m.x));
          const cy = Math.round(Y(m.y) - (1 - f) * 70);
          ctx.fillStyle = '#2a8a4a';
          ctx.fillRect(cx, cy - 16, 1, 4); // 影線
          ctx.fillRect(cx, cy + 2, 1, 3);
          ctx.fillStyle = '#3adc6a';
          ctx.fillRect(cx - 2, cy - 12, 5, 14); // 實體
          ctx.beginPath();
          ctx.moveTo(cx - 4, cy + 5);
          ctx.lineTo(cx + 5, cy + 5);
          ctx.lineTo(cx + 0.5, cy + 10);
          ctx.closePath();
          ctx.fill();
        }
      } else if (m.k === 'train') this.drawTrain(m, X, Y);
      else if (m.k === 'meeting') {
        const on = m.t >= m.w;
        ctx.fillStyle = `rgba(90,140,255,${(on ? 0.16 + 0.06 * Math.sin(this.frame * 0.3) : 0.06 + 0.08 * f).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(X(m.x), Y(m.y), m.r * TILE, 0, TAU);
        ctx.fill();
        ctx.setLineDash([4, 3]);
        ctx.strokeStyle = on ? 'rgba(150,190,255,0.9)' : 'rgba(120,160,255,0.6)';
        ctx.lineWidth = on ? 2 : 1;
        ctx.stroke();
        ctx.setLineDash([]);
        this.otLabel('會議室', X(m.x), Y(m.y), '#b8d0ff');
      }
    }
    // 朱老師的燈：一團黃光（越亮越大），遠遠就看得到
    if (ot.lamp) {
      const x = X(ot.lamp.x);
      const y = Y(ot.lamp.y);
      const r = (1.5 + ot.glare * 2.5 + 0.2 * Math.sin(this.frame * 0.2)) * TILE;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'rgba(255,250,200,0.55)');
      g.addColorStop(1, 'rgba(255,240,150,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
      this.otLabel('關燈', x, y - 14, '#ffe890');
    }
    for (const t of this.otTexts) {
      ctx.globalAlpha = Math.min(1, (t.life - t.age) / 0.4);
      this.otLabel(t.text, X(t.x), Y(t.y) - 10 - t.age * 10, t.color);
    }
    ctx.restore();
  }

  // 高鐵：預警時一條橘色的線（一直閃），時間到白色車身、橘色線條的列車從一頭開到另一頭
  drawTrain(m, X, Y) {
    const ctx = this.ctx;
    const len = Math.hypot(m.x2 - m.x, m.y2 - m.y);
    const a = Math.atan2(m.y2 - m.y, m.x2 - m.x);
    const w = m.r * TILE;
    ctx.save();
    ctx.translate(X(m.x), Y(m.y));
    ctx.rotate(a);
    const L = len * TILE;
    if (m.t < m.w) {
      ctx.fillStyle = `rgba(255,120,40,${(0.1 + 0.1 * (Math.sin(this.frame * 0.5) + 1)).toFixed(3)})`;
      ctx.fillRect(0, -w, L, w * 2);
      ctx.fillStyle = 'rgba(255,150,60,0.8)';
      ctx.fillRect(0, -w, L, 1);
      ctx.fillRect(0, w - 1, L, 1);
      for (let x = (this.frame * 2) % 24; x < L; x += 24) {
        ctx.fillRect(x, -3, 4, 1); // 往前的箭頭
        ctx.fillRect(x + 2, -1, 4, 2);
        ctx.fillRect(x, 2, 4, 1);
      }
    } else {
      const front = Math.min(1, (m.t - m.w) / OT.train.run) * L;
      const car = 7 * TILE;
      const back = Math.max(0, front - car);
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.fillRect(back + 2, -w + 3, front - back, w * 2);
      ctx.fillStyle = '#f0f0ea';
      ctx.fillRect(back, -w, front - back, w * 2);
      ctx.fillStyle = '#e8761e';
      ctx.fillRect(back, -2, front - back, 3);
      ctx.fillStyle = '#2a3440';
      for (let x = back + 4; x < front - 10; x += 8) ctx.fillRect(x, -w + 3, 5, 3); // 車窗
      ctx.fillStyle = '#d8d8d0';
      ctx.beginPath(); // 車頭（流線型）
      ctx.moveTo(front, -w);
      ctx.lineTo(front + 10, -2);
      ctx.lineTo(front + 10, 2);
      ctx.lineTo(front, w);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  // 一顆餅：金黃色、外圈烤得比較深、上面有格子
  drawPie(x, y, r) {
    const ctx = this.ctx;
    ctx.fillStyle = '#8a5a20';
    ctx.beginPath();
    ctx.arc(x, y, r + 1, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#e0a848';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#b07830';
    ctx.fillRect(Math.round(x - r + 1), Math.round(y), r * 2 - 2, 1);
    ctx.fillRect(Math.round(x), Math.round(y - r + 1), 1, r * 2 - 2);
  }

  otLabel(text, x, y, color) {
    const ctx = this.ctx;
    ctx.font = 'bold 9px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(0,0,0,0.85)';
    ctx.strokeText(text, Math.round(x), Math.round(y));
    ctx.fillStyle = color;
    ctx.fillText(text, Math.round(x), Math.round(y));
  }

  // 加班回合：整個畫面（燈太亮刺眼、隊友互打的紅框、打卡鐘在 HUD）
  drawOvertimeScreen() {
    const ot = this.world.zm?.ot;
    if (!ot) return;
    const ctx = this.ctx;
    if (ot.glare > 0) {
      ctx.fillStyle = `rgba(255,253,235,${(0.62 * ot.glare * (0.92 + 0.08 * Math.sin(this.frame * 0.7))).toFixed(3)})`;
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    }
    if (ot.ff > 0) {
      ctx.strokeStyle = `rgba(255,40,30,${(0.5 + 0.3 * Math.sin(this.frame * 0.4)).toFixed(3)})`;
      ctx.lineWidth = 4;
      ctx.strokeRect(2, 2, VIEW_W - 4, VIEW_H - 4);
    }
  }

  npcIcon(e) {
    if (this.world.zm) {
      // 殭屍模式：殭屍本來就一直衝著你來，不畫！／？；靜音回合：追著人的畫！，聽到聲音在找的畫？
      if (this.world.zm.sp !== 'silent' || e.kind !== 'npc') return null;
      return e.state === 'hunt' || e.state === 'combat' ? '!' : e.state === 'investigate' ? '?' : null;
    }
    if (e.charge && e.charge.phase === 'stun') return '?';
    if (e.state === 'combat' || e.state === 'chase' || e.state === 'hunt' || e.state === 'hold') return '!'; // hold：搶劫模式的警察在架槍（0.71）
    if (e.state === 'investigate' || e.state === 'search' || e.state === 'escort' || e.awareness > 0.35) return '?'; // escort（0.74）：請人出去
    return null;
  }

  // 靶場的靶：木架上的圓靶，後面的板子顏色是護甲等級（沒有、3 級綠、5 級灰），下面寫等級
  drawRangeTarget(e, ox, oy) {
    const ctx = this.ctx;
    const x = Math.round(e.x * TILE - ox);
    const y = Math.round(e.y * TILE - oy);
    const cls = e.armor ? e.armor.cls : 0;
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(x - 6, y + 5, 12, 3);
    ctx.fillStyle = '#5a4630';
    ctx.fillRect(x - 1, y + 2, 2, 6);
    // 護甲板：4 級以下綠、5 級以上灰（比靶大一圈，看得出來）
    if (cls) {
      ctx.fillStyle = '#1c1c1a';
      ctx.fillRect(x - 8, y - 9, 16, 15);
      ctx.fillStyle = cls >= 5 ? '#6a6e74' : '#5f7040';
      ctx.fillRect(x - 7, y - 8, 14, 13);
    }
    const hit = this.world && this.world.time - (e.lastHitTime ?? -99) < 0.08;
    const rings = hit ? ['#ffffff', '#ffffff', '#ffffff'] : ['#e8e0cc', '#c0392b', '#e8e0cc'];
    [5, 3.5, 1.5].forEach((r, i) => {
      ctx.fillStyle = rings[i];
      ctx.beginPath();
      ctx.arc(x, y - 2, r, 0, Math.PI * 2);
      ctx.fill();
    });
    // 護甲等級寫在朝向射擊位置的那一邊：安全屋（0.61，站在南邊打）寫在下面，測試房間寫在左邊
    if (this.world?.safehouse) drawDigits(ctx, cls, x, y + 11, cls ? '#f0e6c8' : '#9a9a9a');
    else drawDigits(ctx, cls, x - 14, y - 2, cls ? '#f0e6c8' : '#9a9a9a');
  }

  drawIcon(x, y, icon) {
    const ctx = this.ctx;
    const rows = icon === '!' ? ['.#.', '.#.', '.#.', '...', '.#.'] : ['##.', '..#', '.#.', '...', '.#.'];
    ctx.fillStyle = 'rgba(0,0,0,0.75)';
    ctx.fillRect(x - 2, y - 1, 5, 7);
    ctx.fillStyle = icon === '!' ? '#e8483a' : '#e8c84a';
    rows.forEach((row, j) => {
      for (let i = 0; i < 3; i++) if (row[i] === '#') ctx.fillRect(x - 1 + i, y + j, 1, 1);
    });
  }

  // 準星大小反映目前的散佈：瞄準、站穩時縮小，移動、連射時放大
  crosshairGap(p) {
    const cw = currentWeapon(p);
    if (!cw) return 4;
    const spread = currentSpread(p, cw.def, p.aiming, !!p.moving);
    return Math.max(2, Math.min(16, Math.round(spread * 0.9) + 1));
  }

  polygonPath(g, vis, ox, oy) {
    const pts = vis.points;
    g.beginPath();
    g.moveTo(pts[0] * TILE - ox, pts[1] * TILE - oy);
    for (let i = 1; i < vis.count; i++) g.lineTo(pts[i * 2] * TILE - ox, pts[i * 2 + 1] * TILE - oy);
    g.closePath();
  }

  // 視野錐 + 近身感知圈（同方向繞行，裁切時是聯集）
  viewShapePath(g, sx, sy, angle, half, range, near) {
    g.beginPath();
    g.moveTo(sx, sy);
    g.arc(sx, sy, range * TILE, angle - half, angle + half);
    g.closePath();
    g.moveTo(sx + near * TILE, sy);
    g.arc(sx, sy, near * TILE, 0, TAU);
    g.closePath();
  }

  // scale：畫大一點（跳屍跳在空中）
  // e：這個角色（有的話加上小動作：走路時兩隻腳前後交錯、身體微晃，開槍往後縮，換彈槍往下壓，中彈閃白）
  drawCharacter(spr, x, y, angle, shadow = true, scale = 1, e = null) {
    const ctx = this.ctx;
    const rx = Math.round(x);
    const ry = Math.round(y);
    const a = e ? this.animOf(e) : null;
    if (shadow) ctx.drawImage(this.sprites.charShadow, rx - 6, ry - 3);
    if (a && a.moving && shadow && hasFeet(e)) this.drawFeet(rx, ry, a, scale); // 隱形、消失的時候不畫腳（shadow 是 false）
    ctx.save();
    ctx.translate(rx, ry);
    ctx.rotate(angle + (a ? a.sway + a.tilt : 0));
    if (a && a.kick > 0) ctx.translate(-a.kick, 0);
    if (scale !== 1) ctx.scale(scale, scale);
    ctx.drawImage(spr, -(spr.cx ?? 10), -(spr.cy ?? 10));
    if (a && a.flash > 0) {
      ctx.globalAlpha *= a.flash;
      ctx.drawImage(this.whiteOf(spr), -(spr.cx ?? 10), -(spr.cy ?? 10));
    }
    ctx.restore();
  }

  animState(id) {
    let s = this.anims.get(id);
    if (!s) {
      s = { x: NaN, y: NaN, t: 0, ph: 0, v: 0, mv: 0, tilt: 0, f: -1, kickAt: -1e9, hitAt: -1e9 };
      this.anims.set(id, s);
    }
    return s;
  }

  // 這一幀的小動作：步伐照真的走了多遠算（走越快踩越快），停下來就不畫腳
  animOf(e) {
    const s = this.animState(e.id);
    if (s.f !== this.frame) {
      const wx = lerp(e.px ?? e.x, e.x, this.alpha) * TILE;
      const wy = lerp(e.py ?? e.y, e.y, this.alpha) * TILE;
      if (Number.isFinite(s.x)) {
        const d = Math.hypot(wx - s.x, wy - s.y);
        const dt = Math.max(1, this.now - s.t);
        if (d < TILE * 1.5) {
          s.ph += d * 0.32;
          s.v += (d / dt - s.v) * 0.25; // 像素／毫秒
          if (d > 0.02) s.mv = Math.atan2(wy - s.y, wx - s.x);
        } else s.v = 0; // 走大門、樓梯傳送：不算走路
      }
      s.x = wx;
      s.y = wy;
      s.t = this.now;
      s.f = this.frame;
      s.tilt += ((e.reloadT > 0 ? -0.22 : 0) - s.tilt) * 0.2; // 換彈：槍往下壓
    }
    const moving = s.v > 0.012;
    return {
      moving,
      ph: s.ph,
      mv: s.mv,
      sway: moving ? Math.sin(s.ph) * 0.1 : 0, // 走路時肩膀左右晃
      tilt: s.tilt,
      kick: Math.max(0, 1 - (this.now - s.kickAt) / 80) * 2.2,
      flash: Math.max(0, 1 - (this.now - s.hitAt) / 120) * 0.75,
    };
  }

  // 兩條腿：從身體中間沿著走的方向一前一後伸出去（不是面向的方向：側著走、倒退走也對）。
  // 俯視角：肩膀、手、背包會蓋住大部分，跨出去的那一段露在外面
  drawFeet(x, y, a, scale) {
    const ctx = this.ctx;
    const stride = Math.sin(a.ph) * 7 * scale;
    const c = Math.cos(a.mv);
    const s = Math.sin(a.mv);
    for (const k of [-1, 1]) {
      const side = 2 * k * scale;
      const bx = x - s * side;
      const by = y + c * side;
      const fx = bx + c * stride * k;
      const fy = by + s * stride * k;
      ctx.strokeStyle = '#25231b'; // 褲子
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(fx, fy);
      ctx.stroke();
      ctx.fillStyle = '#121009'; // 鞋子
      ctx.fillRect(Math.round(fx - 1.5), Math.round(fy - 1.5), 3, 3);
    }
  }

  // 中彈閃白：這張圖的白色剪影
  whiteOf(spr) {
    let w = this.whites.get(spr);
    if (!w) {
      w = makeCanvas(spr.width, spr.height);
      const g = w.getContext('2d');
      g.drawImage(spr, 0, 0);
      g.globalCompositeOperation = 'source-in';
      g.fillStyle = '#ffffff';
      g.fillRect(0, 0, w.width, w.height);
      this.whites.set(spr, w);
    }
    return w;
  }

  drawFoliage(ox, oy, px, py) {
    const ctx = this.ctx;
    const map = this.world.map;
    const S = this.sprites;
    const seed = this.world.seed;
    const x0 = Math.floor(ox / TILE) - 1;
    const x1 = Math.floor((ox + VIEW_W) / TILE) + 1;
    const y0 = Math.floor(oy / TILE) - 1;
    const y1 = Math.floor((oy + VIEW_H) / TILE) + 1;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        if (map.getBlock(x, y) === B.TREE) ctx.drawImage(S.treeShadow, x * TILE - ox - 1, y * TILE - oy);
      }
    }
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        if (!map.inBounds(x, y)) continue;
        const b = map.getBlock(x, y);
        if (b !== B.BUSH) continue;
        // 玩家自己躲在灌木裡時，把附近的灌木畫淡一點，才看得到自己
        const near = Math.hypot(x + 0.5 - px, y + 0.5 - py) < 1.3;
        if (near) ctx.globalAlpha = 0.45;
        ctx.drawImage(S.bush[Math.floor(hash2(x, y, seed + 8) * 4)], x * TILE - ox - 1, y * TILE - oy - 1);
        if (near) ctx.globalAlpha = 1;
      }
    }
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        if (map.inBounds(x, y) && map.getBlock(x, y) === B.TREE) {
          ctx.drawImage(S.tree[Math.floor(hash2(x, y, seed + 9) * 4)], x * TILE - ox - 4, y * TILE - oy - 4);
        }
      }
    }
  }

  drawDarkness(vis, px, py, pa, half, range, ox, oy) {
    const d = this.dctx;
    const sx = px * TILE - ox;
    const sy = py * TILE - oy;
    d.globalCompositeOperation = 'source-over';
    d.clearRect(0, 0, VIEW_W, VIEW_H);
    const day = this.view?.day;
    if (day) {
      // 1.31.3 火車模式的白天：只有看不到的室內是暗的（看得到屋頂的牆，看不到裡面）
      d.fillStyle = DAY_INDOOR;
      for (const r of day) d.fillRect(r.x0 * TILE - ox, r.y0 * TILE - oy, (r.x1 - r.x0) * TILE, (r.y1 - r.y0) * TILE);
      return;
    }
    d.fillStyle = this.world.safehouse ? 'rgba(24, 14, 6, 0.42)' : this.outsideColor();
    d.fillRect(0, 0, VIEW_W, VIEW_H);

    // 在視野範圍內「挖掉」黑暗，越遠越暗
    d.globalCompositeOperation = 'destination-out';
    d.save();
    this.polygonPath(d, vis, ox, oy);
    d.clip();
    const g = d.createRadialGradient(sx, sy, 0, sx, sy, range * TILE);
    if (this.world.zm?.state === 'active' && this.world.zm.sp === 'fog') {
      // 濃霧回合：身邊就有一點霧，越遠越濃
      g.addColorStop(0, 'rgba(0,0,0,0.9)');
      g.addColorStop(0.5, 'rgba(0,0,0,0.68)');
      g.addColorStop(1, 'rgba(0,0,0,0.12)');
    } else {
      g.addColorStop(0, 'rgba(0,0,0,1)');
      g.addColorStop(0.6, 'rgba(0,0,0,0.92)');
      g.addColorStop(1, `rgba(0,0,0,${this.world.hs ? LIGHT.heistEdge : LIGHT.edgeKeep})`); // 搶劫模式：視野的邊緣也亮一點
    }
    d.fillStyle = g;
    this.viewShapePath(d, sx, sy, pa, half, range, VISION.nearRadius);
    d.fill();
    d.restore();
    if (this.lamps) this.cutMateLamps(d, ox, oy); // 下水道（0.63）：隊友的燈照到的地方

    // 看得到的牆面、樹、灌木也要亮起來（它們本身在多邊形外面）。
    // 樹和灌木照亮成圓形，貼合圖案，才不會露出一塊方形的亮地板。
    const map = this.world.map;
    const hits = vis.hits;
    for (let i = 0; i < hits.length; i += 2) {
      const tx = hits[i];
      const ty = hits[i + 1];
      if (!inViewShape(px, py, pa, half + 0.1, range + 1, VISION.nearRadius + 0.8, tx + 0.5, ty + 0.5)) continue;
      const dist = Math.hypot(tx + 0.5 - px, ty + 0.5 - py);
      d.fillStyle = `rgba(0,0,0,${(LIGHT.wallLit * (1 - (0.45 * dist) / range)).toFixed(3)})`;
      const b = map.getBlock(tx, ty);
      if (b === B.TREE || b === B.BUSH || b === B.ROCK) {
        d.beginPath();
        d.arc((tx + 0.5) * TILE - ox, (ty + 0.5) * TILE - oy, b === B.TREE ? 10 : b === B.ROCK ? 8 : 7.5, 0, TAU);
        d.fill();
      } else {
        d.fillRect(tx * TILE - ox, ty * TILE - oy, TILE, TILE);
      }
    }
    // 火焰塔噴火：照亮前面的地面
    for (const k of this.world.zm?.turrets ?? []) {
      if (!k.firing) continue;
      const fx = (k.x + Math.cos(k.angle) * FLAME.range * 0.5) * TILE - ox;
      const fy = (k.y + Math.sin(k.angle) * FLAME.range * 0.5) * TILE - oy;
      const R = FLAME.range * TILE * 0.8;
      const g2 = d.createRadialGradient(fx, fy, 0, fx, fy, R);
      g2.addColorStop(0, `rgba(0,0,0,${(0.5 + 0.1 * Math.sin(this.frame * 0.6)).toFixed(3)})`);
      g2.addColorStop(1, 'rgba(0,0,0,0)');
      d.fillStyle = g2;
      d.fillRect(fx - R, fy - R, R * 2, R * 2);
    }
    // 槍口的火光、爆炸（0.49）：照亮附近的地面一下。只在看得到的範圍裡（不會隔著牆透露開槍的人在哪）
    if (this.lights.length) {
      const now = performance.now();
      this.lights = this.lights.filter((l) => now - l.t < l.dur);
      d.save();
      this.polygonPath(d, vis, ox, oy);
      d.clip();
      for (const l of this.lights) {
        const k = 1 - (now - l.t) / l.dur;
        const lx = l.x * TILE - ox;
        const ly = l.y * TILE - oy;
        const R = l.r * TILE;
        const g3 = d.createRadialGradient(lx, ly, 0, lx, ly, R);
        g3.addColorStop(0, `rgba(0,0,0,${(l.a * k).toFixed(3)})`);
        g3.addColorStop(1, 'rgba(0,0,0,0)');
        d.fillStyle = g3;
        d.fillRect(lx - R, ly - R, R * 2, R * 2);
      }
      d.restore();
    }
    // 汽油彈的火照亮附近的地面（只有地面：角色還是要在視野裡才畫得出來）
    for (const f of this.world.fires ?? []) {
      const fade = Math.max(0, Math.min(1, (f.dur - f.t) / 1.5, f.t / 0.3));
      if (!(fade > 0)) continue;
      const fx = f.x * TILE - ox;
      const fy = f.y * TILE - oy;
      const R = f.radius * TILE * 1.7;
      const flick = 0.85 + 0.15 * Math.sin(this.frame * 0.5 + f.x);
      const g = d.createRadialGradient(fx, fy, 0, fx, fy, R);
      g.addColorStop(0, `rgba(0,0,0,${(0.55 * fade * flick).toFixed(3)})`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      d.fillStyle = g;
      d.fillRect(fx - R, fy - R, R * 2, R * 2);
    }
    d.globalCompositeOperation = 'source-over';
  }

  drawCrosshair(mx, my, gap) {
    const ctx = this.ctx;
    const x = Math.round(mx);
    const y = Math.round(my);
    const len = 3;
    const bars = [
      [x - gap - len, y, len, 1],
      [x + gap + 1, y, len, 1],
      [x, y - gap - len, 1, len],
      [x, y + gap + 1, 1, len],
    ];
    ctx.fillStyle = 'rgba(0,0,0,0.7)';
    for (const [bx, by, bw, bh] of bars) ctx.fillRect(bx - 1, by - 1, bw + 2, bh + 2);
    ctx.fillStyle = '#d9d2c3';
    for (const [bx, by, bw, bh] of bars) ctx.fillRect(bx, by, bw, bh);
  }

  drawDebug(vis, sx, sy, p, ox, oy) {
    const ctx = this.ctx;
    ctx.save();
    this.polygonPath(ctx, vis, ox, oy);
    ctx.strokeStyle = 'rgba(120,220,140,0.5)';
    ctx.lineWidth = 1;
    ctx.stroke();
    if (p.noise > 0) {
      ctx.beginPath();
      ctx.arc(sx, sy, p.noise * TILE, 0, TAU);
      ctx.strokeStyle = 'rgba(240,200,90,0.6)';
      ctx.setLineDash([3, 3]);
      ctx.stroke();
    }
    ctx.restore();
  }

  // ---------- 搶劫模式的地物（0.64） ----------

  // 金庫門：厚鋼板、鉚釘；兩格中間是轉盤（左右各畫一半）
  drawVault(g, X, Y, left, right) {
    g.fillStyle = '#24272b';
    g.fillRect(X, Y, TILE, TILE);
    g.fillStyle = '#5a6068';
    g.fillRect(X + (left ? 0 : 1), Y + 1, TILE - (left ? 0 : 1) - (right ? 0 : 1), 14);
    g.fillStyle = '#737a83';
    g.fillRect(X + (left ? 0 : 1), Y + 1, TILE - (left ? 0 : 1) - (right ? 0 : 1), 2);
    g.fillStyle = '#3a3e44';
    for (const ry of [4, 12]) for (const rx of [3, 12]) g.fillRect(X + rx, Y + ry, 1, 1);
    const cx = right ? X + 16 : left ? X : X + 8;
    g.strokeStyle = '#c8ccd2';
    g.lineWidth = 1.5;
    g.beginPath();
    g.arc(cx, Y + 8, 4.5, 0, TAU);
    g.stroke();
    g.fillStyle = '#c8ccd2';
    g.fillRect(cx - 5, Y + 7.5, 10, 1);
    g.fillRect(cx - 0.5, Y + 3, 1, 10);
  }

  // 保險櫃：深灰的鐵箱、轉盤；鑽開的：門開著、裡面是黑的
  drawHeistSafe(g, X, Y, open) {
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.fillRect(X + 3, Y + 4, 13, 12);
    g.fillStyle = '#3e4246';
    g.fillRect(X + 1, Y + 2, 14, 13);
    g.fillStyle = '#5a5f65';
    g.fillRect(X + 1, Y + 2, 14, 2);
    if (open) {
      g.fillStyle = '#0c0d0e';
      g.fillRect(X + 3, Y + 5, 10, 8);
      g.fillStyle = '#6a7078';
      g.fillRect(X + 12, Y + 5, 3, 9);
      return;
    }
    g.fillStyle = '#9aa0a8';
    g.beginPath();
    g.arc(X + 8, Y + 9, 2.5, 0, TAU);
    g.fill();
    g.fillStyle = '#2a2d30';
    g.fillRect(X + 8, Y + 8, 1, 2);
  }

  // 珠寶櫃：木頭底座、玻璃（裡面亮晶晶的）；打破的：碎玻璃、空的
  drawDisplay(g, X, Y, broken, x, y) {
    g.fillStyle = 'rgba(0,0,0,0.3)';
    g.fillRect(X + 1, Y + 12, 15, 4);
    g.fillStyle = '#5a3a24';
    g.fillRect(X + 1, Y + 8, 14, 6);
    g.fillStyle = '#7a5434';
    g.fillRect(X + 1, Y + 8, 14, 1);
    if (broken) {
      g.fillStyle = 'rgba(190,225,240,0.55)';
      for (const [sx, sy] of [[3, 6], [7, 4], [11, 7], [13, 3], [5, 2]]) g.fillRect(X + sx, Y + sy, 2, 1);
      g.fillStyle = '#2a1a10';
      g.fillRect(X + 3, Y + 9, 10, 3);
      return;
    }
    g.fillStyle = 'rgba(170,215,235,0.45)';
    g.fillRect(X + 1, Y + 1, 14, 8);
    g.fillStyle = 'rgba(230,248,255,0.8)';
    g.fillRect(X + 2, Y + 2, 5, 1);
    const sparkle = ['#ffe680', '#f0f4ff', '#ff8aa0', '#8ae0ff'];
    for (let i = 0; i < 3; i++) {
      g.fillStyle = sparkle[Math.floor(hash2(x * 3 + i, y, 91) * sparkle.length)];
      g.fillRect(X + 3 + i * 4, Y + 5 + (i % 2), 2, 2);
    }
  }

  // 門禁門：鐵門、旁邊有讀卡機（紅燈）
  drawCardDoor(g, X, Y, x, y) {
    this.drawLockedDoor(g, X, Y, x, y);
    g.fillStyle = '#1a1c1e';
    g.fillRect(X + 11, Y + 6, 4, 5);
    g.fillStyle = '#e04030';
    g.fillRect(X + 12, Y + 7, 2, 1);
    g.fillStyle = '#8a9096';
    g.fillRect(X + 12, Y + 9, 2, 1);
  }

  // 保全室的電腦（0.66）：桌上幾台螢幕
  drawConsole(g, X, Y) {
    g.fillStyle = 'rgba(0,0,0,0.3)';
    g.fillRect(X + 1, Y + 11, 15, 5);
    g.fillStyle = '#4a3a2a';
    g.fillRect(X, Y + 8, 16, 6);
    g.fillStyle = '#1a1c20';
    for (const sx of [1, 6, 11]) g.fillRect(X + sx, Y + 2, 4, 5);
    g.fillStyle = '#4a8a9a';
    for (const sx of [2, 7, 12]) g.fillRect(X + sx, Y + 3, 2, 3);
  }

  // 名牌包的架子（0.66）：木架上幾個顏色不同的包；拿空的只剩架子
  drawShelf(g, X, Y, full, x, y) {
    g.fillStyle = 'rgba(0,0,0,0.3)';
    g.fillRect(X + 1, Y + 12, 15, 4);
    g.fillStyle = '#6a4a2a';
    g.fillRect(X + 1, Y + 3, 14, 10);
    g.fillStyle = '#8a643a';
    g.fillRect(X + 1, Y + 7, 14, 1);
    if (!full) return;
    const cols = ['#c83a3a', '#e8d070', '#3a6ac8', '#2a2a2a', '#e8a0b8', '#5ab070'];
    for (let i = 0; i < 3; i++) {
      g.fillStyle = cols[Math.floor(hash2(x * 3 + i, y, 77) * cols.length)];
      g.fillRect(X + 2 + i * 4, Y + 4, 3, 3);
      g.fillStyle = cols[Math.floor(hash2(x, y * 3 + i, 78) * cols.length)];
      g.fillRect(X + 2 + i * 4, Y + 9, 3, 3);
    }
  }

  // 逃亡車（3 × 2 格的廂型車）：看左右、上下是不是車，畫車尾（後門）、車頭（擋風玻璃）、車頂
  drawVan(g, X, Y, map, x, y) {
    const L = map.getBlock(x - 1, y) === B.VAN;
    const R = map.getBlock(x + 1, y) === B.VAN;
    const T = map.getBlock(x, y - 1) === B.VAN;
    const D = map.getBlock(x, y + 1) === B.VAN;
    g.fillStyle = '#2b3646';
    g.fillRect(X + (L ? 0 : 1), Y + (T ? 0 : 1), TILE - (L ? 0 : 1) - (R ? 0 : 1), TILE - (T ? 0 : 1) - (D ? 0 : 1));
    g.fillStyle = '#3c4a5e';
    g.fillRect(X + (L ? 0 : 2), Y + (T ? 0 : 2), TILE - (L ? 0 : 2) - (R ? 0 : 2), 3);
    if (!R) {
      g.fillStyle = '#9ac4dc';
      g.fillRect(X + 11, Y + (T ? 0 : 3), 3, TILE - (T ? 0 : 3) - (D ? 0 : 3));
    }
    if (!L) {
      g.fillStyle = '#1a2230';
      g.fillRect(X + 1, Y + (T ? 0 : 2), 2, TILE - (T ? 0 : 2) - (D ? 0 : 2));
      if (!T) {
        g.fillStyle = '#e0c040';
        g.fillRect(X + 2, Y + 2, 1, 2);
      }
    }
    if (!D) {
      g.fillStyle = '#121418';
      for (const wx of L || R ? [4] : []) g.fillRect(X + wx, Y + 14, 6, 2);
    }
  }

  // 運鈔車（0.68，4 × 2 格）：橄欖灰的裝甲車身、黃色的條紋、鉚釘；沒有門的那一頭是車頭（擋風玻璃）；後門：中間一條縫、把手，鑽開了是黑的
  drawArmored(g, X, Y, map, x, y, b) {
    const part = (q) => q === B.ARMORED || q === B.TRUCKDOOR || q === B.TRUCKDOOR_OPEN;
    const L = part(map.getBlock(x - 1, y));
    const R = part(map.getBlock(x + 1, y));
    const T = part(map.getBlock(x, y - 1));
    const D = part(map.getBlock(x, y + 1));
    const x0 = X + (L ? 0 : 1);
    const y0 = Y + (T ? 0 : 1);
    const w = TILE - (L ? 0 : 1) - (R ? 0 : 1);
    const h = TILE - (T ? 0 : 1) - (D ? 0 : 1);
    g.fillStyle = 'rgba(0,0,0,0.3)';
    if (!D) g.fillRect(X, Y + 14, TILE, 2);
    g.fillStyle = '#4e5448';
    g.fillRect(x0, y0, w, h);
    if (!T) {
      g.fillStyle = '#687060';
      g.fillRect(x0, y0, w, 3);
    }
    if (b === B.ARMORED) {
      g.fillStyle = '#b8902a'; // 黃色的條紋（車身兩側）
      if (!T) g.fillRect(x0, Y + 6, w, 2);
      if (!D) g.fillRect(x0, Y + 8, w, 2);
      g.fillStyle = '#353a30';
      for (const rx of [3, 12]) g.fillRect(X + rx, Y + (T ? 2 : 4), 1, 1);
      if (!L || !R) { // 車頭：擋風玻璃在外側
        g.fillStyle = '#7aa0b8';
        g.fillRect(L ? X + 11 : X + 2, Y + (T ? 0 : 3), 3, TILE - (T ? 0 : 3) - (D ? 0 : 3));
      }
    } else {
      const open = b === B.TRUCKDOOR_OPEN;
      g.fillStyle = open ? '#0e0f0c' : '#43483e';
      g.fillRect(x0 + 2, y0 + (T ? 0 : 2), w - 4, h - (T ? 0 : 2) - (D ? 0 : 2));
      if (open) {
        g.fillStyle = '#5e6656'; // 打開的門板（貼在旁邊）
        g.fillRect(L ? X + 13 : X + 1, Y + (T ? 0 : 2), 2, TILE - (T ? 0 : 2) - (D ? 0 : 2));
      } else {
        g.fillStyle = '#2a2e26';
        if (T) g.fillRect(X + 2, Y, w - 4, 1); // 兩扇門的縫
        g.fillStyle = '#a8ac9c';
        g.fillRect(X + 7, Y + (T ? 3 : 10), 2, 2); // 把手
      }
    }
    if (!D) {
      g.fillStyle = '#121418';
      g.fillRect(X + 4, Y + 14, 6, 2); // 輪子
    }
  }

  // 證物櫃（0.68）：灰綠的鐵櫃、通風孔、白色的標籤；打開的：門開著、裡面黑的
  drawLocker(g, X, Y, open) {
    g.fillStyle = 'rgba(0,0,0,0.3)';
    g.fillRect(X + 2, Y + 13, 14, 3);
    g.fillStyle = '#4e5a54';
    g.fillRect(X + 1, Y + 1, 14, 13);
    g.fillStyle = '#66746c';
    g.fillRect(X + 1, Y + 1, 14, 2);
    if (open) {
      g.fillStyle = '#121412';
      g.fillRect(X + 3, Y + 4, 10, 9);
      g.fillStyle = '#7a887e';
      g.fillRect(X + 12, Y + 3, 3, 11);
      g.fillStyle = '#c8c0a8';
      g.fillRect(X + 4, Y + 11, 4, 1); // 剩下的幾張紙
      return;
    }
    g.fillStyle = '#3a443e';
    for (const vy of [5, 7, 9]) g.fillRect(X + 4, Y + vy, 6, 1);
    g.fillStyle = '#e8e4d8';
    g.fillRect(X + 11, Y + 4, 3, 2);
    g.fillStyle = '#a0a89c';
    g.fillRect(X + 11, Y + 9, 1, 3);
  }

  // 槍械架（0.68）：鐵架上直直的三把槍；拿空的只剩架子
  drawGunRack(g, X, Y, full) {
    g.fillStyle = 'rgba(0,0,0,0.3)';
    g.fillRect(X + 1, Y + 13, 15, 3);
    g.fillStyle = '#3a3e42';
    g.fillRect(X + 1, Y + 2, 14, 2);
    g.fillRect(X + 1, Y + 11, 14, 2);
    g.fillRect(X + 1, Y + 2, 1, 11);
    g.fillRect(X + 14, Y + 2, 1, 11);
    if (!full) return;
    for (const gx of [4, 8, 12]) {
      g.fillStyle = '#1e2022';
      g.fillRect(X + gx - 1, Y + 1, 2, 12);
      g.fillStyle = '#5a4a32';
      g.fillRect(X + gx - 1, Y + 9, 2, 4); // 槍托
    }
  }

  // 檔案室的電腦（0.68）：桌上一台螢幕（綠色的字）、旁邊一疊資料夾
  drawRecords(g, X, Y) {
    g.fillStyle = 'rgba(0,0,0,0.3)';
    g.fillRect(X + 1, Y + 11, 15, 5);
    g.fillStyle = '#4a3a2a';
    g.fillRect(X, Y + 8, 16, 6);
    g.fillStyle = '#1a1c20';
    g.fillRect(X + 2, Y + 1, 8, 7);
    g.fillStyle = '#123a22';
    g.fillRect(X + 3, Y + 2, 6, 5);
    g.fillStyle = '#5ae08a';
    for (const ly of [3, 5]) g.fillRect(X + 4, Y + ly, 4, 1);
    g.fillStyle = '#d8ceb0';
    g.fillRect(X + 11, Y + 4, 4, 5);
    g.fillStyle = '#c84a3a';
    g.fillRect(X + 11, Y + 6, 4, 1);
  }

  // ---------- 地面與牆的區塊快取 ----------

  getChunk(cx, cy) {
    const key = cy * 4096 + cx;
    let c = this.chunks.get(key);
    if (!c) {
      c = { canvas: makeCanvas(CHUNK * TILE, CHUNK * TILE), dirty: true };
      this.chunks.set(key, c);
    }
    if (c.dirty) {
      this.renderChunk(c.canvas, cx, cy);
      c.dirty = false;
    }
    return c.canvas;
  }

  // 火車模式（0.77）：被霧追上的那一站，整個畫面飄著一層霧（一張可以重複貼的霧，跟著時間慢慢飄）
  // 0.94 火車模式的乘客：頭上寫是誰（躲著、在等：黃；跟著人：綠；車上：白）
  passTag(e, at) {
    this.otLabel(PASS_TYPES[e.tpass.t]?.name ?? '乘客', at[0], at[1] - 13, PASS_TAG[e.tpass.s] ?? '#ffd060');
  }

  // 0.97 機廠升級過的窗戶：鐵網（木板上一層網）、鋼板（木板換成鐵板的樣子）
  // 1.16.0 天賦「搜刮」的最終升級（眼尖）：空的箱子蓋一層暗色（mark false，地圖那一層）、畫一個叉（mark true，蓋在黑暗上面：遠遠就看得出來）
  drawEmptyBoxes(ox, oy, mark) {
    const world = this.world;
    const ctx = this.ctx;
    ctx.save();
    ctx.lineWidth = 1.5;
    for (const [x, y] of lootBoxes(world)) {
      const c = world.containerAt.get(y * world.map.w + x);
      if (!c || !boxLooksEmpty(world, c)) continue;
      const sx = Math.round(x * TILE - ox);
      const sy = Math.round(y * TILE - oy);
      if (sx < -TILE || sy < -TILE || sx > VIEW_W || sy > VIEW_H) continue;
      if (!mark) {
        ctx.fillStyle = 'rgba(8, 8, 12, 0.55)';
        ctx.fillRect(sx, sy, TILE, TILE);
        continue;
      }
      ctx.strokeStyle = 'rgba(210, 200, 180, 0.6)';
      ctx.beginPath();
      ctx.moveTo(sx + 5, sy + 5);
      ctx.lineTo(sx + TILE - 5, sy + TILE - 5);
      ctx.moveTo(sx + TILE - 5, sy + 5);
      ctx.lineTo(sx + 5, sy + TILE - 5);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 1.28.0 駕駛室牆上的驅屍汽笛拉繩（北邊）、蒸汽閥門（南邊）：機廠裝了才畫
  drawCabTools(ox, oy) {
    const run = this.world.zm.train.run;
    const C = cabTools(this.world);
    const ctx = this.ctx;
    if (hasLup(run, 'horn')) {
      const x = Math.round((C.horn.x + 0.5) * TILE - ox);
      const y = Math.round((C.horn.y + 1) * TILE - oy);
      ctx.fillStyle = '#c8b48a'; // 拉繩
      ctx.fillRect(x, y - 2, 1, 7);
      ctx.fillStyle = '#b8402a'; // 拉環
      ctx.fillRect(x - 2, y + 5, 5, 2);
    }
    if (hasLup(run, 'vent')) {
      const x = Math.round((C.vent.x + 0.5) * TILE - ox);
      const y = Math.round(C.vent.y * TILE - oy);
      ctx.strokeStyle = '#c83a2a'; // 閥門的紅色手輪
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y - 3, 3, 0, TAU);
      ctx.moveTo(x - 3, y - 3);
      ctx.lineTo(x + 3, y - 3);
      ctx.stroke();
    }
  }

  // 1.27.0 窗外的尖刺護欄：窗戶外面那一格畫一排往外的鐵刺（快磨壞了變紅）
  drawSpikes(ox, oy) {
    const sp = this.world.zm.train.run?.spikes;
    if (!sp?.some((v) => v > 0)) return;
    const ctx = this.ctx;
    // 1.31.4 使用者：做得更細緻（trainart.js 的 spikeSprite：橫木、削尖包鐵的木樁、刺鐵絲；刺過的尖上有血，剩不到一半斷一根）
    //   刺到殭屍（還剩的變少了）：晃一下
    const now = performance.now();
    sp.forEach((v, wi) => {
      if (v < (this.spikeSeen[wi] ?? 0) - 1e-6) this.spikeJab[wi] = now;
      this.spikeSeen[wi] = v;
    });
    this.spikeArt ??= new Map();
    for (const w of this.world.zm.windows) {
      const left = (sp[w.wi] ?? 0) / TSPIKE.hp;
      if (left <= 0) continue;
      const ex = (w.x + 0.5 + w.dx * 0.5) * TILE - ox; // 牆外緣
      const ey = (w.y + 0.5 + w.dy * 0.5) * TILE - oy;
      if (ex < -TILE * 2 || ey < -TILE * 2 || ex > VIEW_W + TILE * 2 || ey > VIEW_H + TILE * 2) continue;
      const wear = left >= 0.75 ? 0 : left >= TSPIKE.low ? 1 : left >= 0.25 ? 2 : 3;
      const key = `${w.dx},${w.dy},${wear}`;
      let art = this.spikeArt.get(key);
      if (!art) this.spikeArt.set(key, (art = spikeSprite(w.dx, w.dy, wear)));
      const jab = now - (this.spikeJab[w.wi] ?? -1e9) < 140 ? (Math.floor(now / 35) % 2 ? 1 : -1) : 0;
      ctx.drawImage(art.cv, Math.round(ex - art.ax - w.dy * jab), Math.round(ey - art.ay + w.dx * jab));
    }
  }

  // 1.46.0 車頭前面的砲塔座：車頭前面地上一塊有鉚釘的鐵板（砲塔蓋在上面），駕駛室上面的牆一個操作盤（小螢幕、兩個按鈕）
  drawFrontMount(ox, oy) {
    const S = turretSpots(layOf(this.world))[4];
    if (!S) return;
    const ctx = this.ctx;
    const bx = S.x * TILE - ox;
    const by = S.y * TILE - oy;
    ctx.fillStyle = '#3a3e44';
    ctx.fillRect(bx - 9, by - 9, 18, 18);
    ctx.fillStyle = '#50565e';
    ctx.fillRect(bx - 8, by - 8, 16, 16);
    ctx.fillStyle = '#7a8088';
    for (const [dx, dy] of [[-6, -6], [5, -6], [-6, 5], [5, 5]]) ctx.fillRect(bx + dx, by + dy, 1.5, 1.5);
    const px = S.use.x * TILE - ox;
    const py = S.use.y * TILE - oy;
    ctx.fillStyle = '#2a2c30';
    ctx.fillRect(px + 3, py + TILE - 9, TILE - 6, 7);
    ctx.fillStyle = (this.frame >> 5) % 2 ? '#7ad07a' : '#4a9a4a'; // 小螢幕
    ctx.fillRect(px + 5, py + TILE - 8, 6, 4);
    ctx.fillStyle = '#e8c84a';
    ctx.fillRect(px + 13, py + TILE - 7, 2, 2);
    ctx.fillStyle = '#e86a4a';
    ctx.fillRect(px + 16, py + TILE - 7, 2, 2);
  }

  drawWindowUpgrades(ox, oy) {
    const lvs = this.world.zm.train.run?.winLv;
    const xs = this.world.zm.train.run?.winX; // 1.32.0 窗戶的最後一級
    if (!lvs?.some((v) => v > 0)) return;
    const ctx = this.ctx;
    const map = this.world.map;
    const A = this.trainArt;
    for (const w of this.world.zm.windows) {
      const lv = lvs[w.wi] ?? 0;
      if (lv <= 0 || w.steel) continue;
      const x = Math.round(w.x * TILE - ox);
      const y = Math.round(w.y * TILE - oy);
      if (x < -TILE || y < -TILE || x > VIEW_W || y > VIEW_H) continue;
      const n = boardsAt(map.getBlock(w.x, w.y));
      const vert = this.trainVert.has(w.y * map.w + w.x);
      if (lv >= 2 && A.boards.steel && n >= 0) ctx.drawImage(A.boards.steel[vert ? 'v' : 'h'][n], x, y);
      // 鐵網：細細的格子（鋼板也有一圈鐵框）
      ctx.strokeStyle = lv >= 2 ? 'rgba(150,156,164,0.9)' : 'rgba(170,176,184,0.75)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      if (lv === 1) {
        for (let k = 2; k < TILE; k += 4) {
          ctx.moveTo(x + k + 0.5, y);
          ctx.lineTo(x + k + 0.5, y + TILE);
          ctx.moveTo(x, y + k + 0.5);
          ctx.lineTo(x + TILE, y + k + 0.5);
        }
      } else ctx.rect(x + 0.5, y + 0.5, TILE - 1, TILE - 1);
      ctx.stroke();
      if (xs?.[w.wi]) this.drawWinX(x, y, w, vert);
    }
  }

  // 1.32.0 窗戶的最後一級：電網（藍色的電線，偶爾閃一下）、尖刺窗（往外的鐵刺）、厚鋼板（更暗、粗框、鉚釘）
  drawWinX(x, y, w, vert) {
    const ctx = this.ctx;
    const br = this.world.zm.train.run?.winBr;
    const T = TILE;
    if (br === 'thick') {
      ctx.fillStyle = 'rgba(40,44,50,0.45)';
      ctx.fillRect(x, y, T, T);
      ctx.strokeStyle = 'rgba(90,96,106,1)';
      ctx.lineWidth = 2;
      ctx.strokeRect(x + 1, y + 1, T - 2, T - 2);
      ctx.fillStyle = '#b8bec6';
      for (const [rx, ry] of [[3, 3], [T - 4, 3], [3, T - 4], [T - 4, T - 4]]) ctx.fillRect(x + rx - 0.5, y + ry - 0.5, 1.5, 1.5);
    } else if (br === 'elec') {
      const lit = (Math.floor(this.world.time * 6 + w.wi * 3) % 9) === 0;
      ctx.strokeStyle = lit ? 'rgba(200,240,255,1)' : 'rgba(110,170,230,0.9)';
      ctx.lineWidth = lit ? 1.5 : 1;
      ctx.beginPath();
      for (const k of [T * 0.3, T * 0.55, T * 0.8]) {
        if (vert) {
          ctx.moveTo(x + k, y);
          ctx.lineTo(x + k, y + T);
        } else {
          ctx.moveTo(x, y + k);
          ctx.lineTo(x + T, y + k);
        }
      }
      ctx.stroke();
      ctx.fillStyle = '#e8e0c8'; // 絕緣子
      for (const k of [T * 0.3, T * 0.55, T * 0.8]) {
        if (vert) ctx.fillRect(x + k - 1, y, 2, 2);
        else ctx.fillRect(x, y + k - 1, 2, 2);
      }
    } else if (br === 'spike') {
      ctx.fillStyle = '#d4dae2';
      ctx.strokeStyle = 'rgba(30,32,38,0.85)';
      ctx.lineWidth = 1;
      const out = 6; // 往外刺出來幾像素
      for (let k = 3; k < T; k += 5) {
        ctx.beginPath();
        if (w.dy) {
          const ey = w.dy < 0 ? y : y + T;
          ctx.moveTo(x + k - 2, ey);
          ctx.lineTo(x + k + 2, ey);
          ctx.lineTo(x + k, ey + w.dy * out);
        } else {
          const ex = w.dx < 0 ? x : x + T;
          ctx.moveTo(ex, y + k - 2);
          ctx.lineTo(ex, y + k + 2);
          ctx.lineTo(ex + w.dx * out, y + k);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    }
  }

  // 0.96 鍋爐（車頭駕駛室前面）：被打過（沒滿）就在上面畫一條血條，蓋在黑暗上面（遠遠的也看得到在掉）
  drawBoilerBar(ox, oy) {
    const hp = this.world.zm.train.run?.boiler;
    const max = boilerMax(this.world.zm.train.run);
    if (!Number.isFinite(hp) || hp >= max) return;
    const ctx = this.ctx;
    const x = Math.round(layOf(this.world).boiler * TILE - ox - 10); // 0.98 加掛了車廂：跟著車頭往前移
    const y = Math.round(BOILER.y0 * TILE - oy - 14);
    if (x < -40 || y < -20 || x > VIEW_W + 40 || y > VIEW_H + 20) return;
    const k = Math.max(0, Math.min(1, hp / max));
    ctx.fillStyle = 'rgba(0,0,0,0.75)';
    ctx.fillRect(x - 1, y - 1, 38, 5);
    ctx.fillStyle = k > 0.5 ? '#e8b048' : k > 0.25 ? '#e87a38' : this.frame % 20 < 10 ? '#ff3a2a' : '#a01a10';
    ctx.fillRect(x, y, Math.round(36 * k), 3);
    this.otLabel('鍋爐', x + 18, y - 6, '#ffd8a0');
  }

  // 1.32.1 釘板陷阱（sim/traintools.js）：一塊木板上釘滿長釘；踩過的釘子沾血
  // 1.48.0 陷阱：拒馬（交叉的木頭、道釘）、詭雷（綠罐子、閃紅燈、兩條絆線）、油桶（紅色鐵桶）；窗外的通電鐵網（尖刺護欄再外面一點：鐵絲網＋偶爾的電光）
  drawXTraps(ox, oy) {
    const T = this.world.zm.train;
    const ctx = this.ctx;
    for (const k of T.run?.xtraps ?? []) {
      const x = Math.round(k.x * TILE - ox);
      const y = Math.round(k.y * TILE - oy);
      if (x < -16 || y < -16 || x > VIEW_W + 16 || y > VIEW_H + 16) continue;
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.fillRect(x - 6, y + 2, 13, 4);
      if (k.k === 'cheval') {
        ctx.strokeStyle = '#6a4c2c';
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (const dx of [-4, 0, 4]) {
          ctx.moveTo(x + dx - 3, y - 4);
          ctx.lineTo(x + dx + 3, y + 3);
          ctx.moveTo(x + dx + 3, y - 4);
          ctx.lineTo(x + dx - 3, y + 3);
        }
        ctx.stroke();
        ctx.fillStyle = '#86603a';
        ctx.fillRect(x - 8, y - 1, 16, 1.5);
        ctx.fillStyle = k.n < TTRAP.cheval.n / 2 ? '#9a2018' : '#d8dce0'; // 道釘的尖（刺過很多：沾血）
        for (const dx of [-7, -3, 1, 5]) ctx.fillRect(x + dx, y - 5, 1, 1.5);
      } else if (k.k === 'mine') {
        ctx.strokeStyle = 'rgba(210,200,160,0.7)'; // 絆線
        ctx.lineWidth = 0.6;
        ctx.beginPath();
        ctx.moveTo(x - 8, y + 1);
        ctx.lineTo(x + 8, y + 1);
        ctx.stroke();
        ctx.fillStyle = '#4b5a34';
        ctx.fillRect(x - 3, y - 3, 6, 6);
        ctx.fillStyle = '#5e6e44';
        ctx.fillRect(x - 3, y - 3, 6, 1);
        ctx.fillStyle = (this.frame >> 4) % 3 === 0 ? '#ff5a3a' : '#6a1a12';
        ctx.fillRect(x - 0.5, y - 2, 1.5, 1.5);
      } else if (k.k === 'barrel') {
        ctx.fillStyle = '#a83a2a';
        ctx.beginPath();
        ctx.arc(x, y, 5, 0, TAU);
        ctx.fill();
        ctx.strokeStyle = '#e8c84a';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(x, y, 3.5, 0, TAU);
        ctx.stroke();
        ctx.fillStyle = '#3a1a12';
        ctx.fillRect(x - 1, y - 1, 2, 2);
      }
    }
    const wires = T.run?.wires;
    if (!wires?.some((v) => v > 0)) return;
    for (const w of this.world.zm.windows) {
      if (!(wires[w.wi] > 0)) continue;
      const cx = (w.x + 0.5 + w.dx * 1.35) * TILE - ox; // 窗外 1.35 格（尖刺護欄在 1 格左右：兩個疊得開）
      const cy = (w.y + 0.5 + w.dy * 1.35) * TILE - oy;
      const along = w.dy !== 0; // 窗戶在上下：鐵絲網橫的
      ctx.strokeStyle = 'rgba(170,176,186,0.85)';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      for (let i = -2; i <= 2; i++) {
        const o = i * 3;
        if (along) {
          ctx.moveTo(cx - 8, cy + o * 0.4);
          ctx.lineTo(cx + 8, cy + o * 0.4);
        } else {
          ctx.moveTo(cx + o * 0.4, cy - 8);
          ctx.lineTo(cx + o * 0.4, cy + 8);
        }
      }
      ctx.stroke();
      if ((this.frame + w.wi * 7) % 40 < 3) { // 偶爾一道電光
        ctx.strokeStyle = 'rgba(150,220,255,0.9)';
        ctx.beginPath();
        ctx.moveTo(cx - (along ? 7 : 0), cy - (along ? 0 : 7));
        ctx.lineTo(cx + (along ? -1 : 2), cy + (along ? 2 : -1));
        ctx.lineTo(cx + (along ? 7 : 0), cy + (along ? 0 : 7));
        ctx.stroke();
      }
    }
  }

  drawNailTraps(ox, oy) {
    const list = this.world.zm.train.run?.ntraps;
    if (!list?.length) return;
    const ctx = this.ctx;
    for (const k of list) {
      const x = Math.round(k.x * TILE - ox);
      const y = Math.round(k.y * TILE - oy);
      if (x < -16 || y < -16 || x > VIEW_W + 16 || y > VIEW_H + 16) continue;
      ctx.fillStyle = 'rgba(0,0,0,0.4)';
      ctx.fillRect(x - 5, y - 2, 12, 7);
      ctx.fillStyle = '#6a4a2e';
      ctx.fillRect(x - 6, y - 4, 12, 7);
      ctx.fillStyle = '#8a6440';
      ctx.fillRect(x - 6, y - 4, 12, 1);
      ctx.fillStyle = '#3a2a1a';
      ctx.fillRect(x - 6, y + 2, 12, 1);
      ctx.fillRect(x - 1, y - 3, 1, 5); // 兩塊木板的縫
      const bloody = Math.round(((TTOOL.trap.uses - k.n) / TTOOL.trap.uses) * 8);
      for (let i = 0; i < 8; i++) {
        const nx = x - 5 + (i % 4) * 3 + (i >= 4 ? 1 : 0);
        const ny = y - 3 + Math.floor(i / 4) * 3;
        ctx.fillStyle = i < bloody ? '#9a2018' : '#d8dce0';
        ctx.fillRect(nx, ny, 1, 1);
        ctx.fillStyle = 'rgba(0,0,0,0.5)';
        ctx.fillRect(nx + 1, ny + 1, 1, 1);
      }
    }
  }

  // 1.32.1 臨時加固板：釘在窗戶上的一片鐵板（四角的釘子）；撐到離開這一站
  drawBraces(ox, oy) {
    const br = this.world.zm.train.brace;
    if (!br?.length) return;
    const ctx = this.ctx;
    for (const w of this.world.zm.windows) {
      if (!br.includes(w.wi)) continue;
      const x = Math.round(w.x * TILE - ox);
      const y = Math.round(w.y * TILE - oy);
      if (x < -TILE || y < -TILE || x > VIEW_W || y > VIEW_H) continue;
      const vert = w.dx !== 0;
      const [rx, ry, rw, rh] = vert ? [x + 4, y + 1, 8, 14] : [x + 1, y + 4, 14, 8];
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.fillRect(rx + 1, ry + 1, rw, rh);
      ctx.fillStyle = '#5e646c';
      ctx.fillRect(rx, ry, rw, rh);
      ctx.fillStyle = '#8a9098';
      ctx.fillRect(rx, ry, rw, 1);
      ctx.fillRect(rx, ry, 1, rh);
      ctx.fillStyle = '#2e3236';
      ctx.fillRect(rx, ry + rh - 1, rw, 1);
      ctx.fillStyle = '#c8ccd0';
      for (const [px, py] of [[rx + 1, ry + 1], [rx + rw - 2, ry + 1], [rx + 1, ry + rh - 2], [rx + rw - 2, ry + rh - 2]]) ctx.fillRect(px, py, 1, 1);
    }
  }

  // 1.31.5 鍋爐房前面的安全門（sim/traincab.js）：關著：一片鐵柵（中間黃黑的警示條，被打得越兇缺越多根）；開著：縮到上下兩頭
  drawCabDoor(ox, oy) {
    const run = this.world.zm.train.run;
    const hp = Math.max(0, run?.cabDoor ?? 0);
    if (hp <= 0) return;
    const ctx = this.ctx;
    const gx = layOf(this.world).gapC;
    const x = Math.round(gx * TILE - ox);
    const y = Math.round((TOP_ROW + 2) * TILE - oy);
    if (x < -TILE || y < -TILE * 2 || x > VIEW_W || y > VIEW_H) return;
    const shut = this.world.map.getBlock(gx, TOP_ROW + 2) === B.FENCE;
    const k = hp / CABDOOR.hp;
    const H = TILE * 2;
    const px = x + TILE / 2 - 3; // 鐵柵 6 像素寬，在走道中間
    // 上下的門框（軌道）
    ctx.fillStyle = '#2a2c30';
    ctx.fillRect(px - 1, y - 2, 8, 3);
    ctx.fillRect(px - 1, y + H - 1, 8, 3);
    if (!shut) {
      ctx.fillStyle = '#6a7078';
      ctx.fillRect(px, y, 6, 3);
      ctx.fillRect(px, y + H - 3, 6, 3);
      return;
    }
    ctx.fillStyle = 'rgba(0,0,0,0.45)'; // 影子
    ctx.fillRect(px + 1, y + 1, 6, H);
    ctx.fillStyle = '#4b5056';
    ctx.fillRect(px, y, 6, H);
    ctx.fillStyle = '#7c848c'; // 左邊、上面亮一點（光從左上來）
    ctx.fillRect(px, y, 1, H);
    // 橫的鐵條：被打得越兇缺越多根
    const gone = Math.round((1 - k) * 6);
    ctx.fillStyle = '#9aa2aa';
    for (let i = 0; i < 9; i++) {
      if (i % 3 === 1 && Math.floor(i / 3) < gone / 2) continue;
      ctx.fillRect(px + 1, y + 2 + i * 3.4, 4, 1);
    }
    // 中間黃黑的警示條
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = i % 2 ? '#1a1a1a' : '#e0b030';
      ctx.fillRect(px, y + H / 2 - 3 + i * 2, 6, 2);
    }
    // 被打過：鏽、凹痕
    if (k < 0.6) {
      ctx.fillStyle = 'rgba(138,68,38,0.8)';
      ctx.fillRect(px + 2, y + 5, 2, 2);
      ctx.fillRect(px + 3, y + H - 8, 2, 2);
    }
    if (k < 0.3) {
      ctx.fillStyle = '#1a1a1a';
      ctx.fillRect(px + 1, y + 9, 3, 2);
      ctx.fillRect(px + 2, y + H - 13, 3, 2);
    }
  }

  // 1.31.5 安全門被打了（沒滿）：門上面一條血條（蓋在黑暗上面）
  drawCabDoorBar(ox, oy) {
    const hp = Math.max(0, this.world.zm.train.run?.cabDoor ?? 0);
    if (hp <= 0 || hp >= CABDOOR.hp) return;
    const ctx = this.ctx;
    const x = Math.round(layOf(this.world).gapC * TILE - ox - 6);
    const y = Math.round(TOP_ROW * TILE - oy - 22);
    if (x < -40 || y < -20 || x > VIEW_W + 40 || y > VIEW_H + 20) return;
    const k = Math.max(0, Math.min(1, hp / CABDOOR.hp));
    ctx.fillStyle = 'rgba(0,0,0,0.75)';
    ctx.fillRect(x - 1, y - 1, 30, 5);
    ctx.fillStyle = k > 0.5 ? '#a8b0b8' : k > 0.25 ? '#e87a38' : this.frame % 20 < 10 ? '#ff3a2a' : '#a01a10';
    ctx.fillRect(x, y, Math.round(28 * k), 3);
    this.otLabel('安全門', x + 14, y - 6, '#d0d8e0');
  }

  // 0.93.3 車站、搜刮站：下車的門門框一閃一閃、門外一個往外的箭頭
  //   1.31.5 每一節車廂上下各一扇（trainDoors）；「車門」的字只寫在離自己最近的那一扇
  drawTrainDoor(ox, oy) {
    const ctx = this.ctx;
    const map = this.world.map;
    const me = this.world.player;
    const k = 0.5 + 0.5 * Math.sin(this.frame * 0.12);
    const doors = trainDoors(layOf(this.world)).filter((d) => {
      const b = map.getBlock(d.x, d.y);
      return b === B.DOOR || b === B.DOOR_OPEN;
    });
    const dist = (d) => Math.hypot(d.x + 0.5 - me.x, d.y + 0.5 - me.y);
    let near = null;
    for (const d of doors) if (!near || dist(d) < dist(near)) near = d;
    ctx.save();
    for (const d of doors) {
      const x = Math.round(d.x * TILE - ox);
      const y = Math.round(d.y * TILE - oy);
      if (x < -40 || y < -40 || x > VIEW_W + 40 || y > VIEW_H + 40) continue;
      ctx.strokeStyle = `rgba(255, 208, 96, ${(0.45 + 0.5 * k).toFixed(3)})`;
      ctx.lineWidth = 1;
      ctx.strokeRect(x - 1.5, y - 1.5, TILE + 3, TILE + 3);
      ctx.fillStyle = `rgba(255, 208, 96, ${(0.4 + 0.55 * k).toFixed(3)})`;
      const up = d.side === 'n'; // 上面那一扇：箭頭往上
      const ax = x + TILE / 2;
      const ay = up ? y - 3 - Math.round(2 * k) : y + TILE + 3 + Math.round(2 * k);
      ctx.beginPath();
      ctx.moveTo(ax - 4, ay);
      ctx.lineTo(ax + 4, ay);
      ctx.lineTo(ax, ay + (up ? -4 : 4));
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    if (!near) return;
    const x = Math.round(near.x * TILE - ox);
    const y = Math.round(near.y * TILE - oy);
    if (x < -40 || y < -40 || x > VIEW_W + 40 || y > VIEW_H + 40) return;
    const open = map.getBlock(near.x, near.y) === B.DOOR_OPEN;
    this.otLabel(open ? '車門' : '車門（E 開）', x + TILE / 2, near.side === 'n' ? y - 14 : y - 7, '#ffd060');
  }

  drawTrainMist(ox, oy) {
    if (!this.mistTex) {
      const N = 128;
      const cv = makeCanvas(N, N);
      const g = cv.getContext('2d');
      const img = g.createImageData(N, N);
      for (let y = 0; y < N; y++) {
        for (let x = 0; x < N; x++) {
          // 可以無縫重複：四個角落的雜訊混在一起
          const u = x / N;
          const v = y / N;
          const f = (a, b) => fbm(a / 22, b / 22, 977);
          const n = f(x, y) * (1 - u) * (1 - v) + f(x - N, y) * u * (1 - v) + f(x, y - N) * (1 - u) * v + f(x - N, y - N) * u * v;
          const i = (y * N + x) * 4;
          img.data[i] = 186;
          img.data[i + 1] = 192;
          img.data[i + 2] = 196;
          img.data[i + 3] = Math.max(0, Math.min(255, (n - 0.25) * 330));
        }
      }
      g.putImageData(img, 0, 0);
      this.mistTex = cv;
    }
    const ctx = this.ctx;
    const t = this.world.time;
    const N = this.mistTex.width * 3;
    ctx.save();
    ctx.globalAlpha = 0.5;
    const sx = -(((ox * 0.6 + t * 9) % N) + N) % N;
    const sy = -(((oy * 0.6 + t * 2) % N) + N) % N;
    for (let y = sy; y < VIEW_H; y += N) for (let x = sx; x < VIEW_W; x += N) ctx.drawImage(this.mistTex, x, y, N, N);
    ctx.restore();
  }

  // 火車模式開車（0.78）：地面一直往後捲（可以無縫重複的一條；檔位越快越糊）。只畫在地圖的範圍裡
  drawDriveGround(ox, oy, frameDt) {
    const world = this.world;
    const T = world.zm?.train;
    const D = T?.drive;
    if (!D) return;
    const target = D.done * TILE;
    if (this.driveScroll === null || Math.abs(target - this.driveScroll) > 48) this.driveScroll = target;
    else {
      if (!world.zm.over && T.phase === 'drive') this.driveScroll += trainSpeed(T) * TILE * Math.min(0.1, frameDt); // 1.1.0 照車頭
      this.driveScroll += (target - this.driveScroll) * Math.min(1, 3 * frameDt);
    }
    const strip = this.trainArt.ground[D.crawl ? 0 : Math.max(0, Math.min(2, D.gear))];
    const W = strip.width;
    const ctx = this.ctx;
    ctx.save();
    ctx.beginPath();
    ctx.rect(-ox, -oy, world.map.w * TILE, world.map.h * TILE);
    ctx.clip();
    const s = Math.round(this.driveScroll + ox);
    for (let x = -(((s % W) + W) % W); x < VIEW_W; x += W) ctx.drawImage(strip, x, -oy);
    this.drawDriveSecs(ox, oy);
    ctx.restore();
  }

  // 1.31.4 使用者：開車的時候地上的血跡一直黏在畫面上（地面往後捲，血跡畫在固定的位置）
  //   開車的世界：火車外面的血跡記下噴出來的時候地面捲到哪裡（s0），之後跟著地面往後捲，捲出地圖就拿掉；車上的照舊
  driveDecals(world) {
    if (!world.zm?.train?.drive || this.driveScroll === null) return null;
    const box = trainRooms(world)[0]?.inside;
    return { scroll: this.driveScroll, onTrain: (x, y) => Boolean(box) && x >= box.x0 && x < box.x1 && y >= box.y0 && y < box.y1 };
  }

  // 1.10.0 隧道、長橋：照這段路開了多遠，從前面進來、往後捲（開到 a 的時候隧道口在火車中間）
  drawDriveSecs(ox, oy) {
    const world = this.world;
    const T = world.zm?.train;
    const D = T?.drive;
    if (!D?.secs?.length || !(D.dist > 0)) return;
    const ctx = this.ctx;
    const W = world.map.w;
    const H = world.map.h;
    const mid = driveMid(T.lay ?? layOf(world));
    const done = this.driveScroll / TILE;
    const pat = this.secPatterns();
    const shift = new DOMMatrix([1, 0, 0, 1, -Math.round(this.driveScroll + ox), -oy]);
    pat.rock.setTransform(shift);
    pat.water.setTransform(shift);
    const R = (x0, y0, x1, y1) => ctx.fillRect(Math.round(x0 * TILE - ox), Math.round(y0 * TILE - oy), Math.round((x1 - x0) * TILE), Math.round((y1 - y0) * TILE));
    for (const s of D.secs) {
      const x0 = mid + s.a * D.dist - done;
      const x1 = mid + s.b * D.dist - done;
      if (x1 < 0 || x0 > W) continue;
      const a = Math.max(0, x0);
      const b = Math.min(W, x1);
      if (s.k === 'tunnel') {
        const band = DRIVE_SECS.tunnel.band;
        const top = TOP_ROW - band;
        const bot = TOP_ROW + 6 + band;
        ctx.fillStyle = 'rgba(0,0,0,0.45)';
        R(a, top, b, bot); // 隧道裡的地面比較暗
        ctx.fillStyle = pat.rock;
        R(a, 0, b, top);
        R(a, bot, b, H);
        ctx.fillStyle = 'rgba(0,0,0,0.5)'; // 牆腳的陰影
        R(a, top, b, top + 0.35);
        R(a, bot - 0.35, b, bot);
        // 牆上的小燈（每 14 格一盞）
        ctx.fillStyle = 'rgba(255, 196, 96, 0.55)';
        for (let k = Math.ceil((a - x0) / 14) * 14 + x0 + 3; k < b; k += 14) {
          R(k, top - 0.5, k + 0.4, top - 0.2);
          R(k, bot + 0.2, k + 0.4, bot + 0.5);
        }
        // 隧道口：水泥的拱
        for (const [edge, on] of [[x0, x0 >= 0 && x0 <= W], [x1, x1 >= 0 && x1 <= W]]) {
          if (!on) continue;
          ctx.fillStyle = '#5a5650';
          R(edge - 0.6, 0, edge + 0.6, top);
          R(edge - 0.6, bot, edge + 0.6, H);
          ctx.fillStyle = '#2a2824';
          R(edge - 0.6, top - 0.3, edge + 0.6, top);
          R(edge - 0.6, bot, edge + 0.6, bot + 0.3);
        }
      } else {
        // 長橋：兩邊是河，橋面是枕木，兩邊是鋼架
        const top = TOP_ROW - 1.4;
        const bot = TOP_ROW + 7.4;
        ctx.fillStyle = pat.water;
        R(a, 0, b, top);
        R(a, bot, b, H);
        ctx.fillStyle = '#4a3a2a';
        R(a, top, b, TOP_ROW - 0.6);
        R(a, TOP_ROW + 6.6, b, bot);
        ctx.fillStyle = '#6a2e22'; // 鋼架（生鏽的紅）
        R(a, top - 0.25, b, top + 0.1);
        R(a, bot - 0.1, b, bot + 0.25);
        ctx.strokeStyle = '#7a3628';
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (let k = Math.ceil((a - x0) / 2) * 2 + x0; k < b - 2; k += 2) {
          for (const [y0, y1] of [[top - 0.1, top - 1.1], [bot + 0.1, bot + 1.1]]) {
            ctx.moveTo(Math.round(k * TILE - ox), Math.round(y0 * TILE - oy));
            ctx.lineTo(Math.round((k + 1) * TILE - ox), Math.round(y1 * TILE - oy));
            ctx.lineTo(Math.round((k + 2) * TILE - ox), Math.round(y0 * TILE - oy));
          }
        }
        ctx.stroke();
        // 橋頭：石頭的橋墩
        ctx.fillStyle = '#6a665e';
        for (const edge of [x0, x1]) if (edge >= -1 && edge <= W + 1) {
          R(edge - 0.8, top - 1.2, edge + 0.8, top + 0.4);
          R(edge - 0.8, bot - 0.4, edge + 0.8, bot + 1.2);
        }
      }
    }
  }

  // 1.10.0 隧道的石壁、河水（重複的小圖：做一次）
  secPatterns() {
    if (this.secPat) return this.secPat;
    const mk = (w, h, paint) => {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      paint(c.getContext('2d'), w, h);
      return this.ctx.createPattern(c, 'repeat');
    };
    const hash = (x, y, s) => {
      let n = Math.imul(x * 374761393 + y * 668265263 + s * 2147483647, 1274126177);
      n ^= n >>> 13;
      return ((Math.imul(n, 1103515245) >>> 0) % 1000) / 1000;
    };
    const rock = mk(64, 64, (g, w, h) => {
      for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) {
        const v = 34 + Math.floor(hash(x >> 3, y >> 3, 3) * 14 + hash(x, y, 7) * 8);
        g.fillStyle = `rgb(${v},${v - 2},${v - 5})`;
        g.fillRect(x, y, 2, 2);
      }
      g.fillStyle = 'rgba(0,0,0,0.35)';
      for (let i = 0; i < 9; i++) g.fillRect(Math.floor(hash(i, 1, 9) * w), Math.floor(hash(i, 2, 9) * h), 2 + Math.floor(hash(i, 3, 9) * 8), 2);
    });
    const water = mk(64, 32, (g, w, h) => {
      g.fillStyle = '#1e3440';
      g.fillRect(0, 0, w, h);
      for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) if (hash(x, y, 5) < 0.12) {
        g.fillStyle = 'rgba(120, 160, 176, 0.25)';
        g.fillRect(x, y, 4, 1);
      }
      g.fillStyle = 'rgba(160, 196, 206, 0.18)';
      for (let i = 0; i < 6; i++) g.fillRect(Math.floor(hash(i, 4, 11) * w), Math.floor(hash(i, 5, 11) * h), 6 + Math.floor(hash(i, 6, 11) * 8), 1);
    });
    this.secPat = { rock, water };
    return this.secPat;
  }

  // 1.42.0 地圖機制：淹水的格子（漲潮）、吊車要砸下來的影子、砸下來的貨櫃、汽車警報的閃燈
  drawMapFx(ox, oy, world) {
    const ctx = this.ctx;
    const now = performance.now();
    const tiles = tideTiles(world);
    if (tiles.length) {
      ctx.save();
      for (const [x, y] of tiles) {
        const sx = x * TILE - ox;
        const sy = y * TILE - oy;
        if (sx < -TILE || sy < -TILE || sx > VIEW_W || sy > VIEW_H) continue;
        ctx.fillStyle = 'rgba(30, 80, 92, 0.55)';
        ctx.fillRect(sx, sy, TILE, TILE);
        ctx.fillStyle = 'rgba(170, 220, 216, 0.35)';
        const w = Math.sin(now / 500 + x * 0.9 + y * 1.7);
        ctx.fillRect(sx + 3 + w * 3, sy + 8 + Math.cos(now / 700 + x) * 3, 8, 1);
      }
      ctx.restore();
    }
    for (const d of this.craneDrops ?? []) {
      const sx = (d.x - MAPFX.crane.w / 2) * TILE - ox;
      const sy = (d.y - MAPFX.crane.h / 2) * TILE - oy;
      ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
      ctx.fillRect(sx + 4, sy + 6, MAPFX.crane.w * TILE, MAPFX.crane.h * TILE);
      ctx.fillStyle = '#8a3a2a';
      ctx.fillRect(sx, sy, MAPFX.crane.w * TILE, MAPFX.crane.h * TILE);
      ctx.fillStyle = '#6a2c20';
      for (let i = 6; i < MAPFX.crane.w * TILE; i += 6) ctx.fillRect(sx + i, sy + 2, 1, MAPFX.crane.h * TILE - 4);
      ctx.strokeStyle = '#0c0c0e';
      ctx.strokeRect(sx + 0.5, sy + 0.5, MAPFX.crane.w * TILE - 1, MAPFX.crane.h * TILE - 1);
    }
    const W = this.craneWarn;
    if (W && now < W.until) {
      const k = Math.min(1, (now - W.t0) / (W.until - W.t0));
      ctx.fillStyle = `rgba(0, 0, 0, ${0.2 + k * 0.45})`;
      ctx.beginPath();
      ctx.ellipse(W.x * TILE - ox, W.y * TILE - oy, TILE * (1.2 + k * 0.6), TILE * (0.8 + k * 0.4), 0, 0, Math.PI * 2);
      ctx.fill();
      if (Math.floor(now / 150) % 2) {
        ctx.strokeStyle = '#ff5a3a';
        ctx.lineWidth = 2;
        ctx.strokeRect(W.x * TILE - ox - TILE * 1.5, W.y * TILE - oy - TILE, TILE * 3, TILE * 2);
        ctx.lineWidth = 1;
      }
    }
    this.carAlarms = (this.carAlarms ?? []).filter((a) => now < a.until);
    for (const a of this.carAlarms) {
      if (Math.floor(now / 250) % 2) continue;
      ctx.fillStyle = 'rgba(255, 170, 40, 0.9)';
      for (const [dx, dy] of [[-0.45, -0.45], [0.45, -0.45], [-0.45, 0.45], [0.45, 0.45]]) ctx.fillRect((a.x + dx * a.w) * TILE - ox - 2, (a.y + dy * a.h) * TILE - oy - 2, 4, 4);
    }
  }

  // 1.44.0 迫擊砲的落點：地上一個紅色的虛線圈（爆炸範圍），裡面一圈慢慢縮到中間（快落地了），中間的影子越來越大
  drawMortarMarks(ox, oy) {
    const now = performance.now();
    this.mortarMarks = this.mortarMarks.filter((m) => now < m.until);
    const ctx = this.ctx;
    ctx.save();
    for (const m of this.mortarMarks) {
      const k = Math.min(1, (now - m.t0) / Math.max(1, m.until - m.t0));
      const cx = m.x * TILE - ox;
      const cy = m.y * TILE - oy;
      const R = m.r * TILE;
      ctx.fillStyle = `rgba(0, 0, 0, ${(0.1 + k * 0.35).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(cx, cy, TILE * (0.3 + k * 0.5), 0, TAU);
      ctx.fill();
      ctx.strokeStyle = `rgba(255, 80, 50, ${(0.45 + 0.35 * (Math.floor(now / 120) % 2)).toFixed(3)})`;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = 'rgba(255, 120, 60, 0.7)';
      ctx.beginPath();
      ctx.arc(cx, cy, Math.max(2, R * (1 - k)), 0, TAU);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 1.47.0 誘餌喇叭：誘餌的那一點一圈一圈往外擴的黃色聲波，喇叭到那一點一條淡淡的虛線
  drawLureMarks(ox, oy) {
    const now = performance.now();
    this.lureMarks = this.lureMarks.filter((m) => now < m.until);
    const ctx = this.ctx;
    ctx.save();
    for (const m of this.lureMarks) {
      const cx = m.x * TILE - ox;
      const cy = m.y * TILE - oy;
      for (let i = 0; i < 3; i++) {
        const k = ((now - m.t0) / 900 + i / 3) % 1;
        ctx.strokeStyle = `rgba(255, 210, 90, ${(0.55 * (1 - k)).toFixed(3)})`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(cx, cy, 4 + k * TILE * 2.2, 0, TAU);
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(255, 210, 90, 0.25)';
      ctx.setLineDash([3, 5]);
      ctx.beginPath();
      ctx.moveTo(m.hx * TILE - ox, m.hy * TILE - oy);
      ctx.lineTo(cx, cy);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();
  }

  // 1.10.0 車頂的殭屍：黑影在車頂上走向梯口、平車（黑暗蓋不住：聽得到腳步聲），快下來的時候梯口閃紅色的箭頭
  drawRoofWalkers(ox, oy) {
    if (!this.roofWalk?.length) return;
    const now = performance.now();
    const ctx = this.ctx;
    ctx.save();
    for (const r of this.roofWalk) {
      const k = Math.min(1, (now - r.t0) / 1000 / Math.max(0.5, r.t));
      const mid = TOP_ROW + 2.5;
      // 先爬到車頂中間，再沿著車頂走到梯口上面
      const x = k < 0.2 ? r.x : r.x + (r.tx - r.x) * Math.min(1, (k - 0.2) / 0.75);
      const y = k < 0.2 ? r.y + (mid - r.y) * (k / 0.2) : mid + (r.ty - mid) * Math.max(0, (k - 0.95) / 0.05);
      const bob = Math.sin(now / 90 + r.x) * 1.5;
      ctx.globalAlpha = 0.7;
      ctx.fillStyle = '#0a0a08';
      ctx.strokeStyle = 'rgba(210, 200, 180, 0.5)'; // 灰白的邊：踩在車頂上的影子
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.ellipse(Math.round(x * TILE - ox), Math.round(y * TILE - oy + bob), 9, 6, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(Math.round(x * TILE - ox + 6), Math.round(y * TILE - oy + bob), 4, 0, Math.PI * 2);
      ctx.fill();
      if (k > 0.6) {
        // 梯口、平車：紅色的箭頭（快下來了）
        ctx.globalAlpha = 0.5 + 0.4 * Math.sin(now / 120);
        ctx.fillStyle = '#e04030';
        const ax = Math.round(r.tx * TILE - ox);
        const ay = Math.round(r.ty * TILE - oy - 14);
        ctx.beginPath();
        ctx.moveTo(ax - 6, ay - 6);
        ctx.lineTo(ax + 6, ay - 6);
        ctx.lineTo(ax, ay + 2);
        ctx.closePath();
        ctx.fill();
      }
    }
    ctx.restore();
    this.roofWalk = this.roofWalk.filter((r) => now - r.t0 < (r.t + 0.3) * 1000);
  }

  // 火車模式開車（0.78）：煙囪冒煙，一團一團往後飄、變大、變淡（開得越快冒得越密、飄得越快）
  drawTrainSmoke(ox, oy, frameDt) {
    const world = this.world;
    const T = world.zm?.train;
    if (!T?.drive) return;
    const dt = Math.min(0.1, frameDt);
    const sp = trainSpeed(T); // 1.1.0 照車頭
    const going = T.phase === 'drive' && !world.zm.over && sp > 0; // 1.11.0 停車：不冒快的煙
    this.puffT = Math.min(this.puffT, 2); // 1.11.0 停過車：倒數不要卡在很大的數字
    this.puffT -= dt;
    if (going && this.puffT <= 0 && this.trainPuffs.length < 80 && locoOf(T.run).smoke !== false) { // 1.1.0 柴油車頭不冒煙
      this.puffT = 0.5 / Math.sqrt(sp);
      const C = this.trainArt.chimney ?? CHIMNEY; // 0.98 加掛了車廂：跟著車頭往前移
      this.trainPuffs.push({ x: C.x + Math.random() * 3, y: C.y + (Math.random() - 0.5) * 4, r: 4, age: 0, life: 2.2 + Math.random() * 0.8, vy: (Math.random() - 0.5) * 10, tone: 40 + Math.floor(Math.random() * 30) });
    }
    const ctx = this.ctx;
    const vx = -(going ? sp : 0) * TILE * 0.85 - 6;
    ctx.save();
    for (const q of this.trainPuffs) {
      q.age += dt;
      q.x += vx * dt;
      q.y += (q.vy - 4) * dt;
      q.r += 9 * dt;
      const k = q.age / q.life;
      if (k >= 1) continue;
      ctx.globalAlpha = 0.45 * (1 - k) * Math.min(1, q.age * 6);
      ctx.fillStyle = `rgb(${q.tone},${q.tone},${q.tone + 4})`;
      ctx.beginPath();
      ctx.arc(Math.round(q.x - ox), Math.round(q.y - oy), q.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    this.trainPuffs = this.trainPuffs.filter((q) => q.age < q.life);
  }

  // 火車模式（0.76）：貼上大圖的這一塊，再畫窗戶的木板（殭屍拆、玩家釘，會變）
  renderTrainChunk(g, cx, cy) {
    const A = this.trainArt;
    const map = this.world.map;
    const size = CHUNK * TILE;
    g.drawImage(A.canvas, cx * size, cy * size, size, size, 0, 0, size, size);
    for (let ty = 0; ty < CHUNK; ty++) {
      for (let tx = 0; tx < CHUNK; tx++) {
        const x = cx * CHUNK + tx;
        const y = cy * CHUNK + ty;
        if (!map.inBounds(x, y)) continue;
        const b = map.getBlock(x, y);
        if (A.door && (b === B.DOOR || b === B.DOOR_OPEN)) g.drawImage(A.door[b === B.DOOR ? 'closed' : 'open'], tx * TILE, ty * TILE); // 0.79 搜刮站的車門
        const n = boardsAt(b);
        if (n < 0) continue;
        const set = A.boards.steel && this.trainSteel?.has(y * map.w + x) ? A.boards.steel : A.boards; // 0.96 鐵門：鐵板
        g.drawImage(set[this.trainVert.has(y * map.w + x) ? 'v' : 'h'][n], tx * TILE, ty * TILE);
      }
    }
  }

  invalidateTile(x, y) {
    for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const c = this.chunks.get(Math.floor((y + dy) / CHUNK) * 4096 + Math.floor((x + dx) / CHUNK));
      if (c) c.dirty = true;
    }
  }

  renderChunk(canvas, cx, cy) {
    const g = canvas.getContext('2d');
    g.imageSmoothingEnabled = false;
    g.clearRect(0, 0, canvas.width, canvas.height);
    if (this.trainArt) return this.renderTrainChunk(g, cx, cy);
    const map = this.world.map;
    const S = this.sprites;
    const seed = this.world.seed;
    const solidStructure = (b) => b === B.WALL || b === B.WINDOW || b === B.DOOR || b === B.WRECK || b === B.LOCKED || b === B.CAVE || b === B.BOARD || b === B.ROOF || (b >= B.BOARDS_0 && b <= B.WALLBUY) || b === B.TRAP || b === B.VAULT || b === B.CARDDOOR || b === B.VAN || b === B.ARMORED || b === B.TRUCKDOOR || b === B.TRUCKDOOR_OPEN;
    for (let ty = 0; ty < CHUNK; ty++) {
      for (let tx = 0; tx < CHUNK; tx++) {
        const x = cx * CHUNK + tx;
        const y = cy * CHUNK + ty;
        if (!map.inBounds(x, y)) continue;
        const X = tx * TILE;
        const Y = ty * TILE;
        const f = map.getFloor(x, y);
        g.drawImage(S.floor[f][Math.floor(hash2(x, y, seed + 5) * 4)], X, Y);
        const b = map.getBlock(x, y);
        // 地面的小裝飾（0.49）：落葉、石子、裂痕、污漬（照位置隨機，每次都一樣）
        const dec = S.decor[f];
        if (dec && b === B.NONE && hash2(x, y, seed + 17) < DECOR_CHANCE[f]) g.drawImage(dec[Math.floor(hash2(x, y, seed + 29) * dec.length)], X, Y);

        // 光從左上來：牆的影子落在右邊和下面的地板
        if (!solidStructure(b)) {
          if (solidStructure(map.getBlock(x, y - 1))) {
            g.fillStyle = 'rgba(0,0,0,0.38)';
            g.fillRect(X, Y, TILE, 4);
          }
          if (solidStructure(map.getBlock(x - 1, y))) {
            g.fillStyle = 'rgba(0,0,0,0.22)';
            g.fillRect(X, Y, 3, TILE);
          }
        }

        switch (b) {
          case B.WALL:
            this.drawWall(g, X, Y, x, y);
            break;
          case B.WINDOW:
            this.drawWindow(g, X, Y, x, y);
            break;
          case B.WINDOW_BROKEN:
            this.drawBrokenWindow(g, X, Y, x, y);
            break;
          case B.PLANTER:
            this.drawPlanter(g, X, Y, x, y);
            break;
          case B.TELLER:
            this.drawTeller(g, X, Y, x, y);
            break;
          case B.DUMPSTER:
            this.drawDumpster(g, X, Y, x, y);
            break;
          case B.DOOR:
            this.drawDoor(g, X, Y, x, y, false);
            break;
          case B.DOOR_OPEN:
            this.drawDoor(g, X, Y, x, y, true);
            break;
          case B.LOCKED:
            this.drawLockedDoor(g, X, Y, x, y);
            break;
          case B.CAVE:
            this.drawCave(g, X, Y, x, y);
            break;
          case B.ROOF:
            this.drawRoof(g, X, Y, x, y);
            break;
          case B.VOID:
            g.fillStyle = '#050506';
            g.fillRect(X, Y, TILE, TILE);
            break;
          case B.ENTRANCE:
            this.drawEntrance(g, X, Y);
            break;
          case B.STAIRS:
            this.drawStairs(g, X, Y);
            break;
          case B.RELOADER:
            this.drawReloader(g, X, Y);
            break;
          case B.BREAKER:
          case B.BREAKER_ON:
            this.drawBreaker(g, X, Y, b === B.BREAKER_ON);
            break;
          case B.MANHOLE:
          case B.MANHOLE_LOCKED:
            this.drawManhole(g, X, Y, b === B.MANHOLE_LOCKED, x, y);
            break;
          // 殭屍模式
          case B.BUYDOOR:
            this.drawBuyDoor(g, X, Y);
            break;
          case B.WALLBUY:
            this.drawWallBuy(g, X, Y, x, y);
            break;
          case B.MYSTERYBOX:
            this.drawMysteryBox(g, X, Y);
            break;
          case B.BED:
            this.drawBed(g, X, Y, x, y);
            break;
          case B.PERK:
            this.drawPerk(g, X, Y, x, y);
            break;
          case B.AMMOBOX:
            this.drawAmmoBox(g, X, Y);
            break;
          case B.PAP:
            this.drawPap(g, X, Y);
            break;
          case B.TURRETBOX:
            this.drawTurretBox(g, X, Y);
            break;
          case B.FLAMEBOX:
            this.drawFlameBox(g, X, Y);
            break;
          case B.TRAP:
            this.drawTrapSwitch(g, X, Y, x, y);
            break;
          case B.BOARDS_0:
          case B.BOARDS_0 + 1:
          case B.BOARDS_0 + 2:
          case B.BOARDS_0 + 3:
          case B.BOARDS_0 + 4:
          case B.BOARDS_0 + 5:
          case B.BOARDS_6:
            this.drawBoards(g, X, Y, x, y, b - B.BOARDS_0);
            break;
          case B.ROCK:
            g.drawImage(S.charShadow, X + 2, Y + 7);
            g.drawImage(S.rock[Math.floor(hash2(x, y, seed + 6) * 3)], X, Y);
            break;
          case B.CRATE:
            g.fillStyle = 'rgba(0,0,0,0.35)';
            g.fillRect(X + 3, Y + 4, 13, 12);
            g.drawImage(S.crate, X, Y);
            break;
          case B.CABINET:
          case B.MEDBOX:
          case B.GUNBOX:
          case B.SAFE:
            g.fillStyle = 'rgba(0,0,0,0.35)';
            g.fillRect(X + 3, Y + 4, 13, 12);
            g.drawImage(S.furniture[CONTAINER_KIND[b]], X, Y);
            break;
          case B.FENCE:
            this.drawFence(g, X, Y, x, y);
            break;
          case B.BARRIER:
            this.drawSandbags(g, X, Y, x, y);
            break;
          case B.BARRIER_DMG:
            // 被打到一半：沙包破了、漏沙
            this.drawSandbags(g, X, Y, x, y);
            g.fillStyle = 'rgba(20,16,10,0.55)';
            g.fillRect(X + 3, Y + 2, 3, 4);
            g.fillRect(X + 10, Y + 7, 4, 3);
            g.fillStyle = '#b8a67a';
            g.fillRect(X + 2, Y + 13, 5, 2);
            g.fillRect(X + 11, Y + 12, 3, 2);
            break;
          case B.WRECK:
            this.drawWreck(g, X, Y, x, y);
            break;
          case B.STASHBOX:
            // 倉庫箱：大木箱、鐵框
            g.fillStyle = 'rgba(0,0,0,0.35)';
            g.fillRect(X + 2, Y + 4, 14, 12);
            g.fillStyle = '#6a4a2e';
            g.fillRect(X + 1, Y + 2, 14, 12);
            g.fillStyle = '#7d5a3a';
            g.fillRect(X + 2, Y + 3, 12, 4);
            g.fillStyle = '#3a3a40';
            g.fillRect(X + 1, Y + 7, 14, 1);
            g.fillRect(X + 4, Y + 2, 1, 12);
            g.fillRect(X + 11, Y + 2, 1, 12);
            g.fillStyle = '#c8a24a';
            g.fillRect(X + 7, Y + 7, 2, 2);
            break;
          case B.BENCH:
            // 工作檯：鐵桌面、虎鉗、工具
            g.fillStyle = 'rgba(0,0,0,0.35)';
            g.fillRect(X + 2, Y + 4, 14, 12);
            g.fillStyle = '#4a4d4a';
            g.fillRect(X, Y + 2, 16, 12);
            g.fillStyle = '#5c605c';
            g.fillRect(X + 1, Y + 3, 14, 3);
            g.fillStyle = '#2a2c2a';
            g.fillRect(X + 2, Y + 8, 4, 3);
            g.fillStyle = '#b04a2e';
            g.fillRect(X + 9, Y + 9, 5, 1);
            g.fillStyle = '#9a9ca0';
            g.fillRect(X + 9, Y + 7, 1, 3);
            break;
          case B.MAPTABLE:
            // 地圖桌：木桌上攤著一張地圖
            g.fillStyle = 'rgba(0,0,0,0.35)';
            g.fillRect(X + 2, Y + 4, 14, 12);
            g.fillStyle = '#6a4a2e';
            g.fillRect(X, Y + 2, 16, 12);
            g.fillStyle = '#d8c89a';
            g.fillRect(X + 2, Y + 3, 12, 9);
            g.fillStyle = '#5a7a4a';
            g.fillRect(X + 3, Y + 5, 4, 3);
            g.fillRect(X + 9, Y + 8, 3, 2);
            g.fillStyle = '#4a6a9a';
            g.fillRect(X + 7, Y + 4, 1, 7);
            g.fillStyle = '#b04a2e';
            g.fillRect(X + 10, Y + 5, 2, 2);
            break;
          case B.BOARD:
            // 牆上的筆記：牆面釘著軟木板和幾張紙
            this.drawWall(g, X, Y, x, y);
            g.fillStyle = '#8a6a42';
            g.fillRect(X + 2, Y + 8, 12, 7);
            g.fillStyle = '#e8e0c8';
            g.fillRect(X + 3, Y + 9, 4, 3);
            g.fillRect(X + 8, Y + 10, 5, 4);
            g.fillStyle = '#c84a3a';
            g.fillRect(X + 4, Y + 9, 1, 1);
            g.fillRect(X + 10, Y + 10, 1, 1);
            break;
          case B.COUNTER:
            // 櫃台：淺色木頭
            g.fillStyle = 'rgba(0,0,0,0.3)';
            g.fillRect(X, Y + 12, 16, 4);
            g.fillStyle = '#7a5a36';
            g.fillRect(X, Y + 2, 16, 11);
            g.fillStyle = '#9a7646';
            g.fillRect(X, Y + 2, 16, 3);
            break;
          case B.EXIT:
            // 出發的門：門上有綠色的標示
            this.drawDoor(g, X, Y, x, y, false);
            g.fillStyle = '#3a8a4a';
            g.fillRect(X + 5, Y + 1, 6, 3);
            g.fillStyle = '#9af0a8';
            g.fillRect(X + 6, Y + 2, 4, 1);
            break;
          case B.STASH:
            g.drawImage(S.stash, X, Y);
            break;
          case B.GENERATOR:
            // 發電機：灰色機身、黃黑警示條
            g.fillStyle = 'rgba(0,0,0,0.35)';
            g.fillRect(X + 3, Y + 4, 13, 12);
            g.fillStyle = '#3d403a';
            g.fillRect(X + 1, Y + 2, 14, 12);
            g.fillStyle = '#555950';
            g.fillRect(X + 2, Y + 3, 12, 4);
            g.fillStyle = '#c8a23a';
            for (let i = 0; i < 4; i++) g.fillRect(X + 2 + i * 3, Y + 11, 2, 2);
            g.fillStyle = '#1b1c1a';
            g.fillRect(X + 10, Y + 7, 3, 3);
            break;
          case B.DEEP:
            // 深水：比淺水暗，靠岸的那一邊有一條淺色的水線
            g.fillStyle = 'rgba(4,10,16,0.5)';
            g.fillRect(X, Y, TILE, TILE);
            g.fillStyle = 'rgba(120,150,160,0.12)';
            if (map.getBlock(x, y - 1) !== B.DEEP) g.fillRect(X, Y, TILE, 1);
            if (map.getBlock(x, y + 1) !== B.DEEP) g.fillRect(X, Y + 15, TILE, 1);
            if (map.getBlock(x - 1, y) !== B.DEEP) g.fillRect(X, Y, 1, TILE);
            if (map.getBlock(x + 1, y) !== B.DEEP) g.fillRect(X + 15, Y, 1, TILE);
            break;
          // 搶劫模式（0.64）
          case B.VAULT:
            this.drawVault(g, X, Y, map.getBlock(x - 1, y) === B.VAULT, map.getBlock(x + 1, y) === B.VAULT);
            break;
          case B.HSAFE:
          case B.HSAFE_OPEN:
            this.drawHeistSafe(g, X, Y, b === B.HSAFE_OPEN);
            break;
          case B.DISPLAY:
          case B.DISPLAY_BROKEN:
            this.drawDisplay(g, X, Y, b === B.DISPLAY_BROKEN, x, y);
            break;
          case B.CARDDOOR:
            this.drawCardDoor(g, X, Y, x, y);
            break;
          case B.VAN:
            this.drawVan(g, X, Y, map, x, y);
            break;
          case B.CONSOLE:
            this.drawConsole(g, X, Y);
            break;
          case B.SHELF:
          case B.SHELF_EMPTY:
            this.drawShelf(g, X, Y, b === B.SHELF, x, y);
            break;
          // 0.68 運鈔車、警察局
          case B.ARMORED:
          case B.TRUCKDOOR:
          case B.TRUCKDOOR_OPEN:
            this.drawArmored(g, X, Y, map, x, y, b);
            break;
          case B.LOCKER:
          case B.LOCKER_OPEN:
            this.drawLocker(g, X, Y, b === B.LOCKER_OPEN);
            break;
          case B.GUNRACK:
          case B.GUNRACK_EMPTY:
            this.drawGunRack(g, X, Y, b === B.GUNRACK);
            break;
          case B.RECORDS:
            this.drawRecords(g, X, Y);
            break;
          default:
            break;
        }
      }
    }
  }

  drawWall(g, X, Y, x, y) {
    const map = this.world.map;
    const seed = this.world.seed;
    g.fillStyle = '#2d2622';
    g.fillRect(X, Y, TILE, TILE);
    for (let i = 0; i < 7; i++) {
      const h = hash2(x * 16 + i, y, seed + 13);
      g.fillStyle = h < 0.5 ? '#342c27' : '#26201c';
      g.fillRect(X + Math.floor(hash2(i, x, y) * 16), Y + Math.floor(hash2(y, i, x) * 16), 1, 1);
    }
    const st = (dx, dy) => isStructure(map.getBlock(x + dx, y + dy));
    g.fillStyle = '#4a3e35';
    if (!st(0, -1)) g.fillRect(X, Y, TILE, 1);
    if (!st(-1, 0)) g.fillRect(X, Y, 1, TILE);
    g.fillStyle = '#171311';
    if (!st(0, 1)) g.fillRect(X, Y + 14, TILE, 2);
    if (!st(1, 0)) g.fillRect(X + 15, Y, 1, TILE);
  }

  // 沙包：兩排交錯的布袋
  drawSandbags(g, X, Y, x, y) {
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.fillRect(X + 1, Y + 5, 15, 11);
    g.save();
    g.beginPath();
    g.rect(X, Y, TILE, TILE);
    g.clip();
    for (let r = 0; r < 3; r++) {
      const yy = Y + 2 + r * 4;
      const off = (r + x + y) % 2 ? 0 : -3;
      for (let c = 0; c < 4; c++) {
        const xx = X + off + c * 6;
        g.fillStyle = '#2a241a';
        g.fillRect(xx, yy, 6, 4);
        g.fillStyle = hash2(x * 7 + c, y * 3 + r, 21) < 0.5 ? '#8a7a58' : '#7d6e4f';
        g.fillRect(xx + 1, yy + 1, 4, 2);
        g.fillStyle = '#9e8d68';
        g.fillRect(xx + 1, yy + 1, 4, 1);
      }
    }
    g.restore();
  }

  // 廢棄車輛：生鏽的車身，邊緣描黑，偶爾有破掉的車窗
  drawWreck(g, X, Y, x, y) {
    const map = this.world.map;
    const same = (dx, dy) => map.getBlock(x + dx, y + dy) === B.WRECK;
    g.fillStyle = '#5b3b2c';
    g.fillRect(X, Y, TILE, TILE);
    for (let i = 0; i < 6; i++) {
      g.fillStyle = hash2(x * 11 + i, y, 31) < 0.5 ? '#6e4b37' : '#4a2f23';
      g.fillRect(X + Math.floor(hash2(i, x, y + 5) * 15), Y + Math.floor(hash2(y, i, x + 5) * 15), 2, 1);
    }
    if (same(-1, 0) && same(1, 0) && hash2(x, y, 33) < 0.6) {
      g.fillStyle = '#34444a';
      g.fillRect(X + 2, Y + 3, 12, 10);
      g.fillStyle = '#56686e';
      g.fillRect(X + 3, Y + 4, 4, 1);
    }
    g.fillStyle = '#1e1612';
    if (!same(0, -1)) g.fillRect(X, Y, TILE, 2);
    if (!same(0, 1)) g.fillRect(X, Y + 14, TILE, 2);
    if (!same(-1, 0)) g.fillRect(X, Y, 2, TILE);
    if (!same(1, 0)) g.fillRect(X + 14, Y, 2, TILE);
  }

  // 門窗方向：左右有牆就是橫向
  isHorizontal(x, y) {
    const map = this.world.map;
    return isStructure(map.getBlock(x - 1, y)) || isStructure(map.getBlock(x + 1, y));
  }

  // 殭屍模式的窗戶：窗口（看得到外面）和釘著的木板（幾片就畫幾片）
  drawBoards(g, X, Y, x, y, n) {
    const horiz = this.isHorizontal(x, y);
    g.fillStyle = '#2d2622';
    g.fillRect(X, Y, TILE, TILE);
    g.fillStyle = '#0e1114';
    if (horiz) g.fillRect(X + 1, Y + 4, 14, 8);
    else g.fillRect(X + 4, Y + 1, 8, 14);
    for (let i = 0; i < n; i++) {
      const o = 1 + i * 2 + (i >= 3 ? 1 : 0);
      g.fillStyle = i % 2 ? '#7a5a38' : '#8f6d44';
      if (horiz) g.fillRect(X + o, Y + 3, 2, 10);
      else g.fillRect(X + 3, Y + o, 10, 2);
      g.fillStyle = '#2a1e12';
      if (horiz) g.fillRect(X + o, Y + 7, 1, 1);
      else g.fillRect(X + 7, Y + o, 1, 1);
    }
  }

  // 堵住的門：打叉的木板、紅色的記號（花分數打開）
  drawBuyDoor(g, X, Y) {
    g.fillStyle = '#2a2420';
    g.fillRect(X, Y, TILE, TILE);
    g.fillStyle = '#6a5038';
    for (let i = 0; i < 13; i++) {
      g.fillRect(X + 1 + i, Y + 1 + i, 2, 2);
      g.fillRect(X + 13 - i, Y + 1 + i, 2, 2);
    }
    g.fillStyle = '#b83a2a';
    g.fillRect(X + 6, Y + 6, 4, 4);
  }

  // 牆上粉筆畫的槍
  drawWallBuy(g, X, Y, x, y) {
    this.drawWall(g, X, Y, x, y);
    g.fillStyle = '#d8d2c0';
    g.fillRect(X + 2, Y + 5, 12, 1);
    g.fillRect(X + 2, Y + 5, 1, 4);
    g.fillRect(X + 2, Y + 8, 7, 1);
    g.fillRect(X + 8, Y + 8, 1, 4);
    g.fillRect(X + 8, Y + 11, 3, 1);
    g.fillRect(X + 10, Y + 7, 1, 5);
    g.fillRect(X + 10, Y + 7, 4, 1);
    g.fillRect(X + 13, Y + 5, 1, 3);
  }

  // 神秘箱：木箱、金色的帶子、問號
  drawMysteryBox(g, X, Y) {
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.fillRect(X + 2, Y + 4, 14, 12);
    g.fillStyle = '#4a3020';
    g.fillRect(X + 1, Y + 2, 14, 12);
    g.fillStyle = '#6a4630';
    g.fillRect(X + 2, Y + 3, 12, 3);
    g.fillStyle = '#c8a040';
    g.fillRect(X + 1, Y + 6, 14, 1);
    g.fillStyle = '#f0dc80';
    g.fillRect(X + 6, Y + 8, 4, 1);
    g.fillRect(X + 9, Y + 9, 1, 1);
    g.fillRect(X + 8, Y + 10, 1, 1);
    g.fillRect(X + 7, Y + 11, 1, 1);
    g.fillRect(X + 7, Y + 13, 1, 1);
  }

  // 病床（兩格一張：床頭有枕頭）
  drawBed(g, X, Y, x, y) {
    const map = this.world.map;
    const up = map.getBlock(x, y - 1) === B.BED;
    const down = map.getBlock(x, y + 1) === B.BED;
    g.fillStyle = 'rgba(0,0,0,0.3)';
    g.fillRect(X + 3, Y + 2, 12, 14);
    g.fillStyle = '#7a7e80';
    g.fillRect(X + 2, up ? Y : Y + 1, 12, down || up ? 16 - (up ? 0 : 1) : 14);
    g.fillStyle = '#cfcab8';
    g.fillRect(X + 3, up ? Y : Y + 2, 10, down ? 16 - (up ? 0 : 2) : 12 + (up ? 2 : 0));
    if (!up) {
      g.fillStyle = '#ebe7dc';
      g.fillRect(X + 4, Y + 3, 8, 3);
    }
    if (hash2(x, y, 77) < 0.35) {
      g.fillStyle = '#5a2620';
      g.fillRect(X + 5 + Math.floor(hash2(y, x, 78) * 4), Y + 8, 3, 2);
    }
  }

  // 吐酸屍準備吐：面前一團閃爍的綠光（看到就閃開）
  drawSpitting(x, y, a) {
    const ctx = this.ctx;
    const r = 3 + (Math.floor(this.frame / 4) % 2);
    ctx.fillStyle = 'rgba(168,224,64,0.75)';
    ctx.beginPath();
    ctx.arc(x + Math.cos(a) * 7, y + Math.sin(a) * 7, r, 0, TAU);
    ctx.fill();
  }

  // 強化台：紫色的機器，中間一道閃電
  drawPap(g, X, Y) {
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.fillRect(X + 2, Y + 3, 14, 13);
    g.fillStyle = '#2a1a3a';
    g.fillRect(X, Y + 1, 16, 14);
    g.fillStyle = '#5a3a8a';
    g.fillRect(X + 1, Y + 2, 14, 12);
    g.fillStyle = '#8a6ac8';
    g.fillRect(X + 1, Y + 2, 14, 2);
    g.fillStyle = '#f0e070';
    for (const [x, y] of [[9, 4], [8, 5], [7, 6], [8, 7], [9, 7], [8, 8], [7, 9], [6, 10], [7, 10]]) g.fillRect(X + x, Y + y, 1, 1);
  }

  // 彈藥箱：軍綠色的鐵箱，黃色的字
  drawAmmoBox(g, X, Y) {
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.fillRect(X + 2, Y + 4, 14, 12);
    g.fillStyle = '#3e4a2c';
    g.fillRect(X + 1, Y + 3, 14, 11);
    g.fillStyle = '#56643c';
    g.fillRect(X + 1, Y + 3, 14, 3);
    g.fillStyle = '#22281a';
    g.fillRect(X + 1, Y + 6, 14, 1);
    g.fillRect(X + 7, Y + 3, 2, 3);
    g.font = 'bold 7px sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#e8c84a';
    g.fillText('彈', X + 8, Y + 10.5);
  }

  // 陷阱的開關：牆上一個灰色的配電盒，畫著閃電（電網）或火焰（火牆）
  drawTrapSwitch(g, X, Y, x, y) {
    this.drawWall(g, X, Y, x, y);
    const k = TRAPS.find((t) => t.x === x && t.y === y);
    g.fillStyle = '#3a3c40';
    g.fillRect(X + 3, Y + 3, 10, 10);
    g.fillStyle = '#5a5c62';
    g.fillRect(X + 3, Y + 3, 10, 2);
    g.fillStyle = k?.kind === 'fire' ? '#ff8a2a' : '#8ad0ff';
    if (k?.kind === 'fire') {
      g.fillRect(X + 7, Y + 6, 2, 5);
      g.fillRect(X + 6, Y + 8, 4, 3);
      g.fillRect(X + 8, Y + 5, 1, 2);
    } else {
      g.fillRect(X + 8, Y + 5, 2, 3);
      g.fillRect(X + 6, Y + 8, 4, 1);
      g.fillRect(X + 6, Y + 9, 2, 3);
    }
  }

  // 陷阱：開關上的小燈（綠：可以開、黃：開著、紅：冷卻中、暗：門沒開或沒電），開著的時候門口一片電光／火光
  drawTraps(ox, oy) {
    const zm = this.world.zm;
    const ctx = this.ctx;
    TRAPS.forEach((def, i) => {
      const t = zm.traps?.[i];
      if (!t) return;
      const open = zm.doors[BUY_DOORS.findIndex((d) => d.id === def.door)];
      const lx = Math.round((def.x + 0.5) * TILE - ox);
      const ly = Math.round(def.y * TILE - oy) + 2;
      ctx.fillStyle = !open || !zm.power ? '#2a2a2a' : t.left > 0 ? '#ffd24a' : t.coolLeft > 0 ? '#e0402a' : '#5adc78';
      ctx.fillRect(lx - 1, ly, 3, 2);
      if (!(t.left > 0)) return;
      const z = trapZone(def);
      const x0 = z.x0 * TILE - ox;
      const y0 = z.y0 * TILE - oy;
      const w = (z.x1 - z.x0 + 1) * TILE;
      const h = (z.y1 - z.y0 + 1) * TILE;
      ctx.save();
      if (def.kind === 'fire') {
        ctx.fillStyle = `rgba(255,120,40,${(0.22 + 0.08 * Math.sin(this.frame * 0.4)).toFixed(3)})`;
        ctx.fillRect(x0, y0, w, h);
        for (let k = 0; k < 14; k++) {
          ctx.fillStyle = k % 3 ? '#ff8a2a' : '#ffd24a';
          ctx.fillRect(x0 + Math.random() * (w - 3), y0 + Math.random() * (h - 4), 3, 4);
        }
      } else {
        ctx.fillStyle = 'rgba(120,190,255,0.14)';
        ctx.fillRect(x0, y0, w, h);
        ctx.strokeStyle = 'rgba(190,230,255,0.85)';
        ctx.lineWidth = 1;
        for (let k = 0; k < 4; k++) {
          ctx.beginPath();
          let px = x0;
          let py = y0 + Math.random() * h;
          ctx.moveTo(px, py);
          while (px < x0 + w) {
            px += 3 + Math.random() * 4;
            py = Math.max(y0, Math.min(y0 + h, py + (Math.random() - 0.5) * 8));
            ctx.lineTo(px, py);
          }
          ctx.stroke();
        }
      }
      ctx.restore();
    });
  }

  // 機槍塔箱：軍綠色的長木箱，上面畫著一座小機槍塔
  drawTurretBox(g, X, Y) {
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.fillRect(X + 2, Y + 4, 14, 12);
    g.fillStyle = '#34402e';
    g.fillRect(X + 1, Y + 2, 14, 12);
    g.fillStyle = '#4a5a3e';
    g.fillRect(X + 1, Y + 2, 14, 2);
    g.fillStyle = '#c8c4a8';
    g.fillRect(X + 5, Y + 7, 4, 3); // 機槍塔的身體
    g.fillRect(X + 9, Y + 8, 4, 1); // 槍管
    g.fillRect(X + 5, Y + 10, 1, 2); // 腳架
    g.fillRect(X + 8, Y + 10, 1, 2);
    g.fillStyle = '#1e2418';
    g.fillRect(X + 1, Y + 13, 14, 1);
  }

  // 火焰塔箱：鐵灰色的箱子，上面畫著紅色的燃料罐和一道火
  drawFlameBox(g, X, Y) {
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.fillRect(X + 2, Y + 4, 14, 12);
    g.fillStyle = '#3a3634';
    g.fillRect(X + 1, Y + 2, 14, 12);
    g.fillStyle = '#5a524c';
    g.fillRect(X + 1, Y + 2, 14, 2);
    g.fillStyle = '#b8402a';
    g.fillRect(X + 4, Y + 6, 4, 6); // 燃料罐
    g.fillStyle = '#d8d0c0';
    g.fillRect(X + 8, Y + 8, 2, 1); // 噴嘴
    g.fillStyle = '#ffb040';
    g.fillRect(X + 10, Y + 7, 2, 3); // 火
    g.fillStyle = '#ffe080';
    g.fillRect(X + 12, Y + 8, 2, 1);
    g.fillStyle = '#1e1c1a';
    g.fillRect(X + 1, Y + 13, 14, 1);
  }

  // 能力飲料機：彩色的販賣機，上面一個字（命、彈、速、救、耐）
  drawPerk(g, X, Y, x, y) {
    const k = PERK_SPOTS.find((s) => s.x === x && s.y === y);
    const d = k ? PERKS[k.perk] : null;
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.fillRect(X + 2, Y + 3, 14, 13);
    g.fillStyle = '#1e1c1a';
    g.fillRect(X + 1, Y + 1, 14, 14);
    g.fillStyle = d ? d.color : '#666';
    g.fillRect(X + 2, Y + 2, 12, 12);
    g.fillStyle = 'rgba(255,255,255,0.35)';
    g.fillRect(X + 2, Y + 2, 12, 2);
    g.fillStyle = '#101010';
    g.fillRect(X + 4, Y + 10, 8, 3);
    if (d) {
      g.font = 'bold 8px sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillStyle = '#fff';
      g.fillText(d.short, X + 8, Y + 7);
    }
  }

  // 殭屍模式：地上的酸液、飛行中的酸液、掉落道具、神秘箱
  drawSlamWarn(e, ox, oy) {
    const S = ENEMIES[e.type]?.slam;
    if (!S) return;
    const f = e.slamW.f ?? Math.min(1, e.slamW.t / S.windup);
    const ctx = this.ctx;
    const x = e.x * TILE - ox;
    const y = e.y * TILE - oy;
    ctx.save();
    ctx.fillStyle = `rgba(255,60,40,${(0.08 + 0.12 * f).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(x, y, S.radius * TILE * f, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = `rgba(255,80,60,${(0.5 + 0.4 * Math.sin(this.frame * 0.5)).toFixed(3)})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, S.radius * TILE, 0, TAU);
    ctx.stroke();
    ctx.restore();
  }

  // 機槍塔：三腳架、轉來轉去的槍身，腳下一圈剩多少血（快沒了變紅）、下面幾個金色小點是等級；壞掉的：槍身垂下來、冒黑煙、一圈紅色一直閃
  drawTurret(k, ox, oy) {
    const ctx = this.ctx;
    const x = Math.round(k.x * TILE - ox);
    const y = Math.round(k.y * TILE - oy);
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath();
    ctx.arc(1, 2, 6, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = '#2a2a2a';
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * TAU + 0.5;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a) * 6, Math.sin(a) * 6);
      ctx.stroke();
    }
    const lv = turretLevel(k);
    ctx.fillStyle = '#0c0c0e';
    ctx.fillRect(-lv * 1.5 - 1, 12, lv * 3 + 1, 4);
    const sp = k.train && lv >= 5 && TGUN_KINDS.includes(k.kind) ? this.world.zm?.train?.run?.tspec : null; // 1.43.0 重機槍塔、狙擊塔也算
    if (k.train && k.mod) { // 1.46.0 Lv3 改裝：等級的點旁邊一個小方塊（省彈綠、強化紅）
      ctx.fillStyle = k.mod === 'eco' ? '#7ad07a' : '#e86a4a';
      ctx.fillRect(lv * 1.5 + 1, 12, 3, 4);
    } // 1.33.0 專精：等級的點換顏色（穿甲銀、速射藍、燃燒橘）
    ctx.fillStyle = { ap: '#e6ecf4', rapid: '#7ad0ff', fire: '#ff8a3a' }[sp] ?? '#e8c84a';
    for (let i = 0; i < lv; i++) ctx.fillRect(-lv * 1.5 + i * 3, 13, 2, 2);
    if (k.broken) {
      ctx.strokeStyle = `rgba(255,70,50,${(0.35 + 0.4 * (0.5 + 0.5 * Math.sin(this.frame * 0.15))).toFixed(3)})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, 8, 0, TAU);
      ctx.stroke();
      // 黑煙：一團一團往上飄
      for (let i = 0; i < 3; i++) {
        const t = ((this.frame + i * 20) % 60) / 60;
        ctx.fillStyle = `rgba(40,40,40,${(0.45 * (1 - t)).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(Math.sin(t * 5 + i) * 2, -3 - t * 12, 2 + t * 4, 0, TAU);
        ctx.fill();
      }
      ctx.rotate(k.angle);
      ctx.rotate(0.6); // 歪掉
      if (k.kind === 'flame') {
        ctx.fillStyle = '#4a2a22'; // 燒黑的燃料罐、斷掉的噴嘴
        ctx.fillRect(-5, -3, 5, 6);
        ctx.fillStyle = '#2a2a2c';
        ctx.fillRect(1, 0, 4, 2);
        ctx.restore();
        return;
      }
      ctx.fillStyle = '#3a3a36';
      ctx.fillRect(-4, -3, 7, 6);
      ctx.fillStyle = '#1d1d20';
      ctx.fillRect(3, 0, 6, 2);
      ctx.restore();
      return;
    }
    if (k.train && !k.off && k.aim && k.aim !== 'auto' && !k.broken) {
      // 1.46.0 攻擊目標：頭上一個小字（硬：先打硬的、窗：先打窗邊的）
      ctx.font = 'bold 8px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      const t = k.aim === 'tough' ? '硬' : '窗';
      ctx.strokeText(t, 0, -13);
      ctx.fillStyle = '#f0c070';
      ctx.fillText(t, 0, -13);
    }
    if (k.train && lv >= 5 && !TSUPPORT.includes(k.kind) && !k.broken) {
      // 1.46.0 Lv5 裝甲護盾：前面一片弧形的鋼板（跟著砲口轉）
      ctx.save();
      ctx.rotate(k.angle);
      ctx.strokeStyle = '#8a929c';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(0, 0, 9.5, -0.9, 0.9);
      ctx.stroke();
      ctx.strokeStyle = '#c8d0d8';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.arc(0, 0, 10.3, -0.8, 0.8);
      ctx.stroke();
      ctx.restore();
    }
    if (k.train && k.off) {
      // 1.12.0 火車模式的砲塔關掉了（B）：頭上寫「停火」
      ctx.font = 'bold 9px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      const off = TSUPPORT.includes(k.kind) ? '關掉' : '停火'; // 1.27.0 探照燈（1.47.0 輔助都是）
      ctx.strokeText(off, 0, -13);
      ctx.fillStyle = '#d8c890';
      ctx.fillText(off, 0, -13);
    }
    const frac = Math.max(0, Math.min(1, k.hp / turretMaxHp(k)));
    ctx.strokeStyle = frac < 0.3 ? 'rgba(255,90,70,0.85)' : 'rgba(140,220,150,0.6)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, 0, 8, -Math.PI / 2, -Math.PI / 2 + frac * TAU);
    ctx.stroke();
    if (k.kind === 'flame') {
      // 火焰塔：外面一圈橘色的是燃料（沒了就閃）
      const fuel = Math.max(0, Math.min(1, (k.fuel ?? 0) / FLAME.fuel));
      ctx.strokeStyle = fuel > 0 ? 'rgba(255,160,60,0.75)' : `rgba(255,160,60,${(0.2 + 0.3 * (0.5 + 0.5 * Math.sin(this.frame * 0.2))).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(0, 0, 10, -Math.PI / 2, -Math.PI / 2 + (fuel > 0 ? fuel : 1) * TAU);
      ctx.stroke();
      ctx.rotate(k.angle);
      if (k.firing) this.drawFlameJet(ctx);
      ctx.fillStyle = '#7a2a1e'; // 燃料罐
      ctx.fillRect(-5, -3, 5, 6);
      ctx.fillStyle = '#b8402a';
      ctx.fillRect(-5, -3, 5, 2);
      ctx.fillStyle = '#4a4a4c'; // 噴嘴
      ctx.fillRect(0, -1, 6, 2);
      ctx.fillStyle = '#ff9a30';
      ctx.fillRect(6, -1, 1, 2);
      ctx.restore();
      return;
    }
    ctx.rotate(k.angle);
    if (k.kind === 'lamp') {
      // 1.27.0 探照燈：亮著的時候往前一道淡淡的光（晚上照到的地方另外算），燈頭是一個大圓燈罩
      if (!k.off) {
        const len = TLAMP.range * TILE;
        const g = ctx.createLinearGradient(0, 0, len, 0);
        g.addColorStop(0, 'rgba(255,244,190,0.16)');
        g.addColorStop(1, 'rgba(255,244,190,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(4, 0);
        ctx.lineTo(len, Math.tan(TLAMP.half) * len);
        ctx.lineTo(len, -Math.tan(TLAMP.half) * len);
        ctx.closePath();
        ctx.fill();
      }
      ctx.fillStyle = '#3a3e44';
      ctx.fillRect(-4, -3, 5, 6);
      ctx.fillStyle = '#5a6068';
      ctx.fillRect(0, -5, 4, 10);
      ctx.fillStyle = k.off ? '#6a6450' : '#fff2b0';
      ctx.fillRect(4, -4, 2, 8);
      ctx.restore();
      return;
    }
    if (k.kind === 'lure') {
      // 1.47.0 誘餌喇叭：一根短柱、上面兩個喇叭口（朝前、朝後），響的時候喇叭口亮黃色
      const on = (this.lureMarks ?? []).some((m) => Math.abs(m.hx - k.x) < 0.1 && Math.abs(m.hy - k.y) < 0.1 && performance.now() < m.until);
      ctx.fillStyle = '#4a4e56'; // 柱子
      ctx.fillRect(-2, -2, 4, 4);
      for (const s of [1, -1]) {
        ctx.fillStyle = '#7a8088'; // 喇叭
        ctx.beginPath();
        ctx.moveTo(0, s * 1.5);
        ctx.lineTo(-5, s * 7);
        ctx.lineTo(5, s * 7);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = on && (this.frame >> 3) % 2 ? '#ffd860' : '#2a2c30'; // 喇叭口
        ctx.fillRect(-5, s > 0 ? 6 : -7, 10, 1);
      }
      ctx.restore();
      return;
    }
    if (k.kind === 'rack') {
      // 1.47.0 彈藥架：木頭的架子、兩層綠色的彈藥箱、掛著一條彈鏈
      ctx.fillStyle = '#6a4c2c';
      ctx.fillRect(-7, -6, 14, 12);
      ctx.fillStyle = '#86603a';
      ctx.fillRect(-7, -1, 14, 1.5);
      ctx.fillStyle = '#4b5a34'; // 彈藥箱
      ctx.fillRect(-6, -5, 5, 3.5);
      ctx.fillRect(1, -5, 5, 3.5);
      ctx.fillRect(-6, 1, 5, 3.5);
      ctx.fillStyle = k.off ? '#3a3a3a' : '#5e6e44';
      ctx.fillRect(1, 1, 5, 3.5);
      ctx.fillStyle = '#c8a050'; // 彈鏈
      for (let i = 0; i < 4; i++) ctx.fillRect(-6 + i * 3, 5, 1.5, 2);
      ctx.restore();
      return;
    }
    if (k.kind === 'ballista') {
      // 1.45.0 弩砲：木頭的十字架、兩邊彎彎的弓臂和弦、中間架著一支大箭
      ctx.fillStyle = '#6a4c2c'; // 木頭的架子
      ctx.fillRect(-6, -1.5, 12, 3);
      ctx.fillStyle = '#8a6a40';
      ctx.fillRect(-6, -1.5, 12, 1);
      ctx.strokeStyle = '#4a3420'; // 弓臂
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-1, -7);
      ctx.quadraticCurveTo(4, 0, -1, 7);
      ctx.stroke();
      ctx.strokeStyle = '#d8d0b0'; // 弦
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      ctx.moveTo(-1, -7);
      ctx.lineTo(-4, 0);
      ctx.lineTo(-1, 7);
      ctx.stroke();
      if ((k.ammo ?? 0) > 0) {
        ctx.fillStyle = '#b8b8b0'; // 大箭
        ctx.fillRect(-4, -0.5, 14, 1);
        ctx.fillStyle = '#d0d4d8';
        ctx.fillRect(9, -1, 3, 2);
      }
      ctx.restore();
      return;
    }
    if (k.kind === 'nail') {
      // 1.45.0 釘槍塔：黃黑條紋的工具機身、上面一排釘子彈匣、短短的槍口
      ctx.fillStyle = '#c8a030'; // 黃色機身
      ctx.fillRect(-5, -3, 9, 6);
      ctx.fillStyle = '#1e1e20'; // 黑條紋
      for (let i = 0; i < 3; i++) ctx.fillRect(-4 + i * 3, -3, 1, 6);
      ctx.fillStyle = '#8a9098'; // 釘子彈匣
      ctx.fillRect(-3, -5.5, 6, 2);
      ctx.fillStyle = '#d0d4d8';
      for (let i = 0; i < 3; i++) ctx.fillRect(-2 + i * 2, -5.5, 1, 1);
      ctx.fillStyle = '#6a6e76'; // 槍口
      ctx.fillRect(4, -1.5, 6, 3);
      ctx.fillStyle = '#26282c';
      ctx.fillRect(9, -1, 1, 2);
      ctx.restore();
      return;
    }
    if (k.kind === 'manual') {
      // 1.45.0 手動機槍座：長長的槍管、後面兩個握把（坐的人拉著）、旁邊的彈鏈
      ctx.fillStyle = '#3e4636'; // 機身
      ctx.fillRect(-4, -2.5, 8, 5);
      ctx.fillStyle = '#5a6068'; // 槍管
      ctx.fillRect(4, -1, 12, 2);
      ctx.fillStyle = '#8a9098';
      ctx.fillRect(4, -1, 12, 0.7);
      ctx.fillStyle = '#26282c'; // 握把
      ctx.fillRect(-7, -3.5, 3, 1.5);
      ctx.fillRect(-7, 2, 3, 1.5);
      ctx.fillStyle = '#c8a050'; // 彈鏈
      ctx.fillRect(-1, 2.5, 1, 2);
      ctx.fillRect(1, 2.5, 1, 2);
      ctx.restore();
      return;
    }
    if (k.kind === 'gren') {
      // 1.44.0 榴彈塔：圓鼓鼓的彈鼓、一根短短的粗管子（管口黑洞）、旁邊一顆待發的榴彈
      ctx.fillStyle = '#4e5638'; // 機身
      ctx.fillRect(-5, -4, 8, 8);
      ctx.fillStyle = '#3a4028'; // 彈鼓
      ctx.beginPath();
      ctx.arc(-2, 0, 3.5, 0, TAU);
      ctx.fill();
      ctx.fillStyle = '#6a7250';
      ctx.fillRect(-3, -1, 2, 2);
      ctx.fillStyle = '#7a8088'; // 粗管子（亮一點：底座是黑的）
      ctx.fillRect(2, -2.5, 9, 5);
      ctx.fillStyle = '#a0a6ae';
      ctx.fillRect(2, -2.5, 9, 1);
      ctx.fillStyle = '#101012'; // 管口
      ctx.fillRect(10, -1.5, 1, 3);
      ctx.fillStyle = '#c8a050'; // 待發的榴彈
      ctx.fillRect(-6, 4, 3, 2);
      ctx.restore();
      return;
    }
    if (k.kind === 'mortar') {
      // 1.44.0 迫擊砲：底板、斜斜往上的砲管（從上面看是一個短短的筒，管口一個圓）、兩腳架、旁邊一箱砲彈
      ctx.fillStyle = '#3e3a30'; // 底板
      ctx.fillRect(-6, -5, 6, 10);
      ctx.fillStyle = '#5a5444';
      ctx.fillRect(-5, -4, 4, 8);
      ctx.strokeStyle = '#2a2c30'; // 兩腳架
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(4, 0);
      ctx.lineTo(1, 5);
      ctx.moveTo(4, 0);
      ctx.lineTo(1, -5);
      ctx.stroke();
      ctx.fillStyle = '#7c8070'; // 砲管
      ctx.fillRect(-3, -2, 10, 4);
      ctx.fillStyle = '#9aa08c';
      ctx.fillRect(-3, -2, 10, 1);
      ctx.fillStyle = '#121214'; // 管口
      ctx.beginPath();
      ctx.arc(7, 0, 2, 0, TAU);
      ctx.fill();
      ctx.fillStyle = '#6a4a2a'; // 砲彈箱
      ctx.fillRect(-7, 5, 4, 3);
      ctx.restore();
      return;
    }
    if (k.kind === 'hmg') {
      // 1.43.0 重機槍塔：方方的防彈板、一根很粗的長槍管（前面有散熱孔）、旁邊掛著彈鏈箱
      ctx.fillStyle = '#2e3428'; // 彈鏈箱
      ctx.fillRect(-6, 3, 5, 4);
      ctx.fillStyle = '#4a5240'; // 機身
      ctx.fillRect(-5, -3, 9, 6);
      ctx.fillStyle = '#5e6852'; // 防彈板
      ctx.fillRect(3, -6, 2, 12);
      ctx.fillStyle = '#555a60'; // 槍管（亮一點：底座是黑的）
      ctx.fillRect(4, -1.5, 11, 3);
      ctx.fillStyle = '#8a9098';
      ctx.fillRect(4, -1.5, 11, 1);
      ctx.fillStyle = '#26282c'; // 散熱孔
      for (let i = 0; i < 3; i++) ctx.fillRect(6 + i * 2, -0.5, 1, 2);
      ctx.fillStyle = '#2e3034'; // 槍口制退器
      ctx.fillRect(14, -2.5, 2, 5);
      ctx.fillStyle = '#c8a050'; // 彈鏈
      ctx.fillRect(-2, 3, 1, 2);
      ctx.fillRect(0, 3, 1, 2);
      ctx.restore();
      return;
    }
    if (k.kind === 'sniper') {
      // 1.43.0 狙擊塔：細長的槍管、上面一支瞄準鏡（鏡片反光）、兩腳架
      ctx.fillStyle = '#5a4a32'; // 槍身（木頭色）
      ctx.fillRect(-5, -2, 8, 4);
      ctx.fillStyle = '#6a6e76'; // 細長的槍管（亮一點：底座是黑的）
      ctx.fillRect(3, -0.75, 14, 1.5);
      ctx.fillStyle = '#2a2c30'; // 槍口
      ctx.fillRect(16, -1.25, 2, 2.5);
      ctx.fillStyle = '#2a2c30'; // 瞄準鏡
      ctx.fillRect(-2, -4, 6, 2);
      ctx.fillStyle = (this.frame >> 4) % 4 === 0 ? '#e8f4ff' : '#6ab0e0'; // 鏡片反光
      ctx.fillRect(4, -4, 1, 2);
      ctx.strokeStyle = '#3a3a3c'; // 兩腳架
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(8, 0);
      ctx.lineTo(6, 4);
      ctx.moveTo(8, 0);
      ctx.lineTo(6, -4);
      ctx.stroke();
      ctx.restore();
      return;
    }
    if (k.kind === 'shot') {
      // 1.26.0 火車模式的霰彈塔：矮胖的機身、兩根粗短的槍管
      ctx.fillStyle = '#4a3e30';
      ctx.fillRect(-5, -4, 8, 8);
      ctx.fillStyle = '#6e5a40';
      ctx.fillRect(-4, -3, 3, 3);
      ctx.fillStyle = '#1d1d20';
      ctx.fillRect(3, -3, 5, 2);
      ctx.fillRect(3, 1, 5, 2);
      ctx.fillStyle = '#a07a3a';
      ctx.fillRect(7, -3, 1, 2);
      ctx.fillRect(7, 1, 1, 2);
      ctx.restore();
      return;
    }
    ctx.fillStyle = '#3e4636';
    ctx.fillRect(-4, -3, 7, 6);
    ctx.fillStyle = '#1d1d20';
    ctx.fillRect(3, -1, 7, 2);
    ctx.fillStyle = '#6a7458';
    ctx.fillRect(-3, -2, 3, 2);
    ctx.restore();
  }

  // 火焰塔噴出來的火（已經轉到火焰塔的方向）：一團一團往前噴、越遠越大越淡，一直抖
  drawFlameJet(ctx) {
    const len = FLAME.range * TILE;
    const spread = Math.tan((FLAME.cone * Math.PI) / 180);
    for (let i = 0; i < 14; i++) {
      const t = ((i / 14 + (this.frame % 6) / 84) % 1);
      const d = 6 + t * len;
      const wob = Math.sin(this.frame * 0.7 + i * 2.1) * spread * d * 0.6;
      const r = 2 + t * spread * len * 0.55;
      const col = t < 0.3 ? '255,230,140' : t < 0.65 ? '255,150,50' : '220,70,30';
      ctx.fillStyle = `rgba(${col},${(0.55 * (1 - t * 0.8)).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(d, wob, r, 0, TAU);
      ctx.fill();
    }
  }

  // 搶劫模式（0.64）：地面上的東西
  drawHeistBits(ox, oy) {
    const hs = this.world.hs;
    if (!hs) return;
    const ctx = this.ctx;
    const z = hs.van.zone;
    // 上車的範圍：搬夠了變綠色、一直閃
    const ready = securedCount(hs) >= hs.minBags;
    ctx.save();
    ctx.strokeStyle = ready ? `rgba(90,230,120,${(0.55 + 0.35 * Math.sin(this.frame * 0.15)).toFixed(3)})` : 'rgba(230,200,90,0.35)';
    ctx.setLineDash([4, 3]);
    ctx.lineWidth = 1;
    ctx.strokeRect(z.x0 * TILE - ox + 0.5, z.y0 * TILE - oy + 0.5, (z.x1 - z.x0) * TILE - 1, (z.y1 - z.y0) * TILE - 1);
    ctx.restore();
    if (hs.card && !hs.card.taken) {
      const x = Math.round(hs.card.x * TILE - ox);
      const y = Math.round(hs.card.y * TILE - oy);
      ctx.fillStyle = '#f0f0f0';
      ctx.fillRect(x - 3, y - 2, 6, 4);
      ctx.fillStyle = '#3a7ad6';
      ctx.fillRect(x - 3, y - 1, 6, 1);
      if (this.frame % 40 < 20) {
        ctx.fillStyle = 'rgba(255,255,255,0.8)';
        ctx.fillRect(x + 2, y - 3, 1, 1);
      }
    }
    for (const c of hs.cams ?? []) this.drawCam(c, hs, ox, oy);
    for (const d of hs.drills) if (d.placed && !d.done) this.drawDrill(d, ox, oy);
    for (const k of hs.pickups) {
      const x = Math.round(k.x * TILE - ox);
      const y = Math.round(k.y * TILE - oy);
      if (k.item) { // 0.71 地上的閃光彈：灰色的小罐子、白色的頭
        ctx.fillStyle = '#5a6066';
        ctx.fillRect(x - 2, y - 2, 4, 5);
        ctx.fillStyle = '#e8ecef';
        ctx.fillRect(x - 1, y - 3, 2, 1);
        ctx.fillStyle = '#9aa2a8';
        ctx.fillRect(x - 2, y, 4, 1);
        continue;
      }
      ctx.fillStyle = '#3a4a2a';
      ctx.fillRect(x - 3, y - 2, 6, 4);
      ctx.fillStyle = '#c8b050';
      ctx.fillRect(x - 2, y - 1, 1, 2);
      ctx.fillRect(x, y - 1, 1, 2);
      ctx.fillRect(x + 2, y - 1, 1, 2);
    }
    for (const k of hs.deps) this.drawDeploy(k, ox, oy);
    for (const b of hs.bags) if (b.carrier === null) this.drawBag(b.kind, b.x * TILE - ox, b.y * TILE - oy);
  }

  // 0.74 搶劫模式的暗處（地圖的 dark）：蓋一層藍黑色，保全的手電筒照到的地方挖亮（警報響了燈全開，不畫）。
  // 手電筒只畫看得到的保全（不然隔著牆就知道他在哪）
  drawHeistShade(ox, oy) {
    const world = this.world;
    const hs = world.hs;
    if (hs.alarm || !hs.dark?.length) return;
    if (!this.shade) {
      this.shade = makeCanvas(VIEW_W, VIEW_H);
      this.sctx = this.shade.getContext('2d');
    }
    const d = this.sctx;
    d.globalCompositeOperation = 'source-over';
    d.clearRect(0, 0, VIEW_W, VIEW_H);
    d.fillStyle = 'rgba(4, 8, 26, 0.55)';
    const rects = [];
    for (const r of hs.dark) {
      const x = Math.round(r.x0 * TILE - ox);
      const y = Math.round(r.y0 * TILE - oy);
      const w = (r.x1 - r.x0) * TILE;
      const h = (r.y1 - r.y0) * TILE;
      if (x > VIEW_W || y > VIEW_H || x + w < 0 || y + h < 0) continue;
      d.fillRect(x, y, w, h);
      rects.push([x, y, w, h]);
    }
    if (!rects.length) return;
    const T = STEALTH.torch;
    const cones = [];
    for (const e of world.entities) {
      if (e.dead || e.tied || e.kind !== 'npc' || e.type !== 'guard') continue;
      const ex = lerp(e.px ?? e.x, e.x, this.alpha);
      const ey = lerp(e.py ?? e.y, e.y, this.alpha);
      if (!this.isVisible(ex, ey) && !e.marked) continue;
      cones.push(this.torchShape(ex, ey, lerpAngle(e.pangle ?? e.angle, e.angle, this.alpha), T));
    }
    d.globalCompositeOperation = 'destination-out';
    for (const c of cones) {
      const g = d.createRadialGradient(c.x, c.y, 0, c.x, c.y, T.range * TILE);
      g.addColorStop(0, 'rgba(0,0,0,0.95)');
      g.addColorStop(0.7, 'rgba(0,0,0,0.7)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      d.fillStyle = g;
      d.beginPath();
      d.moveTo(c.x, c.y);
      for (const [x, y] of c.pts) d.lineTo(x, y);
      d.closePath();
      d.fill();
    }
    const ctx = this.ctx;
    ctx.drawImage(this.shade, 0, 0);
    if (!cones.length) return;
    // 暗處裡的手電筒光：淡淡的暖黃色
    ctx.save();
    ctx.beginPath();
    for (const [x, y, w, h] of rects) ctx.rect(x, y, w, h);
    ctx.clip();
    for (const c of cones) {
      const g = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, T.range * TILE);
      g.addColorStop(0, 'rgba(255,236,170,0.16)');
      g.addColorStop(1, 'rgba(255,236,170,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(c.x, c.y);
      for (const [x, y] of c.pts) ctx.lineTo(x, y);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  // 手電筒照到的扇形（螢幕座標）：從保全往前打幾條線，碰到擋視線的格子就停
  torchShape(ex, ey, a, T) {
    const map = this.world.map;
    const half = (T.cone * Math.PI) / 360;
    const pts = [];
    const n = 10;
    for (let i = 0; i <= n; i++) {
      const ang = a - half + (2 * half * i) / n;
      const dx = Math.cos(ang);
      const dy = Math.sin(ang);
      let r = 0;
      while (r < T.range) {
        r = Math.min(T.range, r + 0.2);
        if (OPAQUE[map.getBlock(Math.floor(ex + dx * r), Math.floor(ey + dy * r))]) break;
      }
      pts.push([(ex + dx * r) * TILE - this.ox, (ey + dy * r) * TILE - this.oy]);
    }
    return { x: ex * TILE - this.ox, y: ey * TILE - this.oy, pts };
  }

  // 監視器（0.66）：牆上的小盒子、紅燈；看得到的時候畫一片淡淡的視野（看到人越久越紅）。重播畫面了是藍燈、打壞了冒煙
  drawCam(c, hs, ox, oy) {
    const ctx = this.ctx;
    const x = Math.round(c.x * TILE - ox);
    const y = Math.round(c.y * TILE - oy);
    if (!c.dead && !hs.looped && !hs.alarm && !hs.opDown) { // 0.74 opDown：看監視器的保全倒了，沒人看
      const C = STEALTH.cam;
      const half = (C.cone * Math.PI) / 360;
      ctx.save();
      ctx.fillStyle = `rgba(${Math.round(200 + 55 * c.detect)},${Math.round(200 - 160 * c.detect)},${Math.round(120 - 100 * c.detect)},${(0.06 + 0.16 * c.detect).toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.arc(x, y, C.range * TILE, c.angle - half, c.angle + half);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(c.angle);
    ctx.fillStyle = c.dead ? '#2a2a2a' : '#c8ccd2';
    ctx.fillRect(-3, -2, 6, 4);
    ctx.fillStyle = '#1a1a1a';
    ctx.fillRect(2, -1, 2, 2);
    ctx.restore();
    ctx.fillStyle = c.dead ? '#3a3a3a' : hs.looped || hs.alarm ? '#4a8ad6' : hs.opDown ? '#8a8a7a' : this.frame % 40 < 20 ? '#ff3a2a' : '#7a1a14';
    ctx.fillRect(x - 1, y - 1, 2, 2);
  }

  // 贓款袋：錢袋（灰）、珠寶袋（深紅）、金條袋（黃）、名牌包、硬碟；0.68 證物（土黃）、關鍵證物（米色、紅標籤）、武器箱（長長的黑箱子）
  drawBag(kind, x, y) {
    const ctx = this.ctx;
    const X = Math.round(x);
    const Y = Math.round(y);
    const col = BAG_COL[kind] ?? BAG_COL.money;
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(X - 4, Y + 1, 9, 4);
    if (kind === 'body') { // 0.75 屍袋：長長的黑袋子、中間一條拉鍊
      ctx.fillStyle = col[0];
      ctx.fillRect(X - 7, Y - 2, 14, 5);
      ctx.fillRect(X - 6, Y - 3, 12, 1);
      ctx.fillStyle = col[1];
      ctx.fillRect(X - 6, Y - 2, 12, 1);
      ctx.fillStyle = col[2];
      ctx.fillRect(X - 5, Y, 10, 1);
      return;
    }
    if (kind === 'guns') {
      ctx.fillStyle = col[0];
      ctx.fillRect(X - 6, Y - 2, 12, 5);
      ctx.fillStyle = col[1];
      ctx.fillRect(X - 5, Y - 2, 10, 1);
      ctx.fillStyle = col[2];
      ctx.fillRect(X - 1, Y, 2, 2);
      return;
    }
    ctx.fillStyle = col[0];
    ctx.fillRect(X - 4, Y - 3, 8, 7);
    ctx.fillStyle = col[1];
    ctx.fillRect(X - 3, Y - 3, 6, 2);
    ctx.fillStyle = '#1a1a1a';
    ctx.fillRect(X - 1, Y - 5, 2, 2);
    ctx.fillStyle = col[2];
    ctx.fillRect(X - 1, Y, 2, 2);
  }

  // 戴著面具的人（臉上一塊白色的面具、兩個黑眼洞）、綁起來（黃色束帶）、趴著的平民
  drawHeistPeople(list, at) {
    const ctx = this.ctx;
    for (const e of list) {
      if (!e || e.dead) continue;
      const [x, y, a] = at(e);
      if (e.kind === 'player' && e.hsMasked) {
        const hx = x + Math.cos(a) * 2;
        const hy = y + Math.sin(a) * 2;
        ctx.fillStyle = '#e8e2d4';
        ctx.fillRect(Math.round(hx) - 2, Math.round(hy) - 2, 4, 4);
        ctx.fillStyle = '#1a1a1a';
        ctx.fillRect(Math.round(hx) - 1, Math.round(hy) - 1, 1, 1);
        ctx.fillRect(Math.round(hx) + 1, Math.round(hy) - 1, 1, 1);
      } else if (e.tied && !e.civ) { // 0.75 被制伏、綁起來的保全：坐著，手上黃色的束帶
        ctx.fillStyle = '#f0d040';
        ctx.fillRect(Math.round(x) - 4, Math.round(y) + 5, 8, 2);
        ctx.fillRect(Math.round(x) - 1, Math.round(y) - 1, 3, 2);
      } else if (e.civ && (e.civState === 'tied' || e.civState === 'down')) {
        ctx.fillStyle = e.civState === 'tied' ? '#f0d040' : 'rgba(255,255,255,0.5)';
        ctx.fillRect(Math.round(x) - 4, Math.round(y) + 5, 8, 2);
      }
    }
  }

  // 背在身上的袋子（at(e)：畫面上的位置、面向）
  drawCarried(list, at) {
    const hs = this.world.hs;
    for (const b of hs.bags) {
      if (b.carrier === null) continue;
      const e = list.find((q) => q && q.id === b.carrier && !q.dead);
      if (!e) continue;
      const [x, y, a] = at(e);
      this.drawBag(b.kind, x - Math.cos(a) * 5, y - Math.sin(a) * 5);
    }
  }

  // 鑽頭：架在金庫門、保險櫃前面，鑽頭朝門；卡住的時候紅燈一直閃、冒煙
  drawDrill(d, ox, oy) {
    const ctx = this.ctx;
    const x = Math.round(d.x * TILE - ox);
    const y = Math.round(d.y * TILE - oy);
    if (d.kind === 'hack') { // 0.67 公司大樓：伺服器前面的筆電（螢幕跑進度；斷線了閃紅）
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.fillRect(x - 5, y - 2, 11, 7);
      ctx.fillStyle = '#2a2c30';
      ctx.fillRect(x - 5, y - 4, 10, 7);
      ctx.fillStyle = d.jam ? (this.frame % 20 < 10 ? '#ff3a2a' : '#5a1a14') : '#123a2a';
      ctx.fillRect(x - 4, y - 3, 8, 4);
      if (!d.jam) {
        ctx.fillStyle = '#5ae08a';
        ctx.fillRect(x - 4, y, Math.max(1, Math.round(8 * Math.min(1, d.t / Math.max(1, d.need)))), 1);
        if (this.frame % 16 < 8) ctx.fillRect(x - 3, y - 2, 1, 1);
      }
      return;
    }
    const a = Math.atan2(-d.side[1], -d.side[0]);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(a);
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(-5, -3, 10, 8);
    ctx.fillStyle = '#c8a030';
    ctx.fillRect(-5, -4, 9, 7);
    ctx.fillStyle = '#4a4a4c';
    ctx.fillRect(4, -1, 4 + (d.jam ? 0 : Math.round(Math.sin(this.frame * 0.9))), 2);
    ctx.fillStyle = d.jam ? (this.frame % 20 < 10 ? '#ff3a2a' : '#6a1a14') : '#5ae06a';
    ctx.fillRect(-4, -3, 2, 2);
    ctx.restore();
    if (d.jam) {
      for (let i = 0; i < 2; i++) {
        const t = ((this.frame + i * 25) % 50) / 50;
        ctx.fillStyle = `rgba(60,60,60,${(0.45 * (1 - t)).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(x + Math.sin(t * 6 + i) * 2, y - 4 - t * 10, 2 + t * 3, 0, TAU);
        ctx.fill();
      }
    }
  }

  // 部署物：醫療包（白底紅十字）、彈藥包（綠）、哨戒砲塔、干擾器（一圈一圈的波）
  drawDeploy(k, ox, oy) {
    const ctx = this.ctx;
    const x = Math.round(k.x * TILE - ox);
    const y = Math.round(k.y * TILE - oy);
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(x - 4, y - 1, 10, 6);
    if (k.kind === 'medbag' || k.kind === 'ammobag') {
      const med = k.kind === 'medbag';
      ctx.fillStyle = med ? '#e8e4dc' : '#4a6a3a';
      ctx.fillRect(x - 5, y - 4, 10, 7);
      ctx.fillStyle = med ? '#d03a30' : '#d8c060';
      if (med) {
        ctx.fillRect(x - 1, y - 3, 2, 5);
        ctx.fillRect(x - 3, y - 1, 6, 1);
      } else for (let i = 0; i < 3; i++) ctx.fillRect(x - 3 + i * 3, y - 2, 1, 3);
      ctx.fillStyle = '#0c0c0e';
      ctx.fillRect(x - 4, y + 4, 9, 2);
      ctx.fillStyle = med ? '#ff8a80' : '#e8d070';
      for (let i = 0; i < k.uses; i++) ctx.fillRect(x - 3 + i * 2, y + 4, 1, 1);
      return;
    }
    if (k.kind === 'ecm') {
      ctx.fillStyle = '#2a2c30';
      ctx.fillRect(x - 3, y - 3, 6, 6);
      ctx.fillStyle = '#4ad0ff';
      ctx.fillRect(x - 1, y - 5, 2, 2);
      if (k.t > 0) {
        const f = (this.frame % 40) / 40;
        ctx.strokeStyle = `rgba(80,200,255,${(0.5 * (1 - f)).toFixed(3)})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(x, y, 4 + f * (k.radius || DEPLOYS.ecm.radius) * TILE * 0.5, 0, TAU);
        ctx.stroke();
      }
      return;
    }
    // 哨戒砲塔：三腳架、槍身，腳下一圈是剩多少子彈
    ctx.strokeStyle = '#2a2a2a';
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * TAU + 0.5;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(a) * 6, y + Math.sin(a) * 6);
      ctx.stroke();
    }
    const frac = Math.max(0, Math.min(1, k.ammo / (k.max || DEPLOYS.sentry.ammo)));
    ctx.strokeStyle = frac > 0 ? 'rgba(232,200,74,0.7)' : 'rgba(255,80,60,0.6)';
    ctx.beginPath();
    ctx.arc(x, y, 8, -Math.PI / 2, -Math.PI / 2 + (frac > 0 ? frac : 1) * TAU);
    ctx.stroke();
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(k.angle);
    ctx.fillStyle = k.broken ? '#24272b' : '#3a4048';
    ctx.fillRect(-4, -3, 7, 6);
    ctx.fillStyle = '#1d1d20';
    ctx.fillRect(3, -1, 7, 2);
    ctx.restore();
    // 0.72 生命：被打到了畫一條；壞了冒煙
    const hp = k.hpFrac ?? (k.hpMax ? Math.max(0, k.hp) / k.hpMax : 1);
    if (k.broken) {
      const f = (this.frame % 60) / 60;
      ctx.fillStyle = `rgba(90,90,90,${(0.55 * (1 - f)).toFixed(3)})`;
      ctx.fillRect(x - 2 + Math.round(f * 3), y - 6 - Math.round(f * 8), 4, 4);
      ctx.fillStyle = '#ff6a50';
      ctx.fillRect(x - 1, y - 1, 2, 2);
    } else if (hp < 1) {
      ctx.fillStyle = '#0c0c0e';
      ctx.fillRect(x - 6, y + 9, 12, 2);
      ctx.fillStyle = hp > 0.4 ? '#7ad070' : '#e07a5a';
      ctx.fillRect(x - 6, y + 9, Math.max(1, Math.round(12 * hp)), 2);
    }
  }

  // 0.72 被標記的敵人：蓋在黑暗上面（看不到的地方也畫身體），紅圈、頭上紅色的三角形
  drawMarks(npcs, pos) {
    const ctx = this.ctx;
    for (const e of npcs) {
      if (!e.marked || e.dead) continue;
      const at = pos(e);
      if (!this.isVisible(e.x, e.y)) this.drawLiving(e, at);
      const r = (e.radius ?? 0.34) * TILE + 3;
      ctx.strokeStyle = 'rgba(255,70,50,0.9)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(at[0], at[1], r, 0, TAU);
      ctx.stroke();
      const ty = Math.round(at[1] - r - 4 - (this.frame % 30 < 15 ? 1 : 0));
      ctx.fillStyle = '#ff4632';
      ctx.beginPath();
      ctx.moveTo(at[0] - 3, ty - 3);
      ctx.lineTo(at[0] + 3, ty - 3);
      ctx.lineTo(at[0], ty + 1);
      ctx.closePath();
      ctx.fill();
    }
  }

  // 鑽頭的進度、卡住了、逃亡車（蓋在黑暗上面：隔著牆也看得到，和 Payday 一樣）
  drawHeistOverlay(ox, oy) {
    const hs = this.world.hs;
    if (!hs) return;
    const ctx = this.ctx;
    ctx.save();
    ctx.font = 'bold 8px sans-serif';
    ctx.textAlign = 'center';
    const label = (text, x, y, color) => {
      const w = ctx.measureText(text).width + 6;
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillRect(Math.round(x - w / 2), Math.round(y - 8), Math.round(w), 11);
      ctx.fillStyle = color;
      ctx.fillText(text, Math.round(x), Math.round(y));
    };
    // 0.72 砲塔壞了、沒子彈（隔著牆也看得到：要去修、去補）
    for (const k of hs.deps) {
      if (k.kind !== 'sentry' || !(k.broken || k.ammo <= 0)) continue;
      label(k.broken ? '砲塔壞了' : '砲塔沒子彈', k.x * TILE - ox, k.y * TILE - oy - 11, k.broken ? '#ff6a50' : '#e8c84a');
    }
    for (const d of hs.drills) {
      if (!d.placed || d.done) continue;
      const x = d.x * TILE - ox;
      const y = d.y * TILE - oy - 12;
      if (d.jam) label(this.frame % 30 < 15 ? '鑽頭卡住了！' : '按住 E 修', x, y, '#ff6a50');
      else label(`鑽頭 ${Math.floor((d.t / d.need) * 100)}%　${Math.ceil(d.need - d.t)} 秒`, x, y, '#e8d070');
    }
    for (const g of hs.pagers ?? []) {
      if (this.frame % 30 < 22) label(`呼叫器 ${Math.ceil(g.t)}`, g.x * TILE - ox, g.y * TILE - oy - 10, '#ff8a3a');
    }
    const file = hs.fileKnown ? fileLocker(this.world) : null; // 0.68 警察局：查出來的關鍵證物（隔著牆也看得到）
    if (file) {
      const fx = (file.x + 0.5) * TILE - ox;
      const fy = file.y * TILE - oy;
      label('關鍵證物', fx, fy - 4, '#ffd24a');
      ctx.strokeStyle = `rgba(255,210,74,${(0.5 + 0.4 * Math.sin(this.frame * 0.15)).toFixed(3)})`;
      ctx.lineWidth = 1;
      ctx.strokeRect(Math.round(file.x * TILE - ox) + 0.5, Math.round(fy) + 0.5, TILE - 1, TILE - 1);
    }
    if (securedCount(hs) >= hs.minBags && !hs.over) {
      const z = hs.van.zone;
      label('逃亡車：大家到這裡就出發', ((z.x0 + z.x1) / 2) * TILE - ox, z.y0 * TILE - oy - 4, '#7af098');
    }
    ctx.restore();
  }

  drawZombieBits(ox, oy) {
    const zm = this.world.zm;
    if (!zm) return;
    const ctx = this.ctx;
    for (const a of zm.acids ?? []) {
      const fade = Math.min(1, (a.dur - a.t) / 1.5);
      if (a.gas) {
        // 毒氣回合的毒氣：幾團慢慢飄的黃綠色煙
        const x = a.x * TILE - ox;
        const y = a.y * TILE - oy;
        const grow = Math.min(1, a.t / 0.6);
        for (let i = 0; i < 4; i++) {
          const ang = this.frame * 0.02 + i * 1.6;
          const rr = a.r * TILE * (0.55 + 0.15 * Math.sin(this.frame * 0.05 + i)) * grow;
          ctx.fillStyle = `rgba(150,190,60,${(0.16 * fade).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(x + Math.cos(ang) * a.r * TILE * 0.35, y + Math.sin(ang) * a.r * TILE * 0.35, rr, 0, TAU);
          ctx.fill();
        }
        continue;
      }
      if (a.lcd) {
        // 加班回合的液晶：一圈一圈的彩色（慢慢轉）
        const x = a.x * TILE - ox;
        const y = a.y * TILE - oy;
        const cols = ['255,80,80', '255,200,60', '80,230,120', '80,170,255', '200,100,255'];
        for (let i = 0; i < cols.length; i++) {
          ctx.fillStyle = `rgba(${cols[(i + Math.floor(this.frame / 8)) % cols.length]},${(0.22 * fade).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(x, y, a.r * TILE * (1 - i * 0.18), 0, TAU);
          ctx.fill();
        }
        continue;
      }
      ctx.fillStyle = `rgba(150,220,50,${(0.32 * fade).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(a.x * TILE - ox, a.y * TILE - oy, a.r * TILE, 0, TAU);
      ctx.fill();
    }
    const ot = zm.ot;
    if (ot) {
      // 畫的餅：看起來像補血的道具（其實是畫的）
      for (const q of ot.pies) {
        const cx = Math.round(q.x * TILE - ox);
        const cy = Math.round(q.y * TILE - oy + Math.sin(this.frame * 0.1 + q.x) * 1.5);
        ctx.fillStyle = 'rgba(120,255,140,0.25)';
        ctx.beginPath();
        ctx.arc(cx, cy, 9, 0, TAU);
        ctx.fill();
        this.drawPie(cx, cy, 5);
      }
      // 朱老師的燈：一盞立燈
      if (ot.lamp) {
        const cx = Math.round(ot.lamp.x * TILE - ox);
        const cy = Math.round(ot.lamp.y * TILE - oy);
        ctx.fillStyle = '#3a3a3a';
        ctx.fillRect(cx - 3, cy + 4, 7, 2);
        ctx.fillRect(cx, cy - 4, 1, 8);
        ctx.fillStyle = Math.floor(this.frame / 10) % 2 ? '#fff6b0' : '#ffe870';
        ctx.fillRect(cx - 3, cy - 8, 7, 4);
      }
    }
    // 巨屍跺地、霧之母尖叫之前：地上一圈紅色，越來越滿（滿了就震下來）
    for (const e of this.world.entities) if (e.slamW && !e.dead) this.drawSlamWarn(e, ox, oy);
    for (const s of zm.spits ?? []) {
      ctx.fillStyle = s.fire ? '#ff8a2a' : '#a8e040'; // 焚化爐屍的火彈是橘色的
      ctx.fillRect(Math.round(s.x * TILE - ox) - 2, Math.round(s.y * TILE - oy) - 2, 4, 4);
    }
    for (const k of zm.turrets ?? []) this.drawTurret(k, ox, oy);
    this.drawTraps(ox, oy);
    for (const d of zm.drops ?? []) {
      if (d.t < 6 && Math.floor(this.frame / 6) % 2) continue; // 快消失了：閃爍
      const cx = Math.round(d.x * TILE - ox);
      const cy = Math.round(d.y * TILE - oy + Math.sin(this.frame * 0.1) * 1.5);
      const tr = d.kind[0] === 't'; // 1.12.0 火車模式的掉落：小一點、黃色
      ctx.fillStyle = tr ? 'rgba(255,200,90,0.28)' : 'rgba(120,255,140,0.25)';
      ctx.beginPath();
      ctx.arc(cx, cy, tr ? 6.5 : 9, 0, TAU);
      ctx.fill();
      ctx.save();
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      ctx.strokeText(DROP_SHORT[d.kind] ?? '?', cx, cy);
      ctx.fillStyle = tr ? '#ffd890' : '#9af0a8';
      ctx.fillText(DROP_SHORT[d.kind] ?? '?', cx, cy);
      ctx.restore();
    }
    if (!zm.box || zm.box.away > 0) return; // 火車模式沒有神秘箱
    const s = BOX_SPOTS[zm.box.spot];
    if (!s) return;
    const cx = (s.x + 0.5) * TILE - ox;
    const cy = (s.y + 0.5) * TILE - oy;
    const a = 0.16 + 0.08 * Math.sin(this.frame * 0.08);
    const grad = ctx.createLinearGradient(0, cy - 44, 0, cy);
    grad.addColorStop(0, 'rgba(140,210,255,0)');
    grad.addColorStop(1, `rgba(140,210,255,${a.toFixed(3)})`);
    ctx.fillStyle = grad;
    ctx.fillRect(cx - 4, cy - 44, 8, 44);
    const r = zm.box.roll;
    if (!r) return;
    let text = '';
    let color = '#e8e4d8';
    if (r.t < rollTime(r) && rollTime(r) > ZM.boxRoll) {
      text = `簽核中${'.'.repeat(1 + (Math.floor(this.frame / 20) % 3))}`; // 加班回合：要等主管簽核
      color = '#c8c0b0';
    } else if (r.t < rollTime(r)) {
      const id = BOX_NAMES[Math.floor(this.frame / 5) % BOX_NAMES.length];
      text = ITEMS[id].name;
      color = RARITY[ITEMS[id].rarity].color;
    } else if (r.teddy) {
      text = '熊';
      color = '#d8a070';
    } else if (r.weapon) {
      text = ITEMS[r.weapon].name;
      color = RARITY[ITEMS[r.weapon].rarity].color;
    }
    if (!text) return;
    ctx.save();
    ctx.font = 'bold 9px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(0,0,0,0.85)';
    ctx.strokeText(text, Math.round(cx), Math.round(cy - 10));
    ctx.fillStyle = color;
    ctx.fillText(text, Math.round(cx), Math.round(cy - 10));
    ctx.restore();
  }

  drawWindow(g, X, Y, x, y) {
    this.drawWall(g, X, Y, x, y);
    if (this.isHorizontal(x, y)) {
      g.fillStyle = '#1b2327';
      g.fillRect(X, Y + 6, TILE, 4);
      g.fillStyle = '#5f7d86';
      g.fillRect(X + 1, Y + 7, 14, 2);
      g.fillStyle = '#9fbcc3';
      g.fillRect(X + 3, Y + 7, 3, 1);
    } else {
      g.fillStyle = '#1b2327';
      g.fillRect(X + 6, Y, 4, TILE);
      g.fillStyle = '#5f7d86';
      g.fillRect(X + 7, Y + 1, 2, 14);
      g.fillStyle = '#9fbcc3';
      g.fillRect(X + 7, Y + 3, 1, 3);
    }
  }

  // 0.70 搶劫模式：打破的窗戶（窗框兩頭、矮矮的窗台，地上有碎玻璃：翻得過去）
  drawBrokenWindow(g, X, Y, x, y) {
    const h = this.isHorizontal(x, y);
    const rect = (a, b, w, hh) => (h ? g.fillRect(X + a, Y + b, w, hh) : g.fillRect(X + b, Y + a, hh, w));
    g.fillStyle = '#1b2327';
    rect(0, 5, 2, 6);
    rect(14, 5, 2, 6);
    g.fillStyle = '#4a4a44';
    rect(2, 7, 12, 2); // 窗台
    g.fillStyle = '#9fbcc3';
    rect(0, 6, 3, 1);
    rect(13, 9, 3, 1);
    const n = hash2(x, y, 911);
    for (let i = 0; i < 5; i++) {
      const u = (n * (i + 3) * 7.31) % 1;
      const v = (n * (i + 5) * 3.97) % 1;
      g.fillStyle = i % 2 ? '#cfe4ea' : '#7fa0aa';
      rect(1 + Math.floor(u * 14), Math.floor(v * 16), 1, 1);
    }
  }

  // 0.70 花台：水泥框、土、一叢綠葉（擋子彈，看得穿）
  drawPlanter(g, X, Y, x, y) {
    g.fillStyle = 'rgba(0,0,0,0.3)';
    g.fillRect(X + 1, Y + 12, 15, 4);
    g.fillStyle = '#8a8a82';
    g.fillRect(X, Y + 2, 16, 12);
    g.fillStyle = '#a6a69c';
    g.fillRect(X, Y + 2, 16, 2);
    g.fillStyle = '#3a2c20';
    g.fillRect(X + 2, Y + 4, 12, 8);
    const n = hash2(x, y, 733);
    g.fillStyle = '#2f5a2a';
    g.fillRect(X + 2, Y + 1, 12, 9);
    g.fillStyle = '#3f7a36';
    g.fillRect(X + 3 + Math.floor(n * 3), Y, 6, 6);
    g.fillRect(X + 8, Y + 3 + Math.floor(n * 3), 5, 5);
    g.fillStyle = '#5a9a48';
    g.fillRect(X + 5, Y + 2, 2, 2);
    g.fillRect(X + 10, Y + 5, 2, 1);
  }

  // 0.75 搶劫地圖的垃圾子母車：綠色的鐵箱子、黑色的蓋子
  drawDumpster(g, X, Y, x, y) {
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.fillRect(X + 1, Y + 13, 15, 3);
    g.fillStyle = '#2f5a3a';
    g.fillRect(X, Y + 2, 16, 12);
    g.fillStyle = '#3e7048';
    g.fillRect(X + 1, Y + 6, 14, 1);
    g.fillRect(X + 1, Y + 10, 14, 1);
    g.fillStyle = '#1c2224';
    g.fillRect(X, Y, 16, 4);
    g.fillStyle = '#323a3c';
    g.fillRect(X + 1, Y + 1, 14, 1);
    g.fillStyle = '#c8c0a0';
    g.fillRect(X + 6, Y + 8, 4, 2);
  }

  // 0.70 搶劫地圖的櫃台：大理石檯面（擋子彈）
  drawTeller(g, X, Y, x, y) {
    g.fillStyle = 'rgba(0,0,0,0.3)';
    g.fillRect(X, Y + 12, 16, 4);
    g.fillStyle = '#6e6a62';
    g.fillRect(X, Y + 3, 16, 10);
    g.fillStyle = '#d6d2c8';
    g.fillRect(X, Y + 1, 16, 5);
    g.fillStyle = '#b8b4aa';
    g.fillRect(X + Math.floor(hash2(x, y, 57) * 10), Y + 2, 5, 1);
    g.fillStyle = '#efece4';
    g.fillRect(X, Y + 1, 16, 1);
  }

  // 岩壁（坑道、山壁）：粗糙的深灰色石頭，邊緣亮一點
  // 大樓的大門：雙開的玻璃門，上面一條黃色的門楣（按 E 進出）
  drawEntrance(g, X, Y) {
    g.fillStyle = '#2a2c30';
    g.fillRect(X, Y, TILE, TILE);
    g.fillStyle = '#5a7a8a';
    g.fillRect(X + 2, Y + 3, 5, 11);
    g.fillRect(X + 9, Y + 3, 5, 11);
    g.fillStyle = '#8ab0c0';
    g.fillRect(X + 3, Y + 4, 1, 6);
    g.fillRect(X + 10, Y + 4, 1, 6);
    g.fillStyle = '#d8b050';
    g.fillRect(X, Y, TILE, 2);
  }

  // 樓梯：一階一階的橫條（按 E 上下樓）
  drawStairs(g, X, Y) {
    g.fillStyle = '#4a4740';
    g.fillRect(X, Y, TILE, TILE);
    for (let i = 0; i < 4; i++) {
      g.fillStyle = i % 2 ? '#6a665c' : '#7a766a';
      g.fillRect(X + 1, Y + 1 + i * 4, TILE - 2, 3);
    }
    g.fillStyle = '#d8b050';
    g.fillRect(X + TILE - 3, Y + 1, 2, TILE - 2);
  }

  // 夜視儀（0.60，只在下水道）：整個畫面變成綠色、亮的地方更亮，加上一點掃描線
  drawNightVision() {
    const ctx = this.ctx;
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = 'rgb(105, 255, 125)';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    ctx.globalCompositeOperation = 'screen';
    ctx.fillStyle = 'rgba(16, 70, 26, 0.35)';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = 'rgba(0, 0, 0, 0.12)';
    for (let y = this.frame % 3; y < VIEW_H; y += 3) ctx.fillRect(0, y, VIEW_W, 1);
    ctx.restore();
  }

  // 野外的裝彈台（0.57）：木頭桌面、上面一台壓彈機和幾發子彈
  drawReloader(g, X, Y) {
    g.fillStyle = '#5a4026';
    g.fillRect(X + 1, Y + 2, TILE - 2, TILE - 4);
    g.fillStyle = '#7a5a36';
    g.fillRect(X + 1, Y + 2, TILE - 2, 2);
    g.fillStyle = '#3a3c40'; // 壓彈機
    g.fillRect(X + 4, Y + 4, 5, 7);
    g.fillStyle = '#6a6e74';
    g.fillRect(X + 5, Y + 3, 3, 2);
    g.fillStyle = '#d8b050'; // 子彈
    for (let i = 0; i < 3; i++) g.fillRect(X + 11, Y + 5 + i * 2, 3, 1);
  }

  // 下水道的電閘（0.60）：牆上的鐵箱子和一支大拉桿。沒電：拉桿朝上、紅燈；拉下來：拉桿朝下、綠燈
  drawBreaker(g, X, Y, on) {
    g.fillStyle = '#3a3e42';
    g.fillRect(X + 2, Y + 1, TILE - 4, TILE - 2);
    g.fillStyle = '#5a6066';
    g.fillRect(X + 2, Y + 1, TILE - 4, 2);
    g.fillStyle = '#d8b020'; // 警告的黃黑條
    for (let i = 0; i < 3; i++) g.fillRect(X + 3 + i * 4, Y + TILE - 3, 2, 1);
    g.fillStyle = '#8a9096';
    g.fillRect(X + 7, Y + 4, 2, 8);
    g.fillStyle = '#c83a2a'; // 拉桿的握把
    g.fillRect(X + 5, on ? Y + 10 : Y + 3, 6, 2);
    g.fillStyle = on ? '#5af07a' : '#ff4a3a';
    g.fillRect(X + 11, Y + 5, 2, 2);
  }

  // 人孔（0.57）：街上是圓形的鐵蓋（鎖著的有一條鐵鍊、打開的掀到旁邊、露出洞口和爬梯）；下水道裡是牆邊的爬梯
  drawManhole(g, X, Y, locked, x, y) {
    const c = TILE / 2;
    const under = zoneOf(this.world, x + 0.5, y + 0.5) !== 0;
    if (under) {
      g.fillStyle = '#2a2a26';
      g.fillRect(X + 3, Y, TILE - 6, TILE);
      g.fillStyle = '#8a8478';
      g.fillRect(X + 3, Y, 2, TILE);
      g.fillRect(X + TILE - 5, Y, 2, TILE);
      for (let i = 1; i < TILE; i += 4) g.fillRect(X + 3, Y + i, TILE - 6, 1);
      return;
    }
    g.fillStyle = locked ? '#3e3d3a' : '#121212';
    g.beginPath();
    g.arc(X + c, Y + c, 6.5, 0, Math.PI * 2);
    g.fill();
    if (locked) {
      g.strokeStyle = '#5c5a55';
      g.lineWidth = 1;
      for (const r of [5, 3]) {
        g.beginPath();
        g.arc(X + c, Y + c, r, 0, Math.PI * 2);
        g.stroke();
      }
      g.fillStyle = '#9a7a3a'; // 鐵鍊、鎖頭
      g.fillRect(X + 2, Y + c - 1, TILE - 4, 2);
      g.fillRect(X + c - 2, Y + c - 2, 4, 4);
    } else {
      g.fillStyle = '#6a665c'; // 爬梯
      g.fillRect(X + c - 3, Y + 4, 1, 8);
      g.fillRect(X + c + 2, Y + 4, 1, 8);
      for (let i = 5; i < 12; i += 3) g.fillRect(X + c - 3, Y + i, 6, 1);
      g.fillStyle = '#4a4844'; // 掀開的蓋子
      g.fillRect(X + TILE - 4, Y + 1, 4, 5);
    }
  }

  // 大樓的屋頂：平的水泥屋頂，邊緣一圈女兒牆，偶爾有通風口、水塔
  drawRoof(g, X, Y, x, y) {
    const map = this.world.map;
    g.fillStyle = '#5a5852';
    g.fillRect(X, Y, TILE, TILE);
    g.fillStyle = 'rgba(0,0,0,0.08)';
    if ((x + y) % 2 === 0) g.fillRect(X, Y, TILE, TILE);
    const edge = (dx, dy) => map.getBlock(x + dx, y + dy) !== B.ROOF;
    g.fillStyle = '#7a776e';
    if (edge(0, -1)) g.fillRect(X, Y, TILE, 3);
    if (edge(-1, 0)) g.fillRect(X, Y, 3, TILE);
    g.fillStyle = '#3e3c38';
    if (edge(0, 1)) g.fillRect(X, Y + TILE - 3, TILE, 3);
    if (edge(1, 0)) g.fillRect(X + TILE - 3, Y, 3, TILE);
    const h = hash2(x, y, this.world.seed + 41);
    if (h < 0.04) {
      g.fillStyle = '#3a3a3e';
      g.fillRect(X + 4, Y + 4, 8, 8);
      g.fillStyle = '#26262a';
      g.fillRect(X + 6, Y + 6, 4, 4);
    }
  }

  drawCave(g, X, Y, x, y) {
    const map = this.world.map;
    const seed = this.world.seed;
    g.fillStyle = '#2a2b2e';
    g.fillRect(X, Y, TILE, TILE);
    for (let i = 0; i < 12; i++) {
      const h = hash2(x * 16 + i, y, seed + 31);
      g.fillStyle = h < 0.4 ? '#36373b' : h < 0.75 ? '#222326' : '#3e3f44';
      const s = h < 0.2 ? 2 : 1;
      g.fillRect(X + Math.floor(hash2(i, x, y + 7) * 15), Y + Math.floor(hash2(y, i, x + 7) * 15), s, s);
    }
    const open = (dx, dy) => map.getBlock(x + dx, y + dy) !== B.CAVE;
    g.fillStyle = '#4c4d52';
    if (open(0, -1)) g.fillRect(X, Y, TILE, 2);
    if (open(-1, 0)) g.fillRect(X, Y, 2, TILE);
    g.fillStyle = '#121214';
    if (open(0, 1)) g.fillRect(X, Y + 14, TILE, 2);
    if (open(1, 0)) g.fillRect(X + 14, Y, 2, TILE);
  }

  // 上鎖的鐵門：灰色的鐵板、一個黃色的鎖頭
  drawLockedDoor(g, X, Y, x, y) {
    const horiz = this.isHorizontal(x, y);
    g.fillStyle = '#1e2024';
    if (horiz) g.fillRect(X, Y + 4, TILE, 8);
    else g.fillRect(X + 4, Y, 8, TILE);
    g.fillStyle = '#5a5e64';
    if (horiz) g.fillRect(X, Y + 5, TILE, 6);
    else g.fillRect(X + 5, Y, 6, TILE);
    g.fillStyle = '#6e737a';
    if (horiz) g.fillRect(X, Y + 5, TILE, 1);
    else g.fillRect(X + 5, Y, 1, TILE);
    g.fillStyle = '#d8b040';
    if (horiz) g.fillRect(X + 7, Y + 6, 2, 3);
    else g.fillRect(X + 6, Y + 7, 3, 2);
  }

  drawDoor(g, X, Y, x, y, open) {
    const horiz = this.isHorizontal(x, y);
    const wood = '#6b4f33';
    const line = '#2e2217';
    if (open) {
      // 打開的門：門板轉到一側，變成一條細木板
      g.fillStyle = line;
      if (horiz) g.fillRect(X, Y, 3, TILE);
      else g.fillRect(X, Y, TILE, 3);
      g.fillStyle = wood;
      if (horiz) g.fillRect(X, Y + 1, 2, TILE - 2);
      else g.fillRect(X + 1, Y, TILE - 2, 2);
      return;
    }
    g.fillStyle = line;
    if (horiz) g.fillRect(X, Y + 4, TILE, 8);
    else g.fillRect(X + 4, Y, 8, TILE);
    g.fillStyle = wood;
    if (horiz) g.fillRect(X, Y + 5, TILE, 6);
    else g.fillRect(X + 5, Y, 6, TILE);
    g.fillStyle = '#5a412a';
    if (horiz) {
      g.fillRect(X + 5, Y + 5, 1, 6);
      g.fillRect(X + 10, Y + 5, 1, 6);
    } else {
      g.fillRect(X + 5, Y + 5, 6, 1);
      g.fillRect(X + 5, Y + 10, 6, 1);
    }
    g.fillStyle = '#b89a5a';
    if (horiz) g.fillRect(X + 12, Y + 8, 1, 1);
    else g.fillRect(X + 8, Y + 12, 1, 1);
  }

  drawFence(g, X, Y, x, y) {
    const map = this.world.map;
    const f = (dx, dy) => map.getBlock(x + dx, y + dy) === B.FENCE;
    const horiz = f(-1, 0) || f(1, 0);
    const vert = f(0, -1) || f(0, 1);
    g.fillStyle = 'rgba(0,0,0,0.3)';
    if (horiz || !vert) g.fillRect(X + 1, Y + 8, TILE, 2);
    if (vert) g.fillRect(X + 8, Y + 1, 2, TILE);
    g.fillStyle = '#5c4630';
    if (horiz || !vert) g.fillRect(X, Y + 7, TILE, 2);
    if (vert) g.fillRect(X + 7, Y, 2, TILE);
    g.fillStyle = '#3e2e1f';
    g.fillRect(X + 6, Y + 6, 4, 4);
  }
}
