// 設定存在這個瀏覽器裡（localStorage）。存不了（例如無痕模式）時就用預設值，不影響遊戲。

const KEY = 'mist-forest.settings';

export const DEFAULTS = {
  volume: 70, // 主音量 0~100
  ambience: 60, // 背景音（風聲、環境音）0~100
  music: 45, // 配樂 0~100（0.49）
  sensitivity: 100, // 滑鼠靈敏度 20~300（%）
  shake: true, // 開槍時鏡頭晃動
  ripples: true, // 聲音提示（看不到的聲音顯示成漣漪）
  gore: true, // 血腥效果（重擊時變成肉塊）
  damageNumbers: true, // 打中時跳出傷害數字
  hints: true, // 畫面下方的操作提示
  guide: true, // 新手指引
  guideSafe: false, // 安全屋的指引看完了
  guideRaid: false, // 地圖裡的指引看完了
  guideDeploy: false, // 出發畫面的說明看過了
  guideSafeSteps: '', // 安全屋指引每一步做了沒（'0101'）
  guideRaidSteps: '', // 地圖裡指引每一步做了沒
  name: '', // 區網連線時的名字
  lastHost: '', // 上次加入的房主 IP
  servers: [], // 出發畫面的伺服器清單 [{ host, code }]
};

export function loadSettings() {
  const out = { ...DEFAULTS };
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    // 只接受型別正確的欄位，存檔被改壞也不會出錯
    for (const k of Object.keys(DEFAULTS)) {
      if (typeof saved[k] === typeof DEFAULTS[k]) out[k] = saved[k];
    }
  } catch {
    // 讀不到就用預設值
  }
  out.volume = Math.max(0, Math.min(100, Number(out.volume) || 0));
  out.ambience = Math.max(0, Math.min(100, Number(out.ambience) || 0));
  out.music = Math.max(0, Math.min(100, Number(out.music) || 0));
  out.sensitivity = Math.max(20, Math.min(300, Number(out.sensitivity) || 100));
  // 伺服器清單：只留下格式正確的（IP 只能有英數字、點、減號，房號 6 位數字）
  out.servers = (Array.isArray(out.servers) ? out.servers : [])
    .filter((s) => s && typeof s.host === 'string' && /^[A-Za-z0-9.-]{1,253}$/.test(s.host) && typeof s.code === 'string' && /^\d{6}$/.test(s.code))
    .slice(0, 12)
    .map((s) => ({ host: s.host, code: s.code }));
  return out;
}

export function saveSettings(s) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // 存不了就算了，下次開遊戲會用預設值
  }
}
