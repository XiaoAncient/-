// 火車模式（0.93）：開始前的玩法介紹。新的一趟第一站，每個人先看完按「開始」，大家都按了第一波才開始倒數（sim/trainrun.js 的 trainIntroStart）
//   之後在路線圖（M）按「玩法說明」也可以再打開來看（不擋遊戲）
//   一律用 textContent 畫字（隊友的名字是別人送來的）
import { trainIntroWait } from '../sim/trainrun.js';

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

// 玩法介紹的內容：[標題, [一行一行]]
export const INTRO = [
  ['目標', [
    '霧從林場擴散出來，開著火車往北，到終點站（海港）就安全了。',
    '一整趟分三段（林場線、市區線、海港線），每一段一張路線圖，終點站有 Boss；打完換下一段（殭屍更多、更強，零件也多一點）。霧在後面追：繞遠路、休息太多會被追上。',
    '全隊都死了，這一趟就結束。',
  ]],
  ['守車', [
    '殭屍從窗外來，先拆木板再爬進來。站在窗邊按住 E 釘木板（木板要省著用）。',
    '隔著窗戶就砍得到窗外的殭屍（窗戶還有木板，殭屍抓不到你；拆光了才抓得到）；平車上可以放砲塔：空的砲塔座按 B 換種類（機槍塔、霰彈塔、火焰塔、探照燈），E 蓋；對著窗戶按 B 在窗外裝尖刺護欄；蓋好了按 B 開火／停火（機槍、霰彈升到 Lv5 打完一箱會自己裝下一箱；火焰塔燒火車的燃料）。',
    '打死殭屍常常掉零件，偶爾掉木板、布、材料、砲塔彈藥、繃帶：走過去就撿到。',
    '殭屍的血是固定的（不會越來越硬）：一般殭屍小刀輕擊兩下就倒，大武器一下；警報屍一下就死。槍有機率一發秒殺（按住右鍵瞄準機率比較高）。',
    '火車的命是車頭駕駛室裡的鍋爐：爬進來的殭屍附近沒人就會去打它，打爛了就結束。駕駛室只能從煤水車的走道進去；鍋爐旁按住 E 用零件修。',
    '第一站林場站：一大波殭屍一起來。',
    'Boss（精英站、終點站）：誰打它就追誰，附近有人就不會去打鍋爐。車門打得開，可以下車把它引開。',
    '白天外面全亮（隔著牆也看得到）；房子、車廂裡面從外面看不到，走進去整間都看得到。晚上（路線圖上有月亮的那幾欄）、隧道裡只看得到前面一塊，其他地方全黑：拿火把、掛瞭望車廂、探照大燈、平車的探照燈看得遠一點。', // 1.31.3
  ]],
  ['近戰（主要靠它，子彈很少）', [
    '左鍵點一下：輕擊。按住：蓄力，圈滿了放開是重擊（打倒、劈死、砸一圈）。',
    'F（拿著近戰也可以按右鍵）：推開身邊的殭屍。開車的時候 F 把扒在窗戶上的踹下車。',
    '揮刀、推都花體力（跟跑步同一條），用完了揮得慢、不能重擊。',
    '武器分輕、中、重、超重；工作台可以做武器、加詞條。',
  ]],
  ['路線、開車', [
    '看完介紹：大家先投票選一個出發獎勵（砲塔、燃料、零件、霰彈槍…），選完第一波才來。',
    '每撐過一段路（開到下一站）：每個人選一個獎勵（到站的時候在打殭屍：按 M 選）。精英站、終點站、霧區：守住了才選，多一張稀有的。',
    '按 M 看路線圖，大家都投了才出發（車站、搜刮站：先下車搜，大家都回到車上才能投）。',
    '開車燒燃料（煤）；燃料不夠只能慢慢開。平車前面的拉桿按 E 換檔。',
    '站有很多種：車站、搜刮站、補給站、休息站、商人、事件、精英（第二段市區線、第三段海港線的車站、搜刮站是市區、海邊的樣子）；每一段打 Boss 前一站（休息或補給）順便有機廠（修鍋爐、升級窗戶、加掛車廂）。',
    '有的事件會遇到人（搶匪、武裝商隊、霧之教團、別的車隊）：會開槍、會躲，跑到窗外打你；躲在牆後面從窗戶打回去，打倒了搜屍體（他們的槍、子彈）。拒絕霧之教團的話，他們之後會跟著屍群來報復。', // 1.19.0；1.20.0
    '未知 ？？：到了才知道是什麼（瞭望車廂看得清楚）；很少是獎勵關卡：沒有殭屍，下車打開被丟下的車廂，拿一大堆一種東西。霧區：一定在霧裡，殭屍多又強，守住了獎勵加倍。殘骸：出軌的列車，車廂裡的貨物箱比較好，但有的車廂門後面躲著殭屍（開門會吵醒牠們）。',
    '通關之後開下一級的霧濃度（最多 10 級）：房長在大廳選，一級一級更難，里程多一成。',
    '車頭：房長在大廳選（機務段用里程解鎖）。輕便、裝甲、柴油、工程、破障，每一種有好處也有壞處（速度、燃料、鍋爐、最多加掛幾節）。',
    '出發的時候，房長可以花里程加掛一節車廂或升級一節（二選一）；路線圖上扳手的那兩站（終點前一站）有機廠。',
    '機廠也可以用零件升級車頭：省煤器、煤水車擴充、車頭裝甲、排障器、探照大燈、驅屍汽笛、蒸汽噴口（一種一次；汽笛、蒸汽在駕駛室牆上按 E 用）。',
    '機廠可以加掛車廂（接在平車前面，每多一節燃料多燒一成，最多幾節看車頭：舊蒸汽 3 節）：倉庫（共用置物櫃）、醫療（床，每站躺一次回兩成）、瞭望（路線圖偵察、晚上看得遠）、裝甲（鋼板窗、多一座砲塔）。',
  ]],
  ['下車搜刮', [
    '車站、搜刮站外面的殭屍看不到人，靠聽的：蹲著走聽不到，跑步、開槍會引來一大群。',
    '警報屍叫完，屍潮就來。有人下車才開始倒數；時間到了大家都上車才開。',
    '材料帶回車上（走進車廂）就放進全隊的材料庫。生活車廂工作台旁邊的木箱是雜物箱（10 格，全隊共用，換站不會丟）。車門在生活車廂右下角（E 開門）。蹲著走只比走路慢一點。',
    '開車的路上可能有隧道（只能慢慢開、很暗，殭屍從前後兩頭過來）和長橋（不能換檔；踹下去的殭屍掉進河裡）。跳屍會跳上車頂，從平車、瞭望車廂的梯口跳下來。路線圖上路的中間畫著隧道、長橋。路上偶爾有狀況（倒樹、旁邊停著火車、有人招手…），按 M 投票要不要停車：停車拿得到東西，但殭屍會圍過來。',
    'Tab 打開背包。一開始沒有背包，只有口袋（8 格，放了子彈、繃帶還剩 6 格）：工作台可以縫口袋（布 2、零件 10，+2 格，最多兩次），背心那一格穿工作背心 +3、戰術背心 +5（不擋子彈）。撿到背包（登山 +10 格、軍用 +14 格）就換上：箱子裡很少有，商人、獎勵畫面偶爾也有。',
    '有人躲著的話，靠近會聽到小聲喊救命：按 E 帶他回車上，坐 1～2 站，下車給報酬（車上最多 2 個，每個多燒兩成燃料；有的在車上會幫忙）。',
  ]],
  ['受傷、死掉', [
    '不會自己回血，藥很少：繃帶止血、回血，休息站回血。流血一次流 5 秒（每秒扣 1）；不會骨折。',
    '倒地了：隊友按住 E 扶起來。死掉的人，到下一站在床上醒來。',
    '車上的彈藥箱按 E 補子彈；商人可以換東西。',
  ]],
];

export class TrainIntro {
  // onDone：按了「開始」（送給房主，單人測試直接算）
  constructor(root, { onDone }) {
    this.onDone = onDone;
    this.el = el('div', 'train-ui train-intro');
    this.el.hidden = true;
    const title = el('div', 'tu-title', '霧線列車：怎麼玩');
    const grid = el('div', 'ti-grid');
    for (const [head, lines] of INTRO) {
      const card = el('div', 'ti-card');
      card.append(el('div', 'ti-head', head));
      const ul = el('ul');
      for (const line of lines) ul.append(el('li', '', line));
      card.append(ul);
      grid.append(card);
    }
    this.status = el('div', 'tu-status');
    this.btn = el('button', 'ti-go', '看完了，開始');
    this.btn.addEventListener('click', () => {
      if (this.manual) return this.close();
      this.sent = true;
      this.onDone?.();
      this.sync();
    });
    this.el.append(title, grid, this.status, this.btn);
    root.append(this.el);
    this.open = false;
    this.sent = false; // 自己按過「開始」了
    this.manual = false; // 自己打開來看的（不擋遊戲）
    this.world = null;
  }

  // 路線圖的「玩法說明」：打開來看（再按一次、ESC 關掉）
  show() {
    this.manual = true;
    this.sync();
  }

  close() {
    this.manual = false;
    this.sync();
  }

  reset() {
    this.sent = false;
    this.manual = false;
    this.sync();
  }

  // 還在等誰看完（房主那邊照模擬算；加入的人照房主送來的名單）
  waiting(world) {
    const T = world?.zm?.train;
    if (!T?.intro) return null;
    return T.intro.wait ?? trainIntroWait(world);
  }

  // 每一幀：要不要擋在畫面上（還沒按「開始」的人）、還在等誰
  update(world) {
    this.world = world;
    const wait = this.waiting(world);
    if (!wait) this.sent = false; // 介紹結束了（下一趟要再看一次）
    this.sync();
  }

  sync() {
    const world = this.world;
    const wait = world ? this.waiting(world) : null;
    const me = world?.player?.id;
    const need = Boolean(wait && wait.includes(me) && !this.sent);
    const show = need || this.manual;
    this.el.hidden = !show;
    this.open = show;
    if (!show) return;
    this.btn.textContent = need ? '看完了，開始' : '關掉';
    if (need) {
      const others = wait.filter((id) => id !== me).map((id) => world.byId.get(id)?.name ?? '').filter(Boolean);
      this.status.textContent = `大家都按了「開始」，第一波才會開始倒數${others.length ? `（${others.join('、')} 還在看）` : ''}。之後在路線圖（M）按「玩法說明」可以再看`;
    } else this.status.textContent = '路線圖（M）的「玩法說明」隨時可以再打開來看';
  }
}
