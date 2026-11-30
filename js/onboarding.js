// Orientation applies before the menu; the tutorial advances through real actions.
(function () {
  const gate = document.getElementById('orientationGate');
  const Orientation = window.Orientation = {
    blocked: false,
    get mobile() {
      const device = window.Platform?.deviceType;
      return device === 'mobile' || device === 'tablet' || matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;
    },
    refresh() {
      const mobile = this.mobile;
      gate.dataset.device = mobile ? 'mobile' : 'desktop';
      const ru = window.I18N?.lang === 'ru';
      document.getElementById('orientationMessage').textContent = mobile
        ? (ru ? 'Поверните устройство горизонтально' : 'Rotate your device to landscape')
        : (ru ? 'Разверните экран' : 'Expand the window');
      this.blocked = innerHeight > innerWidth;
      gate.classList.toggle('active', this.blocked);
      gate.setAttribute('aria-hidden', String(!this.blocked));
      document.documentElement.classList.toggle('orientation-blocked', this.blocked);
      const app = document.getElementById('app');
      app.inert = this.blocked;
      if (this.blocked) app.setAttribute('aria-hidden', 'true');
      else app.removeAttribute('aria-hidden');
      window.UI?.applySys?.();
    },
  };
  addEventListener('resize', () => Orientation.refresh());
  addEventListener('orientationchange', () => Orientation.refresh());
  Orientation.refresh();

  // Обучение — три шага по времени, без замедления и без подсчёта нажатий:
  // управление (CONTROL_S секунд) → монетки (COINS_S секунд) → портал (до финиша).
  const COPY = {
    en: {heading: 'TUTORIAL',
      control: 'HOLD to fly up, RELEASE to go down', controlBody: 'Keep your finger on the screen to climb and let go to drop.',
      coins: 'Collect the coins', coinsBody: 'Fly through the coins to pick them up.',
      goal: 'Reach the portal', goalBody: 'The portal is the finish of every level.',
      holdLabel: 'HOLD', skip: 'Skip tutorial'},
    ru: {heading: 'ОБУЧЕНИЕ',
      control: 'УДЕРЖИВАЙ — летишь вверх, ОТПУСТИ — вниз', controlBody: 'Держи палец на экране, чтобы подняться, и отпускай, чтобы снизиться.',
      coins: 'Собирай монетки', coinsBody: 'Пролетай через монетки, чтобы их собрать.',
      goal: 'Долети до портала', goalBody: 'Портал — финиш каждого уровня.',
      holdLabel: 'ДЕРЖИ', skip: 'Пропустить обучение'},
  };
  const CONTROL_S = 5, COINS_S = 3;
  const STEPS = ['control', 'coins', 'portal'];
  const el = document.getElementById('tutorial'), marker = document.getElementById('tutorialMarker');
  // индикатор удержания: кольцо вокруг руки заполняется, пока палец прижат; подпись ДЕРЖИ / НАЖМИ
  const promptEl = el.querySelector('.tutorial-prompt'), iconEl = document.getElementById('tutorialIcon');
  const gesture = document.createElement('span'); gesture.className = 'tutorial-gesture';
  gesture.innerHTML = '<i class="hold-ring"></i>';
  iconEl.replaceWith(gesture); gesture.prepend(iconEl);
  const gestureLabel = document.createElement('b'); gestureLabel.className = 'tutorial-gesture-label'; gesture.appendChild(gestureLabel);
  const flash = document.createElement('span'); flash.className = 'tutorial-flash hidden'; promptEl.appendChild(flash);
  const markers = [marker, ...[1,2].map(i => { const m = marker.cloneNode(); m.id = 'tutorialMarker' + i; marker.after(m); return m; })];
  const Tutorial = window.Tutorial = {
    active: false, paused: false, stage: 'control', elapsed: 0,
    get timeScale() { return 1; },   // замедления времени в обучении больше нет
    begin(game, ci, li) {
      const force = this.forceNext;
      this.forceNext = false;
      const fromPlay = this.fromPlay;
      this.fromPlay = false;
      this.end();
      if ((!force && !fromPlay) || ci !== 0 || li !== 0 || (!force && (Save.data.tutorialDone || Save.lastLevel(0) >= 0))) return false;
      this.game = game; this.active = true;
      this.setStage('control');
      document.getElementById('tapHint').classList.add('hidden');
      return true;
    },
    setStage(stage) {
      this.stage = stage; this.elapsed = 0;
      this.paused = false;
      const c = COPY[I18N.lang] || COPY.en;
      const number = STEPS.indexOf(stage) + 1;
      document.getElementById('tutorialTitle').textContent = c.heading;
      document.getElementById('tutorialStep').textContent = number + ' / 3';
      document.getElementById('tutorialProgress').style.width = ((number - 1) / 3 * 100) + '%';
      document.getElementById('tutorialBody').textContent = stage === 'control' ? c.controlBody : stage === 'coins' ? c.coinsBody : c.goalBody;
      document.getElementById('tutorialIcon').src = 'assets/art/ui/hand.webp';
      document.getElementById('tutorialObjective').textContent = stage === 'control' ? c.control : stage === 'coins' ? c.coins : c.goal;
      document.getElementById('tutorialSkip').textContent = c.skip;
      gestureLabel.textContent = c.holdLabel;
      el.classList.remove('holding', 'held');
      this.showTimer();
      el.classList.remove('hidden');
      el.dataset.stage = stage;
      document.getElementById('tutorialShade').classList.toggle('hidden', !this.paused);
      window.UI?.applySys?.();
    },
    /** Сколько секунд осталось на шаге (на шаге портала — без счётчика) и заполнение полоски шагов. */
    showTimer() {
      const counter = document.getElementById('tutorialCounter');
      const total = this.stage === 'control' ? CONTROL_S : this.stage === 'coins' ? COINS_S : 0;
      counter.classList.toggle('hidden', !total);
      if (total) counter.textContent = String(Math.max(1, Math.ceil(total - this.elapsed)));
      const number = STEPS.indexOf(this.stage);
      const part = total ? Math.min(1, this.elapsed / total) : 0;
      document.getElementById('tutorialProgress').style.width = ((number + part) / 3 * 100) + '%';
    },
    /** Нажатие и отпускание — только подсветка руки (кольцо «держи»), ничего не считается. */
    pressStart() {
      if (!this.active || this.game.paused || Orientation.blocked) return;
      el.classList.add('holding', 'held');
    },
    pressEnd() { el.classList.remove('holding', 'held'); },
    flash(text, ok) {
      flash.textContent = text; flash.classList.toggle('ok', ok);
      flash.classList.remove('hidden'); flash.style.animation = 'none'; void flash.offsetWidth; flash.style.animation = '';
      clearTimeout(this.flashTimer); this.flashTimer = setTimeout(() => flash.classList.add('hidden'), 900);
    },
    registerTap() { this.pressStart(); },
    spawnCoins() {
      const g = this.game, x = g.pmX + GAME_DATA.params._startLocalX;
      const y = Math.max(-2.9, Math.min(3.7, g.mv.y));
      const old = g.coins.filter(c => c.collected);
      g.coins = old.concat(buildTutorialCoins(x, y).map(c => Object.assign(g.prepareObject(c),
        {collected:false,k:1,hidden:false,lev:0})));
    },
    spawnPortal() {
      const g = this.game;
      g.portal = g.prepareObject(buildTutorialPortal(g.pmX + GAME_DATA.params._startLocalX + 24));
      g.maxDist = g.portal.d.x;
      this.portalSpawned = true;
    },
    update(dt) {
      if (!this.active) return;
      const g = this.game;
      if (g.state === 'won') { this.complete(); return; }
      if (!UI.inGame || ['dead','lost','lose','none'].includes(g.state)) { this.end(); return; }
      if (g.paused || Orientation.blocked || g.state !== 'play') return;
      dt = Math.min(dt, 0.05);
      this.elapsed += dt;
      if (this.stage === 'control' && this.elapsed >= CONTROL_S) { this.spawnCoins(); this.setStage('coins'); }
      else if (this.stage === 'coins' && this.elapsed >= COINS_S) { this.spawnPortal(); this.setStage('portal'); }
      this.showTimer();
      this.pointAtTarget();
    },
    pointAtTarget() {
      const g = this.game, x = g.pmX + GAME_DATA.params._startLocalX;
      const targets = this.stage === 'coins' ? g.coins.filter(c => !c.collected && c.d.x > x - 0.5).slice(0,3)
        : ['portal','finish'].includes(this.stage) ? [g.portal] : [];
      const [a,b,c,d,e,f] = g.view, rect = g.cv.getBoundingClientRect();
      markers.forEach((m,i) => {
        const target = targets[i];
        if (!target) { m.classList.add('hidden'); return; }
        const px = (a * target.d.x + c * target.d.y + e) * rect.width / g.W;
        const portal = this.stage !== 'coins';
        const bob = portal ? Math.sin(g.time * 1.6) * 0.08 : (target.lev || 0);
        const py = (b * target.d.x + d * (target.d.y + bob) + f) * rect.height / g.H;
        const pulse = portal ? 1 + Math.sin(g.time * 3) * 0.03 : 1;
        const sp = GAME_DATA.sprites[target.d.sprite];
        const unit = Math.abs(a) * rect.width / g.W;
        const width = portal ? sp.w / sp.ppu * Math.abs(target.d.sx) * unit * pulse + 16 : 64;
        const height = portal ? sp.h / sp.ppu * Math.abs(target.d.sy) * unit * pulse + 16 : 64;
        m.classList.toggle('portal-highlight', portal);
        m.style.width = width + 'px'; m.style.height = height + 'px';
        m.style.margin = '0'; m.style.marginLeft = -width/2 + 'px'; m.style.marginTop = -height/2 + 'px';
        m.classList.toggle('hidden', !(px > 20 && px < rect.width - 20 && py > 60 && py < rect.height - 20));
        m.style.left = rect.left + px + 'px'; m.style.top = rect.top + py + 'px';
      });
    },
    complete() {
      if (!this.active) return;
      if (!this.portalSpawned && this.game.state !== 'won') this.spawnPortal();
      Save.data.tutorialDone = true; Save.commit(); this.end();
    },
    end() {
      this.paused = false; this.active = false; this.portalSpawned = false;
      el.classList.add('hidden'); markers.forEach(m => m.classList.add('hidden'));
      document.getElementById('tutorialShade').classList.add('hidden');
      window.UI?.applySys?.();
    },
  };
  addEventListener('pointerdown', event => {
    if (event.target.closest('#tutorialSkip, #btnHome, #orientationGate')) return;
    if (event.target.id === 'game') Tutorial.pressStart();
  }, true);
  addEventListener('pointerup', () => Tutorial.pressEnd(), true);
  addEventListener('pointercancel', () => Tutorial.pressEnd(), true);
  addEventListener('blur', () => Tutorial.pressEnd());
  const KEYS = ['Space','ArrowUp','KeyW'];
  addEventListener('keydown', event => {
    if (!event.repeat && KEYS.includes(event.code)) Tutorial.pressStart();
  }, true);
  addEventListener('keyup', event => { if (KEYS.includes(event.code)) Tutorial.pressEnd(); }, true);
  document.getElementById('tutorialSkip').onclick = () => Tutorial.complete();
})();
