// 存檔放在哪裡。和原版的存檔分開，互相不會動到
//   這個瀏覽器（localStorage）：每次都存
//   從自己電腦的伺服器開的（第一人稱.bat）：另外存成檔案，和原版一樣放在「文件」資料夾（fileUse）
//   網頁版另外存一份在自己的 Claude 帳號（db 的 data/users/<自己>/save，別人看不到）：換一台電腦也接得下去
// 一份存檔：{ v, at 什麼時候存的, rev 第幾次, temp 讀不到帳號那份時先玩的, data 存檔的 JSON }
const KEY = 'fpsSave1';
const BACKUPS = 'fpsSave1_backups';
export const KEEP = 5; // 備份幾份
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
  const doc = {
    async get() {
      const r = await api('/api/fps/save');
      box.dir = r.dir ?? '';
      return { exists: Boolean(r.save), data: () => r.save, metadata: {} };
    },
    set: (save) => api('/api/fps/save', { save }),
  };
  return Object.assign(async (what) => (what === 'user' ? { id: async () => 'me' } : { collection: () => ({ doc: () => doc }) }), { box, backup: () => api('/api/fps/save/backup', {}).catch(() => {}) });
}

export class Save {
  // storage：localStorage（可能不能用）；use：claude.use（只有網頁版有）
  constructor({ storage = null, use = null, wait = WAIT, lazy = LAZY, now = () => Date.now() } = {}) {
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
    const local = good(this.read(KEY));
    const cloud = this.use ? await this.readCloud() : null;
    if (this.cloudState === 'unsure' && !local) {
      this.tell();
      return { data: null, unsure: true };
    }
    const r = newer(local, cloud);
    // 兩邊各玩各的（沒用到的那份次數沒有比較少）：留在備份裡
    const other = r === local ? cloud : local;
    if (other && other.data !== r.data && (other.temp || other.rev >= r.rev)) this.keepCopy(other.data);
    this.rev = r?.rev ?? 0;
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
      const doc = db.collection(`data/users/${await user.id()}`).doc('save');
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
  put(profile, now = false) {
    this.at = Math.max(this.at + 1, this.now());
    const rec = { v: 1, at: this.at, rev: ++this.rev, data: JSON.stringify(profile), ...(this.temp ? { temp: true } : {}) };
    this.localOk = this.write(KEY, rec);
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
    if (this.cloudState === 'ok') this.use.backup?.();
  }
  keepCopy(data) {
    this.write(BACKUPS, [{ at: this.now(), data }, ...this.backups()].slice(0, KEEP));
  }
  // 備份清單：[{ at, data }]，新的在前面
  backups() {
    const list = this.read(BACKUPS);
    return Array.isArray(list) ? list.filter(good) : [];
  }
}
