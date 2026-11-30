// Мяуканье кота: записи CC0 с OpenGameArt — «Meow» (IgnasD) и «Kitten Mew» (Stendhal),
// из них нарезаны варианты разной высоты и темпа (assets/snd/sfx/meow_happy1..6, meow_sad1..3).
// Радостное — иногда при сборе монетки (шанс HAPPY_CHANCE, не чаще раза в HAPPY_COOLDOWN), грустное — при гибели.
// Подряд один и тот же вариант не играет, и каждый раз высота чуть плавает — звуки не надоедают.
(function () {
  const HAPPY_CHANCE = 0.18;     // доля монеток, на которых кот мяукает
  const HAPPY_COOLDOWN = 2.5;    // секунд между радостными «мяу»
  const HAPPY_VOL = 0.22, SAD_VOL = 0.28;   // тихо, на фоне игры — не громче звука монетки
  const HAPPY = [1, 2, 3, 4, 5, 6].map(i => 'meow_happy' + i);
  const SAD = [1, 2, 3].map(i => 'meow_sad' + i);

  // файлы грузятся вместе с остальными звуками (Sound.init читает GAME_DATA.sounds)
  GAME_DATA.sounds = GAME_DATA.sounds || {};
  for (const k of [...HAPPY, ...SAD]) GAME_DATA.sounds[k] = 'assets/snd/sfx/' + k + '.mp3';

  /** Случайный загруженный вариант, не совпадающий с прошлым. */
  function pick(list, last) {
    const ok = list.filter(k => Sound.buffers[k] && k !== last);
    return ok.length ? ok[Math.floor(Math.random() * ok.length)] : (Sound.buffers[last] ? last : null);
  }

  const Meow = window.Meow = {
    lastHappy: -Infinity, lastName: null, lastSad: null,
    happy() {
      const now = performance.now() / 1000;
      if (now - this.lastHappy < HAPPY_COOLDOWN || Math.random() > HAPPY_CHANCE) return;
      const name = pick(HAPPY, this.lastName); if (!name) return;
      this.lastHappy = now; this.lastName = name;
      Sound.play(name, HAPPY_VOL * (0.85 + Math.random() * 0.3), 0.93 + Math.random() * 0.16);
    },
    sad() {
      const name = pick(SAD, this.lastSad); if (!name) return;
      this.lastSad = name;
      Sound.play(name, SAD_VOL, 0.95 + Math.random() * 0.1);
    },
  };

  // монетка — радостное «мяу» с шансом; удар — грустное (через долю секунды после звука удара)
  const collectCoin = Game.prototype.collectCoin;
  Game.prototype.collectCoin = function (c) { const r = collectCoin.call(this, c); if (this.state === 'play') Meow.happy(); return r; };
  const hitObstacle = Game.prototype.hitObstacle;
  Game.prototype.hitObstacle = function (o) {
    const wasAlive = !this.pi.gameOver;
    const r = hitObstacle.call(this, o);
    if (wasAlive && this.pi.gameOver) setTimeout(() => Meow.sad(), 260);
    return r;
  };
})();
