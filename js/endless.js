// Бесконечный режим в стиле уровней с ловушками: трасса склеена из готовых уровней (levels_traps.js),
// от лёгких к сложным (meta.d), затем по кругу заново. Каждый кусок проверен ботом как отдельный уровень,
// поэтому у кусков свои «часы»: время ловушек куска отсчитывается с момента, когда кот вошёл в кусок
// (как при старте уровня), а не от начала забега.
(function () {
  const GAP = 8;          // переходный участок между кусками: пол и потолок плавно возвращаются к базовым
  const PASSES = 3;       // сколько раз пройти весь список уровней (≈ час полёта)
  const SPEED = 10;       // скорость кота (game.js, P._speed) — для оценки времени входа в ещё не достигнутый кусок

  function build() {
    const rows = window.LEVELS_COMPACT || [];
    const all = [];
    rows.forEach((row, w) => row.forEach((lv, i) => { if (lv && lv.hz && lv.fl && !(w === 0 && i === 0)) all.push(lv); }));
    if (!all.length || !window.buildLevelCompact) return null;
    // от лёгких к сложным; внутри близкой сложности — немного перемешано
    const sorted = all.slice().sort((a, b) => ((a.meta && a.meta.d) || 0) - ((b.meta && b.meta.d) || 0) + (Math.random() - 0.5) * 0.15);
    const out = { b: [], s: [], m: [], c: [], st: [], hz: [], sp: [], fl: [[-30, -3.49], [0, -3.49]], ce: [[-30, 5.13], [0, 5.13]] };
    const segs = [];
    let X = 0;
    for (let pass = 0; pass < PASSES; pass++) {
      for (const lv of sorted) {
        const seg = segs.length, L = lv.p + 2;
        segs.push({ x0: X, x1: X + L });
        const sh = x => +(x + X).toFixed(3);
        // рельеф: пропускаем стартовую точку -30 и всё, что дальше конца куска
        for (const k of ['fl', 'ce']) for (const [x, y] of lv[k]) if (x >= 0 && x <= L) out[k].push([sh(x), y]);
        for (const h of lv.hz) if (h.x <= L) out.hz.push(Object.assign({}, h, { x: sh(h.x), _seg: seg }));
        for (const [x, y] of lv.c || []) if (x <= L) out.c.push([sh(x), y]);
        for (const z of lv.sp || []) if (z[0] <= L) out.sp.push([sh(z[0]), sh(Math.min(z[1], L)), z[2], z[3]]);
        X += L;
        // переход: пол и потолок к базовым высотам, затем ровный участок, где начнётся следующий кусок
        out.fl.push([+(X + GAP * 0.6).toFixed(3), -3.49]); out.ce.push([+(X + GAP * 0.6).toFixed(3), 5.13]);
        X += GAP;
        out.fl.push([+X.toFixed(3), -3.49]); out.ce.push([+X.toFixed(3), 5.13]);
      }
    }
    out.p = X + 1e6;   // финиша нет
    const level = window.buildLevelCompact(out);
    level.portal = null;                 // бесконечный режим: финишной линии нет
    level.st = [];                       // звёзды — для уровней, в бесконечном режиме счёт идёт по метрам
    level._segs = segs;
    return level;
  }
  window.buildEndlessLevel = build;

  // ---- часы кусков: время ловушки = время игры − момент входа кота в её кусок ----
  const segT0 = { game: null };
  function localT(h, t) {
    if (h._seg == null || !segT0.game) return t;
    const g = segT0.game, T0 = g._segT0 && g._segT0[h._seg];
    if (T0 != null) return t - T0;
    // кусок ещё впереди: оценка, когда кот туда долетит (ловушки впереди видны, но кот их ещё не достиг)
    const seg = g._segs && g._segs[h._seg]; if (!seg) return t;
    const cx = g.pmX + GAME_DATA.params._startLocalX;
    return t - (g.tPlay + Math.max(0, seg.x0 - cx) / SPEED);
  }
  for (const fn of ['pose', 'shapes', 'draw']) {
    const orig = Hazards[fn];
    if (fn === 'draw') Hazards.draw = (ctx, view, h, t, I) => orig(ctx, view, h, localT(h, t), I);
    else Hazards[fn] = (h, t, ...rest) => orig(h, localT(h, t), ...rest);
  }

  const load = Game.prototype.load;
  Game.prototype.load = function (ci, li, override) {
    const r = load.call(this, ci, li, override);
    const lv = this.endless ? GAME_DATA.endlessLevel : null;
    this._segs = lv && lv._segs ? lv._segs : null;
    this._segT0 = this._segs ? [] : null;
    this._segNext = 0;
    this._allCoins = this._allHz = this._all_fl = this._all_ce = null;      // окно пересчитается с начала трассы
    this._i_fl = this._i_ce = 0; this._allZones = null; this._zi = 0;
    if (this._segs) this.coins.sort((a, b) => a.d.x - b.d.x);
    segT0.game = this._segs ? this : null;
    return r;
  };
  // окно вокруг кота: на длинной трассе тысячи монет и ловушек — игра каждый кадр видит только ближайшие
  const BACK = 20, AHEAD = 45;
  function windowed(g) {
    if (!g._segs) return;
    if (!g._allCoins) { g._allCoins = g.coins; g._allHz = g.hazards; g._ci = 0; g._hi = 0; }
    const cx = g.pmX + GAME_DATA.params._startLocalX, A = g._allCoins, H = g._allHz;
    while (g._ci < A.length && A[g._ci].d.x < cx - BACK) g._ci++;
    let ce = g._ci; while (ce < A.length && A[ce].d.x < cx + AHEAD) ce++;
    while (g._hi < H.length && H[g._hi]._span[1] < cx - BACK) g._hi++;
    let he = g._hi; while (he < H.length && H[he]._span[0] < cx + AHEAD) he++;
    g.coins = A.slice(g._ci, ce); g.hazards = H.slice(g._hi, he);
    // зоны ускорения (их сотни): только ближайшие, с запасом на плавный спад после зоны
    const Z = g._allZones || (g._allZones = g.zones || []);
    let zi = g._zi || 0; while (zi < Z.length && Z[zi][1] + 10 < cx - BACK) zi++; g._zi = zi;
    let ze = zi; while (ze < Z.length && Z[ze][0] < cx + AHEAD) ze++;
    g.zones = Z.slice(zi, ze);
    // пол и потолок — тысячи точек ломаной; оставляем участок вокруг кота (+ по точке за краями окна)
    for (const k of ['fl', 'ce']) {
      const all = g['_all_' + k] || (g['_all_' + k] = g[k]); if (!all) continue;
      let i = g['_i_' + k] || 0;
      while (i + 1 < all.length && all[i + 1][0] < cx - BACK - 5) i++;
      g['_i_' + k] = i;
      let e = i; while (e < all.length - 1 && all[e][0] < cx + AHEAD + 5) e++;
      g[k] = all.slice(i, e + 1);
    }
  }
  const render = Game.prototype.render;
  Game.prototype.render = function () { windowed(this); return render.call(this); };
  const update = Game.prototype.update;
  Game.prototype.update = function (dt) {
    windowed(this);
    const r = update.call(this, dt);
    if (this._segs && this.state === 'play') {
      const cx = this.pmX + GAME_DATA.params._startLocalX;
      while (this._segNext < this._segs.length && cx >= this._segs[this._segNext].x0) this._segT0[this._segNext++] = this.tPlay;
    }
    return r;
  };
})();
