// «Сочные» надписи-похвалы, когда кот проходит ловушки: «Великолепно!», «Молодец!»…
// Ловушка считается пройденной, когда кот целым пролетел её правый край. Надпись — после серии
// из STREAK_MIN..STREAK_MAX пройденных ловушек и не чаще раза в COOLDOWN секунд, чтобы не надоедала.
(function () {
  const COOLDOWN = 5, STREAK_MIN = 3, STREAK_MAX = 5;
  const WORDS = {
    ru: ['Великолепно!', 'Молодец!', 'Ловко!', 'Супер!', 'Вот это да!', 'Отлично!', 'Мастер!', 'Красота!'],
    en: ['Awesome!', 'Well done!', 'Nice!', 'Super!', 'Wow!', 'Great!', 'Master!', 'Beautiful!'],
  };
  // палитра заголовков игры: кремовый/белый текст, сливовая обводка (--ink) и тёмно-малиновая «подошва»
  const COLORS = [['#fff3ca', '#933251'], ['#ffffff', '#933251'], ['#ffe27a', '#933251']];

  const css = document.createElement('style');
  css.textContent = `
    .praise{position:absolute;left:50%;top:30%;z-index:30;pointer-events:none;white-space:nowrap;
      font:900 clamp(30px,7.5vh,62px)/1 TS,system-ui,sans-serif;letter-spacing:1px;
      animation:praise-pop 1.35s cubic-bezier(.2,.9,.3,1.2) forwards}
    .praise b{position:relative;display:block;font:inherit;color:var(--c1);
      -webkit-text-stroke:3px var(--ink,#a44f6c);paint-order:stroke fill;
      text-shadow:-3px -3px 0 var(--ink,#a44f6c),3px -3px 0 var(--ink,#a44f6c),-3px 3px 0 var(--ink,#a44f6c),3px 3px 0 var(--ink,#a44f6c),
        0 -3px 0 var(--ink,#a44f6c),-3px 0 0 var(--ink,#a44f6c),3px 0 0 var(--ink,#a44f6c),0 7px 0 var(--c2),0 10px 14px rgba(90,20,60,.35)}
    /* лучи и сияние за надписью — картинки игры (ui/rays, fx/shine) */
    .praise .pr-rays,.praise .pr-glow{position:absolute;left:50%;top:50%;pointer-events:none;z-index:-1}
    .praise .pr-rays{width:2.6em;height:2.6em;margin:-1.3em 0 0 -1.3em;opacity:.85;animation:praise-rays 1.35s linear forwards}
    .praise .pr-glow{width:5.5em;height:2.2em;margin:-1.1em 0 0 -2.75em;opacity:.9}
    @keyframes praise-rays{0%{transform:scale(.3) rotate(0deg)}30%{transform:scale(1.15) rotate(40deg)}100%{transform:scale(1.3) rotate(120deg);opacity:0}}
    @keyframes praise-pop{
      0%{transform:translate(-50%,-50%) scale(.2) rotate(var(--r));opacity:0}
      18%{transform:translate(-50%,-50%) scale(1.25) rotate(calc(var(--r) * -.4));opacity:1}
      30%{transform:translate(-50%,-50%) scale(.95) rotate(0deg)}
      40%{transform:translate(-50%,-50%) scale(1.05)}
      70%{transform:translate(-50%,-55%) scale(1);opacity:1}
      100%{transform:translate(-50%,-110%) scale(.9);opacity:0}}
    .praise-spark{position:absolute;z-index:29;width:26px;height:26px;margin:-13px 0 0 -13px;pointer-events:none;
      animation:praise-spark .9s cubic-bezier(.15,.7,.3,1) forwards}
    @keyframes praise-spark{0%{transform:translate(0,0) scale(.3) rotate(0deg);opacity:1}
      70%{opacity:1}100%{transform:translate(var(--dx),var(--dy)) scale(var(--s)) rotate(var(--rot));opacity:0}}`;
  document.head.appendChild(css);

  function show(text, colors) {
    const app = document.getElementById('app'); if (!app) return;
    const [c1, c2] = colors || COLORS[Math.floor(Math.random() * COLORS.length)];
    const el = document.createElement('div');
    el.className = 'praise';
    el.style.setProperty('--c1', c1); el.style.setProperty('--c2', c2);
    el.style.setProperty('--r', (Math.random() < 0.5 ? -1 : 1) * (6 + Math.random() * 8) + 'deg');
    el.style.top = (24 + Math.random() * 10) + '%';
    el.innerHTML = `<b>${text}</b>`;   // только надпись, без лучей и искр
    app.appendChild(el);
    setTimeout(() => el.remove(), 1400);
    if (window.Sound && Sound.buffers.coin_pop) [1.5, 2, 2.5].forEach((rt, i) => setTimeout(() => Sound.play('coin_pop', 0.35, rt), i * 70));
  }

  const Praise = window.Praise = { show, last: -Infinity };

  const load = Game.prototype.load;
  Game.prototype.load = function (...args) {
    const r = load.apply(this, args);
    this._praiseNext = 0; this._praiseStreak = 0; this._praiseNeed = STREAK_MIN + Math.floor(Math.random() * (STREAK_MAX - STREAK_MIN + 1));
    return r;
  };
  const update = Game.prototype.update;
  Game.prototype.update = function (dt) {
    const r = update.call(this, dt);
    if (this.state !== 'play' || this.pi.gameOver || this.endless || !this.hazards || (window.Tutorial && Tutorial.active)) return r;
    const cx = this.pmX + GAME_DATA.params._startLocalX;
    // въезд в зону ускорителя — «Супер скорость!» (без общей паузы между надписями)
    const boosting = this.zoneMult(cx) > 1;
    if (boosting && !this._praiseBoost) {
      const ru = window.I18N && I18N.lang === 'ru';
      show(ru ? 'Супер скорость!' : 'Super speed!', ['#d9fbff', '#2a6fa8']);
      Praise.last = performance.now() / 1000;
    }
    this._praiseBoost = boosting;
    // ловушки отсортированы по левому краю; пройденной считаем ту, чей правый край позади кота
    while (this._praiseNext < this.hazards.length && this.hazards[this._praiseNext]._span[1] < cx - 0.6) {
      this._praiseNext++; this._praiseStreak++;
    }
    const now = performance.now() / 1000;
    if (this._praiseStreak >= this._praiseNeed && now - Praise.last >= COOLDOWN) {
      Praise.last = now; this._praiseStreak = 0;
      this._praiseNeed = STREAK_MIN + Math.floor(Math.random() * (STREAK_MAX - STREAK_MIN + 1));
      const list = WORDS[window.I18N && I18N.lang === 'ru' ? 'ru' : (window.I18N && WORDS[I18N.lang]) ? I18N.lang : 'en'];
      show(list[Math.floor(Math.random() * list.length)]);
    }
    return r;
  };
  // ------------------------------------------------ звезда летит в счётчик HUD --
  const css2 = document.createElement('style');
  css2.textContent = `
    .star-fly{position:absolute;z-index:40;width:64px;height:64px;margin:-32px 0 0 -32px;pointer-events:none;
      filter:drop-shadow(0 0 12px #fff6a8) drop-shadow(0 3px 0 rgba(147,50,81,.6));will-change:transform}
    .star-trail{position:absolute;z-index:39;width:22px;height:22px;margin:-11px 0 0 -11px;pointer-events:none;
      animation:star-trail .45s ease-out forwards}
    @keyframes star-trail{0%{transform:scale(1);opacity:.9}100%{transform:scale(.2);opacity:0}}
    .pill-bump{animation:pill-bump .45s cubic-bezier(.3,1.6,.5,1)}
    @keyframes pill-bump{0%{transform:scale(1)}40%{transform:scale(1.35)}100%{transform:scale(1)}}
    .win-confetti{position:absolute;inset:0;width:100%;height:100%;z-index:61;pointer-events:none}
    .result-card.win-pop{animation:win-pop .6s cubic-bezier(.2,1.5,.45,1)}
    @keyframes win-pop{0%{scale:.55;opacity:0}60%{scale:1.06;opacity:1}100%{scale:1}}
    @keyframes win-title{0%{scale:.4;rotate:-8deg}55%{scale:1.15;rotate:3deg}100%{scale:1;rotate:0deg}}
    #result.win-fx .result-rays{display:none}`;
  document.head.appendChild(css2);

  /** Звезда из мира (x, y) летит по дуге в иконку звёзд HUD; по прилёту счётчик подпрыгивает и обновляется. */
  function flyStar(game, x, y, done) {
    const app = document.getElementById('app'), pill = document.getElementById('hudStars');
    if (!app || !pill || pill.classList.contains('hidden')) { done(); return; }
    const ar = app.getBoundingClientRect(), cr = game.cv.getBoundingClientRect(), v = game.view;
    const sx = (v[0] * x + v[4]) * cr.width / game.W + cr.left - ar.left, sy = (v[3] * y + v[5]) * cr.height / game.H + cr.top - ar.top;
    const icon = pill.querySelector('img') || pill, pr = icon.getBoundingClientRect();
    const ex = pr.left + pr.width / 2 - ar.left, ey = pr.top + pr.height / 2 - ar.top;
    const st = document.createElement('img'); st.className = 'star-fly'; st.src = 'assets/art/hz/star.webp'; st.alt = '';
    app.appendChild(st);
    const T = 0.75, t0 = performance.now(), mx = (sx + ex) / 2 - 60, my = Math.min(sy, ey) - 140;   // контрольная точка дуги
    let lastTrail = 0;
    (function step(now) {
      const k = Math.min(1, (now - t0) / 1000 / T), e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      const px = (1 - e) * (1 - e) * sx + 2 * (1 - e) * e * mx + e * e * ex, py = (1 - e) * (1 - e) * sy + 2 * (1 - e) * e * my + e * e * ey;
      const sc = k < 0.15 ? 0.6 + k / 0.15 * 0.9 : 1.5 - (k - 0.15) / 0.85 * 1.05;   // вспухает, потом уменьшается к иконке
      st.style.left = px + 'px'; st.style.top = py + 'px'; st.style.transform = `scale(${sc}) rotate(${k * 540}deg)`;
      if (now - lastTrail > 35) {
        lastTrail = now;
        const tr = document.createElement('img'); tr.className = 'star-trail'; tr.src = 'assets/art/fx/star.webp'; tr.alt = '';
        tr.style.left = px + 'px'; tr.style.top = py + 'px'; app.appendChild(tr); setTimeout(() => tr.remove(), 460);
      }
      if (k < 1) { requestAnimationFrame(step); return; }
      st.remove(); done();
      pill.classList.remove('pill-bump'); void pill.offsetWidth; pill.classList.add('pill-bump');
      if (window.Sound && Sound.buffers.coin_pop) Sound.play('coin_pop', 0.5, 2.2);
    })(t0);
  }
  const collectStar = Game.prototype.collectStar;
  Game.prototype.collectStar = function (s) {
    const onStars = this.onStars; this.onStars = null;   // счётчик обновим, когда звезда долетит
    const r = collectStar.call(this, s);
    this.onStars = onStars;
    flyStar(this, s.x, s.y, () => { if (this.onStars) this.onStars(); });
    return r;
  };

  // ------------------------------------------------------- экран победы --
  const WIN_TITLES = {
    ru: ['Блестяще!', 'Превосходно!', 'Уровень пройден!', 'Ты лучший!', 'Потрясающе!', 'Вот это полёт!', 'Великолепно!', 'Чистая победа!'],
    en: ['Brilliant!', 'Excellent!', 'Level complete!', 'You rock!', 'Amazing!', 'What a flight!', 'Magnificent!', 'Flawless!'],
  };
  // конфетти: две «хлопушки» из нижних углов + дождь сверху; разноцветные бумажки кувыркаются и падают
  const CONF = ['#ff8fb8', '#ffd34d', '#8fe3ff', '#b68cff', '#7fe0a1', '#fff3ca', '#ff9f6b', '#ff6f91'];
  function winBurst() {
    const app = document.getElementById('app'); if (!app) return;
    const cv = document.createElement('canvas'); cv.className = 'win-confetti';
    const ar = app.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = ar.width * dpr; cv.height = ar.height * dpr; app.appendChild(cv);
    const ctx = cv.getContext('2d'), W = ar.width, H = ar.height, P = [];
    const add = (x, y, vx, vy, delay) => P.push({ x, y, vx, vy, delay, w: 7 + Math.random() * 7, h: 10 + Math.random() * 10,
      c: CONF[Math.floor(Math.random() * CONF.length)], rot: Math.random() * 6.3, vr: (Math.random() - 0.5) * 14,
      flip: Math.random() * 6.3, vf: 6 + Math.random() * 10, round: Math.random() < 0.25 });
    const sp = Math.max(W, H);
    for (let i = 0; i < 80; i++) {   // хлопушки: веером вверх и к центру
      const a = -Math.PI / 2 + 0.15 + Math.random() * 0.75, v = sp * (0.9 + Math.random() * 0.75);
      add(-10, H + 10, Math.cos(a) * v * 0.62 + sp * 0.12, Math.sin(a) * v, Math.random() * 0.12);
      add(W + 10, H + 10, -(Math.cos(a) * v * 0.62 + sp * 0.12), Math.sin(a) * v, Math.random() * 0.12);
    }
    for (let i = 0; i < 70; i++) add(Math.random() * W, -20 - Math.random() * H * 0.3, (Math.random() - 0.5) * 60, 60 + Math.random() * 120, 0.5 + Math.random() * 1.2);
    let last = performance.now(), t = 0;
    (function frame(now) {
      const dt = Math.min(0.05, (now - last) / 1000); last = now; t += dt;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
      let alive = 0;
      for (const p of P) {
        if (t < p.delay) { alive++; continue; }
        p.vy += sp * 1.1 * dt;                         // гравитация
        p.vx *= 1 - 1.6 * dt; p.vy *= 1 - 1.4 * dt;    // сопротивление воздуха — бумажки «парят»
        if (p.vy > 140) p.vy = 140 + (p.vy - 140) * 0.9;
        p.x += p.vx * dt + Math.sin(t * 3 + p.flip) * 20 * dt; p.y += p.vy * dt;
        p.rot += p.vr * dt; p.flip += p.vf * dt;
        if (p.y > H + 30) continue;
        alive++;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.scale(1, Math.cos(p.flip));
        ctx.fillStyle = p.c;
        if (p.round) { ctx.beginPath(); ctx.arc(0, 0, p.w * 0.5, 0, Math.PI * 2); ctx.fill(); }
        else ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        ctx.restore();
      }
      if (alive && t < 6) requestAnimationFrame(frame); else cv.remove();
    })(last);
    // окно победы появляется с пружинкой, заголовок — с отскоком
    document.getElementById('result').classList.add('win-fx');   // без лучей-свечения поверх: только конфетти
    const card = document.querySelector('#result .result-card');
    if (card) { card.classList.remove('win-pop'); void card.offsetWidth; card.classList.add('win-pop'); }
    if (window.Sound && Sound.buffers.coin_pop) [1, 1.25, 1.5, 2].forEach((r, i) => setTimeout(() => Sound.play('coin_pop', 0.45, r), 80 + i * 70));
  }
  if (window.UI && UI.showResult) {
    const showResult = UI.showResult.bind(UI);
    UI.showResult = function (type, title, ...rest) {
      const s = this.session;
      if (type === 'win' && s && !(this.game && this.game.endless)) {
        // один заголовок и один залп на победу (экран перерисовывается после x2 / подарка)
        if (!s.winTitle) { const L = WORDS_LANG(WIN_TITLES); s.winTitle = L[Math.floor(Math.random() * L.length)]; setTimeout(winBurst, 60); }
        title = s.winTitle;
      }
      if (type !== 'win') document.getElementById('result').classList.remove('win-fx');
      return showResult(type, title, ...rest);
    };
  }
  function WORDS_LANG(dict) { const l = window.I18N && I18N.lang; return dict[l] || (l === 'uk' || l === 'be' ? dict.ru : dict.en); }

  // после проигрыша серия обнуляется (с «Продолжить» — тоже с нуля)
  const hit = Game.prototype.hitObstacle;
  Game.prototype.hitObstacle = function (o) { this._praiseStreak = 0; return hit.call(this, o); };
})();
