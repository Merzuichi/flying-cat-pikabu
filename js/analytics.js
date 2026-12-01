// Метрики версии для Пикабу: Яндекс Метрика (у SDK Пикабу своих событий для аналитики нет).
// Цели (reachGoal) с параметрами визита в виде дерева: «Отчёты → Параметры визитов» → цель → уровень → детали.
// Так видно, на каком уровне игроки проваливаются, от какой ловушки и на каком проценте трассы, где закрывают игру.
// Без ID пользователя и сессии. Пока METRIKA_ID = 0 — ничего не отправляется; локально события пишутся в консоль.
(function () {
  const METRIKA_ID = 114773308;      // счётчик Яндекс Метрики «Летающий кот — Пикабу» (merzuichi.github.io/flying-cat-pikabu)
  const VERSION = '20261201_v12_traps';
  const TAG = 'https://mc.yandex.ru/metrika/tag.js';
  const live = METRIKA_ID > 0 && !Platform.isDev;
  const debug = Platform.isDev;

  if (live) {
    // стандартный загрузчик Метрики: вызовы ym() копятся в очередь, пока tag.js грузится
    window.ym = window.ym || function () { (window.ym.a = window.ym.a || []).push(arguments); };
    window.ym.l = Date.now();
    const s = document.createElement('script'); s.async = true; s.src = TAG; document.head.appendChild(s);
    window.ym(METRIKA_ID, 'init', { clickmap: false, trackLinks: false, accurateTrackBounce: true, webvisor: false, defer: true, params: { build: VERSION } });
    window.ym(METRIKA_ID, 'hit', location.pathname || '/');
  }

  const lvKey = (ci, li) => ci === 'endless' ? 'endless' : (+ci + 1) + '-' + (li + 1);   // «мир-уровень» с единицы, как в игре
  const pct = v => Math.max(0, Math.min(100, Math.round((v || 0) * 10) * 10)) + '%';        // корзины по 10%
  const secs = v => { v = Math.round(v || 0); return v < 10 ? '0-9s' : v < 30 ? '10-29s' : v < 60 ? '30-59s' : v < 120 ? '1-2m' : '2m+'; };

  /** Цель name; tree — вложенные параметры (дерево отчёта), flat — плоские поля для сводок. */
  function send(name, tree, flat) {
    const params = Object.assign({ [name]: tree || 1 }, flat || {});
    if (debug) console.info('[metrics]', name, JSON.stringify(params));
    if (live) try { window.ym(METRIKA_ID, 'reachGoal', name, params); } catch (e) { /* метрика не должна ломать игру */ }
  }

  const M = window.Metrics = { send, lvKey };
  const bootStart = performance.now();

  // ------------------------------------------------------------------ загрузка --
  const loadingReady = Platform.loadingReady.bind(Platform);
  Platform.loadingReady = function () {
    if (!this._metricsLoaded) { this._metricsLoaded = true; send('game_loaded', { load: secs((performance.now() - bootStart) / 1000) }); }
    return loadingReady();
  };

  // ------------------------------------------------------------------ обучение --
  const setStage = Tutorial.setStage.bind(Tutorial);
  Tutorial.setStage = function (stage) { setStage(stage); send('tutorial_step', { [stage]: 1 }); };
  const complete = Tutorial.complete.bind(Tutorial);
  Tutorial.complete = function () {
    if (this.active) send(UI.game && UI.game.state === 'won' ? 'tutorial_done' : 'tutorial_skip', { [this.stage]: 1 });
    return complete();
  };

  // ------------------------------------------------------------------- уровни --
  const attemptOf = (ci, li) => ((Save.data.tries || {})[ci + '-' + li] || [0])[0] + 1;   // noteTry ещё не вызван
  const elapsed = s => (performance.now() - (s.mStart || performance.now())) / 1000;
  const progress = () => (UI.game && !UI.game.endless ? UI.game.progress : 0);

  const startLevel = UI.startLevel.bind(UI);
  UI.startLevel = function (ci, li) {
    const r = startLevel(ci, li);
    const s = this.session;
    if (s) {
      s.mStart = performance.now();
      s.mAttempt = ci === 'endless' ? 0 : attemptOf(ci, li);
      if (ci === 'endless') send('endless_start');
      else send('level_start', { [lvKey(ci, li)]: { attempt: Math.min(s.mAttempt, 10) === 10 ? '10+' : String(s.mAttempt) } }, { world: String(+ci + 1) });
    }
    return r;
  };

  const showLose = UI.showLose.bind(UI);
  UI.showLose = function () {
    const s = this.session, g = this.game;
    if (s && g && !g.endless) {
      const cause = g.deathCause || 'unknown';
      send('level_fail', { [lvKey(s.ci, s.li)]: { cause, at: pct(progress()) } },
        { world: String(+s.ci + 1), cause, attempt: s.mAttempt > 9 ? '10+' : String(s.mAttempt || 1), time: secs(elapsed(s)) });
    }
    g && (g.deathCause = null);
    return showLose();
  };

  const showWin = UI.showWin.bind(UI);
  UI.showWin = function () {
    const r = showWin();
    const s = this.session, g = this.game;
    if (s && g && !g.endless && !s.mWin) {
      s.mWin = true;   // экран победы перерисовывается после x2 — шлём один раз
      send('level_win', { [lvKey(s.ci, s.li)]: { attempt: s.mAttempt > 9 ? '10+' : String(s.mAttempt || 1), stars: String(g.runStars || 0), revived: s.reviveUsed ? 'yes' : 'no' } },
        { world: String(+s.ci + 1), time: secs(elapsed(s)) });
    }
    return r;
  };

  // уход с уровня посреди полёта: кнопка «домой» и закрытие вкладки
  const goMenu = UI.goMenu.bind(UI);
  UI.goMenu = function (withAd) {
    const s = this.session, g = this.game;
    if (this.inGame && s && g && g.state === 'play') send('level_quit', { [lvKey(s.ci, s.li)]: { at: pct(progress()) } }, { how: 'menu' });
    return goMenu(withAd);
  };
  window.addEventListener('pagehide', () => {
    const s = UI.session, g = UI.game;
    if (UI.inGame && s && g && g.state === 'play') send('level_quit', { [lvKey(s.ci, s.li)]: { at: pct(progress()) } }, { how: 'close' });
    else send('game_closed', { [UI.inGame ? 'in_level' : 'menu']: 1 });
  });

  // бесконечный режим
  const showEndless = UI.showEndless && UI.showEndless.bind(UI);
  if (showEndless) UI.showEndless = function (won) {
    const d = Math.floor((this.game && this.game.pmX) || 0);
    send('endless_end', { dist: d < 100 ? '0-99' : d < 300 ? '100-299' : d < 600 ? '300-599' : d < 1000 ? '600-999' : '1000+' });
    return showEndless(won);
  };

  // ------------------------------------------------------------------ реклама --
  const revive = UI.revive.bind(UI);
  UI.revive = function () { const s = this.session; send('revive_click', { [s ? lvKey(s.ci, s.li) : '?']: 1 }); return revive(); };
  const showRewarded = Platform.showRewarded.bind(Platform);
  Platform.showRewarded = function (onReward, onDone) {
    const place = this.adPlace || 'other';
    return showRewarded(onReward, ok => { send('ad_rewarded', { [ok ? 'watched' : 'not_watched']: { [place]: 1 } }); onDone && onDone(ok); });
  };
  const showInterstitial = Platform.showInterstitial.bind(Platform);
  Platform.showInterstitial = function (cb) {
    return showInterstitial(shown => { send('ad_interstitial', { [shown ? 'shown' : 'not_shown']: 1 }); cb && cb(shown); });
  };

  // ------------------------------------------------------------ прогресс мира --
  const setUnlocked = Save.setUnlocked.bind(Save);
  Save.setUnlocked = function (ci, v) {
    if (v && !Save.isUnlocked(ci)) send('world_unlock', { [String(+ci + 1)]: 1 });
    return setUnlocked(ci, v);
  };

  // ------------------------------------------------------------------- ошибки --
  let lastErr = 0;
  window.addEventListener('error', e => {
    if (performance.now() - lastErr < 10000) return;
    lastErr = performance.now();
    send('game_error', { [e.target && e.target !== window ? 'asset' : 'script']: 1 });
  }, true);
})();
