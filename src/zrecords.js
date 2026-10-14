// 殭屍模式的最高紀錄：存在這個瀏覽器裡（localStorage），和主遊戲的存檔分開（存檔不會變）。
// 單人、合作分開記：撐到第幾回合（贏了就是第 50 回合）、殺了幾隻、哪一天。存不了（無痕模式）就算了，不影響遊戲
const KEY = 'mist-forest.zombieRecords';
const MODES = ['solo', 'coop'];

const blank = () => ({ round: 0, kills: 0, won: false, at: '' });
const int = (v, lo, hi) => (Number.isInteger(v) ? Math.max(lo, Math.min(hi, v)) : lo);

function storageOf(storage) {
  try {
    return storage ?? globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

// 讀紀錄：只接受型別正確的欄位（被改壞了也不會出錯）
export function loadRecords(storage) {
  const out = { solo: blank(), coop: blank() };
  try {
    const saved = JSON.parse(storageOf(storage)?.getItem(KEY) ?? '{}');
    for (const k of MODES) {
      const r = saved?.[k];
      if (!r || typeof r !== 'object') continue;
      out[k] = { round: int(r.round, 0, 999), kills: int(r.kills, 0, 1e7), won: r.won === true, at: typeof r.at === 'string' ? r.at.slice(0, 10) : '' };
    }
  } catch {
    // 讀不到就當作沒有紀錄
  }
  return out;
}

// 這一場打完了：比原本的紀錄好（回合多，或回合一樣殺得多）就存起來。回傳 { rec 這種模式現在的紀錄, isNew 是不是破紀錄了 }
export function recordZombieGame({ coop, round, kills, won }, storage, today = new Date()) {
  const all = loadRecords(storage);
  const k = coop ? 'coop' : 'solo';
  const old = all[k];
  const r = int(round, 0, 999);
  const n = int(kills, 0, 1e7);
  const better = r > old.round || (r === old.round && n > old.kills);
  if (better && r > 0) {
    const at = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    all[k] = { round: r, kills: n, won: Boolean(won), at };
    try {
      storageOf(storage)?.setItem(KEY, JSON.stringify(all));
    } catch {
      // 存不了就算了
    }
  }
  return { rec: all[k], isNew: better && r > 0 };
}

// 給畫面看的一行字
export function recordText(rec) {
  if (!rec || !rec.round) return '還沒有紀錄';
  return `${rec.won ? '撐過了第 50 回合' : `第 ${rec.round} 回合`}、殺了 ${rec.kills} 隻${rec.at ? `（${rec.at}）` : ''}`;
}
