// 選單裡的「按鍵」：按一下動作旁邊的鍵，再按想用的鍵。還有把網頁裡寫死的操作說明換成現在的鍵
import { DEFAULTS, GROUPS, K, changed, keyOf, labelOf, nameOfCode, rebind, same, setBinds } from './fkeys.js';

const make = (tag, cls = '', text = '') => Object.assign(document.createElement(tag), { className: cls, textContent: text });

// 操作說明：記住本來的字，每次都從本來的字換
export function relabel(root) {
  root.words ??= (() => {
    const list = [];
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
      const node = walk.currentNode;
      const kbd = node.parentElement.tagName === 'KBD';
      if (kbd && node.data === '8' && list.at(-1)?.data === '～') { // 4～8 是一整段：後面兩個收起來
        list.pop();
        const first = list.pop();
        Object.assign(first, { data: '4～8', rest: [node.previousSibling, node.parentElement.previousSibling, node.parentElement] });
        list.push(first);
      } else list.push({ node, data: node.data, kbd });
    }
    return list;
  })();
  for (const { node, data, kbd, rest } of root.words) {
    const text = kbd && /^\d$/.test(data) ? K(`[${data}]`).slice(1, -1) : K(node.parentElement.dataset.key ? `{${node.parentElement.dataset.key}}` : data);
    if (rest) for (const q of rest) q && (q.nodeType === 3 ? (q.data = '') : (q.hidden = true));
    if (node.data !== text) node.data = text;
  }
}

export class KeyMenu {
  // onChange：改好了（存起來、把畫面上的字換掉）
  constructor(root, onChange) {
    Object.assign(this, { root, onChange, wait: null, btns: {} });
    for (const [title, list] of GROUPS) {
      const box = make('div', 'bind-box');
      box.append(make('h3', '', title));
      for (const [id, name] of list) {
        const row = make('div', 'bind');
        const b = make('button');
        b.type = 'button';
        b.addEventListener('click', () => this.ask(id));
        row.append(make('span', '', name), b);
        box.append(row);
        this.btns[id] = b;
      }
      root.append(box);
    }
    this.note = make('p');
    this.note.setAttribute('role', 'status');
    this.back = make('button', 'small', '全部改回原本的');
    this.back.type = 'button';
    this.back.addEventListener('click', () => {
      setBinds({});
      this.done('全部改回原本的按鍵了');
    });
    root.append(this.note, this.back);
    // 等著按的時候，鍵盤、滑鼠都先到這裡，別的地方收不到
    addEventListener('keydown', (e) => {
      if (!this.wait) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.repeat) return;
      if (e.code === 'Escape') this.stop('沒有改');
      else this.take(e.code);
    }, true);
    addEventListener('mousedown', (e) => {
      if (!this.wait) return;
      const on = this.btns[this.wait].contains(e.target);
      if (e.button === 0 && !on) return this.stop('沒有改'); // 點別的地方：不改了
      e.preventDefault();
      e.stopImmediatePropagation();
      this.ate = true; // 後面跟著的 click、右鍵選單、上一頁都不算
      this.take(`Mouse${e.button}`);
    }, true);
    for (const k of ['mouseup', 'click', 'auxclick']) {
      addEventListener(k, (e) => {
        if (!this.ate) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        if (k === 'mouseup') setTimeout(() => (this.ate = false), 0);
      }, true);
    }
    this.draw();
  }
  ask(id) {
    this.wait = id;
    this.draw(`「${labelOf(id)}」要用哪個鍵？按鍵盤或滑鼠的鍵，Esc 不改。要用左鍵就點這個按鈕`);
  }
  stop(text = '') {
    this.wait = null;
    this.draw(text);
  }
  take(code) {
    const id = this.wait;
    const { bad, swap } = rebind(id, code);
    if (bad) return this.draw(bad); // 繼續等
    const full = same(code) === 'ControlLeft' ? '。用 Ctrl 的時候，開始玩會自動進全螢幕；離開全螢幕就會暫停' : '';
    this.done((swap ? `「${labelOf(id)}」改成 ${keyOf(id)}。那個鍵本來是「${labelOf(swap)}」，兩個對調了，現在是 ${keyOf(swap)}` : `「${labelOf(id)}」現在是 ${keyOf(id)}`) + full);
  }
  done(text) {
    this.stop(text);
    this.onChange();
  }
  draw(text = '') {
    const mine = changed();
    for (const [id, b] of Object.entries(this.btns)) {
      const on = this.wait === id;
      b.textContent = on ? '按一個鍵…' : keyOf(id);
      b.className = on ? 'wait' : mine[id] ? 'mine' : '';
      b.setAttribute('aria-label', `${labelOf(id)}：${on ? '按一個鍵' : keyOf(id)}`);
      b.title = mine[id] ? `原本是 ${nameOfCode(DEFAULTS[id])}` : '';
    }
    this.note.textContent = text;
    this.back.hidden = !Object.keys(mine).length;
  }
}
