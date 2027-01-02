// 存檔放在哪裡。和原版的存檔分開，互相不會動到
//   這個瀏覽器（localStorage）：每次都存
//   從自己電腦的伺服器開的（第一人稱.bat）：另外存成檔案，和原版一樣放在「文件」資料夾（fileUse）
//   網頁版另外存一份在自己的 Claude 帳號（db 的 data/users/<自己>/save，別人看不到）：換一台電腦也接得下去
// 一份存檔：{ v, at 什麼時候存的, play 什麼時候玩的, rev 第幾次, name 自己取的名字, temp 讀不到帳號那份時先玩的, gone 刪掉了, data 存檔的 JSON }
// 有 SLOTS 格，各玩各的（Slots）。第 1 格就是以前唯一的那一個存檔，放的地方沒有變
export const SLOTS = 3;
export const NAME = 12; // 名字最多幾個字
const NOW = 'fpsSlot'; // 這個瀏覽器現在用第幾格
export const KEEP = 5; // 備份幾份（每一格各自算）
const WAIT = 10000; // 等帳號那份最多幾毫秒
const LAZY = 2000; // 帳號那份：東西一直在動的時候，隔多久才存一次

const good = (r) => (r && typeof r === 'object' && typeof r.data === 'string' && Number.isFinite(r.at) ? r : null);
// 等一件事，太久就算失敗
function within(work, ms) {
  let t;
  return Promise.race([work, new Promise((_, no) => (t = setTimeout(() => no(new Error('等太久')), ms)))]).finally(() => clearTimeout(t));
}

// 兩份挑哪一份：新的那份；temp 的（讀不到帳號那份時先開的新存檔）不能蓋掉帳號的
export function newer(local, cloud) {
  if (!local || !cloud) return local ?? cloud;
  if (local.temp) return cloud;
  return local.at > cloud.at ? local : cloud;
}

// 自己電腦上的檔案：做成和帳號那份一樣的介面。api(path, body)：叫 tools/serve.mjs
export function fileUse(api) {
  const box = { dir: '' };
  const at = (id) => `/api/fps/save${id === 'save' ? '' : `/${id.slice(4)}`}`; // save、save2、save3
  const doc = (id) => ({
    async get() {
      const r = await api(at(id));
      box.dir = r.dir ?? '';
      return { exists: Boolean(r.save), data: () => r.save, metadata: {} };
    },
    set: (save) => api(at(id), { save }),
  });
  return Object.assign(async (what) => (what === 'user' ? { id: async () => 'me' } : { collection: () => ({ doc }) }), { box, backup: (id = 'save') => api(`${at(id)}/backup`, {}).catch(() => {}) });
}

export class Save {
  // storage：localStorage（可能不能用）；use：claude.use（只有網頁版有）；slot：第幾格
  constructor({ storage = null, use = null, wait = WAIT, lazy = LAZY, now = () => Date.now(), slot = 1 } = {}) {
    Object.assign(this, { slot, key: `fpsSave${slot}`, id: slot === 1 ? 'save' : `save${slot}`, name: '', rec: null });
    Object.assign(this, { storage, use, wait, lazy, now, rev: 0, at: 0, doc: null, temp: false, dirty: null, busy: false, timer: null });
    this.where = ''; // 存在哪裡（選單上寫的）
    this.onWhere = null;
    this.localOk = true;
    this.cloudState = use ? 'wait' : 'none'; // none 沒有、wait 還沒讀、ok、unsure 讀不到、refused 不給寫
  }

  read(key) {
    try {
      return JSON.parse(this.storage.getItem(key));
    } catch {
      return null;
    }
  }
  write(key, v) {
    try {
      this.storage.setItem(key, JSON.stringify(v));
      return true;
    } catch {
      return false;
    }
  }

  // 讀存檔。回傳 { data 存檔的內容或 null（第一次玩）, unsure 帳號那份讀不到、這裡也沒有 }
  async open() {
    const local = good(this.read(this.key));
    const cloud = this.use ? await this.readCloud() : null;
    if (this.cloudState === 'unsure' && !local) {
      this.tell();
      return { data: null, unsure: true };
    }
    const r = newer(local, cloud);
    // 兩邊各玩各的（沒用到的那份次數沒有比較少）：留在備份裡
    const other = r === local ? cloud : local;
    if (other && !other.gone && other.data !== r.data && (other.temp || other.rev >= r.rev)) this.keepCopy(other.data);
    this.rec = r;
    this.rev = r?.rev ?? 0;
    this.at = Math.max(this.at, r?.at ?? 0);
    this.name = typeof r?.name === 'string' ? r.name.slice(0, NAME) : '';
    this.temp = this.cloudState === 'unsure' && Boolean(local?.temp);
    this.tell();
    if (!r) return { data: null, unsure: false };
    try {
      return { data: JSON.parse(r.data), unsure: false };
    } catch {
      return { data: null, unsure: false };
    }
  }
  async readCloud() {
    this.doc = null;
    const work = (async () => {
      const [db, user] = await Promise.all([this.use('db'), this.use('user')]);
      if (!db || !user) return null;
      const doc = db.collection(`data/users/${await user.id()}`).doc(this.id);
      return { doc, snap: await doc.get() };
    })();
    try {
      const got = await within(work, this.wait);
      if (!got) {
        this.cloudState = 'none'; // 沒登入、從外面的連結開的：只存在這個瀏覽器
        return null;
      }
      // 從暫存讀到「沒有」不算數：帳號裡可能有，不能當成第一次玩、把它蓋掉
      if (got.snap.metadata?.fromCache) throw new Error('只讀到暫存的');
      this.doc = got.doc;
      this.cloudState = 'ok';
      return got.snap.exists ? good({ ...got.snap.data() }) : null;
    } catch {
      work.catch(() => {}); // 晚一點才失敗的不用管
      this.cloudState = 'unsure';
      return null;
    }
  }

  // 讀不到帳號那份，先開新的玩：只存在這個瀏覽器，之後讀得到帳號那份就用帳號的
  playTemp() {
    this.temp = true;
    this.tell();
  }

  // 存。now：馬上寫到帳號（出發、一局結束）；沒有就等一下再一起寫
  // more：{ play 什麼時候玩的（改名字、複製不算玩）, gone 刪掉 }
  put(profile, now = false, more = {}) {
    this.at = Math.max(this.at + 1, this.now());
    const rec = { v: 1, at: this.at, rev: ++this.rev, data: JSON.stringify(profile), ...(this.name ? { name: this.name } : {}), ...(this.temp ? { temp: true } : {}), ...more };
    this.rec = rec;
    this.localOk = this.write(this.key, rec);
    if (this.cloudState === 'ok') {
      this.dirty = rec;
      if (now) this.flush();
      else this.timer ??= setTimeout(() => this.flush(), this.lazy);
    }
    this.tell();
  }
  // 一次只寫一個，寫的時候又有新的就再寫一次
  async flush() {
    clearTimeout(this.timer);
    this.timer = null;
    if (this.busy || !this.dirty || this.cloudState !== 'ok') return;
    this.busy = true;
    while (this.dirty && this.cloudState === 'ok') {
      const rec = this.dirty;
      this.dirty = null;
      try {
        await this.doc.set(rec);
        this.failed = 0;
      } catch {
        this.dirty ??= rec;
        this.failed = (this.failed ?? 0) + 1;
        if (this.failed >= 3) this.cloudState = 'refused'; // 一直寫不進去（例如只有觀看的權限）：只存在這個瀏覽器
        else break;
      }
    }
    this.busy = false;
    if (this.dirty && this.cloudState === 'ok') this.timer ??= setTimeout(() => this.flush(), this.lazy);
    this.tell();
  }

  tell() {
    const c = this.cloudState;
    const box = this.use?.box;
    const here = this.localOk ? '這個瀏覽器' : '';
    if (box) {
      this.where = c === 'ok' ? `存檔在 ${box.dir}${here && '，'}${here && `${here}也有一份`}。`
        : `${c === 'refused' ? '存不進「文件」資料夾' : '讀不到「文件」資料夾裡的存檔'}${here ? '，現在只存在這個瀏覽器' : ''}。請確認黑色視窗還開著。`;
      this.onWhere?.(this.where);
      return;
    }
    this.where = c === 'ok' ? `存檔在你的 Claude 帳號${here && '和'}${here}。`
      : c === 'unsure' ? `讀不到你 Claude 帳號裡的存檔${here ? '，現在先存在這個瀏覽器' : ''}。`
        : here ? `存檔在${here}${this.use ? '（這裡不能存到 Claude 帳號）' : ''}。清掉瀏覽資料會不見，可以匯出留一份。`
          : '這個瀏覽器不給存檔，關掉就沒了。離開之前記得匯出。';
    this.onWhere?.(this.where);
  }

  // 出發前、匯入、重新開始之前留一份
  backup(profile) {
    this.keepCopy(JSON.stringify(profile));
    if (this.cloudState === 'ok') this.use.backup?.(this.id);
  }
  keepCopy(data) {
    this.write(`${this.key}_backups`, [{ at: this.now(), data }, ...this.backups().filter((b) => b.data !== data)].slice(0, KEEP));
  }
  // 備份清單：[{ at, data }]，新的在前面
  backups() {
    const list = this.read(`${this.key}_backups`);
    return Array.isArray(list) ? list.filter(good) : [];
  }

  // 這一格看得出什麼（選單上的卡片）。state：wait 還在讀、unsure 讀不到、empty 空的、full 有存檔
  info() {
    const base = { slot: this.slot, name: this.name || `存檔 ${this.slot}`, saved: this.backups().length };
    let p = null;
    try {
      p = this.rec && !this.rec.gone ? JSON.parse(this.rec.data) : null;
    } catch {
      // 壞掉的：當成空的
    }
    if (!p) return { ...base, state: this.cloudState === 'wait' ? 'wait' : this.cloudState === 'unsure' ? 'unsure' : 'empty' };
    const n = (v) => (Number.isFinite(v) ? v : 0);
    return { ...base, state: 'full', at: this.rec.play ?? this.rec.at, money: n(p.money), stash: Array.isArray(p.stash) ? p.stash.length : 0, raids: n(p.stats?.raids), extracts: n(p.stats?.extracts) };
  }
}

// 三格存檔。store 是現在用的那一格
export class Slots {
  constructor(opts = {}) {
    this.list = Array.from({ length: SLOTS }, (_, i) => new Save({ ...opts, slot: i + 1 }));
    const n = this.list[0].read(NOW);
    this.n = Number.isInteger(n) && n >= 1 && n <= SLOTS ? n : 1;
  }
  get store() {
    return this.list[this.n - 1];
  }
  at(n) {
    return this.list[n - 1];
  }
  use(n) {
    this.n = n;
    this.store.write(NOW, n);
    return this.store;
  }
  // 名字：前後的空白、太長的去掉；空的就用「存檔 1」
  rename(n, text) {
    const s = this.at(n);
    if (s.info().state !== 'full') return false;
    s.name = [...String(text).replace(/\s+/g, ' ').trim()].slice(0, NAME).join('');
    s.put(JSON.parse(s.rec.data), true, { play: s.rec.play ?? s.rec.at });
    return true;
  }
  // 複製到第一個空的格子。沒有空的回傳 0：不會蓋掉別的存檔
  copy(n) {
    const from = this.at(n);
    const to = this.list.find((s) => s.info().state === 'empty');
    if (!to || from.info().state !== 'full') return 0;
    to.name = [...`${from.info().name} 複本`].slice(-NAME).join('');
    to.put(JSON.parse(from.rec.data), true, { play: from.rec.play ?? from.rec.at });
    return to.slot;
  }
  // 刪掉（現在用的不能刪）：留一份在那一格的備份。記下「刪掉了」，別台電腦上舊的才不會又跑回來
  erase(n) {
    const s = this.at(n);
    if (n === this.n || s.info().state !== 'full') return false;
    s.backup(JSON.parse(s.rec.data));
    s.name = '';
    s.put(null, true, { gone: true });
    return true;
  }
  flush() {
    return Promise.all(this.list.map((s) => s.flush()));
  }
}
