// 新手指引的聚光燈：把「現在這一步」要看的地方圈起來，剛開始幾秒旁邊變暗，之後只留一圈和一句話。
// 左邊的清單（fguide.js）照舊，步驟、打勾、記進度都是它管。這裡只看不改，也不擋操作；打起來的時候會自己收掉
import { WEAPONS } from '../../src/data/items.js';
import { B } from '../../src/sim/tiles.js';
import { extractDefs } from '../../src/sim/raid.js';
import { edgeOf, project } from './fmarks.js';
import { inSight } from './fripple.js';
import { wayTo } from './fhud.js';
import { LESSONS } from './fschool.js';
import { SOLIDS, SPOT } from './fdata.js';
import { K, keysVer } from './fkeys.js';

const make = (tag, cls, text = '') => Object.assign(document.createElement(tag), { className: cls, textContent: text });
const highOf = (b) => { // 這種東西多高
  const parts = SOLIDS[b]?.parts;
  return parts ? Math.min(2.2, Math.max(...parts.map((q) => q[1]))) : 0.4;
};
const worn = (p) => p.weapons.some(Boolean);
const armed = (p) => worn(p) || p.inv.some((it) => WEAPONS[it.id]);
const PERSON = { h: 1.8, r: 0.45 };
const thing = (id, x, y, { h, r = 0.55 }) => ({ id, x, y, h, r });

// 房子裡第一個這種格子（工作檯、出發的門）
function tileOf(w, block) {
  for (let y = 0; y < w.map.h; y++) for (let x = 0; x < w.map.w; x++) if (w.map.getBlock(x, y) === block) return thing(`${block}`, x + 0.5, y + 0.5, { h: highOf(block) });
  return null;
}
// 看得到的箱子裡最近的。牆後面的不指，不然就變成透視了。was：剛剛指的那個，還看得到就不換
function boxOf(w, yaw, fov, was) {
  const p = w.player;
  const far = (c) => Math.hypot(c.x - p.x, c.y - p.y);
  const ok = (c) => c && far(c) < SPOT.look && inSight(w, c.x, c.y, yaw, fov);
  const old = was && w.containerById.get(was);
  const c = ok(old) ? old : [...w.containers].sort((a, b) => far(a) - far(b)).find(ok);
  if (!c) return null;
  const solid = Number.isInteger(c.tile) && c.tile >= 0;
  return thing(c.id, c.x, c.y, { h: solid ? highOf(w.map.getBlock(c.tile % w.map.w, Math.floor(c.tile / w.map.w))) : 0.4 });
}
// 開著的撤離點裡最近的（方位尺、右上角本來就有寫方向和距離）
function exitOf(w) {
  const p = w.player;
  const list = extractDefs(w).map((e, i) => ({ e, i, go: wayTo(w, p, e) })).filter(({ i }) => w.raid.extracts[i].open);
  const [near] = list.sort((a, b) => Math.hypot(a.go.x, a.go.y) - Math.hypot(b.go.x, b.go.y));
  return near ? thing(near.e.id, p.x + near.go.x, p.y + near.go.y, { h: 2, r: 1.2 }) : null;
}

// 每一步指哪裡。ui：畫面上的哪幾格；cap：畫一個大按鍵；at：地圖上的東西。順序和 fguide.js 的 TEXT 一樣
export const STEPS = {
  safe: [
    { say: '倉庫箱', at: (w) => w.stash && thing(w.stash.id, w.stash.x, w.stash.y, { h: highOf(B.STASHBOX) }) },
    { say: '打開背包', cap: 'Tab' },
    { say: '商人：領免費補給', at: (w) => w.merchant && thing(w.merchant.id, w.merchant.x, w.merchant.y, PERSON) },
    { say: '工作檯', at: (w) => tileOf(w, B.BENCH) },
    // 沒有槍就開不了：先指商人
    { say: (w) => (worn(w.player) ? '靶場：開一槍' : armed(w.player) ? '按 Tab，對槍按右鍵裝上' : '沒有槍：先去買一把'), at: (w) => (armed(w.player) ? w.targets?.[0] : w.merchant) && thing(...['id', 'x', 'y'].map((k) => (armed(w.player) ? w.targets[0] : w.merchant)[k]), PERSON), hold: true },
    { say: '出發的門', at: (w) => tileOf(w, B.EXIT) },
  ],
  raid: [
    { say: '小地圖、剩餘時間', ui: ['map', 'time'] },
    { say: '撤離點：多遠、開了沒', ui: ['exits'] },
    { say: '可以搜', at: (w, v, was) => boxOf(w, v.yaw, v.fov, was), hold: true },
    { say: '背包、治療', keys: ['Tab', 'H'], ui: ['life'] },
    { say: '有人看到你，這一圈會亮', ui: ['watch'], inset: 0.05 },
    { say: '撤離點', at: (w) => exitOf(w), hold: true, brief: true },
  ],
  // 新手教學：要做什麼寫在上面，這裡只指地方
  school: LESSONS.map((q) => (q.at ? { say: '', at: q.at, hold: true } : null)),
};

// 地圖上的東西在螢幕上的圈圈：{ x, y 中心, w, h, off 在畫面外的話箭頭指哪邊（弧度）}
export function ringOf(q, v) {
  const mid = project({ x: q.x, y: q.y, z: q.h / 2 }, v);
  const edge = edgeOf(mid, v, SPOT.edge);
  if (edge) return { ...edge, w: SPOT.min, h: SPOT.min };
  const d = Math.max(0.5, Math.hypot(q.x - v.eye[0], q.y - v.eye[2]));
  const px = v.w / 2 / Math.tan((v.fov * Math.PI) / 360) / d; // 一公尺是幾點
  const size = Math.max(SPOT.min, Math.min(v.h * SPOT.most, Math.max(q.h, q.r * 2) * px * 1.25));
  return { x: mid.x, y: mid.y, w: size, h: size, off: null };
}
// 畫面外的箭頭貼在左邊的時候，會被清單蓋住：往下讓開（下面放不下就放右邊）
export function besideOf(ring, r, H) {
  if (ring.off === null || !(r.w > 0)) return ring;
  const [hw, hh] = [ring.w / 2 + 5, ring.h / 2 + 5];
  if (ring.x - hw >= r.x + r.w || ring.x + hw <= r.x || ring.y - hh >= r.y + r.h || ring.y + hh <= r.y) return ring;
  const y = r.y + r.h + hh;
  return y + hh + 60 <= H ? { ...ring, y } : { ...ring, x: r.x + r.w + hw };
}
// 那句話放哪裡：照順序試四邊，放得下、又沒有蓋到 avoid 的就用；都不行就貼在裡面
export function tagAt(ring, tag, W, H, avoid = [], order = ['up', 'down', 'right', 'left']) {
  const gap = 12;
  const m = 8;
  const clamp = (v, hi) => Math.max(m, Math.min(hi - m, v));
  const side = {
    up: [clamp(ring.x - tag.w / 2, W - tag.w), ring.y - ring.h / 2 - gap - tag.h],
    down: [clamp(ring.x - tag.w / 2, W - tag.w), ring.y + ring.h / 2 + gap],
    left: [ring.x - ring.w / 2 - gap - tag.w, clamp(ring.y - tag.h / 2, H - tag.h)],
    right: [ring.x + ring.w / 2 + gap, clamp(ring.y - tag.h / 2, H - tag.h)],
  };
  const fits = ([x, y]) => x >= m && y >= m && x + tag.w <= W - m && y + tag.h <= H - m && !avoid.some((r) => x < r.x + r.w && x + tag.w > r.x && y < r.y + r.h && y + tag.h > r.y);
  const beside = avoid.map((r) => [r.x + r.w + gap, clamp(ring.y - tag.h / 2, H - tag.h)]); // 圈圈在清單後面：字放到清單旁邊
  const [x, y] = [...order.map((k) => side[k]), ...beside].find(fits) ?? [clamp(ring.x - tag.w / 2, W - tag.w), clamp(ring.y + ring.h / 2 - tag.h - gap, H - tag.h)];
  return { x, y };
}
// 正在打：被打到，或附近有人發現你、起疑了。hp：上一格的血
export function fighting(w, hp) {
  const p = w.player;
  if (w.safehouse || Number.isFinite(w.school?.brief)) return false;
  return p.hp < hp - 0.01 || w.enemies.some((e) => !e.dead && (e.hot || e.heed > SPOT.heed) && Math.hypot(e.x - p.x, e.y - p.y) < SPOT.near);
}
// 旁邊多暗：這一步出現了 t 秒
export const dimAt = (t) => SPOT.dim * Math.min(1, t / 0.25) * (1 - Math.max(0, Math.min(1, (t - SPOT.hold) / SPOT.fade)));

export class Spot {
  constructor(root) {
    this.root = root;
    this.hole = make('div', 'hole');
    this.way = make('div', 'way');
    this.tag = make('div', 'tag');
    this.cap = make('div', 'cap');
    root.append(this.hole, this.way, this.cap, this.tag);
    root.hidden = true;
    this.still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.key = null; // 現在是哪一步
    this.clear();
  }
  clear() {
    Object.assign(this, { t: 0, zoom: 0, was: null, target: null, scan: 0, ui: null, uiT: 0, say: '' });
  }
  off() {
    if (!this.root.hidden) this.root.hidden = true;
  }

  // guide：左邊的清單；view：畫這一格的眼睛；busy：正在瞄準、開槍；on：聚光燈有沒有開
  update(dt, { w, guide, view, busy, on }) {
    const p = w.player;
    // 被打到、旁邊有人發現你：先收掉，過幾秒再出來
    this.calm = fighting(w, this.hp ?? 0) ? SPOT.calm : Math.max(0, (this.calm ?? 0) - dt);
    this.hp = p.hp;
    const step = on && guide.context && guide.current >= 0 && !guide.root.hidden && !guide.hiddenByUser ? STEPS[guide.context][guide.current] : null;
    if (step !== this.key) {
      this.key = step;
      this.clear();
    }
    if (!step || busy || this.calm > 0 || p.downed || !view) return this.off();
    const ring = this.find(step, w, view, dt);
    // 要走很久的（撤離點）：指一下就好，走近了再出來，不然整局都掛在畫面上
    if (!ring || (step.brief && this.t > SPOT.brief && Math.hypot(this.target.x - p.x, this.target.y - p.y) > SPOT.back)) return this.off();
    this.t += dt;
    this.zoom = Math.min(1, this.zoom + dt / SPOT.zoom);
    this.draw(step, ring, view, w, guide);
  }

  find(step, w, view, dt) {
    if (step.at) {
      // 會換的（箱子、撤離點）每 0.25 秒看一次就好
      if (!this.scan || (step.hold && (this.scan -= dt) <= 0)) {
        this.scan = SPOT.scan;
        this.target = step.at(w, view, this.was);
        if (this.target && this.target.id !== this.was) this.zoom = 0;
        this.was = this.target?.id ?? null;
      }
      return this.target && ringOf(this.target, view);
    }
    if (step.cap && this.cap.textContent !== K(step.cap)) this.cap.textContent = K(step.cap);
    this.cap.hidden = !step.cap;
    this.root.hidden = false; // 沒顯示就量不到大小
    if (!this.ui || (this.uiT -= dt) <= 0) {
      this.uiT = SPOT.scan;
      const list = (step.cap ? [this.cap] : step.ui.map((id) => document.getElementById(id))).map((el) => el.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0);
      if (!list.length) return (this.ui = null);
      const [x0, y0, x1, y1] = [Math.min(...list.map((r) => r.left)), Math.min(...list.map((r) => r.top)), Math.max(...list.map((r) => r.right)), Math.max(...list.map((r) => r.bottom))];
      const pad = step.inset ? -(x1 - x0) * step.inset : SPOT.pad;
      this.ui = { x: (x0 + x1) / 2, y: (y0 + y1) / 2, w: x1 - x0 + pad * 2, h: y1 - y0 + pad * 2, off: null };
    }
    return this.ui;
  }

  draw(step, spot, view, w, guide) {
    const p = w.player;
    const g = guide.root.getBoundingClientRect();
    const list = { x: g.left, y: g.top, w: g.width, h: g.height };
    const ring = besideOf(spot, list, view.h);
    const { hole, way, tag, cap } = this;
    this.root.hidden = false;
    cap.hidden = !step.cap;
    const round = Boolean(step.at || step.inset);
    const k = this.still ? 1 : 1 - (1 - this.zoom) ** 3;
    const grow = 1 + (1 - k) * 2.2; // 從大圈縮進來
    const dim = dimAt(this.t);
    const [W, H] = [ring.w * grow, ring.h * grow];
    hole.classList.toggle('round', round);
    hole.style.width = `${W.toFixed(0)}px`;
    hole.style.height = `${H.toFixed(0)}px`;
    hole.style.transform = `translate(${(ring.x - W / 2).toFixed(1)}px, ${(ring.y - H / 2).toFixed(1)}px)`;
    hole.style.boxShadow = dim > 0.01 ? `0 0 0 3px #15140f, 0 0 0 9999px rgba(8, 9, 7, ${dim.toFixed(2)})` : '';
    hole.style.opacity = k;
    way.hidden = ring.off === null;
    if (ring.off !== null) way.style.transform = `translate(${ring.x.toFixed(1)}px, ${ring.y.toFixed(1)}px) rotate(${ring.off.toFixed(2)}rad)`;
    const d = step.at ? Math.hypot(this.target.x - p.x, this.target.y - p.y) : 0;
    tag.hidden = Boolean(step.at) && d < SPOT.reach && ring.off === null; // 走到旁邊了：畫面中間已經有「F ……」
    const say = [K(typeof step.say === 'string' ? step.say : step.say(w)), step.at && `${Math.round(d)} m`].filter(Boolean).join('　');
    if (`${say}${keysVer()}` !== this.say) {
      this.say = `${say}${keysVer()}`;
      tag.replaceChildren(...(step.keys ?? []).map((q) => make('kbd', '', K(q))), say);
      this.size = null;
    }
    if (tag.hidden) return;
    this.size ??= { w: tag.offsetWidth, h: tag.offsetHeight };
    const at = tagAt(ring, this.size, view.w, view.h, [list], step.cap ? ['down', 'up'] : step.ui && !step.inset ? ['left', 'right', 'up', 'down'] : undefined);
    tag.style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px)`;
    tag.style.opacity = k;
  }
}
