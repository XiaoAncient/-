// 標題畫面的背景（0.49）：夜裡起霧的針葉林、遠山、月亮、林場小屋亮著的窗。
// 程式畫的像素圖（320 × 180，CSS 放大、不模糊），開遊戲時畫一次；霧的流動是 CSS 動畫（style.css 的 .title-fog）

// 固定的亂數（每次畫出來都一樣）
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 一棵針葉樹：一層一層的三角形（底部寬、越往上越窄），像素邊
function pine(g, x, base, h, color) {
  g.fillStyle = color;
  const tiers = 4;
  for (let y = 0; y < h; y++) {
    const k = y / h; // 0 頂端 → 1 底部
    const tier = Math.floor(k * tiers);
    const inTier = k * tiers - tier;
    const w = Math.max(1, Math.round((1.2 + tier * 1.6 + inTier * 3.2) * (h / 40)));
    g.fillRect(Math.round(x - w / 2), Math.round(base - h + y), w, 1);
  }
  g.fillRect(Math.round(x), Math.round(base), 1, Math.max(1, Math.round(h * 0.08))); // 樹幹
}

// 一條起伏的山脊（填到最下面）
function ridge(g, W, H, y0, amp, color, r) {
  g.fillStyle = color;
  let y = y0;
  for (let x = 0; x < W; x++) {
    y += (r() - 0.5) * amp * 0.35 + (y0 - y) * 0.04;
    g.fillRect(x, Math.round(y), 1, H - Math.round(y));
  }
}

// 一層霧（橫向的漸層帶）
function fog(g, W, y, h, a) {
  const f = g.createLinearGradient(0, y - h, 0, y + h);
  f.addColorStop(0, 'rgba(150,165,160,0)');
  f.addColorStop(0.5, `rgba(150,165,160,${a})`);
  f.addColorStop(1, 'rgba(150,165,160,0)');
  g.fillStyle = f;
  g.fillRect(0, y - h, W, h * 2);
}

export function drawTitleArt(canvas) {
  if (!canvas || !canvas.getContext) return;
  const W = canvas.width;
  const H = canvas.height;
  const g = canvas.getContext('2d');
  g.imageSmoothingEnabled = false;
  const r = rng(20261015);
  // 天空：上面很暗的藍綠，往下變成灰綠
  const sky = g.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#081014');
  sky.addColorStop(0.5, '#16222a');
  sky.addColorStop(1, '#26302e');
  g.fillStyle = sky;
  g.fillRect(0, 0, W, H);
  // 星星
  for (let i = 0; i < 70; i++) {
    g.fillStyle = `rgba(215,225,215,${(0.15 + r() * 0.5).toFixed(2)})`;
    g.fillRect(Math.floor(r() * W), Math.floor(r() * H * 0.45), 1, 1);
  }
  // 月亮和光暈
  const mx = Math.round(W * 0.78);
  const my = Math.round(H * 0.2);
  const halo = g.createRadialGradient(mx, my, 2, mx, my, 34);
  halo.addColorStop(0, 'rgba(210,220,200,0.35)');
  halo.addColorStop(1, 'rgba(210,220,200,0)');
  g.fillStyle = halo;
  g.fillRect(mx - 34, my - 34, 68, 68);
  g.fillStyle = '#d6dccb';
  for (let y = -7; y <= 7; y++) {
    const w = Math.round(Math.sqrt(49 - y * y));
    g.fillRect(mx - w, my + y, w * 2, 1);
  }
  g.fillStyle = '#b9c0ae';
  g.fillRect(mx - 3, my - 2, 2, 2);
  g.fillRect(mx + 2, my + 2, 3, 2);
  // 遠山、霧、三層樹（越近越暗、越大）
  ridge(g, W, H, H * 0.5, 10, '#1b2629', r);
  fog(g, W, H * 0.56, 10, 0.22);
  const layers = [
    { base: H * 0.66, h: [18, 28], color: '#16201f', n: 34, fog: [H * 0.64, 9, 0.24] },
    { base: H * 0.78, h: [28, 42], color: '#101817', n: 22, fog: [H * 0.76, 11, 0.2] },
    { base: H * 0.97, h: [44, 70], color: '#0a100f', n: 13, fog: null },
  ];
  for (const L of layers) {
    g.fillStyle = L.color;
    g.fillRect(0, Math.round(L.base), W, H - Math.round(L.base));
    for (let i = 0; i < L.n; i++) {
      const x = (i + r() * 0.8) * (W / L.n);
      pine(g, x, L.base + r() * 3, L.h[0] + r() * (L.h[1] - L.h[0]), L.color);
    }
    if (L === layers[1]) {
      // 林場小屋：屋頂、牆、亮著的窗（窗外一圈暖光）
      const cx = Math.round(W * 0.2);
      const cy = Math.round(L.base);
      g.fillStyle = '#0c1211';
      for (let y = 0; y < 7; y++) g.fillRect(cx - 4 - y, cy - 16 + y, 8 + y * 2, 1);
      g.fillRect(cx - 9, cy - 9, 18, 9);
      const glow = g.createRadialGradient(cx + 3, cy - 5, 0, cx + 3, cy - 5, 14);
      glow.addColorStop(0, 'rgba(240,180,90,0.45)');
      glow.addColorStop(1, 'rgba(240,180,90,0)');
      g.fillStyle = glow;
      g.fillRect(cx - 12, cy - 20, 30, 30);
      g.fillStyle = '#f0c070';
      g.fillRect(cx + 1, cy - 7, 4, 3);
      g.fillStyle = '#c88a40';
      g.fillRect(cx + 3, cy - 7, 1, 3);
    }
    if (L.fog) fog(g, W, ...L.fog);
  }
  // 最下面一層地上的霧
  fog(g, W, H * 0.95, 14, 0.28);
}
