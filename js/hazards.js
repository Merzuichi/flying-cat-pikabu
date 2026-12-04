// Ловушки и рельеф уровней «Котика»: коридоры (пол и потолок ломаными), пилы, мины, маятники, вертушки,
// клинки, шипастые столбы, прессы, поршни, шипы под любым углом, звёзды, чекпоинты, ускорители.
// Всё движение — чистые функции времени t (секунды с начала забега), поэтому игра и бот проверки
// уровней (tools/trap_bot.cjs) считают одинаково. Мировые единицы те же, что у кота (клетка блока = 1).
(function () {
  const TAU = Math.PI * 2;
  const GROUND = -3.49, CEIL = 5.13;      // базовые земля и потолок (Locations.GROUND_TOP / CEIL_BOTTOM)

  // ------------------------------------------------------------------ рельеф --
  /** Высота ломаной [[x,y],...] в точке x (за краями — крайние значения). */
  function profileAt(pts, x) {
    if (!pts || !pts.length) return null;
    if (x <= pts[0][0]) return pts[0][1];
    const n = pts.length;
    if (x >= pts[n - 1][0]) return pts[n - 1][1];
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (pts[mid][0] <= x) lo = mid; else hi = mid; }
    const a = pts[lo], b = pts[hi];
    return b[0] === a[0] ? Math.max(a[1], b[1]) : a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]);
  }
  /** Максимум ломаной на отрезке [x0, x1] (учитывает вершины внутри). */
  function profileMax(pts, x0, x1) {
    if (!pts) return null;
    let m = Math.max(profileAt(pts, x0), profileAt(pts, x1));
    for (const p of pts) if (p[0] > x0 && p[0] < x1 && p[1] > m) m = p[1];
    return m;
  }
  function profileMin(pts, x0, x1) {
    if (!pts) return null;
    let m = Math.min(profileAt(pts, x0), profileAt(pts, x1));
    for (const p of pts) if (p[0] > x0 && p[0] < x1 && p[1] < m) m = p[1];
    return m;
  }

  // ------------------------------------------------------------- движение --
  const osc = (t, period, phase) => Math.sin(t * TAU / (period || 1) + (phase || 0));
  /** Смещение по траектории: качание (mx,my) или орбита радиуса orbit. */
  function offset(h, t) {
    if (h.orbit) { const a = t * TAU / (h.mp || 3) + (h.ph || 0); return [Math.cos(a) * h.orbit, Math.sin(a) * h.orbit]; }
    if (!h.mx && !h.my) return [0, 0];
    const s = osc(t, h.mp || 2, h.ph);
    return [(h.mx || 0) * s, (h.my || 0) * s];
  }
  /** Ход пресса: быстро вниз, пауза, медленно вверх. 0 — поднят, 1 — опущен. */
  function stroke(t, period, phase) {
    let k = ((t + (phase || 0) * period) / period) % 1; if (k < 0) k += 1;
    if (k < 0.15) return k / 0.15;                 // удар
    if (k < 0.35) return 1;                        // стоит внизу
    if (k < 0.8) return 1 - (k - 0.35) / 0.45;     // поднимается
    return 0;                                      // ждёт наверху
  }
  /** Выстрел поршня: резко наружу, короткая пауза, медленно назад, ожидание. 0 — спрятан, 1 — выдвинут. */
  function shoot(t, period, phase) {
    let k = ((t + (phase || 0) * period) / period) % 1; if (k < 0) k += 1;
    if (k < 0.08) { const u = k / 0.08; return 1 - (1 - u) * (1 - u); }   // выстрел
    if (k < 0.25) return 1;                                            // стоит
    if (k < 0.75) return 1 - (k - 0.25) / 0.5;                         // медленно уходит в гильзу
    return 0;                                                          // ждёт
  }
  // поршень: x — центр отверстия гильзы, таран длиной len выходит на reach; гильза длиннее тарана, хвост всегда внутри
  const PIST_OUT = 0.2;                        // насколько остриё видно из отверстия, когда таран спрятан
  const sleeveLen = h => (h.len || 3) + 0.45;
  // поршень-пушка: ракеты по одной — следующая вылетает, когда предыдущая улетела за экран.
  // Летит со скоростью v, слегка покачиваясь по синусоиде (амплитуда WAVE_A), за ней шлейф.
  const BULLET_L = 1.3;                                  // длина снаряда
  const WAVE_A = 0, WAVE_F = 1.1;                        // покачивание выключено: ракета летит строго прямо
  const bulletV = h => h.v || 7, bulletR = h => h.range || 26;   // 26 клеток — дальше края экрана
  const bulletP = h => Math.max(h.mp || 2, bulletR(h) / bulletV(h) + 0.4);   // по одной: период не короче полёта
  /** Ракета поршня в момент t: острие (x, y), наклон a и возраст; пустой массив — пушка перезаряжается. */
  function bullets(h, t) {
    const P = bulletP(h), V = bulletV(h), R = bulletR(h), dir = h.dir || -1;
    let age = ((t / P + (h.ph || 0)) % 1) * P; if (age < 0) age += P;   // пушка стреляет с самого начала уровня
    if (age * V >= R) return [];
    const w = Math.min(1, age * 2.5);                    // у дула качание нарастает плавно
    const y = h.y + Math.sin(age * WAVE_F * Math.PI * 2) * WAVE_A * w;
    const slope = Math.cos(age * WAVE_F * Math.PI * 2) * WAVE_A * w * WAVE_F * Math.PI * 2 / V;
    return [{ x: h.x + dir * (PIST_OUT + V * age), y, a: Math.atan(slope) * -dir, age }];
  }
  // ---- уникальные ловушки миров ----
  /** Сосулька: висит (дрожит в конце), падает с ускорением, разбивается, отрастает. Возвращает {y (основание), grow, gone}. */
  function icicleState(h, t) {
    let k = ((t + (h.ph || 0) * (h.mp || 2.6)) / (h.mp || 2.6)) % 1; if (k < 0) k += 1;
    const drop = h.top - h.floor;
    if (k < 0.42) return { y: h.top, grow: 1, shake: k > 0.3 ? Math.sin(t * 60) * 0.04 : 0 };
    if (k < 0.62) { const u = (k - 0.42) / 0.2; return { y: h.top - drop * u * u, grow: 1, shake: 0 }; }
    if (k < 0.7) return { y: h.floor, grow: 0, gone: true, shake: 0 };
    return { y: h.top, grow: (k - 0.7) / 0.3, shake: 0 };
  }
  /**
   * Лазер: выключен → заряжается (предупреждение, безопасно) → включён. Фаза цикла k: 0…0,40 выключен,
   * 0,40…0,72 заряд (~1,2 с), 0,72…0,97 луч (смертелен), 0,97…1 гаснет. Луч смертелен, только пока он виден полностью.
   */
  const LASER_WARN = 0.40, LASER_ON = 0.72, LASER_END = 0.97;
  function laserK(h, t) { let k = ((t + (h.ph || 0) * (h.mp || 2.6)) / (h.mp || 2.6)) % 1; if (k < 0) k += 1; return k; }
  function laserState(h, t) {
    const k = laserK(h, t);
    return k < LASER_WARN ? 'off' : k < LASER_ON ? 'warn' : k < LASER_END ? 'on' : 'off';
  }
  /** Остров: верхняя ломаная top и нижняя bot (обе слева направо, концы общие) → замкнутый контур. */
  function islandPts(h) { return h.top.concat(h.bot.slice().reverse()); }
  const rot = (x, y, a) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];
  const rect = (cx, cy, w, h, a = 0) => [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]].map(([x, y]) => { const r = rot(x, y, a); return [cx + r[0], cy + r[1]]; });
  const circle = (c, r) => ({ kind: 'circle', c, r });
  const poly = pts => ({ kind: 'poly', pts });
  const deg = d => d * Math.PI / 180;

  /** Центр и угол поворота ловушки в момент t. */
  function pose(h, t) {
    const [dx, dy] = offset(h, t);
    const spin = (h.spin || 0) * t;
    switch (h.t) {
      case 'pend': { const a = deg(h.amp || 50) * osc(t, h.mp || 2.4, h.ph); return { x: h.x + Math.sin(a) * h.len, y: h.y - Math.cos(a) * h.len, a }; }
      case 'bar': return { x: h.x + dx, y: h.y + dy, a: (h.ang0 || 0) + t * TAU / (h.rp || 3) * (h.dir || 1) };
      case 'crusher': { const k = stroke(t, h.mp || 2.6, h.ph); return { x: h.x, y: h.top - h.reach * k, a: 0, k }; }
      case 'flytrap': { const k = stroke(t, h.mp || 2.4, h.ph), up = h.wall !== 'ce' ? 1 : -1; return { x: h.x, y: h.base + up * (0.45 + h.reach * k), a: up > 0 ? 0 : Math.PI, k }; }
      case 'weed': { const s = osc(t, h.mp || 2.6, h.ph), x = h.x + (h.mx || 2.5) * s; return { x, y: h.y + Math.abs(Math.sin(t * 5 + (h.ph || 0))) * 0.45, a: -(x - h.x) / (h.r || 0.8) }; }
      case 'icicle': { const s = icicleState(h, t); return { x: h.x + s.shake, y: s.y, a: 0, k: s.grow, gone: s.gone }; }
      case 'piston': { const b = bullets(h, t)[0]; return { x: b ? b.x : h.x, y: h.y, a: 0, k: 0 }; }   // ближайший к пушке снаряд
      default: return { x: h.x + dx, y: h.y + dy, a: spin };
    }
  }

  /**
   * Смертельные формы ловушки в момент t (с небольшим запасом в пользу игрока).
   * Возвращает массив коллайдеров в формате Engine.colliderHits.
   */
  function shapes(h, t) {
    const p = pose(h, t);
    switch (h.t) {
      case 'saw': return [circle([p.x, p.y], h.r * 0.86)];
      case 'ball': return [circle([p.x, p.y], h.r * 0.8)];
      case 'mine': {
        const pts = [];
        for (let i = 0; i < 16; i++) {
          const a = p.a + i * TAU / 16, main = i % 4 === 0, diag = i % 4 === 2;
          const r = h.r * (main ? 0.92 : diag ? 0.55 : 0.42);
          pts.push([p.x + Math.cos(a) * r, p.y + Math.sin(a) * r]);
        }
        return [poly(pts)];
      }
      case 'pend': {
        const s = h.size || 1;
        const d = [[0, 0.6 * s], [0.26 * s, 0], [0, -0.66 * s], [-0.26 * s, 0]].map(([x, y]) => { const r = rot(x, y, p.a); return [p.x + r[0], p.y + r[1]]; });
        return [poly(d)];
      }
      case 'bar': {
        const ex = Math.cos(p.a) * h.len / 2, ey = Math.sin(p.a) * h.len / 2;
        return [circle([p.x + ex, p.y + ey], h.r * 0.8), circle([p.x - ex, p.y - ey], h.r * 0.8), poly(rect(p.x, p.y, h.len, 0.16, p.a))];
      }
      case 'blade': {   // клинок остриём вниз (в своей системе): ровный до 80% длины, дальше сужается
        const a = (h.ang || 0) * Math.PI / 180 + p.a, L = h.len, hw = L * 0.075;
        return [poly([[-hw, 0.46 * L], [hw, 0.46 * L], [hw, -0.28 * L], [0, -0.47 * L], [-hw, -0.28 * L]].map(([x, y]) => { const r = rot(x, y, a); return [p.x + r[0], p.y + r[1]]; }))];
      }
      case 'pole': return [poly(rect(p.x, p.y, 0.62, h.h * 0.96))];
      case 'piston': {   // смертельны только снаряды, и только их часть снаружи гильзы (от отверстия до острия)
        const dir = h.dir || -1, m = h.x, out = [];
        for (const b of bullets(h, t)) {
          const tip = b.x, head = tip - dir * 0.5, tail = tip - dir * BULLET_L, y = b.y;
          if ((tip - m) * dir <= 0.05) continue;
          const back = (tail - m) * dir > 0 ? tail : m;
          const pts = [[tip, y]];
          if ((head - back) * dir > 0) pts.push([head, y + 0.18], [back, y + 0.18], [back, y - 0.18], [head, y - 0.18]);
          else pts.push([back, y + 0.18], [back, y - 0.18]);
          out.push(poly(pts));
        }
        return out;
      }
      case 'crusher': {
        // по непрозрачной части спрайта: шток ≈ 20% ширины, пята ≈ 58%
        const w = h.w || 2.2;
        return [poly(rect(p.x, (h.top + p.y) / 2 + 0.3, w * 0.18, Math.max(0.1, h.top - p.y))), poly(rect(p.x, p.y, w * 0.56, 0.6))];
      }
      case 'flytrap': {   // только голова-пасть
        const up = h.wall !== 'ce' ? 1 : -1, r = 0.55;
        return [circle([p.x, p.y + up * 0.1], r)];   // стебель безопасен — смертельна только пасть
      }
      case 'weed': return [circle([p.x, p.y], (h.r || 0.8) * 0.78)];
      case 'dragon': {
        const out = [], n = h.n || 6, sp = h.sp || 0.75;
        for (let i = 0; i < n; i++) out.push(circle([h.x + i * sp, h.y + (h.amp || 1.8) * Math.sin(t * TAU / (h.mp || 2.4) - i * 0.7)], i ? 0.36 : 0.48));
        return out;
      }
      case 'icicle': {
        if (p.gone || p.k < 0.35) return [];
        const L = (h.len || 1.4) * p.k, w = 0.24;
        return [poly([[p.x - w, p.y], [p.x + w, p.y], [p.x, p.y - L * 0.95]])];
      }
      case 'laser': return laserState(h, t) === 'on' ? [poly(rect(h.x, (h.top + h.bot) / 2, 0.3, h.top - h.bot))] : [];
      case 'island': return [poly(islandPts(h))];   // каменный остров посреди коридора: касание смертельно
      case 'spikes': {   // ряд шипов на поверхности: (x,y) — основание первого, ang — куда смотрят острия
        const out = [], a = deg(h.ang || 0), n = h.n || 1, step = h.step || 1;
        const tx = Math.cos(a), ty = Math.sin(a);          // вдоль поверхности (острия «вверх» при ang = 0)
        const nx = -Math.sin(a), ny = Math.cos(a);         // от поверхности к остриям
        for (let i = 0; i < n; i++) {
          const bx = h.x + tx * step * (i + 0.5), by = h.y + ty * step * (i + 0.5);
          const hw = step * 0.42, ht = (h.ht || 0.5) * 0.88;
          out.push(poly([[bx - tx * hw, by - ty * hw], [bx + tx * hw, by + ty * hw], [bx + nx * ht, by + ny * ht]]));
        }
        return out;
      }
      default: return [];
    }
  }

  /** Неподвижная рамка для отсечения по x: [xmin, xmax]. */
  function span(h) {
    const ext = Math.abs(h.mx || 0) + (h.orbit || 0) + 1.5;
    switch (h.t) {
      case 'pend': return [h.x - h.len - 1, h.x + h.len + 1];
      case 'bar': return [h.x - h.len / 2 - ext, h.x + h.len / 2 + ext];
      case 'piston': { const dir = h.dir || -1, a = h.x + dir * (bulletR(h) + PIST_OUT + 0.5), b = h.x - dir * (sleeveLen(h) + 0.5); return [Math.min(a, b), Math.max(a, b)]; }
      case 'spikes': { const L = (h.n || 1) * (h.step || 1); return [Math.min(h.x, h.x + Math.cos(deg(h.ang || 0)) * L) - 1, Math.max(h.x, h.x + Math.cos(deg(h.ang || 0)) * L) + 1]; }
      case 'crusher': return [h.x - (h.w || 2.2) / 2 - 1, h.x + (h.w || 2.2) / 2 + 1];
      case 'weed': return [h.x - (h.mx || 2.5) - 1.5, h.x + (h.mx || 2.5) + 1.5];
      case 'dragon': return [h.x - 1, h.x + (h.n || 6) * (h.sp || 0.75) + 1];
      case 'flytrap': case 'icicle': case 'laser': return [h.x - 1, h.x + 1];
      case 'island': { const p = islandPts(h); return [Math.min(...p.map(q => q[0])) - 1, Math.max(...p.map(q => q[0])) + 1]; }
      default: return [h.x - (h.r || 1) - ext - (h.len || 0) / 2, h.x + (h.r || 1) + ext + (h.len || 0) / 2];
    }
  }

  // --------------------------------------------------------------- рисование --
  const OUT = '#5a2d55';
  /** Спрайт ловушки (если загружен) в мировых координатах: центр, размер, поворот. */
  function sprite(ctx, view, img, x, y, w, h, a) {
    if (!img || !(img.naturalWidth || img.width)) return false;
    const sx = view[0] * x + view[4], sy = view[3] * y + view[5], S = view[0];
    ctx.setTransform(Math.cos(-a), Math.sin(-a), -Math.sin(-a), Math.cos(-a), sx, sy);
    ctx.drawImage(img, -w * S / 2, -h * S / 2, w * S, h * S);
    return true;
  }
  // мягкое свечение — картинка (hz:glow), кодом ничего не рисуем
  let glowImg = null;
  const PINK_GLOW = false;   // розовое сияние выключено: ловушки подсвечивает красный ореол по смертельной части (game.js render)
  function glow(ctx, view, _shine, x, y, r, alpha) {
    const im = glowImg; if (!PINK_GLOW || !im || !im.naturalWidth) return;
    const sx = view[0] * x + view[4], sy = view[3] * y + view[5], R = r * view[0];
    ctx.setTransform(1, 0, 0, 1, sx, sy); ctx.globalAlpha = alpha; ctx.drawImage(im, -R, -R, R * 2, R * 2); ctx.globalAlpha = 1;
  }
  /** Запасная отрисовка контуром, если спрайта нет: контур формы с пастельной заливкой. */
  function fallback(ctx, view, cols, fill) {
    // вызывается, только если картинка не загрузилась: невидимая смертельная ловушка хуже контура
    ctx.setTransform(view[0], view[1], view[2], view[3], view[4], view[5]);
    ctx.lineWidth = 0.08; ctx.strokeStyle = OUT; ctx.fillStyle = fill;
    for (const c of cols) {
      ctx.beginPath();
      if (c.kind === 'circle') ctx.arc(c.c[0], c.c[1], c.r / 0.86, 0, TAU);
      else c.pts.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]));
      ctx.closePath(); ctx.fill(); ctx.stroke();
    }
  }
  function line(ctx, view, x0, y0, x1, y1, w, color, dash) {
    ctx.setTransform(view[0], view[1], view[2], view[3], view[4], view[5]);
    ctx.lineWidth = w; ctx.strokeStyle = color; ctx.lineCap = 'round';
    if (dash) ctx.setLineDash(dash); ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); if (dash) ctx.setLineDash([]);
  }

  // Высота пола/потолка в точке x (ломаные уровня, иначе базовые).
  const floorAt = (I, x) => I.fl ? profileAt(I.fl, x) : GROUND;
  const ceilAt = (I, x) => I.ce ? profileAt(I.ce, x) : CEIL;
  const ok = im => im && (im.naturalWidth || im.width);
  /** Картинка, растянутая плиткой по вертикали между y0 и y1 (мир), шириной w. */
  function tileV(ctx, view, im, x, y0, y1, w) {
    if (!ok(im)) return;
    const S = view[0], top = view[3] * Math.max(y0, y1) + view[5], bot = view[3] * Math.min(y0, y1) + view[5];
    const ww = w * S, th = ww * im.naturalHeight / im.naturalWidth, sx = view[0] * x + view[4] - ww / 2;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    for (let y = top; y < bot; y += th) { const hh = Math.min(th, bot - y); ctx.drawImage(im, 0, 0, im.naturalWidth, im.naturalHeight * hh / th, sx, y, ww, hh + 0.5); }
  }
  /** Картинка, растянутая плиткой вдоль отрезка (x0,y0)-(x1,y1), толщиной w. */
  function tileAlong(ctx, view, im, x0, y0, x1, y1, w) {
    if (!ok(im)) return;
    const S = view[0], ax = view[0] * x0 + view[4], ay = view[3] * y0 + view[5], bx = view[0] * x1 + view[4], by = view[3] * y1 + view[5];
    const L = Math.hypot(bx - ax, by - ay), a = Math.atan2(by - ay, bx - ax), hh = w * S, tw = hh * im.naturalWidth / im.naturalHeight;
    ctx.setTransform(Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), ax, ay);
    for (let x = 0; x < L; x += tw) { const ww = Math.min(tw, L - x); ctx.drawImage(im, 0, 0, im.naturalWidth * ww / tw, im.naturalHeight, x, -hh / 2, ww + 0.5, hh); }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }
  /** Крепёжная пластина на стене (картинка hz:plate): на полу — как есть, на потолке — перевёрнута. */
  function plate(ctx, view, I, x, y, w, onFloor) {
    const im = I.plate; if (!ok(im)) return;
    const h = w * im.naturalHeight / im.naturalWidth, S = view[0], sx = view[0] * x + view[4], sy = view[3] * y + view[5];
    ctx.setTransform(1, 0, 0, onFloor ? 1 : -1, sx, sy);
    ctx.drawImage(im, -w * S / 2, -h * S + 0.06 * S, w * S, h * S);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }
  /** Вертикальный рельс от пола до потолка с пластинами на концах. */
  function rail(ctx, view, I, x) {
    const y0 = floorAt(I, x), y1 = ceilAt(I, x);
    tileV(ctx, view, I.rail, x, y0, y1, 0.34);
    plate(ctx, view, I, x, y0, 0.8, true); plate(ctx, view, I, x, y1, 0.8, false);
  }
  /** Цепь из звеньев-картинок между двумя точками. */
  function chain(ctx, view, x0, y0, x1, y1, I) {
    const L = Math.hypot(x1 - x0, y1 - y0), a = Math.atan2(y1 - y0, x1 - x0);
    const lk = I && I.link, ls = I && I.linkSide;
    if (!ok(lk) || !ok(ls)) return;
    // плашмя и ребром по очереди, повёрнуты вдоль цепи, соседние заходят друг в друга
    const len = 0.34, step = 0.24, n = Math.max(2, Math.round(L / step)), S = view[0];
    const rot = Math.PI / 2 - a;
    for (let i = 0; i <= n; i++) {
      const k = i / n, im = i % 2 ? ls : lk, w = len * im.naturalWidth / im.naturalHeight;
      const sx = view[0] * (x0 + (x1 - x0) * k) + view[4], sy = view[3] * (y0 + (y1 - y0) * k) + view[5];
      ctx.setTransform(Math.cos(rot), Math.sin(rot), -Math.sin(rot), Math.cos(rot), sx, sy);
      ctx.drawImage(im, -w * S / 2, -len * S / 2, w * S, len * S);
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }
  /** Ступица (картинка hz:hub). */
  function hub(ctx, view, I, x, y, r) { sprite(ctx, view, I.hub, x, y, r * 2, r * 2, 0); }

  // ---- лазер: свечение рисуется кодом поверх спрайта излучателя ----
  /** Мягкое круглое свечение в экранных координатах (режим «lighter» уже включён снаружи). */
  function orb(ctx, x, y, r, c0, c1) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, c0); g.addColorStop(0.35, c1); g.addColorStop(1, 'rgba(255,40,140,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
  }
  /** Концы луча: [{x, y, emit}] в экранных координатах; wall задаёт, где излучатель, второй конец — свободный. */
  function laserEnds(view, h) {
    const X = view[0] * h.x + view[4], yTop = view[3] * h.top + view[5], yBot = view[3] * h.bot + view[5];
    return { X, yTop, yBot, emitTop: h.wall !== 'fl', emitBot: h.wall !== 'ce' };
  }
  function drawLaser(ctx, view, h, t) {
    const k = laserK(h, t), S = view[0], { X, yTop, yBot, emitTop, emitBot } = laserEnds(view, h);
    let env = 0, charge = 0;
    if (k >= LASER_WARN && k < LASER_ON) { charge = (k - LASER_WARN) / (LASER_ON - LASER_WARN); env = charge > 0.9 ? (charge - 0.9) / 0.1 : 0; }
    else if (k >= LASER_ON && k < LASER_END) env = 1;
    else if (k >= LASER_END) env = 1 - (k - LASER_END) / (1 - LASER_END);
    if (charge <= 0 && env <= 0) return;
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalCompositeOperation = 'lighter';
    const len = yBot - yTop;
    if (env <= 0) {
      // заряд: бледный столб, который мигает всё чаще и наливается к моменту выстрела
      const pulse = 0.55 + 0.45 * Math.sin(t * (7 + 16 * charge)), a = (0.14 + 0.3 * charge) * pulse;
      const w = (0.5 + 0.35 * charge) * S, g = ctx.createLinearGradient(X - w / 2, 0, X + w / 2, 0);
      g.addColorStop(0, 'rgba(255,90,170,0)'); g.addColorStop(0.5, `rgba(255,140,200,${a})`); g.addColorStop(1, 'rgba(255,90,170,0)');
      ctx.fillStyle = g; ctx.fillRect(X - w / 2, yTop, w, len);
      ctx.fillStyle = `rgba(255,230,245,${a * 1.6})`; ctx.fillRect(X - 0.03 * S, yTop, 0.06 * S, len);
      if (emitTop) orb(ctx, X, yTop, (0.4 + 0.6 * charge) * S, `rgba(255,255,255,${0.25 + 0.5 * charge})`, `rgba(255,120,190,${0.2 + 0.3 * charge})`);
      if (emitBot) orb(ctx, X, yBot, (0.4 + 0.6 * charge) * S, `rgba(255,255,255,${0.25 + 0.5 * charge})`, `rgba(255,120,190,${0.2 + 0.3 * charge})`);
      ctx.restore(); return;
    }
    const flick = 0.92 + 0.08 * Math.sin(t * 47 + (h.x || 0));
    // широкое мягкое сияние, средний слой и белая сердцевина
    const wo = 1.7 * S * env, go = ctx.createLinearGradient(X - wo / 2, 0, X + wo / 2, 0);
    go.addColorStop(0, 'rgba(255,40,140,0)'); go.addColorStop(0.5, `rgba(255,60,160,${0.5 * flick})`); go.addColorStop(1, 'rgba(255,40,140,0)');
    ctx.fillStyle = go; ctx.fillRect(X - wo / 2, yTop, wo, len);
    const wm = 0.62 * S * env * flick; ctx.fillStyle = 'rgba(255,110,200,0.85)'; ctx.fillRect(X - wm / 2, yTop, wm, len);
    const wc = 0.24 * S * env; ctx.fillStyle = `rgba(255,255,255,${0.95 * flick})`; ctx.fillRect(X - wc / 2, yTop, wc, len);
    // энергия бежит вдоль луча от излучателя
    for (let i = 0; i < 5; i++) {
      let p = (t * 1.6 + i / 5) % 1; if (!emitTop) p = 1 - p;
      const y = yTop + len * p, a = 0.55 * Math.sin(p * Math.PI) * env;
      ctx.fillStyle = `rgba(255,255,255,${a})`; ctx.beginPath(); ctx.ellipse(X, y, wc * 0.95, 0.22 * S, 0, 0, TAU); ctx.fill();
    }
    // свечение на концах и искры
    for (const [y, emit] of [[yTop, emitTop], [yBot, emitBot]]) orb(ctx, X, y, (emit ? 1.15 : 0.85) * S * env, 'rgba(255,255,255,0.9)', 'rgba(255,110,190,0.55)');
    const n0 = Math.floor(t * 14);
    for (let i = 0; i < 8; i++) {
      const r1 = Math.abs(Math.sin((n0 + i) * 12.9898 + i * 78.233)), r2 = Math.sin((n0 * 3 + i) * 4.1414 + i);
      const atTop = i % 2 === 0, y = (atTop ? yTop : yBot) + r1 * 0.5 * S * (atTop ? 1 : -1), x = X + r2 * 0.55 * S;
      ctx.fillStyle = 'rgba(255,240,250,0.85)'; ctx.beginPath(); ctx.arc(x, y, (1.5 + r1 * 2) * env, 0, TAU); ctx.fill();
    }
    ctx.restore();
  }
  /** Огонёк на излучателе: тёмный — выключен, мигает всё чаще — заряжается, яркий — стреляет. */
  function drawLaserLamp(ctx, view, h, t) {
    const k = laserK(h, t), S = view[0], { X, yTop, yBot, emitTop, emitBot } = laserEnds(view, h);
    let c0, c1, r;
    if (k >= LASER_WARN && k < LASER_ON) { const u = (k - LASER_WARN) / (LASER_ON - LASER_WARN), on = Math.sin(t * (6 + 22 * u)) > -0.2; r = (0.3 + 0.3 * u) * S; c0 = on ? 'rgba(255,230,160,0.95)' : 'rgba(255,200,120,0.3)'; c1 = on ? 'rgba(255,150,90,0.6)' : 'rgba(255,120,80,0.15)'; }
    else if (k >= LASER_ON && k < LASER_END) { r = 0.55 * S; c0 = 'rgba(255,255,255,1)'; c1 = 'rgba(255,90,180,0.8)'; }
    else { r = 0.2 * S; c0 = 'rgba(190,160,255,0.55)'; c1 = 'rgba(150,120,255,0.18)'; }
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalCompositeOperation = 'lighter';
    if (emitTop) orb(ctx, X, yTop - 0.28 * S, r, c0, c1);
    if (emitBot) orb(ctx, X, yBot + 0.28 * S, r, c0, c1);
    ctx.restore();
  }

  /** imgs: { saw, mine, crystal, spikeball, blade, spike_pole, crusher, dumbbell, spike, anchor, shine, fl, ce } */
  function draw(ctx, view, h, t, imgs) {
    const p = pose(h, t), I = imgs || {};
    glowImg = I.glow;
    switch (h.t) {
      case 'saw': {
        if (h.rail) rail(ctx, view, I, h.x);   // рельс от пола до потолка, по нему ездит пила
        if (h.orbit && h.rotor) {   // ротор: две пилы на общей штанге вокруг ступицы
          const ox = p.x - h.x, oy = p.y - h.y;
          tileAlong(ctx, view, I.arm, h.x - ox, h.y - oy, p.x, p.y, 0.26);
          hub(ctx, view, I, h.x, h.y, 0.36);
        }
        glow(ctx, view, I.shine, p.x, p.y, h.r * 1.5, 0.35);
        const a = t * (h.spinV || 7) * (h.dir || 1);
        if (!sprite(ctx, view, I.saw, p.x, p.y, h.r * 2.1, h.r * 2.1, a)) fallback(ctx, view, shapes(h, t), '#efe6ff');
        break;
      }
      case 'ball':
        glow(ctx, view, I.shine, p.x, p.y, h.r * 1.4, 0.3);
        if (!sprite(ctx, view, I.spikeball, p.x, p.y, h.r * 2.2, h.r * 2.2, t * 2)) fallback(ctx, view, shapes(h, t), '#ffd0e4');
        break;
      case 'mine':
        if (h.chain) { const wy = h.chain === 'ce' ? ceilAt(I, h.x) : floorAt(I, h.x); chain(ctx, view, h.x, wy, p.x, p.y, I); plate(ctx, view, I, h.x, wy, 0.6, h.chain !== 'ce'); }
        glow(ctx, view, I.shine, p.x, p.y, h.r * 1.5, 0.35);
        if (!sprite(ctx, view, I.mine, p.x, p.y, h.r * 2.2, h.r * 2.2, p.a)) fallback(ctx, view, shapes(h, t), '#e9dcff');
        break;
      case 'pend': {
        const s = h.size || 1;
        // кольцо кристалла и центр спрайта — в системе кристалла (повёрнуты вместе с ним), поэтому цепь всегда входит в кольцо
        const ring = rot(0, 0.8 * s, p.a), mid = rot(0, 0.1 * s, p.a);
        chain(ctx, view, h.x, h.y - 0.3, p.x + ring[0], p.y + ring[1], I);   // цепь от анкера до кольца кристалла
        sprite(ctx, view, I.anchor, h.x, h.y - 0.26, 0.62, 0.62, 0);
        glow(ctx, view, I.shine, p.x, p.y, 1.1 * s, 0.3);
        if (!sprite(ctx, view, I.crystal, p.x + mid[0], p.y + mid[1], 0.6 * s, 1.62 * s, p.a)) fallback(ctx, view, shapes(h, t), '#c9f5ea');
        break;
      }
      case 'bar': {
        const ex = Math.cos(p.a) * h.len / 2, ey = Math.sin(p.a) * h.len / 2;
        tileAlong(ctx, view, I.arm, p.x - ex, p.y - ey, p.x + ex, p.y + ey, 0.22);
        for (const s of [1, -1]) { glow(ctx, view, I.shine, p.x + ex * s, p.y + ey * s, h.r * 1.3, 0.3); if (!sprite(ctx, view, I.spikeball, p.x + ex * s, p.y + ey * s, h.r * 2.2, h.r * 2.2, t * 3)) fallback(ctx, view, [circle([p.x + ex * s, p.y + ey * s], h.r * 0.86)], '#ffd0e4'); }
        hub(ctx, view, I, p.x, p.y, 0.34);
        break;
      }
      case 'blade':
        glow(ctx, view, I.shine, p.x, p.y, h.len * 0.6, 0.25);
        if (!sprite(ctx, view, I.blade, p.x, p.y, h.len * 0.2, h.len, (h.ang || 0) * Math.PI / 180 + p.a)) fallback(ctx, view, shapes(h, t), '#ffe9a8');
        break;
      case 'pole':
        if (h.rail) rail(ctx, view, I, h.x);
        if (!sprite(ctx, view, I.spike_pole, p.x, p.y, h.h * 0.334, h.h, 0)) fallback(ctx, view, shapes(h, t), '#e9dcff');
        break;
      case 'piston': {
        const dir = h.dir || -1;
        // гильза, из которой выезжает таран; гильза стоит на стойке, вкопанной в ближнюю стену (всё — картинки)
        // гильза: отверстие (6% длины от торца на картинке) стоит ровно в h.x, ось — на высоте тарана
        const gl = sleeveLen(h), gc = h.x - dir * gl * 0.44, gm = gc - dir * gl * 0.12;
        if (h.wall) { const wy = h.wall === 'ce' ? ceilAt(I, gm) : floorAt(I, gm); tileV(ctx, view, I.post, gm, wy, h.y, 0.34); plate(ctx, view, I, gm, wy, 0.8, h.wall !== 'ce'); }
        // снаряды рисуются под гильзой: вылетают из отверстия и летят дальше; в конце дальности тают
        for (const b of bullets(h, t)) {
          // шлейф: ровный сужающийся след от хвоста ракеты назад (не заходит в гильзу)
          const tail = b.x - dir * BULLET_L * 0.85, len = Math.min(2.6, Math.max(0, (tail - h.x) * dir));
          if (len > 0.05) {
            const end = tail - dir * len;
            ctx.setTransform(view[0], 0, 0, view[3], view[4], view[5]);
            const g = ctx.createLinearGradient(tail, 0, end, 0);
            g.addColorStop(0, 'rgba(255,244,200,0.85)'); g.addColorStop(0.35, 'rgba(255,200,215,0.5)'); g.addColorStop(1, 'rgba(255,200,215,0)');
            ctx.fillStyle = g;
            ctx.beginPath(); ctx.moveTo(tail, b.y + 0.13); ctx.lineTo(end, b.y + 0.03); ctx.lineTo(end, b.y - 0.03); ctx.lineTo(tail, b.y - 0.13); ctx.closePath(); ctx.fill();
          }
          const mid = b.x - dir * Math.cos(b.a) * BULLET_L / 2, my = b.y - dir * Math.sin(b.a) * BULLET_L / 2;
          // высота 0.4: непрозрачная часть снаряда (90%) = хитбоксу ±0.18
          if (ok(I.ram)) sprite(ctx, view, I.ram, mid, my, BULLET_L, 0.4, (dir > 0 ? Math.PI : 0) + b.a);
          else sprite(ctx, view, I.blade, mid, my, 0.5, BULLET_L, (dir > 0 ? Math.PI / 2 : -Math.PI / 2) + b.a);
        }
        if (ok(I.sleeve)) sprite(ctx, view, I.sleeve, gc, h.y, gl, 0.7, dir > 0 ? Math.PI : 0);
        break;
      }
      case 'flytrap': {   // лиана от стены до головы, голова-мухоловка раскрытой пастью от стены
        tileV(ctx, view, I.vine_stem, p.x, h.base, p.y, 0.32);
        if (!ok(I.vine_stem)) line(ctx, view, p.x, h.base, p.x, p.y, 0.18, '#7cc77a');
        const s = 1.35 + 0.1 * p.k;
        if (!sprite(ctx, view, I.flytrap, p.x, p.y + (h.wall !== 'ce' ? 0.15 : -0.15), s, s, p.a)) fallback(ctx, view, shapes(h, t).slice(0, 1), '#b9eba0');
        break;
      }
      case 'weed':
        if (!sprite(ctx, view, I.tumbleweed, p.x, p.y, (h.r || 0.8) * 2.15, (h.r || 0.8) * 2.15, p.a)) fallback(ctx, view, shapes(h, t), '#e8c98f');
        break;
      case 'dragon': {   // от хвоста к голове, голова поверх
        const cols = shapes(h, t);
        for (let i = cols.length - 1; i >= 0; i--) {
          const c = cols[i], im = i ? I.dragon_body : I.dragon_head, s = i ? 0.95 : 1.4;
          if (!sprite(ctx, view, im, c.c[0], c.c[1], s, s, 0)) fallback(ctx, view, [c], i ? '#ff9a8a' : '#ffcf6b');
        }
        break;
      }
      case 'icicle': {
        if (p.gone) break;
        const L = (h.len || 1.4) * Math.max(0.05, p.k);
        if (!sprite(ctx, view, I.icicle, p.x, p.y - L / 2, L * 0.3, L, 0)) fallback(ctx, view, [{ kind: 'poly', pts: [[p.x - 0.24, p.y], [p.x + 0.24, p.y], [p.x, p.y - L]] }], '#cdeeff');
        break;
      }
      case 'laser': {
        drawLaser(ctx, view, h, t);
        // излучатель на стене, из которой бьёт луч (у старых уровней без wall — на обеих)
        for (const [y, up] of [[h.top, false], [h.bot, true]].filter(([, up]) => !h.wall || (h.wall === 'fl') === up)) {
          const ok1 = sprite(ctx, view, I.laser_emitter, h.x, y + (up ? 0.35 : -0.35), 0.9, 0.9, up ? Math.PI : 0);
          if (!ok1) fallback(ctx, view, [{ kind: 'poly', pts: rect(h.x, y + (up ? 0.25 : -0.25), 0.7, 0.5) }], '#c9b6ff');
        }
        drawLaserLamp(ctx, view, h, t);
        break;
      }
      case 'island': break;   // рисуется вместе со стенами (Locations.drawWalls): та же текстура и кромка
      case 'crusher': {
        const w = h.w || 2.2, im = I.crusher;
        if (!im || !im.naturalWidth) { fallback(ctx, view, shapes(h, t), '#efe6ff'); break; }
        // три куска спрайта: крепление сверху, шток (растягивается), пята с шипами
        const S = view[0], iw = im.naturalWidth, ih = im.naturalHeight, k = w / iw;   // мир на пиксель
        const cut = [0, 0.2, 0.36, 0.62, 0.74, 1].map(v => v * ih);
        const topH = (cut[1] - cut[0]) * k, footH = (cut[5] - cut[4]) * k;
        const footTop = p.y + 0.31 + footH - 0.62, mountBottom = h.top + 0.25 - topH;
        const X = view[0] * p.x + view[4], Y = v => view[3] * v + view[5];
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.drawImage(im, 0, cut[0], iw, cut[1] - cut[0], X - w * S / 2, Y(h.top + 0.25), w * S, topH * S);
        if (mountBottom > footTop) ctx.drawImage(im, 0, cut[2], iw, cut[3] - cut[2], X - w * S / 2, Y(mountBottom), w * S, (mountBottom - footTop) * S + 1);
        ctx.drawImage(im, 0, cut[4], iw, cut[5] - cut[4], X - w * S / 2, Y(footTop), w * S, footH * S);
        break;
      }
      case 'spikes': {
        const a = deg(h.ang || 0), n = h.n || 1, step = h.step || 1, im = I.spike;
        const tx = Math.cos(a), ty = Math.sin(a);
        for (let i = 0; i < n; i++) {
          const bx = h.x + tx * step * (i + 0.5), by = h.y + ty * step * (i + 0.5);
          const iw = im && (im.naturalWidth || im.width);
          if (iw) {
            const k = iw / 256, sh = 126 * k, sw = 230 * k, ht = h.ht || 0.55;
            const sx = view[0] * bx + view[4], sy = view[3] * by + view[5], S = view[0];
            ctx.setTransform(Math.cos(-a), Math.sin(-a), -Math.sin(-a), Math.cos(-a), sx, sy);
            if (I.spikeFull) ctx.drawImage(im, -step * S * 0.46, -ht * 1.12 * S, step * S * 0.92, ht * 1.18 * S);   // новый шип: картинка без полей, основание чуть в стене
            else ctx.drawImage(im, 13 * k, 65 * k, sw, sh, -step * S / 2, -ht * S, step * S, ht * S);
          } else fallback(ctx, view, shapes({ t: 'spikes', x: bx - tx * step / 2, y: by - ty * step / 2, ang: h.ang, n: 1, step }, t), '#fff6dc');
        }
        break;
      }
    }
  }

  window.Hazards = { GROUND, CEIL, islandPts, profileAt, profileMax, profileMin, pose, shapes, span, draw, stroke };
})();
