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
  smoke: ['煙霧彈！', '換位置！'], // 0.56 狙擊手換位置
  nade: ['手榴彈！快閃！', '快跑！'], // 躲你丟的手榴彈
  hurt: ['啊！', '可惡！', '我中彈了！', '呃！'],
  die: ['呃啊…', '不…', '啊——'],
  blind: ['我看不到了！', '眼睛…！'],
  burn: ['好燙！', '著火了！'],
  kill: ['解決了。', '倒了！', '搞定。'], // 打倒玩家
  // 0.71 搶劫模式的警察：架槍的時候喊話、推進
  taunt: ['出來！你們被包圍了！', '放下武器！', '投降吧，跑不掉的！', '我們有的是時間！', '把手舉起來，慢慢走出來！', '你們已經沒有退路了！'],
  push: ['上！衝進去！', '破門！', '全部上！', '進攻！進攻！'],
  // 0.74 搶劫模式的保全：沒戴面具走進員工區（走過來、請你出去、出去了）、監視器拍到叫他過去看
  escort: ['先生，等一下！', '喂，那邊不能進去！', '這位客人，請等一下。'],
  getout: ['這裡是員工區，請你出去。', '客人不能進來，請出去。', '出去，下次我就叫警察了。'],
  okay: ['好，別再進來了。', '下次別亂跑。', '外面請。'],
  radio: ['收到，我過去看看。', '收到，過去看一下。'],
};
// 加班回合（殭屍模式的彩蛋，0.41）才有的話：AI wang 的招式（結巴越多次招越大）、同事的小巧思、平常講話（talk）
export const OT_KEYS = ['talk', 'pie', 'train', 'crash', 'harmony', 'meeting', 'turn', 'leave', 'retire', 'blame', 'dudu', 'lcd', 'cheer', 'shift', 'bye', 'lamp', 'fine', 'redo'];
export const LINE_KEYS = [...Object.keys(LINES), ...OT_KEYS];

export const BY_TYPE = {
  merc: { spot: ['接敵！', '發現目標！', '在那裡！'], hurt: ['被打中了！', '可惡！'] },
  hdozer: { spot: ['推土機來了！', '給我滾出來！'], hurt: ['就這樣？'], die: ['不…可能…'], kill: ['下一個。'] }, // 0.67 搶劫模式的推土機（隱形人不說話：silent）
  elite: { spot: ['接敵！', '目標確認！'], reload: ['換彈，掩護！'], kill: ['目標清除。'] },
  boss: { spot: ['擅闖霧神祠者，死！', '護衛，殺了他！'], hurt: ['放肆！'], die: ['霧神…救我…'], kill: ['獻給霧神。'] },
  foreman: { spot: ['誰准你進來的！', '給我轟出去！'], hurt: ['你找死！'], die: ['我的…礦…'] },
  commander: { spot: ['全員開火！', '目標出現，消滅他！'], hurt: ['我中彈了，掩護！'], die: ['撤…撤退…'] },
  sniper: { spot: ['目標鎖定。', '別動…', '看到你了。'], lost: ['躲起來了…', '我等你出來。'], calm: ['回去盯著。'], reload: ['上膛。'], kill: ['命中。', '一槍。'], hurt: ['嘖！', '被發現了！'] },
  sniperboss: { spot: ['我看到你了。', '你逃不掉的。'], lost: ['我會等你出來。'], hurt: ['有意思。'], kill: ['又一個。', '一發就夠了。'], die: ['好…槍法…'] },
  // 野獸：只有叫聲（spot 發現你、hurt 受傷、die 死掉）
  dog: { spot: ['汪！汪汪！', '嗚——汪！'], hurt: ['嗷！'], die: ['嗚…'] },
  zombie: { spot: ['呃啊——'], hurt: ['呃！'], die: ['呃…'] },
  bear: { spot: ['吼——！'], hurt: ['吼！'], die: ['嗚喔…'] },
  mistman: { spot: ['嘶——！'], hurt: ['嘶！'], die: ['……'] },
  patient: { spot: ['嘻嘻嘻…', '啊啊啊！'], hurt: ['好痛！'], die: ['醫生…'] },
  director: { spot: ['又一個病人…', '手術時間到了。'], hurt: ['不准亂動！'], die: ['我的…病人們…'] },
  mutant: { spot: ['吼喔——！'], hurt: ['嘎！'], die: ['……'] },
  // 0.58 城市下水道的怪物
  sewerhunter: { spot: ['嘶啊——！', '咯咯咯…'], hurt: ['嘶！'], die: ['咯…'] },
  sewerpouncer: { spot: ['咯——！'], hurt: ['嘎！'], die: ['……'] },
  sewerlurker: { spot: ['呼嚕嚕…'], hurt: ['嘶——！'], die: ['呃…'] },
  sewerboss: { spot: ['吼嗚嗚——！'], hurt: ['吼！'], die: ['嗚喔喔…'] },
  // 加班回合：每個人只說自己的話（照同事提供的），平常一直重複講（talk）
  aiwang: {
    talk: ['這、這次市值可能會三塊以下', '公、公司和諧是不好的', '明、明年營運一定轉正', '高、高鐵APP圖示跟claude好像喔'],
    pie: ['明、明年營運一定轉正'], // 畫大餅
    train: ['高、高、高鐵APP圖示跟claude好像喔'],
    crash: ['這、這、這次市值可能會三塊以下'],
    harmony: ['公、公司和諧是不好的'],
    meeting: ['（臨時會議）'],
    turn: ['明、明、明、明年營運一定轉正'], // 血打光：轉正
    leave: ['明、明天繼續'], // 00:00 下班
    die: ['三、三塊以下…'],
  },
  ot_ccw: { talk: ['公司上市我就要退休了', '怎麼這樣，好討厭喔'], hurt: ['怎麼這樣，好討厭喔'], retire: ['公司上市我就要退休了'], die: ['怎麼這樣，好討厭喔'] },
  ot_cto: { talk: ['有問題找EE', '有問題找自動化就好了'], blame: ['有問題找EE', '有問題找自動化就好了'] },
  ot_maran: { talk: ['嘟嘟嚕嘟嘟嚕嘟嘟嚕搭搭搭', '液晶~~'], dudu: ['嘟嘟嚕嘟嘟嚕嘟嘟嚕搭搭搭'], lcd: ['液晶~~'] },
  ot_sch: {
    talk: ['加油拚上市', '我們不要在助工作超過一年好不好', '因為你有請假，所以假日要來輪早班'],
    cheer: ['加油拚上市'], shift: ['因為你有請假，所以假日要來輪早班'],
  },
  ot_zhu: { talk: ['同學再見', '那個燈我不會關你幫我關'], bye: ['同學再見'], lamp: ['那個燈我不會關你幫我關'], die: ['同學再見'] },
  ot_boss: { talk: ['這個我們之前做過都可以啊', '這個還好吧'], fine: ['這個還好吧'], redo: ['這個我們之前做過都可以啊'] },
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
