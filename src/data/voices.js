// 敵人說的話（0.40）：做什麼動作就說一句，頭上跳字＋一段像講話的聲音（沒有真的語音檔，聲音在 audio.js 合成）。
// 房主只送「哪一種話、第幾句」（key、v），加入的那一邊照這張表找字：不會有房主傳來的任意文字。
// LINES：用槍的人（拾荒者、傭兵…）共用　BY_TYPE：特定的敵人換成自己的話（沒寫的照 LINES）
// BEAST：野獸只有叫聲的字（聲音照原本的叫聲）

export const LINES = {
  spot: ['在那裡！', '發現目標！', '有人！', '找到你了！'], // 發現你
  hear: ['嗯？', '什麼聲音？', '誰在那裡？', '有動靜…'], // 聽到聲音、看到影子，過去看看
  lost: ['躲哪去了？', '別跑！', '追！'], // 你躲起來了，追過去
  search: ['人呢？', '出來啊！', '我知道你在附近…'], // 追丟了，在附近找
  calm: ['大概是聽錯了。', '算了，回去守著。', '沒事了。'], // 找不到，回去
  flank: ['我繞過去！', '包抄他！'], // 你躲在沙包後面：繞過去
  reload: ['換彈！', '掩護我，換彈！', '彈匣空了！'],
  frag: ['手榴彈！', '吃這個！'],
  flash: ['閃光彈！'],
  molotov: ['燒死你！', '汽油彈！'],
  nade: ['手榴彈！快閃！', '快跑！'], // 躲你丟的手榴彈
  hurt: ['啊！', '可惡！', '我中彈了！', '呃！'],
  die: ['呃啊…', '不…', '啊——'],
  blind: ['我看不到了！', '眼睛…！'],
  burn: ['好燙！', '著火了！'],
  kill: ['解決了。', '倒了！', '搞定。'], // 打倒玩家
};
export const LINE_KEYS = Object.keys(LINES);

export const BY_TYPE = {
  merc: { spot: ['接敵！', '發現目標！', '在那裡！'], hurt: ['被打中了！', '可惡！'] },
  elite: { spot: ['接敵！', '目標確認！'], reload: ['換彈，掩護！'], kill: ['目標清除。'] },
  boss: { spot: ['擅闖霧神祠者，死！', '護衛，殺了他！'], hurt: ['放肆！'], die: ['霧神…救我…'], kill: ['獻給霧神。'] },
  foreman: { spot: ['誰准你進來的！', '給我轟出去！'], hurt: ['你找死！'], die: ['我的…礦…'] },
  commander: { spot: ['全員開火！', '目標出現，消滅他！'], hurt: ['我中彈了，掩護！'], die: ['撤…撤退…'] },
  // 野獸：只有叫聲（spot 發現你、hurt 受傷、die 死掉）
  dog: { spot: ['汪！汪汪！', '嗚——汪！'], hurt: ['嗷！'], die: ['嗚…'] },
  zombie: { spot: ['呃啊——'], hurt: ['呃！'], die: ['呃…'] },
  bear: { spot: ['吼——！'], hurt: ['吼！'], die: ['嗚喔…'] },
  mistman: { spot: ['嘶——！'], hurt: ['嘶！'], die: ['……'] },
  patient: { spot: ['嘻嘻嘻…', '啊啊啊！'], hurt: ['好痛！'], die: ['醫生…'] },
  director: { spot: ['又一個病人…', '手術時間到了。'], hurt: ['不准亂動！'], die: ['我的…病人們…'] },
  mutant: { spot: ['吼喔——！'], hurt: ['嘎！'], die: ['……'] },
};

// 這種敵人的這一種話（沒有就是 null：野獸只說 BY_TYPE 裡寫的）
export function linesOf(type, key, beast) {
  const own = Object.hasOwn(BY_TYPE, type) ? BY_TYPE[type] : null;
  if (own && Object.hasOwn(own, key)) return own[key];
  if (beast) return null;
  return Object.hasOwn(LINES, key) ? LINES[key] : null;
}

// 第幾句的字（v 超出範圍就繞回來）
export function lineText(type, key, v, beast) {
  const list = linesOf(type, key, beast);
  if (!list || !list.length) return '';
  return list[((v % list.length) + list.length) % list.length];
}
