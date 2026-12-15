/* ELXOLDING — скролл-фон: image sequence, кадр выбирается по прокрутке */
(() => {
  'use strict';

  // ---------- Настройки ----------
  const SEQ_COUNT = 324;                 // число кадров в img/seq (ls img/seq | wc -l)
  const SEQ_EXT = 'webp';                // 'webp' или 'jpg'
  const SEQ_PATH = (i) => `img/seq/f_${String(i + 1).padStart(3, '0')}.${SEQ_EXT}`;
  const CONCURRENCY = 6;                 // сколько кадров грузить параллельно
  const INERTIA = 0.12;                  // 0.04 — очень плавно, 1 — без сглаживания

  // ---------- Определение мобильного ----------
  const isMobile =
    matchMedia('(pointer: coarse)').matches ||
    window.innerWidth < 760 ||
    /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);

  // ---------- Появление и исчезновение глав (доля прокрутки 0…1) ----------
  const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const band = (p, a, b, f) => Math.min(sm(a - f, a, p), 1 - sm(b, b + f, p));
  const CHAPTERS = [
    { vis: (p) => 1 - sm(0.035, 0.085, p), mid: -1 },       // 00 Вход
    { vis: (p) => band(p, 0.115, 0.29, 0.04), mid: 0.2 },   // 01 Химия
    { vis: (p) => band(p, 0.395, 0.565, 0.04), mid: 0.48 }, // 02 Физика
    { vis: (p) => band(p, 0.65, 0.825, 0.04), mid: 0.74 },  // 03 Биология
    { vis: (p) => sm(0.875, 0.93, p), mid: 2 },             // 04 Партнёр
  ];
  const activeRail = (p) => (p < 0.1 ? 0 : p < 0.34 ? 1 : p < 0.61 ? 2 : p < 0.865 ? 3 : 4);

  // ---------- Элементы ----------
  const hero = document.getElementById('hero');
  const seqEl = document.getElementById('seq');
  const chapterEls = CHAPTERS.map((_, i) => document.querySelector(`[data-chapter="${i}"]`));
  const railBtns = [...document.querySelectorAll('[data-rail]')];
  const railFill = document.getElementById('railFill');
  const frameNo = document.getElementById('frameNo');
  const frameTotal = document.getElementById('frameTotal');
  const loadLabel = document.getElementById('loadLabel');
  const cue = document.getElementById('cue');
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const frameCount = SEQ_COUNT;
  frameTotal.textContent = String(frameCount);

  // ---------- Прокрутка ----------
  let target = 0, cur = 0, lastP = -1;

  const scrollRange = () => {
    const top = hero.getBoundingClientRect().top + window.scrollY;
    return { top, len: Math.max(1, hero.offsetHeight - window.innerHeight) };
  };
  const onScroll = () => {
    const { top, len } = scrollRange();
    target = Math.min(1, Math.max(0, (window.scrollY - top) / len));
  };
  const jump = (at) => {
    const { top, len } = scrollRange();
    window.scrollTo({ top: top + at * len, behavior: reduceMotion ? 'auto' : 'smooth' });
  };
  document.querySelectorAll('[data-jump]').forEach((el) => {
    el.addEventListener('click', () => jump(parseFloat(el.dataset.jump)));
  });
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll);

  // ---------- Image sequence: предзагрузка ----------
  const cache = new Array(SEQ_COUNT);
  let loaded = 0;
  let nextToLoad = 0;

  const loadNext = () => {
    if (nextToLoad >= SEQ_COUNT) return;
    const i = nextToLoad++;
    const img = new Image();
    img.decoding = 'async';
    img.onload = img.onerror = () => {
      loaded++;
      if (loadLabel) {
        if (loaded < SEQ_COUNT) {
          loadLabel.textContent = `Загрузка ${Math.round((loaded / SEQ_COUNT) * 100)}%`;
        } else {
          loadLabel.textContent = '';
        }
      }
      loadNext();
    };
    img.src = SEQ_PATH(i);
    cache[i] = img;
  };
  for (let k = 0; k < CONCURRENCY; k++) loadNext();

  // ---------- Показ кадра ----------
  let lastFrame = -1;
  const seek = (p) => {
    const f = Math.min(SEQ_COUNT - 1, Math.max(0, Math.round(p * (SEQ_COUNT - 1))));
    if (f === lastFrame) return;
    lastFrame = f;
    const img = cache[f];
    if (img && img.complete && img.naturalWidth) {
      seqEl.src = img.src;
    } else {
      // Кадр ещё не догрузился — подставляем напрямую, браузер догрузит
      seqEl.src = SEQ_PATH(f);
    }
  };

  // ---------- Интерфейс поверх фона ----------
  const updateUI = (p) => {
    CHAPTERS.forEach((c, i) => {
      const el = chapterEls[i];
      const o = Math.max(0, Math.min(1, c.vis(p)));
      const y = (1 - o) * 26 * (p < c.mid ? 1 : -1);
      el.style.opacity = o.toFixed(3);
      el.style.transform = `translateY(${y.toFixed(1)}px)`;
      el.style.visibility = o < 0.02 ? 'hidden' : 'visible';
      el.setAttribute('aria-hidden', o < 0.5 ? 'true' : 'false');
    });
    const a = activeRail(p);
    railBtns.forEach((b, i) => b.setAttribute('aria-current', i === a ? 'step' : 'false'));
    railFill.style.height = `${(p * 100).toFixed(2)}%`;
    frameNo.textContent = String(Math.round(p * (frameCount - 1)) + 1).padStart(3, '0');
    cue.style.opacity = (1 - sm(0, 0.035, p)).toFixed(3);
  };

  // ---------- Цикл ----------
  const tick = () => {
    // На мобильных — без сглаживания: кадры меняются мгновенно, лаг не нужен
    const k = reduceMotion || isMobile ? 1 : INERTIA;
    const d = target - cur;
    if (Math.abs(d) > 0.00004) cur += d * k;
    else cur = target;
    seek(cur);
    const q = Math.round(cur * 4000) / 4000;
    if (q !== lastP) { lastP = q; updateUI(q); }
    requestAnimationFrame(tick);
  };

  onScroll();
  cur = target;
  // Первый кадр — сразу
  if (cache[0] && cache[0].complete) seqEl.src = cache[0].src;
  requestAnimationFrame(tick);
})();
