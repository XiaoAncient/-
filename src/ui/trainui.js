// 火車模式的路線圖、投票（0.77）：蓋在遊戲畫面上的面板。
//   route：路線圖，點下一欄可以去的站就是投票（要等每個人都投了才會走）；rest：休息站的兩個選項；depart：決定了，開車倒數
//   每一站進到這些階段時自動打開；M 打開／關掉（ESC 也可以關），關掉之後還是可以在車上走動、補木板、包紮
//   一律用 textContent 畫字（名字是別人送來的）
import { drawRouteMap, hitRoute, RW, RH } from '../render/routemap.js';
import { nextChoices, nodeName } from '../sim/trainrun.js';
import { PLAYER_COLORS, colorOf } from '../data/players.js';

export class TrainUi {
  constructor(root, { onVote }) {
    this.onVote = onVote;
    this.el = document.createElement('div');
    this.el.className = 'train-ui';
    this.el.hidden = true;
    this.title = document.createElement('div');
    this.title.className = 'tu-title';
    this.canvas = document.createElement('canvas');
    this.canvas.width = RW;
    this.canvas.height = RH;
    this.canvas.className = 'tu-map';
    this.rest = document.createElement('div');
    this.rest.className = 'tu-rest';
    this.status = document.createElement('div');
    this.status.className = 'tu-status';
    const close = document.createElement('button');
    close.className = 'small';
    close.textContent = '先在車上整理（M 再打開）';
    close.addEventListener('click', () => this.close());
    this.el.append(this.title, this.canvas, this.rest, this.status, close);
    root.append(this.el);
    this.ctx = this.canvas.getContext('2d');
    this.open = false;
    this.autoKey = '';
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
      if (!T || T.phase !== 'route') return;
      const n = hitRoute(...toMap(e), T.run);
      if (n >= 0) this.onVote(n);
    });
  }

  // 換了一站、離開火車模式：重新開始（下一個階段會自動打開）
  reset() {
    this.open = false;
    this.autoKey = '';
    this.hover = -1;
    this.el.hidden = true;
  }

  close() {
    this.open = false;
    this.el.hidden = true;
  }

  toggle() {
    if (!this.wanted()) return;
    this.open = !this.open;
    this.el.hidden = !this.open;
  }

  // 現在是不是投票、開車的時候
  wanted() {
    const T = this.world?.zm?.train;
    return Boolean(T) && !this.world.zm.over && (T.phase === 'route' || T.phase === 'rest' || T.phase === 'depart');
  }

  // 每一幀（main.js）：要不要打開、畫路線圖、投票的狀況
  update(world) {
    this.world = world;
    const T = world.zm?.train;
    if (!this.wanted()) {
      if (this.open || !this.el.hidden) this.close();
      return;
    }
    const key = `${T.run.seed}:${T.run.station}:${T.phase}`; // 新的一趟（種子不一樣）也會自動打開
    if (key !== this.autoKey) {
      this.autoKey = key; // 進到新的階段：自動打開
      this.open = true;
    }
    this.el.hidden = !this.open;
    if (!this.open) return;
    const people = voters(world);
    const color = (id) => PLAYER_COLORS[colorOf(people.find((q) => q.id === id)?.color ?? 0)].css;
    const votes = Object.entries(T.votes).map(([id, c]) => ({ node: c, color: color(Number(id)) }));
    drawRouteMap(this.ctx, {
      run: T.run, choosing: T.phase === 'route', next: T.phase === 'depart' ? T.next : null,
      votes: T.phase === 'route' ? votes : [], hover: this.hover, fuel: T.run.fuel, wood: T.wood,
    });
    // 標題、休息站的兩個選項、投票的狀況
    const here = T.station;
    const title = T.phase === 'rest' ? `休息站：${here.name}　選一個（大家都投了才算）`
      : T.phase === 'depart' ? '開車了'
        : here.type === 'rest' || here.type === 'supply' ? `${here.name}：選下一站（點路線圖上亮起來的站）` : `守住了${here.name}！選下一站（點路線圖上亮起來的站）`;
    if (this.title.textContent !== title) this.title.textContent = title;
    this.renderRest(T, people, color);
    const missing = people.filter((q) => !Number.isInteger(T.votes[q.id]));
    let status;
    if (T.phase === 'depart') {
      const to = nextChoices(T.run).find((o) => o.node === T.next);
      status = `決定了：開往 ${to?.name ?? ''}（${nodeName(to?.type)}）　${Math.ceil(T.timer)} 秒後出發`;
    } else {
      const mine = Number.isInteger(T.votes[world.player.id]);
      status = missing.length ? `${mine ? '你投了。' : ''}還有 ${missing.length} 個人沒投：${missing.map((q) => q.name).join('、')}　（意見不一樣就從大家的票裡抽一張）` : '大家都投了';
    }
    if (this.status.textContent !== status) this.status.textContent = status;
  }

  renderRest(T, people, color) {
    const show = T.phase === 'rest';
    this.rest.hidden = !show;
    if (!show) return;
    const key = JSON.stringify(T.votes);
    if (this.restKey === key) return;
    this.restKey = key;
    const opts = [['休息', '全隊回五成生命'], ['睡覺', '全隊回滿生命，但霧追近一站']];
    this.rest.replaceChildren(...opts.map(([name, desc], c) => {
      const b = document.createElement('button');
      b.className = 'tu-opt';
      const n = document.createElement('div');
      n.className = 'tu-opt-name';
      n.textContent = name;
      const d = document.createElement('div');
      d.className = 'tu-opt-desc';
      d.textContent = desc;
      const dots = document.createElement('div');
      dots.className = 'tu-dots';
      for (const [id, v] of Object.entries(T.votes)) {
        if (v !== c) continue;
        const s = document.createElement('span');
        s.className = 'tu-dot';
        s.style.background = color(Number(id));
        dots.append(s);
      }
      b.append(n, d, dots);
      b.addEventListener('click', () => this.onVote(c));
      return b;
    }));
  }
}

// 要投票的人：房主、單人看 world.players；加入的人看隊友欄（每個人都在裡面）
function voters(world) {
  if (world.mirror && world.team?.length) return world.team.filter((q) => q.state !== 3).map((q) => ({ id: q.id, name: q.name, color: q.color }));
  return world.players.filter((p) => !p.result).map((p) => ({ id: p.id, name: p.name, color: p.color ?? 0 }));
}
