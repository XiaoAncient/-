import { ITEMS, AMMO, GEAR, MEDS, CALIBERS } from '../data/items.js';
import { HEIST, CLASSES, CLASS_IDS, DEPLOYS, BAGS, HEIST_LAYOUTS, MAX_LEVEL, TIER_NEED, XP, STEALTH, SHIELD, TASER, CLOAKER, HOSTAGE, DIFFS, CLIMB, PUSH } from '../data/heist.js';
import { MAPS, MAP_IDS } from '../data/maps.js';
import { armorResult, BLEED, BACKSTAB, CROUCH, DOWNED, FRACTURE } from '../sim/combat.js';
import { EXTRACT_HOLD, RAID_TIME } from '../data/raid.js';

// 安全屋的地圖桌、牆上的筆記：所有地圖的總覽，和基礎知識（數字都從遊戲資料算出來，平衡改了這裡跟著變）

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

// 分頁：每張地圖一頁，加上基礎知識
export function readTabs() {
  return [...MAP_IDS.map((id) => [`map:${id}`, MAPS[id].name]), ['guide', '基礎知識']];
}

// 一張地圖：圖片（第一次看要畫一下）、說明
export function mapPage(id, image) {
  const box = el('div', 'read-map');
  const d = MAPS[id];
  box.append(el('div', 'read-sub', d.desc));
  if (image === 'error') box.append(el('div', 'read-note', '地圖畫不出來'));
  else if (!image) box.append(el('div', 'read-note', '攤開地圖中…'));
  else {
    const img = el('img', 'read-img');
    img.src = image;
    img.alt = d.name;
    box.append(img);
  }
  // 撤離點
  const ex = el('div', 'read-ex');
  for (const e of d.extracts) ex.append(el('div', 'read-p', `${e.id} ${e.name}：${e.desc ?? ''}`));
  box.append(el('h4', 'read-h', '撤離點'), ex);
  for (const n of d.notes ?? []) box.append(el('div', 'read-p', `・${n}`));
  return box;
}

// 子彈打護甲的傷害（穿甲等級 − 護甲等級）
function vsArmor(pen, cls) {
  const r = armorResult(pen, cls);
  if (r.bounce) return ['彈開', 'bad'];
  if (r.flat !== undefined) return ['1 點', 'bad'];
  const pct = Math.round(r.factor * 100);
  return [`${pct}%`, pct >= 90 ? 'good' : pct >= 60 ? 'ok' : 'bad'];
}

export function guidePage() {
  const box = el('div', 'read-guide');
  const h = (t) => box.append(el('h4', 'read-h', t));
  const p = (t) => box.append(el('div', 'read-p', t));

  h('三個模式');
  p('按「開始」先選模式：搜打撤（進安全屋整理裝備，走到出發的門按 E 選地圖）、搶劫（搶劫的畫面：搶劫準備、單人練習、連線的搶劫房間）、殭屍（殭屍的畫面：單人開始、連線的殭屍房間）。在安全屋按 ESC 打開暫停選單，也可以回到選擇模式。連線的伺服器清單三個畫面共用，各自只列自己模式的房間；名字、IP、房號、開伺服器在「連線設定」裡。');
  h('子彈和護甲（最重要）');
  p('看子彈的「穿甲等級」和護甲的「等級」差多少：穿甲比護甲高 1 級以上，傷害 90%；一樣，60%；低 1 級，25%；低 2 級，只剩 1 點；低 3 級以上，直接彈開。');
  p('打身體看防彈衣，爆頭看頭盔。護甲被打會磨損，耐久歸零就沒有用了。近戰武器無視護甲。');
  const classes = [1, 2, 3, 4, 5, 6];
  const wrap = el('div', 'read-scroll');
  const table = el('table', 'read-table');
  const head = el('tr');
  head.append(el('th', '', '子彈（穿甲）'), ...classes.map((c) => el('th', '', `${c} 級甲`)));
  table.append(head);
  const ammo = Object.entries(AMMO).sort((a, b) => (a[1].caliber === b[1].caliber ? a[1].pen - b[1].pen : String(a[1].caliber).localeCompare(String(b[1].caliber))));
  for (const [id, a] of ammo) {
    const tr = el('tr');
    tr.append(el('td', 'read-ammo', `${ITEMS[id].name}（${a.pen}）`));
    for (const c of classes) {
      const [text, cls] = vsArmor(a.pen, c);
      tr.append(el('td', `read-${cls}`, text));
    }
    table.append(tr);
  }
  wrap.append(table);
  box.append(wrap);
  const gear = (cat) => Object.entries(GEAR).filter(([id]) => ITEMS[id].cat === cat && !ITEMS[id].zombieOnly).sort((a, b) => a[1].cls - b[1].cls).map(([id, g]) => `${g.cls} 級 ${ITEMS[id].name}`).join('、'); // 1.9.1 審查：火車模式的背心不算
  p(`防彈衣：${gear('armor')}`);
  p(`頭盔：${gear('helmet')}`);
  p(`口徑：${Object.values(CALIBERS).join('、')}。槍只能用自己口徑的子彈，按 T 換子彈種類。`);

  h('流血和治療');
  p(`中彈有機率流血：護甲擋完還有 ${BLEED.min} 點以上傷害才會，機率是「傷害 ÷ ${BLEED.div}」，最高 ${Math.round(BLEED.max * 100)}%；霰彈槍一槍只算一次。流血時每 3 秒掉 1 點生命。`);
  p(`能止血的：${Object.keys(MEDS).filter((id) => MEDS[id].stopBleed).map((id) => ITEMS[id].name).join('、')}。按 H 自動挑最適合的；4～8 是快捷欄。`);
  p(`骨折：身體中彈（不是爆頭）護甲擋完還有 ${FRACTURE.min} 點以上，機率「傷害 ÷ ${FRACTURE.div}」，最高 ${Math.round(FRACTURE.max * 100)}%（爆炸 ×${FRACTURE.blast}）。腳骨折不能跑、走路變慢；手骨折開槍不準。用夾板治（商人一定有賣、醫療櫃常常有、免費補給也給一個）。`);
  p('使用醫療品要花時間，期間走得慢、不能跑，開槍會中斷。');

  h('投擲物');
  p('G 破片手榴彈、F 煙霧彈、V 閃光彈、X 汽油彈：丟向滑鼠的位置（最遠 14 格）。閃光彈會讓看得到它的人好幾秒什麼都看不到（自己也是，背對著比較輕）；汽油彈落地就燒 8 秒，站在火裡每秒受傷、護甲擋不住，被燒到會著火（離開火再燒 3 秒，走進水裡就熄），掉進水裡就熄了。敵人也會丟閃光彈、汽油彈。');

  h('撤離');
  p(`一局 ${RAID_TIME / 60} 分鐘，時間到還沒撤離算失蹤，身上的東西都沒了。站在開著的撤離點裡 ${EXTRACT_HOLD} 秒就撤離成功。`);
  p(`市區的下水道：這一局第一次有人下去，大家的時間一起重新計算（再 ${RAID_TIME / 60} 分鐘），船、直升機也照新的時間；一局只算一次，之後誰進出都不會再算。`);
  p('下水道裡看得到隊友的燈（頭燈、戰術燈）照到的地方：只有你自己看得到（沒被牆擋住）的部分會亮，裡面的人也看得到。');
  p('組隊死掉了：隊友還活著的話，回安全屋重新整裝，出發畫面那張地圖下面按「回到隊伍」，就會回到這一局、出生在隊友旁邊（隊友都死了或撤離了就不行；一局剩不到 1 分鐘也不行）。');
  p('有的撤離點有條件：小火車只在第 10、20 分鐘進站；市區的船第 9、19 分鐘靠岸；市區公司大樓屋頂的直升機最後 5 分鐘才來；流籠要先發動發電機（很吵）；坑道閘門要鑰匙。');
  p('市區的大樓（公司大樓、百貨公司、醫院、精神病院、警察局、大學教學大樓）：站在大門前面按 E 進去，樓梯按 E 上下樓。大樓裡和外面、不同樓層之間看不到、打不到；大樓裡開槍，外面只有大門附近聽得到。追你的敵人看到你走進去會跟過來。');
  p('市區的 Boss：公司大樓 3 樓的傭兵指揮官（機房鑰匙）、精神病院 2 樓發瘋的院長（藥局鑰匙，拿骨鋸、很快）、捷運隧道的隧道變異體（隧道鑰匙，會衝撞）。捷運站大廳的樓梯可以下到隧道，盡頭是要鑰匙的撤離點。');
  p('安全包裡的東西死了也帶得出去；倉庫裡的東西很安全，沒帶進去就不會丟。');

  h('偷偷摸摸');
  p(`蹲下（C）：散佈小 ${Math.round((1 - CROUCH.spread) * 100)}%、後座力小 ${Math.round((1 - CROUCH.recoil) * 100)}%；蹲著走，敵人沒看到你就不會注意到你。蹲在沙包後面，遠處的人看不到你。`);
  p(`背刺：用近戰從背後砍沒發現你的敵人，傷害 ×${BACKSTAB.mult}（Boss ×${BACKSTAB.boss}）。剛跟你交過手的敵人要 ${BACKSTAB.calm} 秒才會放鬆。`);
  p('消音槍、弩：槍聲很小、沒有槍口火光，被打的敵人沒看到你時只知道大概的方向。敵人倒地有聲音，旁邊的同伴會過來看。');
  p('榴彈發射器：左鍵射出 40mm 榴彈，飛向準心（最遠 28 格），撞到人、牆或飛到準心就爆（4.5 格）。飛不到 3 格就撞到東西是啞彈，不會爆。自己也會被炸到，安全屋裡不能開。');

  h('和朋友一起');
  p(`合作模式：打到隊友傷害減半；生命歸零先倒地 ${DOWNED.time} 秒，隊友站在旁邊按住 E ${DOWNED.revive} 秒扶起來。死掉或撤離之後可以觀戰。`);
  p('滑鼠中鍵：標記。點一下標記準星指的地方；按住跳出選單，往左「什麼？」、往下「需要支援」、往右「小心」、往上「有好東西」。合作的隊友看得到（地上、畫面邊緣、小地圖），各自為戰只有自己看得到。搶劫模式、殭屍模式點一下的時候準星對著看得到的敵人，就標記這個敵人 10 秒：紅圈、頭上紅色三角形，全隊隔著牆、小地圖都看得到。');

  h('搶劫模式');
  p(`像 Payday：2～4 個人一起搶銀樓、銀行、百貨公司、公司大樓、運鈔車、警察局，把贓款袋搬上逃亡車。和主遊戲完全分開：錢叫贓款、另外存；開始之後「選擇模式」選搶劫，搶劫畫面的「搶劫準備」選職業、用贓款買槍和防彈衣（買了就是你的，死了也不會掉），身上的裝備帶不進去。子彈任務給（每把槍彈匣 × ${HEIST.mags}，警察死了有機會掉子彈盒）。隊友看得到的地方你也看得到（隊友的視野共享）。`);
  p(`流程：在逃亡車旁邊出生，一開始沒戴面具（只是客人，可以進去看看）。按 M 戴上面具（${STEALTH.mask} 秒）才能開槍、丟東西、放部署物、碰搶劫的東西。警報響了警察幾秒後到，接著一波一波突擊、中間喘息。銀樓：打破珠寶櫃（按住 E，一櫃一袋）、鑽開後面的保險櫃。銀行：經理辦公室拿門禁卡 → 開金庫走廊的門禁門 → 金庫門裝鑽頭（按住 E），卡住了要按住 E 修。百貨公司：精品區的架子（按住 E，一架一袋名牌包）、珠寶櫃、現金室的保險櫃。公司大樓：門禁卡開機房的門，伺服器裝駭客程式（很安靜，會斷線，按住 E 重新連線）打開資料室搬硬碟，CEO 辦公室的保險櫃。運鈔車：路上停了 ${HEIST_LAYOUTS.heist_truck.truckN[0]}～${HEIST_LAYOUTS.heist_truck.truckN[1]} 台運鈔車，每台旁邊 2 個保全，後門裝鑽頭鑽開（錢袋，有的還有金條；運鈔車旁邊是員工區）。警察局：門禁卡開證物室，證物櫃按住 E 一櫃一櫃打開（證物、空的，其中一櫃是值 ${BAGS.file.value.toLocaleString()} 的關鍵證物：檔案室的電腦按住 E 查得到是哪一櫃），槍械室的武器箱很重，局長辦公室有保險櫃；值班的是警察，警報響了 ${HEIST_LAYOUTS.heist_police.alarm} 秒警察就到。搬夠了（銀樓 ${HEIST_LAYOUTS.heist_jewelry.minBags} 袋、銀行 ${HEIST_LAYOUTS.heist_bank.minBags} 袋、百貨公司 ${HEIST_LAYOUTS.heist_mall.minBags} 袋、公司大樓 ${HEIST_LAYOUTS.heist_tower.minBags} 袋、運鈔車 ${HEIST_LAYOUTS.heist_truck.minBags} 袋、警察局 ${HEIST_LAYOUTS.heist_police.minBags} 袋），站著的人都在車旁邊 ${HEIST.escapeHold} 秒就出發。`);
  p(`潛入（不響警報）：保全、平民、監視器只注意可疑的人（戴了面具、背著袋子），看到了頭上的 ？ 會慢慢變滿（左上角「被發現」）：亮的地方 5 格大約 2 秒、10 格大約 3.5 秒，蹲著、站著不動比較慢。警報會響：保全發現你、監視器拍到你一陣子、平民跑去報警（尖叫後 ${STEALTH.call} 秒，或跑出去）、聽到沒消音的槍聲、爆炸、保全或平民看到屍體、打壞 ${STEALTH.broken} 台監視器。平民：按住 E 綁起來就不會報警（殺了每個扣 ${Math.round(STEALTH.civPenalty * 100)}% 的錢）。保全死了呼叫器會響，${STEALTH.pager} 秒內到屍體旁邊按住 E 回（一局最多 ${STEALTH.pagers} 次）。保全室的電腦按住 E，監視器整局重播畫面（看不到你們）。銀行：把經理綁起來、按住 E 問出金庫密碼，就不用鑽（很安靜）。打破玻璃、裝鑽頭很大聲：聽到的人會來看、平民會跑。干擾器開著：監視器看不到、呼叫器的時間不會走、平民打不了電話。沒響警報就撤離：錢多 ${Math.round(STEALTH.bonus * 100)}%、經驗多 ${STEALTH.xp}。`);
  p(`暗處、巡邏（0.74）：後巷、小路、卸貨區這些地方是暗的（藍藍的，左上角寫「在暗處」）：保全、平民、監視器看不到你，除非貼身 ${STEALTH.dark} 格內、或被保全的手電筒照到（面前 ${STEALTH.torch.range} 格的黃光）。看不到的地方只聽得到聲音：站著走路、跑步會被聽到，蹲著走、蹲著慢慢開門關門很小聲。保全照固定的路線巡邏，每一個點停幾秒左右看，有的會走到後巷、倉庫這些沒人的地方：看幾圈抓到規律，等他落單再從背後下手（中鍵標記，隔著牆看得到他走到哪）。保全室有一個看監視器的保全，背對著員工區的後門：後門鎖著，戴面具按住 E ${STEALTH.pick} 秒撬開（沒有聲音）；他倒了監視器就沒人看（拍到、打壞都不會響），但一樣會有呼叫器要回。沒戴面具走進員工區：保全發現了會走過來，被抓到就請你出去（${STEALTH.escort.grace} 秒內離開，不會響），被請出去過一次，第二次就算可疑；被抓到之前跑出去就沒事。監視器拍到沒戴面具的人在員工區，保全室會叫保全過來看。`);
  p(`屍體、制伏（0.75）：每個人帶 ${STEALTH.bodyBags} 個屍袋，戴面具在屍體旁邊按住 E ${STEALTH.bag} 秒裝進去，背著走（很重、不能跑），丟進後巷的垃圾子母車（按住 E）、逃亡車就藏好了；屍體、放在地上的屍袋被保全、平民看到就響（暗處看不到）。從保全背後（他看不到的地方）按住 E ${STEALTH.subdue} 秒制伏、綁起來：不會有呼叫器，他也不會動、不會看，但被別的保全、平民看到一樣會響；按到一半放開，他會轉過來打你。看監視器的保全綁起來，監視器一樣沒人看。`);
  p(`贓款袋：E 背起來，走到車旁邊就搬上車；G 丟出去（櫃台、花台、沙包飛得過去）。${Object.values(BAGS).map((b) => `${b.name} ${b.value.toLocaleString()} 元`).join('、')}；金條、武器箱很重，背著不能跑、丟不遠。每個人都分到搬上車的全部；大家都上了車（沒有人被抓）多 ${Math.round(HEIST.allOut * 100)}%。結算畫面寫錢怎麼算的，還有每個人打倒幾個警察、搬了幾袋、倒地、被抓、扶人幾次。`);
  p(`周旋：大廳有花台、大理石櫃台（擋子彈、看得穿：躲在後面往外打子彈飛得過去，對面打過來被擋住；袋子丟得過去；蹲在後面遠處的人看不到你）和柱子（擋視線）。大樓兩邊有側門，對街的小店前門在大街、側門通巷子，可以繞一圈甩開警察。窗戶被子彈、手榴彈打破之後翻得過去（大約 ${(1 / CLIMB.speed).toFixed(1)} 秒，背著袋子 ${(1 / (CLIMB.speed * CLIMB.bag)).toFixed(1)} 秒，不能跑；打破玻璃很大聲），警察也會翻。`);
  p(`生命：被打到先扣藍色的護甲條，${HEIST.regenDelay} 秒沒被打到就回滿；血不會自己回（急救包 H、醫療包）。倒地之後還可以用手槍開槍；倒地 ${HEIST.downs} 次之後再倒就直接被捕（醫療包會把次數歸零）。沒有隊友站著的時候倒地，H 用急救包自己爬起來。被捕的人下一次喘息的時候回來（在隊友旁邊）；大家都被捕就失敗。`);
  p(`警察架槍：一般警察看不到你就不追，停下來對著你消失的地方、你會走出來的門口轉角架槍（從他瞄著的地方冒出來，他馬上就開槍：換個地方出去），還會喊話叫你出來。全場的警察 ${PUSH.wait[0]} 秒（難度越高越短）都沒看到人，就有一部分推進（特警、重裝特警先，先丟閃光彈），一直沒人出來就推得越來越多。特殊警察一直衝。`);
  p(`投擲物：手榴彈 ${HEIST.grenades} 顆照樣帶，「搶劫準備」的投擲物欄再選一種（煙霧彈 F、閃光彈 V、汽油彈 X，用贓款買）。每次喘息每一種補 1 個，彈藥包每用一次也補 1 個（最多補到帶的數量）；特警還沒丟出去的閃光彈，打倒他就掉在地上，走過去撿。`);
  p(`特殊警察（第 2、3 波開始，難度越高越早、越多）：盾牌特警（正面打來的子彈都擋掉，穿甲 ${SHIELD.pen} 以上才打得穿：繞到旁邊、後面打，或用手榴彈）、電擊特警（${TASER.range} 格內舉起電擊槍，嗶嗶聲；被電到不能走、護甲一直掉，${TASER.hold} 秒後倒地：隊友打倒他、閃光彈閃到他，或躲到他看不到的地方）、隱形人（黑衣綠色夜視鏡，腳步很輕、不說話，悄悄靠近，${CLOAKER.charge} 格內衝過來一腳把你踢倒：聽到電流的嗡嗡聲就轉身）、推土機（600 生命、5 級防爆裝甲加面罩，走得慢但很痛：集中火力、穿甲高的槍、手榴彈）。`);
  p(`人質：警報響了以後，趴著的平民也可以按住 E 綁起來當人質。手上每個人質讓喘息多 ${HOSTAGE.bonus} 秒（最多 ${HOSTAGE.max} 秒）；有隊友被抓的時候，對人質按住 E ${HOSTAGE.trade} 秒就能換他回來（馬上，在你旁邊）。`);
  p(`難度：${DIFFS.map((d) => `${d.name}（警察的傷害 ×${d.copDmg}、錢 ×${d.pay}、經驗 ×${d.xp}${d.level ? `，${d.level} 級` : ''}）`).join('、')}。越難警察越多、越多血、來得越快、特殊警察越早來，潛入也越容易被發現。伺服器的房間是房長在大廳選，單人在搶劫畫面選。`);
  p(`職業（B 放部署物，一局一個）：${CLASS_IDS.map((id) => `${CLASSES[id].name}：${DEPLOYS[CLASSES[id].dep].name}，${CLASSES[id].passive}`).join('；')}。`);
  p(`哨戒砲塔：子彈打完不會消失，站在旁邊按住 E 用手上那把槍的備用子彈補（一發換一發，霰彈一發換 ${DEPLOYS.sentry.shell} 發）；部署物放完了，站在自己的砲塔旁邊按 B 收回來（子彈跟著），換個地方再放。警察會打砲塔（${DEPLOYS.sentry.hp} 生命），打壞了停下來，按住 E ${DEPLOYS.sentry.fix} 秒修好。`);
  p(`等級、技能樹：每一場拿經驗值（搬上車一袋 ${XP.bag}、撐過一波 ${XP.wave}、成功再多 ${Math.min(...Object.values(XP.win))}～${Math.max(...Object.values(XP.win))}、沒響警報再多 ${STEALTH.xp}），一級 1 個技能點（最高 ${MAX_LEVEL} 級）。四棵技能樹（指揮官、執法者、技術員、幽靈）點數可以點任何一棵：每棵 3 層、每個技能基本、精通兩級，第 2 層要這棵樹先點 ${TIER_NEED[1]} 點、第 3 層 ${TIER_NEED[2]} 點；學一級要點數加贓款，重置技能錢全退。越好的槍、防彈衣要越高的等級才買得到。`);
  return box;
}
