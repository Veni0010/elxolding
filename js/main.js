/* ELXOLDING — скролл-видеофон: MP4 (каждый кадр ключевой), кадр выбирается по прокрутке */
(() => {
  'use strict';

  // ---------- Настройки ----------
  const VIDEO_SRC = 'video/lab-scroll.mp4';
  const VIDEO_SRC_MOBILE = 'video/lab-scroll-mobile.mp4'; // если есть — используем на мобильных
  const FPS = 30;            // частота кадров видео (для мобильного файла поменяйте на 15)
  const INERTIA = 0.12;      // 0.04 — очень плавно, 1 — без сглаживания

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
  const video = document.getElementById('video');
  const chapterEls = CHAPTERS.map((_, i) => document.querySelector(`[data-chapter="${i}"]`));
  const railBtns = [...document.querySelectorAll('[data-rail]')];
  const railFill = document.getElementById('railFill');
  const frameNo = document.getElementById('frameNo');
  const frameTotal = document.getElementById('frameTotal');
  const loadLabel = document.getElementById('loadLabel');
  const cue = document.getElementById('cue');
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let frameCount = 800;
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

  // ---------- Видео ----------
  let ready = false, lastFrame = -1;
  let seekPending = false;          // ждём завершения предыдущего seek
  let lastSeekTime = 0;             // троттлинг seek на мобильных
  const MIN_SEEK_INTERVAL = isMobile ? 66 : 0; // ~15 Гц на мобильных

  video.muted = true;
  video.playsInline = true;
  video.setAttribute('playsinline', '');
  video.setAttribute('webkit-playsinline', '');

  video.addEventListener('seeked', () => {
    seekPending = false;
  });

  video.addEventListener('loadedmetadata', () => {
    // Для мобильного файла FPS может отличаться — уточняем по факту,
    // но безопаснее задать вручную. Здесь оставляем глобальный FPS.
    frameCount = Math.max(1, Math.round(video.duration * FPS));
    frameTotal.textContent = String(frameCount);
    ready = true;
    lastFrame = -1;
    seekPending = false;
    // «будим» декодер (нужно iOS Safari), затем сразу ставим на паузу
    const pr = video.play();
    if (pr && pr.then) pr.then(() => video.pause()).catch(() => {});
    else video.pause();
  });

  // Загрузка источника
  if (isMobile) {
    // На мобильных — прямой src без fetch/Blob, чтобы не убить память.
    video.preload = 'metadata';
    // Если есть отдельный лёгкий файл — используем его, иначе основной.
    // Проверку наличия делаем лениво: просто пробуем мобильный, при ошибке — основной.
    video.src = VIDEO_SRC_MOBILE;
    video.addEventListener('error', function onErr() {
      video.removeEventListener('error', onErr);
      video.src = VIDEO_SRC;
    });
  } else {
    // Десктоп: грузим целиком в память, чтобы перемотка не ждала сеть.
    video.preload = 'auto';
    (async () => {
      try {
        const res = await fetch(VIDEO_SRC);
        if (!res.ok || !res.body) throw new Error('fetch');
        const total = Number(res.headers.get('Content-Length')) || 0;
        const reader = res.body.getReader();
        const chunks = [];
        let got = 0;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          chunks.push(value);
          got += value.length;
          if (total) loadLabel.textContent = `Загрузка ${Math.round((got / total) * 100)}%`;
        }
        video.src = URL.createObjectURL(new Blob(chunks, { type: 'video/mp4' }));
      } catch (e) {
        video.src = VIDEO_SRC;
      }
      loadLabel.textContent = '';
    })();
  }

  const seek = (p) => {
    if (!ready) return;
    if (seekPending) return;                       // ждём завершения предыдущего
    if (video.seeking) return;                    // дублирующая защита
    const now = performance.now();
    if (now - lastSeekTime < MIN_SEEK_INTERVAL) return; // троттлинг на мобильных
    const f = Math.min(frameCount - 1, Math.max(0, Math.round(p * (frameCount - 1))));
    if (f === lastFrame) return;
    lastFrame = f;
    lastSeekTime = now;
    seekPending = true;
    const t = (f + 0.5) / FPS;                    // середина кадра — без промаха на соседний
    if (typeof video.fastSeek === 'function') video.fastSeek(t);
    else video.currentTime = t;
  };

  // ---------- Интерфейс поверх видео ----------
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
    // На мобильных — без сглаживания, идём строго за скроллом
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
  requestAnimationFrame(tick);
})();