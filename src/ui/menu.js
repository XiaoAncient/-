import { MAPS } from '../data/maps.js';
import { ipLabel } from '../net/protocol.js';
import { DIFFS } from '../data/heist.js';

const MAP_NAME = Object.fromEntries(Object.values(MAPS).map((d) => [d.id, d.name]));
// 選單：標題、暫停、設定、操作說明、死亡畫面。
// 畫面是 index.html 裡的 .screen，用堆疊記錄「從哪裡進來」，返回時回到上一層。

export class Menu {
  constructor(root, { settings, onAction, onSettingsChange }) {
    this.root = root;
    this.screens = new Map([...root.querySelectorAll('.screen')].map((el) => [el.dataset.screen, el]));
    this.stack = [];
    this.settings = settings;

    root.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-action]');
      if (!btn || btn.disabled) return;
      const action = btn.dataset.action;
      if (action === 'back') this.back();
      else if (action === 'copy') this.copy(btn);
      else if (action === 'settings' || action === 'help' || action === 'saves') this.push(action);
      else onAction(action, btn.dataset);
    });

    for (const input of root.querySelectorAll('[data-setting]')) {
      const key = input.dataset.setting;
      if (input.type === 'checkbox') input.checked = Boolean(settings[key]);
      else input.value = String(settings[key]);
      input.addEventListener('input', () => {
        settings[key] = input.type === 'checkbox' ? input.checked : input.type === 'text' ? input.value : Number(input.value);
        // 同一個設定出現在好幾個畫面（例如名字）：一起更新
        for (const other of root.querySelectorAll(`[data-setting="${key}"]`)) if (other !== input && other.type === 'text') other.value = input.value;
        this.updateValues();
        onSettingsChange(settings);
      });
    }
    this.updateValues();
  }

  get current() {
    return this.stack[this.stack.length - 1] ?? null;
  }

  open(name) {
    this.stack = [name];
    this.render();
  }

  push(name) {
    this.stack.push(name);
    this.render();
  }

  // 回上一層；已經在最上層就回傳 false
  back() {
    if (this.stack.length <= 1) return false;
    this.stack.pop();
    this.render();
    return true;
  }

  close() {
    this.stack = [];
    this.render();
  }

  render() {
    const cur = this.current;
    this.root.hidden = !cur;
    for (const [name, el] of this.screens) el.hidden = name !== cur;
    // 讓第一個按鈕取得焦點：按 Enter 就能直接選
    if (cur) this.screens.get(cur).querySelector('button:not([disabled])')?.focus({ preventScroll: true });
  }

  updateValues() {
    for (const el of this.root.querySelectorAll('[data-value]')) {
      el.textContent = `${this.settings[el.dataset.value]}%`;
    }
  }

  // 死亡畫面：被誰、用什麼武器（武器名稱用稀有度顏色）。title、reason：時間到失蹤之類的特殊情況
  // 結算畫面多一行（殭屍模式的最高紀錄）
  setDeathNote(text, color) {
    const box = this.screens.get('death').querySelector('.killer');
    const note = document.createElement('div');
    note.className = 'death-note';
    note.textContent = text;
    note.style.color = color;
    box.append(note);
  }

  // note：另外一行的說明（0.63：組隊死掉了可以回到隊伍）
  setDeath(killer, weapon, color, title, reason, note = '') {
    const screen = this.screens.get('death');
    screen.querySelector('h2').textContent = title || '你死了';
    const box = screen.querySelector('.killer');
    box.textContent = '';
    for (const old of screen.querySelectorAll('.death-note, .heist-stats')) old.remove(); // 0.68：上一場搶劫的統計也拿掉
    if (note) box.after(Object.assign(document.createElement('div'), { className: 'sub death-note', textContent: note }));
    if (reason) {
      box.append(reason);
      return;
    }
    if (!weapon) {
      box.append(`${killer}而死`);
      return;
    }
    const w = document.createElement('span');
    w.textContent = weapon;
    w.style.color = color;
    box.append(`被 ${killer} 用 `, w, ' 擊殺');
  }

  // 暫停選單依現在在哪裡顯示不同的按鈕：safe 安全屋、solo 單人的一局、net 連線的一局、test 測試房間（殭屍模式的測試也是）
  // zombie：殭屍模式（不顯示「放棄這一局」，改成「離開殭屍模式」；測試房間的是「離開測試房間」）　heist：搶劫模式（「離開搶劫」）
  setMode(mode, roomText = '', zombie = false, heist = false) {
    for (const el of this.root.querySelectorAll('[data-show]')) {
      const show = el.dataset.show;
      el.hidden = !(show === mode || (show === 'raid' && !zombie && !heist && (mode === 'solo' || mode === 'net')) || (show === 'zombie' && zombie && mode !== 'test') || (show === 'heist' && heist && mode !== 'test'));
    }
    this.root.querySelector('.room-info').textContent = roomText;
  }

  // 測試房間的密碼畫面：下面那一行字（密碼不對）
  setTestStatus(text) {
    const box = this.root.querySelector('.test-status');
    if (box) box.textContent = text;
  }

  // 存檔放在哪裡（標題畫面、存檔管理畫面）
  setSaveWhere(text) {
    for (const el of this.root.querySelectorAll('.save-where')) el.textContent = text;
  }

  setSaveStatus(text, error = false) {
    const box = this.root.querySelector('.save-status');
    box.textContent = text;
    box.classList.toggle('error', error);
  }

  get importInput() {
    return this.root.querySelector('.import-file');
  }

  // 出發畫面：身上帶了什麼、伺服器清單（剩餘時間、人數）
  // back：組隊的回隊證（0.63：同一台伺服器、同一張地圖、同一局才有「回到隊伍」）
  setDeploy({ gear, intel, servers, statuses, back = null }) {
    const s = this.screens.get('deploy');
    s.querySelector('.deploy-gear').textContent = gear;
    s.querySelector('.deploy-intel').textContent = intel ?? '';
    const list = s.querySelector('.server-list');
    list.textContent = '';
    if (!servers.length) {
      list.append(Object.assign(document.createElement('div'), { className: 'sub', textContent: '還沒有伺服器：輸入朋友的 IP 和房號加入清單，或是在這台電腦開房' }));
    }
    const clock = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
    const button = (text, attrs, disabled = false, cls = '') => {
      const b = document.createElement('button');
      Object.assign(b.dataset, attrs);
      b.textContent = text;
      b.disabled = disabled;
      if (cls) b.className = cls;
      return b;
    };
    servers.forEach((sv, i) => {
      const st = statuses[i];
      // 0.52 的伺服器：一次開三張地圖和殭屍模式，每一間一行
      if (st && Array.isArray(st.rooms)) {
        const head = document.createElement('div');
        head.className = 'server-row server-head';
        const name = document.createElement('span');
        name.className = 'sv-name';
        name.textContent = `${st.name || (sv.own ? '我的伺服器' : '伺服器')}　${sv.host}`;
        head.append(name);
        if (!sv.own) head.append(button('刪除', { action: 'serverDel', i: String(i) }, false, 'small'));
        list.append(head);
        for (const r of st.rooms) {
          const row = document.createElement('div');
          row.className = 'server-row room-row';
          const rn = document.createElement('span');
          rn.className = 'sv-name';
          rn.textContent = MAP_NAME[r.id] ?? r.id;
          const info = document.createElement('span');
          info.className = 'sv-info';
          const full = r.players >= r.max;
          const go = { action: 'netGo', i: String(i), room: r.id };
          if (r.id.startsWith('heist_')) {
            // 搶劫模式（0.64）：和殭屍模式一樣，第一個進去的是房長
            info.textContent = `搶劫模式${r.hd ? `（${DIFFS[r.hd].name}）` : ''}　${r.phase === 'lobby' ? (r.lobby ? `房間：${r.lobby} 個人在等房長按開始` : '房間：沒有人（第一個進去的是房長）') : r.left <= 0 ? '這一場結束了' : r.hw ? `第 ${r.hw} 波突擊` : '警報還沒響'}　${r.players}/${r.max} 人`;
            row.append(rn, info, button('進入', { ...go, squad: '0' }, full || (r.phase !== 'lobby' && r.left <= 0)));
          } else if (r.id === 'asylum') {
            info.textContent = `殭屍模式　${r.phase === 'lobby' ? (r.lobby ? `房間：${r.lobby} 個人在等房長按開始` : '房間：沒有人（第一個進去的是房長）') : r.left <= 0 ? '這一場結束了' : r.zr ? `第 ${r.zr} 回合` : '剛開始'}　${r.players}/${r.max} 人`;
            row.append(rn, info, button('進入', { ...go, squad: '0' }, full || (r.phase !== 'lobby' && r.left <= 0)));
          } else {
            info.textContent = `這一局剩 ${clock(r.left)}　${r.players}/${r.max} 人${r.lobby ? `（${r.lobby} 個在組隊房間）` : ''}`;
            const reset = button('重置時間', { action: 'netReset', i: String(i), room: r.id }, r.inside > 0, 'small');
            reset.title = r.inside > 0 ? `裡面還有 ${r.inside} 個人，沒人的時候才能重置` : '開新的一局（25 分鐘）';
            row.append(rn, info, button('單人', { ...go, squad: '0' }, full || r.left < 60), button('組隊', { ...go, squad: '1' }, full), reset);
          }
          list.append(row);
          // 組隊死掉了（0.63）：同一台伺服器、同一張地圖、同一局才有「回到隊伍」
          if (back && back.host === sv.host && back.room === r.id && back.raid === r.raid) {
            const again = document.createElement('div');
            again.className = 'server-row room-row';
            const note = Object.assign(document.createElement('span'), { className: 'sv-info', textContent: '組隊死掉了：隊友還活著的話，可以回到這一局（出生在隊友旁邊）' });
            again.append(Object.assign(document.createElement('span'), { className: 'sv-name' }), note, button('回到隊伍', { ...go, squad: 'back' }, full || r.left < 60, 'rejoin'));
            list.append(again);
          }
        }
        return;
      }
      const row = document.createElement('div');
      row.className = 'server-row';
      const name = document.createElement('span');
      name.className = 'sv-name';
      name.textContent = `${st && st.name ? st.name : sv.own ? '我的房間' : '伺服器'}　${sv.host}`;
      const info = document.createElement('span');
      info.className = 'sv-info';
      if (!st) info.textContent = '查詢中…';
      else if (st.error) info.textContent = st.error;
      else if (st.zr !== null && st.zr !== undefined) info.textContent = `殭屍模式：${MAP_NAME[st.map] ?? ''}　${st.phase === 'lobby' ? '大廳：等待開始' : st.left <= 0 ? '這一場結束了' : st.zr ? `第 ${st.zr} 回合` : '剛開始'}　${st.players}/${st.max} 人`;
      else info.textContent = `${MAP_NAME[st.map] ?? ''}　${st.mode === 'coop' ? '合作' : '各自為戰'}　${st.phase === 'lobby' ? '大廳：等待開始' : `這一局剩 ${clock(st.left)}`}　${st.players}/${st.max} 人`;
      info.classList.toggle('bad', Boolean(st && st.error));
      const go = document.createElement('button');
      go.dataset.action = 'netGo';
      go.dataset.i = String(i);
      go.textContent = '進入';
      go.disabled = !st || Boolean(st.error) || st.left < 60 || st.players >= st.max;
      const del = document.createElement('button');
      del.dataset.action = 'serverDel';
      del.dataset.i = String(i);
      del.textContent = '刪除';
      del.className = 'small';
      row.append(name, info, go);
      if (!sv.own) row.append(del); // 自己開的房間不能刪
      list.append(row);
    });
  }

  get addServerFields() {
    const s = this.screens.get('deploy');
    return { host: s.querySelector('.add-host'), code: s.querySelector('.add-code') };
  }

  // 設定畫面：按了「重新顯示新手指引」之後的提示（寫在按鈕下面，不改按鈕的字）
  setGuideNote(text) {
    const n = this.screens.get('settings').querySelector('.guide-note');
    if (n) n.textContent = text;
  }

  // 設定被程式改了：畫面上的勾選框跟著改
  syncSetting(key) {
    for (const input of this.root.querySelectorAll(`[data-setting="${key}"]`)) {
      if (input.type === 'checkbox') input.checked = Boolean(this.settings[key]);
      else input.value = String(this.settings[key]);
    }
  }

  setDeployStatus(text, error = false) {
    const box = this.screens.get('deploy').querySelector('.deploy-status');
    box.textContent = text;
    box.classList.toggle('error', error);
  }

  // 房間的大廳：誰在、誰準備好了；準備好、（房主）開始、離開
  // extra：大廳裡多放的東西（組隊房間的裝備保險，main.js 做的）
  setLobby(l, extra = null, heistLevel = 0) {
    const deploy = this.screens.get('deploy');
    const box = deploy.querySelector('.lobby-box');
    box.hidden = !l;
    deploy.classList.toggle('in-lobby', Boolean(l)); // 在大廳：只顯示大廳（其他的連線、開房設定先藏起來）
    box.textContent = '';
    if (!l) return;
    const add = (tag, cls, text) => {
      const e = document.createElement(tag);
      if (cls) e.className = cls;
      if (text !== undefined) e.textContent = text;
      box.append(e);
      return e;
    };
    const clock = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
    const lead = l.squad ? '隊長' : l.lead ? '房長' : '房主';
    if (l.squad) add('div', 'lobby-title', `組隊房間：${MAP_NAME[l.map] ?? ''}　這一局剩 ${clock(l.left)}　同一隊的是隊友，其他人都是敵人`);
    else if (l.lead && /^heist_/.test(l.map)) add('div', 'lobby-title', `${MAP_NAME[l.map] ?? '搶劫'}的房間：第一個進來的是房長，大家都準備好了房長按開始（帶的是搶劫準備選的職業、槍）`);
    else if (l.lead) add('div', 'lobby-title', `殭屍模式的房間：${MAP_NAME[l.map] ?? ''}　第一個進來的是房長，大家都準備好了房長按開始`);
    else add('div', 'lobby-title', `房間的大廳　${MAP_NAME[l.map] ?? ''}　${l.mode === 'coop' ? '合作' : '各自為戰'}`);
    const list = add('div', 'lobby-list');
    for (const q of l.players) {
      const row = document.createElement('div');
      row.className = `lobby-row${q.ready ? ' ready' : ''}${q.you ? ' you' : ''}`;
      row.textContent = `${q.name}${q.host ? `（${lead}）` : ''}${q.you ? '（你）' : ''}　${q.ready ? '準備好了' : '還沒準備'}`;
      list.append(row);
    }
    const me = l.players.find((q) => q.you);
    let status;
    if (l.late) status = l.squad ? '這一局快結束了：等新的一局開始才能進去' : '這一場結束了：等一下回到房間';
    else if (l.auto) status = l.countdown > 0 ? `大家都準備好了，${l.countdown} 秒後開始` : '大家都按「準備好」就會自動開始';
    else if (l.isHost) status = l.canStart ? '大家都準備好了，可以開始' : '等大家都按「準備好」';
    else status = me && me.ready ? `等${lead}按開始` : '準備好了就按「準備好」';
    add('div', 'lobby-note', status);
    const nav = add('nav');
    const btn = (action, text, disabled = false) => {
      const b = document.createElement('button');
      b.dataset.action = action;
      b.textContent = text;
      b.disabled = disabled;
      nav.append(b);
    };
    if (!(l.lead && l.isHost)) btn('lobbyReady', me && me.ready ? '取消準備' : '準備好'); // 隊長、房長按開始就算準備好了
    // 搶劫模式的難度（0.67）：房長在大廳選（等級不夠的不能選），其他人看得到選了什麼
    if (l.lead && /^heist_/.test(l.map) && !l.squad) {
      const D = DIFFS[l.diff] ?? DIFFS[0];
      add('div', 'lobby-note', `難度：${D.name}（錢 ×${D.pay}、經驗 ×${D.xp}）${l.isHost ? '　房長可以換：' : ''}`);
      if (l.isHost) {
        const row = add('div', 'lobby-diffs');
        DIFFS.forEach((d, i) => {
          const b = document.createElement('button');
          b.className = 'small';
          b.dataset.action = 'lobbyDiff';
          b.dataset.d = String(i);
          b.textContent = heistLevel < d.level ? `${d.name}（${d.level} 級）` : d.name;
          b.disabled = i === l.diff || heistLevel < d.level;
          row.append(b);
        });
      }
    }
    if (l.isHost) btn('lobbyStart', '開始', !l.canStart);
    btn('lobbyLeave', '離開房間');
    if (extra) box.append(extra);
  }

  // 開房畫面：房號、這台電腦的 IP（給朋友輸入）
  setHostInfo(info) {
    const box = this.screens.get('deploy').querySelector('.host-info');
    box.textContent = '';
    if (info === undefined) return;
    const line = (text, cls) => {
      const d = document.createElement('div');
      d.textContent = text;
      if (cls) d.className = cls;
      box.append(d);
    };
    const deploy = this.screens.get('deploy');
    const stopBtn = deploy.querySelector('[data-action="hostStop"]');
    const running = Boolean(info && info.running);
    if (stopBtn) stopBtn.hidden = !running;
    if (!info) return line('伺服器開啟中…');
    if (info.error) return line(info.error, 'note');
    if (!running) return;
    if (info.note) line(info.note, 'note');
    line('你的伺服器開著（霧嵐林場、黑石礦場、市區一直開著，剩餘時間錯開；殭屍模式、搶劫模式第一個進去的是房長）。請朋友在安全屋的出發門 →「連線伺服器」輸入：');
    copyLine(box, '房號', [{ text: info.code, value: info.code }]);
    if (info.ips.length) copyLine(box, 'IP', info.ips.map((ip) => ({ text: ipLabel(ip), value: ip })));
    else line('IP　找不到這台電腦的區網 IP', 'big');
    line('朋友要在同一個區網（同一個 Wi-Fi 或路由器），或同一個虛擬區網（Hamachi、Radmin VPN、ZeroTier、Tailscale）。第一次開的時候 Windows 可能會問要不要允許連線，請選「私人網路」允許。', 'note');
    line('每張地圖一局 25 分鐘，時間到了自動開新的一局，隨時可以進去；裡面沒人的時候可以按「重置時間」。關掉遊戲視窗時伺服器也會關掉（在裡面的人算撤離成功）。', 'note');
  }

  // 複製到剪貼簿（房號、IP）。瀏覽器不給用剪貼簿的時候用舊的方法（選起來再複製）
  copy(btn) {
    const text = String(btn.dataset.copy ?? '');
    if (!text) return;
    const done = (ok) => {
      btn.textContent = ok ? '已複製' : '複製不了';
      clearTimeout(btn.copyT);
      btn.copyT = setTimeout(() => (btn.textContent = '複製'), 1500);
    };
    const fallback = () => {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.append(ta);
      ta.select();
      let ok = false;
      try {
        ok = document.execCommand('copy');
      } catch {
        ok = false;
      }
      ta.remove();
      done(ok);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(() => done(true), fallback);
    else fallback();
  }

  // 加入房間：房號欄、連線狀態（房主送來的文字一律當純文字顯示）


  setJoinStatus(text, error = false) {
    this.setDeployStatus(text, error);
  }



  // 撤離成功：從哪裡撤離、花了多久、帶出多少東西（最值錢的幾件用稀有度顏色列出來）
  setExtract(info) {
    const box = this.screens.get('extract').querySelector('.summary');
    box.textContent = '';
    const line = (text) => {
      const d = document.createElement('div');
      d.textContent = text;
      box.append(d);
      return d;
    };
    line(info.note ?? `從 ${info.extract} 撤離　用時 ${info.clock}`);
    line(`帶出 ${info.count} 件物品，總價值 ${info.value.toLocaleString()}`);
    const loot = document.createElement('div');
    loot.className = 'loot';
    info.top.forEach((t, i) => {
      if (i) loot.append('、');
      const s = document.createElement('span');
      s.textContent = t.n > 1 ? `${t.name} ×${t.n}` : t.name;
      s.style.color = t.color;
      loot.append(s);
    });
    box.append(loot);
    line('東西都帶回安全屋了：身上的裝備照舊，要放進倉庫就到臥室的倉庫箱').className = 'loot';
  }
}

// 一行「標題　值［複製］　或　值［複製］」（房號、IP）
function copyLine(box, label, values) {
  const d = document.createElement('div');
  d.className = 'big copy-line';
  d.append(`${label}　`);
  values.forEach((v, i) => {
    if (i) d.append('　或　');
    const span = document.createElement('span');
    span.textContent = v.text;
    const b = document.createElement('button');
    b.className = 'copy-btn';
    b.dataset.action = 'copy';
    b.dataset.copy = v.value;
    b.textContent = '複製';
    d.append(span, b);
  });
  box.append(d);
}
