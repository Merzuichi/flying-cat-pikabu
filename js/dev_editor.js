// Редактор уровней для режима разработчика (?dev=1 → DEV → «Редактор уровня»).
// Уровень рисуется настоящим рендером игры (Game.render), поверх — сетка, маркеры объектов и коллайдеры ловушек.
// Правки сразу попадают в игру (кнопка «Играть»), черновик хранится в localStorage,
// «Сохранить в проект» пишет game/js/levels_custom.js через tools/dev_server.py.
(function () {
  const LS = 'cat_dev_levels';
  const SPEED = 10;                       // скорость кота (game.js, P._speed) — для режима времени «по коту»
  const ORTHO = 4.875, MIN_W = 16.8;      // как в game.js: видимая высота и минимальная ширина мира
  const GROUND = -3.49, CEIL = 5.13;
  const clone = o => JSON.parse(JSON.stringify(o));
  const r2 = v => Math.round(v * 100) / 100;
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  const KINDS = {
    hz: { name: 'Ловушка', color: '#ff4d6d' },
    c: { name: 'Монета', color: '#ffd34d', fields: ['x', 'y'] },
    st: { name: 'Звезда', color: '#fff27a', fields: ['x', 'y'] },
    cp: { name: 'Чекпоинт', color: '#7ad0ff' },
    sp: { name: 'Ускоритель', color: '#5fe3d0', fields: ['x от', 'x до', 'множитель', 'y стрелок'] },
    fl: { name: 'Пол (вершина)', color: '#ffb057', fields: ['x', 'y'] },
    ce: { name: 'Потолок (вершина)', color: '#8fb4ff', fields: ['x', 'y'] },
    b: { name: 'Блок', color: '#7fd16b', fields: ['x', 'y'] },
    s: { name: 'Шип-блок', color: '#ff8f8f', fields: ['x', 'y', 'вниз (1/0)'] },
    m: { name: 'Движущиеся блоки', color: '#b38cff', fields: ['x', 'y', 'ширина', 'высота', 'амплитуда', 'период', 'фаза'] },
    portal: { name: 'Портал (финиш)', color: '#e08cff' },
  };
  const HZ_NAMES = { spikes: 'Шипы', saw: 'Пила', mine: 'Мина', pend: 'Маятник', bar: 'Вертушка', crusher: 'Пресс',
    pole: 'Шип-столб', piston: 'Поршень', blade: 'Клинок', ball: 'Шар' };
  const TOOLS = [
    ['select', '✋', 'Выбор / перенос (V)'], ['hz', '☠', 'Ловушка (H)'], ['c', '●', 'Монета (C)'], ['st', '★', 'Звезда (S)'],
    ['cp', '⚑', 'Чекпоинт'], ['sp', '»', 'Ускоритель'], ['fl', '⌄', 'Точка пола (F)'], ['ce', '⌃', 'Точка потолка (G)'],
    ['b', '■', 'Блок (B)'], ['s', '▲', 'Шип-блок'], ['sH', '▼', 'Шип-блок сверху'], ['m', '⇕', 'Движущийся блок'], ['portal', '◎', 'Портал'],
  ];
  const HOTKEYS = { KeyV: 'select', KeyH: 'hz', KeyC: 'c', KeyS: 'st', KeyF: 'fl', KeyG: 'ce', KeyB: 'b' };

  /** Образец каждой ловушки — первый встреченный в уровнях (с ним новые ловушки сразу «рабочие»). */
  function hazardTemplates() {
    const out = {};
    for (const row of window.LEVELS_COMPACT || []) for (const lv of row) for (const h of (lv && lv.hz) || []) if (!out[h.t]) out[h.t] = clone(h);
    return out;
  }
  function pointInPoly(x, y, pts) {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i], [xj, yj] = pts[j];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }

  const E = window.LevelEditor = {
    active: false, ci: 0, li: 0, lv: null, sel: null, hover: null, tool: 'select', hzType: 'saw',
    cam: { x: 8, zoom: 1 }, snap: 0.5, timeMode: 'anim', showCols: true, undo: [], redo: [],

    // ------------------------------------------------------------ хранилище --
    loadMap() {
      if (this.map) return;
      let m = null;
      try { const d = localStorage.getItem(LS); if (d) m = JSON.parse(d); } catch (e) { /* нет хранилища */ }
      this.map = m || clone(window.LEVELS_CUSTOM || {});
    },
    saveDraft() {
      clearTimeout(this._draftT);
      this._draftT = setTimeout(() => { try { localStorage.setItem(LS, JSON.stringify(this.map)); } catch (e) { /* нет хранилища */ } }, 250);
    },
    key() { return this.ci + '-' + this.li; },
    /** Уровень изменён относительно файла levels_custom.js (ещё не сохранён в проект). */
    unsaved(key = this.key()) { return JSON.stringify(this.map[key] || null) !== JSON.stringify((window.LEVELS_CUSTOM || {})[key] || null); },

    // -------------------------------------------------------------- открыть --
    open(ci, li) {
      this.loadMap();
      this.build();
      if (!this.templates) this.templates = hazardTemplates();
      UI.inGame = false;
      Tutorial.end();
      Sound.stopAll();
      UI.closePanels();
      ['menu', 'menuBg', 'hud', 'tapHint', 'result'].forEach(id => document.getElementById(id).classList.add('hidden'));
      document.getElementById('game').classList.remove('hidden');
      const back = document.getElementById('devEdBack'); if (back) back.style.display = 'none';
      const devBtn = document.getElementById('devBtn'); if (devBtn) devBtn.style.display = 'none';
      this.root.style.display = 'block';
      this.active = true;
      this.game = UI.game;
      this.game.model.draw = () => {};      // кота в редакторе не рисуем
      const same = this.lv && this.ci === ci && this.li === li;
      if (!same) this.loadLevel(ci, li); else this.rebuild();
      this.last = performance.now();
      requestAnimationFrame(t => this.frame(t));
    },
    close(toMenu = true) {
      this.active = false;
      this.root.style.display = 'none';
      delete this.game.model.draw;
      this.game.resize();
      const devBtn = document.getElementById('devBtn'); if (devBtn) devBtn.style.display = '';
      if (toMenu) UI.showMenu();
    },
    loadLevel(ci, li) {
      const cats = GAME_DATA.categories;
      ci = Math.max(0, Math.min(cats.length - 1, ci));
      li = Math.max(0, Math.min(window.LEVELS_COMPACT[ci].length - 1, li));
      this.ci = ci; this.li = li;
      this.lv = clone(window.LEVELS_COMPACT[ci][li]);
      for (const k of ['b', 's', 'm', 'c', 'st', 'hz', 'cp', 'sp']) if (!this.lv[k]) this.lv[k] = [];
      this.sel = null; this.hover = null; this.undo = []; this.redo = [];
      this.cam.x = 8;
      this.rebuild();
      this.refreshBar(); this.refreshProps();
    },

    // ----------------------------------------------------------- изменения --
    snapshot() { this.undo.push(JSON.stringify(this.lv)); if (this.undo.length > 150) this.undo.shift(); this.redo = []; },
    doUndo(redo) {
      const from = redo ? this.redo : this.undo, to = redo ? this.undo : this.redo;
      if (!from.length) return;
      to.push(JSON.stringify(this.lv));
      this.lv = JSON.parse(from.pop());
      this.sel = null;
      this.commit();
    },
    /** Применить правку: уровень пересобирается, игра видит его сразу, черновик сохраняется. */
    commit() {
      const key = this.key(), rows = window.LEVELS_COMPACT;
      if (!(key in window.LEVELS_BASE)) window.LEVELS_BASE[key] = rows[this.ci][this.li];
      rows[this.ci][this.li] = clone(this.lv);
      this.map[key] = clone(this.lv);
      this.saveDraft();
      this.rebuild();
      this.refreshBar(); this.refreshProps();
    },
    rebuild() {
      const built = window.buildLevelCompact(clone(this.lv));
      GAME_DATA.categories[this.ci].levels[this.li] = built;
      this.game.load(this.ci, this.li, built);
      this.game.tPlay = 0;
    },
    resetLevel() {
      const key = this.key();
      if (!(key in this.map) && !(key in window.LEVELS_BASE)) { this.toast('Уровень не менялся'); return; }
      this.snapshot();
      const base = window.LEVELS_BASE[key] || window.LEVELS_COMPACT[this.ci][this.li];
      this.lv = clone(base);
      window.LEVELS_COMPACT[this.ci][this.li] = base;
      delete this.map[key];
      this.saveDraft();
      this.sel = null;
      this.rebuild(); this.refreshBar(); this.refreshProps();
      this.toast('Уровень возвращён к сгенерированному. «Сохранить в проект», чтобы убрать его и из файла.');
    },

    // ------------------------------------------------------- сохранение --
    fileText() {
      const keys = Object.keys(this.map).sort((a, b) => { const [a1, a2] = a.split('-').map(Number), [b1, b2] = b.split('-').map(Number); return a1 - b1 || a2 - b2; });
      return '// Уровни, изменённые в редакторе (адрес с ?dev=1 → кнопка DEV → «Редактор уровня»).\n' +
        '// Перекрывают сгенерированные levels_traps.js; ключ — «мир-уровень» с нуля. Файл пишет tools/dev_server.py.\n' +
        'window.LEVELS_CUSTOM = {' + (keys.length ? '\n' + keys.map(k => '  ' + JSON.stringify(k) + ': ' + JSON.stringify(this.map[k])).join(',\n') + '\n' : '') + '};\n';
    },
    async saveProject() {
      try {
        const r = await fetch('/__dev/levels', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(this.map) });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        window.LEVELS_CUSTOM = clone(this.map);
        try { localStorage.removeItem(LS); } catch (e) { /* нет хранилища */ }
        this.refreshBar();
        this.toast('Сохранено в game/js/levels_custom.js (' + Object.keys(this.map).length + ' ур.)');
      } catch (e) {
        this.download();
        this.toast('Сервер не принимает запись (запусти python tools/dev_server.py). Файл скачан — положи его в game/js/.', 6000);
      }
    },
    download() {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([this.fileText()], { type: 'text/javascript' }));
      a.download = 'levels_custom.js';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    },
    copyJSON() {
      const txt = JSON.stringify(this.lv);
      (navigator.clipboard ? navigator.clipboard.writeText(txt) : Promise.reject()).then(() => this.toast('JSON уровня скопирован'), () => {
        const ta = this.root.querySelector('#edJson'); if (ta) { ta.value = txt; ta.select(); }
        this.toast('Не удалось скопировать — JSON в поле справа');
      });
    },

    // -------------------------------------------------------------- игра --
    play(fromCam) {
      const ci = this.ci, li = this.li, x = this.cam.x;
      this.close(false);
      UI.startLevel(ci, li);
      if (fromCam && x > 2) {
        const g = UI.game, fl = g.fl ? Hazards.profileAt(g.fl, x) : GROUND, ce = g.ce ? Hazards.profileAt(g.ce, x) : CEIL;
        g.checkpoint = { x, y: Math.min(ce - 1, fl + 1.2), t: x / SPEED, coins: g.coins.map(() => false), stars: g.stars.map(() => false), runCoins: 0, runStars: 0 };
        g.respawnAtCheckpoint();
      }
      this.showBack();
    },
    showBack() {
      let b = document.getElementById('devEdBack');
      if (!b) {
        b = document.createElement('button');
        b.id = 'devEdBack'; b.textContent = '✎ В редактор';
        b.onclick = () => this.open(this.ci, this.li);
        document.getElementById('app').appendChild(b);
      }
      b.style.display = 'block';
    },

    // ------------------------------------------------------ объекты уровня --
    items() {
      const lv = this.lv, out = [];
      for (const k of ['fl', 'ce', 'sp', 'b', 's', 'm', 'c', 'st']) (lv[k] || []).forEach(ref => out.push({ k, ref }));
      (lv.hz || []).forEach(ref => out.push({ k: 'hz', ref }));
      (lv.cp || []).forEach((x, i) => out.push({ k: 'cp', i }));
      out.push({ k: 'portal' });
      return out;
    },
    same(a, b) { return !!a && !!b && a.k === b.k && (a.ref ? a.ref === b.ref : a.i === b.i); },
    floorAt(x) { return this.lv.fl ? Hazards.profileAt(this.lv.fl, x) : GROUND; },
    ceilAt(x) { return this.lv.ce ? Hazards.profileAt(this.lv.ce, x) : CEIL; },
    pos(it) {
      const lv = this.lv;
      switch (it.k) {
        case 'portal': return [lv.p, lv.py != null ? lv.py : 1.07];
        case 'cp': { const x = lv.cp[it.i]; return [x, (this.floorAt(x) + this.ceilAt(x)) / 2]; }
        case 'hz': return [it.ref.x, it.ref.y != null ? it.ref.y : (it.ref.top != null ? it.ref.top : 0)];
        case 'sp': return [it.ref[0], it.ref[3] != null ? it.ref[3] : 0.6];
        default: return [it.ref[0], it.ref[1]];
      }
    },
    setPos(it, x, y) {
      x = r2(x); y = r2(y);
      const lv = this.lv;
      switch (it.k) {
        case 'portal': lv.p = x; lv.py = y; break;
        case 'cp': lv.cp[it.i] = x; break;
        case 'hz': it.ref.x = x; if ('y' in it.ref || !('top' in it.ref)) it.ref.y = y; else it.ref.top = y; break;
        case 'sp': { const w = it.ref[1] - it.ref[0]; it.ref[0] = x; it.ref[1] = r2(x + w); it.ref[3] = y; break; }
        default: it.ref[0] = x; it.ref[1] = y;
      }
      if (it.k === 'fl' || it.k === 'ce') lv[it.k].sort((a, b) => a[0] - b[0]);
    },
    remove(it) {
      const lv = this.lv;
      if (it.k === 'portal') { this.toast('Портал удалить нельзя — перенеси его'); return false; }
      if (it.k === 'cp') lv.cp.splice(it.i, 1);
      else {
        const arr = lv[it.k], i = arr.indexOf(it.ref);
        if ((it.k === 'fl' || it.k === 'ce') && arr.length <= 2) { this.toast('У пола/потолка должно остаться 2 точки'); return false; }
        if (i >= 0) arr.splice(i, 1);
      }
      return true;
    },
    duplicate(it) {
      if (!it || it.k === 'portal' || it.k === 'cp') return null;
      const ref = clone(it.ref), arr = this.lv[it.k];
      if (it.k === 'sp') { const w = ref[1] - ref[0]; ref[0] = r2(ref[0] + w + 2); ref[1] = r2(ref[0] + w); }
      else if (it.k === 'hz') ref.x = r2(ref.x + 3);
      else ref[0] = r2(ref[0] + (it.k === 'fl' || it.k === 'ce' ? 1 : 2));
      arr.push(ref);
      if (it.k === 'fl' || it.k === 'ce') arr.sort((a, b) => a[0] - b[0]);
      return { k: it.k, ref };
    },
    /** Новый объект инструментом в точке (x, y). */
    add(tool, x, y) {
      const lv = this.lv;
      switch (tool) {
        case 'c': case 'st': { const ref = [x, y]; lv[tool].push(ref); return { k: tool, ref }; }
        case 'b': { const ref = [Math.round(x), Math.round(y)]; lv.b.push(ref); return { k: 'b', ref }; }
        case 's': case 'sH': { const ref = [Math.round(x), Math.round(y), tool === 'sH' ? 1 : 0]; lv.s.push(ref); return { k: 's', ref }; }
        case 'm': { const ref = [Math.round(x), Math.round(y), 1, 2, 1.5, 2, 0]; lv.m.push(ref); return { k: 'm', ref }; }
        case 'sp': { const ref = [x, r2(x + 14), 1.35, y]; lv.sp.push(ref); return { k: 'sp', ref }; }
        case 'cp': lv.cp.push(x); lv.cp.sort((a, b) => a - b); return { k: 'cp', i: lv.cp.indexOf(x) };
        case 'fl': case 'ce': {
          if (!lv[tool]) { const y0 = tool === 'fl' ? GROUND : CEIL; lv[tool] = [[-30, y0], [r2(lv.p + 10), y0]]; }
          const ref = [x, y]; lv[tool].push(ref); lv[tool].sort((a, b) => a[0] - b[0]); return { k: tool, ref };
        }
        case 'portal': lv.p = x; lv.py = y; return { k: 'portal' };
        case 'hz': {
          const tpl = this.templates[this.hzType];
          const ref = Object.assign(tpl ? clone(tpl) : { t: this.hzType }, { x });
          if ('top' in ref && !('y' in ref)) ref.top = r2(this.ceilAt(x) - 0.3);
          else if (ref.t === 'spikes') ref.y = r2(y > (this.floorAt(x) + this.ceilAt(x)) / 2 ? this.ceilAt(x) : this.floorAt(x));
          else ref.y = y;
          if (ref.t === 'spikes') ref.ang = ref.y === r2(this.ceilAt(x)) ? 180 : 0;
          lv.hz.push(ref);
          return { k: 'hz', ref };
        }
      }
      return null;
    },

    // ------------------------------------------------------------ интерфейс --
    build() {
      if (this.root) return;
      const css = document.createElement('style');
      css.textContent = `
        #devEd{position:fixed;inset:0;z-index:98;display:none;pointer-events:none;font:12px/1.3 system-ui,sans-serif;color:#fff}
        #devEd canvas{position:fixed;pointer-events:auto;touch-action:none}
        #devEd .pan{position:absolute;pointer-events:auto;background:rgba(24,18,36,.88);border-radius:10px;box-shadow:0 2px 10px rgba(0,0,0,.35)}
        #devEd button,#devEd select,#devEd input,#devEd textarea{font:inherit;color:#fff;background:#3a2f55;border:1px solid #5b4b85;border-radius:6px;padding:3px 6px}
        #devEd button{cursor:pointer;background:#6a5acd;border:0;font-weight:700}
        #devEd button:hover{filter:brightness(1.15)}
        #devEd button.on{background:#f4a300;color:#222}
        #devEd button.g{background:#2f8f5b} #devEd button.r{background:#b8323f} #devEd button.d{background:#463a66}
        #edTop{left:6px;right:6px;top:6px;padding:5px;display:flex;flex-wrap:wrap;gap:4px;align-items:center}
        #edTop .sp{flex:1}
        #edTop .st{opacity:.85;white-space:nowrap}
        #edTop .dirty{color:#ffcf5a;font-weight:700}
        #edTools{left:6px;top:52px;padding:5px;display:flex;flex-direction:column;gap:3px;width:42px}
        #edTools button{width:32px;height:30px;padding:0;font-size:16px}
        #edProps{right:6px;top:52px;width:250px;max-height:calc(100% - 64px);overflow:auto;padding:8px}
        #edProps h4{margin:0 0 6px;font-size:13px;color:#ffe9a8}
        #edProps label{display:flex;align-items:center;gap:6px;margin:3px 0}
        #edProps label span{width:92px;opacity:.85;flex:none}
        #edProps label input[type=number],#edProps label input[type=text]{flex:1;min-width:0}
        #edProps .row{display:flex;flex-wrap:wrap;gap:4px;margin:6px 0}
        #edProps textarea{width:100%;box-sizing:border-box;height:90px;font:11px monospace;resize:vertical}
        #edProps .help{opacity:.75;font-size:11px;margin-top:8px}
        #edProps .help b{color:#ffe9a8}
        #edToast{left:50%;bottom:14px;transform:translateX(-50%);padding:7px 12px;display:none;max-width:80%;text-align:center}
        #devEdBack{position:fixed;right:8px;bottom:8px;z-index:99;display:none;font:700 13px sans-serif;color:#fff;background:rgba(200,40,80,.92);border:0;border-radius:10px;padding:6px 12px;cursor:pointer}`;
      document.head.appendChild(css);
      const root = this.root = document.createElement('div');
      root.id = 'devEd'; root.className = 'dev-ed';
      root.innerHTML = `<canvas id="edCv"></canvas>
        <div class="pan" id="edTop"></div>
        <div class="pan" id="edTools">${TOOLS.map(([id, ic, tip]) => `<button data-tool="${id}" title="${tip}">${ic}</button>`).join('')}</div>
        <div class="pan dev-scroll" id="edProps"></div>
        <div class="pan" id="edToast"></div>`;
      document.getElementById('app').appendChild(root);
      this.cv = root.querySelector('#edCv');
      this.ctx = this.cv.getContext('2d');
      root.querySelector('#edTools').onclick = e => { const b = e.target.closest('button'); if (b) this.setTool(b.dataset.tool); };
      this.bindCanvas();
      window.addEventListener('keydown', e => this.onKey(e));
    },
    setTool(t) {
      this.tool = t;
      this.root.querySelectorAll('#edTools button').forEach(b => b.classList.toggle('on', b.dataset.tool === t));
      if (t === 'hz') this.refreshProps();
    },
    toast(msg, ms = 2600) {
      const el = this.root.querySelector('#edToast');
      el.textContent = msg; el.style.display = 'block';
      clearTimeout(this._toastT); this._toastT = setTimeout(() => { el.style.display = 'none'; }, ms);
    },
    refreshBar() {
      const cats = GAME_DATA.categories, rows = window.LEVELS_COMPACT, key = this.key();
      const changed = Object.keys(this.map).filter(k => this.unsaved(k)).length;
      const top = this.root.querySelector('#edTop');
      top.innerHTML =
        `<select id="edCat">${cats.map((c, i) => `<option value="${i}"${i === this.ci ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select>` +
        `<button class="d" data-a="prev" title="Предыдущий уровень">◀</button>` +
        `<select id="edLv">${rows[this.ci].map((_, i) => `<option value="${i}"${i === this.li ? ' selected' : ''}>Уровень ${i + 1}${this.map[this.ci + '-' + i] ? ' ✎' : ''}</option>`).join('')}</select>` +
        `<button class="d" data-a="next" title="Следующий уровень">▶</button>` +
        `<button class="g" data-a="play" title="Играть с начала (P)">▶ Играть</button>` +
        `<button class="g" data-a="playCam" title="Играть с позиции камеры (Shift+P)">▶ Отсюда</button>` +
        `<button class="d" data-a="undo" title="Ctrl+Z">↶</button><button class="d" data-a="redo" title="Ctrl+Y">↷</button>` +
        `<label class="st">Сетка <select id="edSnap">${[0, 0.25, 0.5, 1].map(v => `<option value="${v}"${v === this.snap ? ' selected' : ''}>${v || 'нет'}</option>`).join('')}</select></label>` +
        `<label class="st">Время <select id="edTime"><option value="anim">анимация</option><option value="cat">как у кота</option><option value="stop">стоп (t=0)</option></select></label>` +
        `<label class="st"><input type="checkbox" id="edCols"${this.showCols ? ' checked' : ''}> коллайдеры</label>` +
        `<span class="sp"></span>` +
        `<span class="st" id="edStat"></span>` +
        `<span class="st${changed ? ' dirty' : ''}">${changed ? '● не сохранено: ' + changed : 'всё сохранено'}</span>` +
        `<button data-a="save" title="Записать в game/js/levels_custom.js (Ctrl+S)">💾 В проект</button>` +
        `<button class="d" data-a="file" title="Скачать levels_custom.js">⬇</button>` +
        `<button class="r" data-a="reset" title="Вернуть сгенерированный вариант уровня">Сброс ур.${key in this.map ? '' : ''}</button>` +
        `<button class="r" data-a="exit">✕ Выход</button>`;
      top.querySelector('#edTime').value = this.timeMode;
      top.querySelector('#edCat').onchange = e => this.loadLevel(+e.target.value, 0);
      top.querySelector('#edLv').onchange = e => this.loadLevel(this.ci, +e.target.value);
      top.querySelector('#edSnap').onchange = e => { this.snap = +e.target.value; };
      top.querySelector('#edTime').onchange = e => { this.timeMode = e.target.value; };
      top.querySelector('#edCols').onchange = e => { this.showCols = e.target.checked; };
      top.onclick = e => {
        const a = e.target.closest('button') && e.target.closest('button').dataset.a;
        if (!a) return;
        if (a === 'prev') this.stepLevel(-1);
        else if (a === 'next') this.stepLevel(1);
        else if (a === 'play') this.play(false);
        else if (a === 'playCam') this.play(true);
        else if (a === 'undo') this.doUndo(false);
        else if (a === 'redo') this.doUndo(true);
        else if (a === 'save') this.saveProject();
        else if (a === 'file') this.download();
        else if (a === 'reset') this.resetLevel();
        else if (a === 'exit') this.close(true);
      };
    },
    stepLevel(d) {
      const rows = window.LEVELS_COMPACT;
      let ci = this.ci, li = this.li + d;
      if (li < 0) { ci = (ci - 1 + rows.length) % rows.length; li = rows[ci].length - 1; }
      else if (li >= rows[ci].length) { ci = (ci + 1) % rows.length; li = 0; }
      this.loadLevel(ci, li);
    },

    /** Правая панель: свойства выбранного объекта или уровня. */
    refreshProps() {
      const el = this.root.querySelector('#edProps'), it = this.sel, lv = this.lv;
      let h = '';
      const num = (id, label, v, step = 0.1) => `<label><span>${label}</span><input type="number" step="${step}" data-f="${id}" value="${v == null ? '' : v}"></label>`;
      if (this.tool === 'hz' && !it) {
        h += `<h4>Новая ловушка</h4><div class="row">${Object.keys(this.templates).map(t => `<button class="${t === this.hzType ? 'on' : 'd'}" data-hz="${t}">${HZ_NAMES[t] || t}</button>`).join('')}</div><div class="help">Кликни по уровню, чтобы поставить. Параметры берутся с образца из готовых уровней.</div>`;
      }
      if (it) {
        const K = KINDS[it.k];
        h += `<h4>${K.name}${it.k === 'hz' ? ': ' + (HZ_NAMES[it.ref.t] || it.ref.t) : ''}</h4>`;
        if (it.k === 'hz') {
          for (const [f, v] of Object.entries(it.ref)) {
            if (f === 't') continue;
            if (typeof v === 'boolean') h += `<label><span>${f}</span><input type="checkbox" data-f="${f}"${v ? ' checked' : ''}></label>`;
            else if (typeof v === 'number') h += num(f, f, v);
            else h += `<label><span>${f}</span><input type="text" data-f="${f}" value="${esc(typeof v === 'object' ? JSON.stringify(v) : v)}"></label>`;
          }
          h += `<textarea id="edObj" spellcheck="false">${esc(JSON.stringify(it.ref, null, 1))}</textarea><div class="row"><button data-a="applyObj">Применить JSON</button></div>`;
        } else if (it.k === 'portal') {
          h += num('p', 'x', lv.p) + num('py', 'y', lv.py != null ? lv.py : 1.07);
        } else if (it.k === 'cp') {
          h += num('cp', 'x', lv.cp[it.i]);
        } else {
          K.fields.forEach((f, i) => { h += num(i, f, it.ref[i]); });
        }
        h += `<div class="row">${it.k !== 'portal' ? '<button class="r" data-a="del">Удалить (Del)</button>' : ''}${it.k !== 'portal' && it.k !== 'cp' ? '<button class="d" data-a="dup">Копия (Ctrl+D)</button>' : ''}<button class="d" data-a="desel">Снять выбор</button></div>`;
      } else {
        const meta = lv.meta || {};
        h += `<h4>${esc(GAME_DATA.categories[this.ci].name)} · уровень ${this.li + 1}${this.map[this.key()] ? ' ✎' : ''}</h4>`;
        h += num('p', 'Финиш (x)', lv.p, 1) + num('py', 'Финиш (y)', lv.py != null ? lv.py : 1.07);
        h += `<div>Ловушек: ${lv.hz.length} · монет: ${lv.c.length} · звёзд: ${lv.st.length} · чекпоинтов: ${lv.cp.length}</div>`;
        if (meta.plan) h += `<div style="opacity:.7;margin-top:4px">Секции генератора: ${esc(meta.plan.join(', '))}</div>`;
        h += `<div class="row"><button class="d" data-a="copy">Копировать JSON</button><button class="d" data-a="showJson">Править JSON уровня</button></div>`;
        h += `<textarea id="edJson" spellcheck="false" style="display:none"></textarea><div class="row" id="edJsonRow" style="display:none"><button data-a="applyJson">Применить JSON уровня</button></div>`;
        h += `<div class="help"><b>Мышь:</b> клик — выбрать/поставить, тянуть — двигать, тянуть по пустому или правой кнопкой — листать уровень, колесо — листать, Ctrl+колесо — масштаб.<br>
          <b>Клавиши:</b> Del — удалить, Ctrl+D — копия, Ctrl+Z / Ctrl+Y — отмена/повтор, стрелки — сдвиг (Shift — ×10), Ctrl+S — в проект, P — играть, Shift+P — играть отсюда, Esc — снять выбор.<br>
          Звёзды: на уровне их 3 (в игре счёт идёт по ним). Монеты и звёзды не проверяются ботом — проверь проходимость кнопкой «Играть».</div>`;
      }
      el.innerHTML = h;
      el.oninput = e => this.onField(e.target, false);
      el.onchange = e => this.onField(e.target, true);
      el.onfocusin = e => { if (e.target.dataset.f != null) this.snapshot(); };
      el.onclick = e => {
        const b = e.target.closest('button'); if (!b) return;
        if (b.dataset.hz) { this.hzType = b.dataset.hz; this.refreshProps(); return; }
        const a = b.dataset.a;
        if (a === 'del') this.deleteSel();
        else if (a === 'dup') this.dupSel();
        else if (a === 'desel') { this.sel = null; this.refreshProps(); }
        else if (a === 'copy') this.copyJSON();
        else if (a === 'showJson') { const ta = el.querySelector('#edJson'); ta.style.display = 'block'; el.querySelector('#edJsonRow').style.display = 'flex'; ta.value = JSON.stringify(this.lv); ta.style.height = '200px'; }
        else if (a === 'applyJson' || a === 'applyObj') {
          try {
            const v = JSON.parse(el.querySelector(a === 'applyJson' ? '#edJson' : '#edObj').value);
            this.snapshot();
            if (a === 'applyJson') { if (typeof v.p !== 'number') throw new Error('нет p (финиш)'); this.lv = v; for (const k of ['b', 's', 'm', 'c', 'st', 'hz', 'cp', 'sp']) if (!v[k]) v[k] = []; this.sel = null; }
            else { for (const k of Object.keys(this.sel.ref)) delete this.sel.ref[k]; Object.assign(this.sel.ref, v); }
            this.commit();
          } catch (err) { this.toast('Ошибка JSON: ' + err.message, 4000); }
        }
      };
    },
    onField(inp, final) {
      const f = inp.dataset.f; if (f == null) return;
      const it = this.sel, lv = this.lv;
      let v = inp.type === 'checkbox' ? inp.checked : inp.value;
      if (inp.type === 'number') { if (v === '' || isNaN(+v)) return; v = +v; }
      else if (inp.type === 'text') { try { v = JSON.parse(v); } catch (e) { /* строка как есть */ } }
      if (!it) { lv[f] = v; }
      else if (it.k === 'hz') it.ref[f] = v;
      else if (it.k === 'portal') lv[f] = v;
      else if (it.k === 'cp') { lv.cp[it.i] = v; }
      else it.ref[+f] = v;
      if (it && (it.k === 'fl' || it.k === 'ce')) lv[it.k].sort((a, b) => a[0] - b[0]);
      // во время набора только пересобираем уровень, панель не трогаем (иначе слетит фокус)
      const key = this.key(), rows = window.LEVELS_COMPACT;
      if (!(key in window.LEVELS_BASE)) window.LEVELS_BASE[key] = rows[this.ci][this.li];
      rows[this.ci][this.li] = clone(lv); this.map[key] = clone(lv); this.saveDraft(); this.rebuild();
      if (final) { if (it && it.k === 'cp') { lv.cp.sort((a, b) => a - b); it.i = lv.cp.indexOf(v); } this.refreshBar(); if (it && it.k === 'hz') { const ta = this.root.querySelector('#edObj'); if (ta) ta.value = JSON.stringify(it.ref, null, 1); } }
    },
    deleteSel() { if (!this.sel) return; this.snapshot(); if (this.remove(this.sel)) { this.sel = null; this.commit(); } else this.undo.pop(); },
    dupSel() { if (!this.sel) return; this.snapshot(); const n = this.duplicate(this.sel); if (n) { this.sel = n; this.commit(); } else this.undo.pop(); },

    onKey(e) {
      if (!this.active) return;
      const tag = e.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const ctrl = e.ctrlKey || e.metaKey;
      e.stopPropagation();
      if (ctrl && e.code === 'KeyZ') { e.preventDefault(); this.doUndo(e.shiftKey); }
      else if (ctrl && e.code === 'KeyY') { e.preventDefault(); this.doUndo(true); }
      else if (ctrl && e.code === 'KeyS') { e.preventDefault(); this.saveProject(); }
      else if (ctrl && e.code === 'KeyD') { e.preventDefault(); this.dupSel(); }
      else if (e.code === 'Delete' || e.code === 'Backspace') { e.preventDefault(); this.deleteSel(); }
      else if (e.code === 'Escape') { this.sel = null; this.setTool('select'); this.refreshProps(); }
      else if (e.code === 'KeyP') this.play(e.shiftKey);
      else if (e.code.startsWith('Arrow')) {
        e.preventDefault();
        const st = (this.snap || 0.1) * (e.shiftKey ? 10 : 1);
        const dx = e.code === 'ArrowLeft' ? -st : e.code === 'ArrowRight' ? st : 0, dy = e.code === 'ArrowUp' ? st : e.code === 'ArrowDown' ? -st : 0;
        if (this.sel) { this.snapshot(); const [x, y] = this.pos(this.sel); this.setPos(this.sel, x + dx, y + dy); this.commit(); }
        else this.cam.x += dx * 4;
      }
      else if (!ctrl && HOTKEYS[e.code]) this.setTool(HOTKEYS[e.code]);
    },

    // ------------------------------------------------------------ мышь --
    toWorld(e) {
      const r = this.cv.getBoundingClientRect(), k = this.cv.width / r.width, v = this.game.view;
      const px = (e.clientX - r.left) * k, py = (e.clientY - r.top) * k;
      return { px, py, x: (px - v[4]) / v[0], y: (py - v[5]) / v[3] };
    },
    snapV(v) { return this.snap ? r2(Math.round(v / this.snap) * this.snap) : r2(v); },
    pick(px, py) {
      const v = this.game.view, R = 12 * (this.cv.width / this.cv.getBoundingClientRect().width);
      const wx = (px - v[4]) / v[0], wy = (py - v[5]) / v[3];
      let best = null, bd = R;
      for (const it of this.items()) {
        const [x, y] = this.pos(it);
        let d = Math.hypot(v[0] * x + v[4] - px, v[3] * y + v[5] - py);
        if (d > R && it.k === 'hz') {
          for (const s of Hazards.shapes(it.ref, this.game.tPlay)) {
            const inside = s.kind === 'circle' ? Math.hypot(wx - s.c[0], wy - s.c[1]) <= s.r : pointInPoly(wx, wy, s.pts);
            if (inside) { d = R * 0.9; break; }
          }
        }
        if (it.k === 'b' || it.k === 's') { if (Math.abs(wx - x) <= 0.5 && Math.abs(wy - y) <= 0.5) d = Math.min(d, R * 0.8); }
        if (it.k === 'm') { const w = it.ref[2] / 2, h = it.ref[3] / 2; if (Math.abs(wx - x) <= w && Math.abs(wy - y) <= h + it.ref[4]) d = Math.min(d, R * 0.8); }
        if (d < bd || (d === bd && best && (best.k === 'fl' || best.k === 'ce'))) { bd = d; best = it; }
      }
      return best;
    },
    bindCanvas() {
      const cv = this.cv;
      cv.addEventListener('contextmenu', e => e.preventDefault());
      cv.addEventListener('pointerdown', e => {
        e.preventDefault();
        cv.setPointerCapture(e.pointerId);
        const p = this.toWorld(e);
        const pan = () => { this.drag = { pan: true, sx: e.clientX, cx: this.cam.x }; };
        if (e.button === 1 || e.button === 2) { pan(); return; }
        const hit = this.pick(p.px, p.py);
        if (this.tool === 'select' || (hit && !e.altKey)) {
          if (!hit) { this.sel = null; this.refreshProps(); pan(); return; }
          this.sel = hit; this.refreshProps();
          const [x, y] = this.pos(hit);
          this.drag = { it: hit, ox: x - p.x, oy: y - p.y, moved: false };
          return;
        }
        this.snapshot();
        const it = this.add(this.tool, this.snapV(p.x), this.snapV(p.y));
        if (!it) { this.undo.pop(); return; }
        this.sel = it; this.commit();
        const [x, y] = this.pos(it);
        this.drag = { it, ox: x - p.x, oy: y - p.y, moved: true, added: true };
      });
      cv.addEventListener('pointermove', e => {
        const p = this.toWorld(e);
        this.mouse = p;
        const d = this.drag;
        if (!d) { this.hover = this.pick(p.px, p.py); cv.style.cursor = this.hover ? 'move' : (this.tool === 'select' ? 'grab' : 'crosshair'); return; }
        if (d.pan) { const r = cv.getBoundingClientRect(), k = cv.width / r.width; this.cam.x = d.cx - (e.clientX - d.sx) * k / this.game.view[0]; return; }
        if (!d.moved) { this.snapshot(); d.moved = true; }
        let x = this.snapV(p.x + d.ox), y = this.snapV(p.y + d.oy);
        if (d.it.k === 'b' || d.it.k === 's' || d.it.k === 'm') { x = Math.round(x * 2) / 2; y = Math.round(y * 2) / 2; }
        this.setPos(d.it, x, y);
        this.dirtyDrag = true;
      });
      const up = () => {
        const d = this.drag; this.drag = null;
        if (d && d.it && (d.moved || this.dirtyDrag)) { this.dirtyDrag = false; this.commit(); }
      };
      cv.addEventListener('pointerup', up);
      cv.addEventListener('pointercancel', up);
      cv.addEventListener('wheel', e => {
        e.preventDefault();
        if (e.ctrlKey || e.altKey) {
          const p = this.toWorld(e), z0 = this.cam.zoom;
          this.cam.zoom = Math.max(0.15, Math.min(3, z0 * Math.exp(-e.deltaY * 0.0015)));
          // точка под курсором остаётся на месте
          this.cam.x = p.x - (p.x - this.cam.x) * z0 / this.cam.zoom;
        } else {
          const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
          this.cam.x += d * 0.02 / this.cam.zoom;
        }
      }, { passive: false });
    },

    // ------------------------------------------------------------- кадр --
    frame(now) {
      if (!this.active) return;
      const dt = Math.min(0.1, (now - this.last) / 1000); this.last = now;
      const g = this.game;
      if (this.dirtyDrag) { this.dirtyDrag = false; this.rebuild(); }
      const base = Math.min(g.H / (ORTHO * 2), g.W / MIN_W);
      g.scale = base * this.cam.zoom;
      g.pmX = this.cam.x;
      g.shake = 0;
      g.time += dt;
      g.tPlay = this.timeMode === 'anim' ? g.tPlay + dt : this.timeMode === 'cat' ? Math.max(0, this.cam.x / SPEED) : 0;
      g.render();
      this.drawOverlay();
      const st = this.root.querySelector('#edStat');
      if (st) st.textContent = `x ${this.mouse ? this.mouse.x.toFixed(1) : '—'}  y ${this.mouse ? this.mouse.y.toFixed(1) : '—'} · камера ${this.cam.x.toFixed(0)}/${this.lv.p.toFixed(0)} · ${Math.round(this.cam.zoom * 100)}%`;
      requestAnimationFrame(t => this.frame(t));
    },
    drawOverlay() {
      const g = this.game, cv = this.cv, r = g.cv.getBoundingClientRect();
      if (cv.width !== g.cv.width || cv.height !== g.cv.height) { cv.width = g.cv.width; cv.height = g.cv.height; }
      Object.assign(cv.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
      const ctx = this.ctx, W = cv.width, H = cv.height, v = g.view, S = v[0];
      const sx = x => v[0] * x + v[4], sy = y => v[3] * y + v[5];
      const dpr = W / r.width;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, W, H);
      const x0 = (0 - v[4]) / S, x1 = (W - v[4]) / S;

      // сетка
      ctx.lineWidth = 1;
      const step = S < 10 ? 10 : S < 25 ? 5 : 1;
      for (let x = Math.floor(x0 / step) * step; x <= x1; x += step) {
        ctx.strokeStyle = x % 10 === 0 ? 'rgba(255,255,255,.28)' : 'rgba(255,255,255,.08)';
        ctx.beginPath(); ctx.moveTo(sx(x) + 0.5, 0); ctx.lineTo(sx(x) + 0.5, H); ctx.stroke();
        if (x % 10 === 0) { ctx.fillStyle = 'rgba(255,255,255,.75)'; ctx.font = `${11 * dpr}px sans-serif`; ctx.fillText(String(x), sx(x) + 3 * dpr, H - 6 * dpr); }
      }
      for (let y = -4; y <= 6; y++) {
        ctx.strokeStyle = y === 0 ? 'rgba(255,255,255,.2)' : 'rgba(255,255,255,.06)';
        ctx.beginPath(); ctx.moveTo(0, sy(y) + 0.5); ctx.lineTo(W, sy(y) + 0.5); ctx.stroke();
      }
      // старт и финиш
      const vline = (x, color, label) => {
        ctx.strokeStyle = color; ctx.setLineDash([6 * dpr, 5 * dpr]); ctx.lineWidth = 2 * dpr;
        ctx.beginPath(); ctx.moveTo(sx(x), 0); ctx.lineTo(sx(x), H); ctx.stroke(); ctx.setLineDash([]);
        ctx.fillStyle = color; ctx.font = `bold ${12 * dpr}px sans-serif`; ctx.fillText(label, sx(x) + 4 * dpr, 64 * dpr);
      };
      vline(0, '#7dff9a', 'СТАРТ');
      vline(this.lv.p, '#e08cff', 'ФИНИШ');
      for (const z of this.lv.sp) { ctx.fillStyle = 'rgba(95,227,208,.12)'; ctx.fillRect(sx(z[0]), 0, sx(z[1]) - sx(z[0]), H); }

      // пол и потолок
      for (const k of ['fl', 'ce']) {
        const pts = this.lv[k]; if (!pts) continue;
        ctx.strokeStyle = KINDS[k].color; ctx.lineWidth = 2 * dpr;
        ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(sx(x), sy(y)) : ctx.moveTo(sx(x), sy(y)))); ctx.stroke();
      }
      // коллайдеры ловушек
      if (this.showCols) {
        ctx.lineWidth = 1.5 * dpr;
        for (const h of this.lv.hz) {
          if (Hazards.span(h)[1] < x0 - 2 || Hazards.span(h)[0] > x1 + 2) continue;
          const selH = this.sel && this.sel.ref === h;
          ctx.strokeStyle = selH ? '#fff' : 'rgba(255,60,90,.85)';
          ctx.fillStyle = selH ? 'rgba(255,255,255,.15)' : 'rgba(255,60,90,.12)';
          for (const s of Hazards.shapes(h, g.tPlay)) {
            ctx.beginPath();
            if (s.kind === 'circle') ctx.arc(sx(s.c[0]), sy(s.c[1]), s.r * S, 0, Math.PI * 2);
            else s.pts.forEach(([x, y], i) => (i ? ctx.lineTo(sx(x), sy(y)) : ctx.moveTo(sx(x), sy(y))));
            ctx.closePath(); ctx.fill(); ctx.stroke();
          }
        }
      }
      // маркеры объектов
      for (const it of this.items()) {
        const [x, y] = this.pos(it);
        if (x < x0 - 3 || x > x1 + 3) continue;
        const X = sx(x), Y = sy(y), sel = this.same(it, this.sel), hov = this.same(it, this.hover);
        const col = KINDS[it.k].color, rad = (it.k === 'fl' || it.k === 'ce' ? 4 : 6) * dpr;
        if (it.k === 'b' || it.k === 's') { ctx.strokeStyle = col; ctx.lineWidth = (sel ? 2.5 : 1) * dpr; ctx.strokeRect(sx(x - 0.5), sy(y + 0.5), S, S); }
        if (it.k === 'm') { const w = it.ref[2], h = it.ref[3]; ctx.strokeStyle = col; ctx.lineWidth = (sel ? 2.5 : 1) * dpr; ctx.strokeRect(sx(x - w / 2), sy(y + h / 2), w * S, h * S); ctx.setLineDash([4 * dpr, 4 * dpr]); ctx.strokeRect(sx(x - w / 2), sy(y + h / 2 + it.ref[4]), w * S, (h + 2 * it.ref[4]) * S); ctx.setLineDash([]); }
        if (it.k === 'cp') { ctx.strokeStyle = col; ctx.lineWidth = 2 * dpr; ctx.setLineDash([3 * dpr, 4 * dpr]); ctx.beginPath(); ctx.moveTo(X, sy(this.floorAt(x))); ctx.lineTo(X, sy(this.ceilAt(x))); ctx.stroke(); ctx.setLineDash([]); }
        const R = rad + (sel || hov ? 3 * dpr : 0);
        ctx.beginPath(); ctx.arc(X, Y, R + 2 * dpr, 0, Math.PI * 2); ctx.fillStyle = 'rgba(20,10,30,.85)'; ctx.fill();
        ctx.beginPath(); ctx.arc(X, Y, R, 0, Math.PI * 2); ctx.fillStyle = col; ctx.fill();
        if (sel) { ctx.lineWidth = 3 * dpr; ctx.strokeStyle = '#fff'; ctx.beginPath(); ctx.arc(X, Y, R + 5 * dpr, 0, Math.PI * 2); ctx.stroke(); }
        if (it.k === 'hz' && S > 18) { ctx.fillStyle = '#fff'; ctx.font = `bold ${10 * dpr}px sans-serif`; ctx.fillText(HZ_NAMES[it.ref.t] || it.ref.t, X + 9 * dpr, Y - 7 * dpr); }
      }
      // где появится новый объект
      if (this.mouse && this.tool !== 'select' && !this.drag && !this.hover) {
        const X = sx(this.snapV(this.mouse.x)), Y = sy(this.snapV(this.mouse.y));
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5 * dpr; ctx.setLineDash([3 * dpr, 3 * dpr]);
        ctx.beginPath(); ctx.arc(X, Y, 8 * dpr, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
      }
    },
  };
})();
