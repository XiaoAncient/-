// 多人連線時每個人的顏色（0.46）：畫角色的衣服顏色（body、bodyDark），介面上的顏色（css：名字、小地圖、左上角的隊友欄）。
// 進房間的時候房主照順序挑還沒人用的顏色；第一個（綠）就是單人時自己的顏色。房間最多 5 個人，6 種顏色夠用
export const PLAYER_COLORS = [
  { name: '綠', css: '#9ac462', body: '#5d6541', bodyDark: '#474d31' },
  { name: '藍', css: '#6aa4ec', body: '#3f5670', bodyDark: '#2f4155' },
  { name: '紅', css: '#ec7460', body: '#7a3a30', bodyDark: '#5a2a22' },
  { name: '黃', css: '#ecca4c', body: '#8a7630', bodyDark: '#685822' },
  { name: '紫', css: '#c48af2', body: '#5c3a78', bodyDark: '#442a5a' },
  { name: '青', css: '#4ad2ca', body: '#2a6a68', bodyDark: '#1e4e4c' },
];

// 收到的顏色編號（連線送來的也一樣）：不認得的當作 fallback
export function colorOf(v, fallback = 0) {
  return Number.isInteger(v) && v >= 0 && v < PLAYER_COLORS.length ? v : fallback;
}

// 新來的人用哪個顏色：照順序挑還沒人用的（都用完了就輪回來）
export function freeColor(players) {
  const used = new Set(players.map((p) => p.color));
  for (let i = 0; i < PLAYER_COLORS.length; i++) if (!used.has(i)) return i;
  return players.length % PLAYER_COLORS.length;
}
