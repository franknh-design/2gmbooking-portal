/* xmas.js v1.1 — julestemning på de offentlige sidene (www.2gm.no).
   Lastes av site.js bare i desember, så siden er uendret resten av året.
     · julelenke under kontaktlinja på alle sidene
     · lett snøfall over toppbildet, bak teksten
     · nissen med sleden én tur forbi per besøk
     · rød «prisboble» med juletre og julehilsen på toppbildet (norsk/engelsk)
   Figurene er de samme som i Booking Admin (2gmbooking/js/xmas.js).
   Ingenting kan klikkes på eller flytter innholdet. Har besøkende bedt om
   redusert bevegelse, vises bare lenken og bobla. */
(function () {
  'use strict';
  const L = '#5C3A1E';
  // Beina løper: lår som svinger fra hofta og legg som bøyer i kneet (SMIL, så
  // dreiepunktet er likt i alle nettlesere). Høyre vei = negativ rotasjon.
  const STEP_S = 0.62;
  function leg(x, phase) {
    const rot = (values, times) => '<animateTransform attributeName="transform" type="rotate" values="' + values
      + '" keyTimes="' + times + '" dur="' + STEP_S + 's" begin="-' + (phase * STEP_S).toFixed(3) + 's" repeatCount="indefinite"/>';
    const bone = '<line x1="0" y1="0" x2="0" y2="8.5" stroke="' + L + '" stroke-width="3" stroke-linecap="round"/>';
    return '<g transform="translate(' + x + ',33)"><g>' + rot('30;-30;30', '0;.5;1') + bone
      + '<g transform="translate(0,8.5)"><g>' + rot('12;60;4;4;12', '0;.25;.5;.75;1') + bone + '</g></g></g></g>';
  }
  function deer(x, rudolf) {
    const p = (x / 68) * 0.37 % 1; // hver rein litt forskjøvet, så de ikke går i takt
    return '<g transform="translate(' + x + ',10)">'
      + leg(12, p) + leg(17, (p + 0.5) % 1) + leg(33, (p + 0.35) % 1) + leg(38, (p + 0.85) % 1)
      + '<ellipse cx="8" cy="25" rx="3.5" ry="2.5" fill="#F3E9DC"/>'
      + '<ellipse cx="25" cy="28" rx="18" ry="8" fill="#A0682F"/>'
      + '<ellipse cx="25" cy="31" rx="12" ry="4" fill="#C08A55"/>'
      + '<path d="M35 24 L42 32 L51 17 L45 12Z" fill="#A0682F"/>'
      + '<path d="M38 27 Q41 30 43 27" stroke="#C8102E" stroke-width="2.5" fill="none"/>'
      + '<circle cx="41" cy="30" r="1.6" fill="#D4A017"/>'
      + '<path d="M44 9 Q41 2 38 0 M42 5 L37 5 M41 3 Q43 0 42 -3" stroke="#6B4423" stroke-width="1.8" fill="none" stroke-linecap="round"/>'
      + '<path d="M48 9 Q50 2 54 0 M50 4 L55 4 M51 2 Q50 -1 52 -3" stroke="#6B4423" stroke-width="1.8" fill="none" stroke-linecap="round"/>'
      + '<ellipse cx="44" cy="10" rx="2.5" ry="1.5" fill="#8A5A2B" transform="rotate(-30 44 10)"/>'
      + '<ellipse cx="51" cy="13" rx="7" ry="5" fill="#A0682F" transform="rotate(15 51 13)"/>'
      + '<circle cx="51" cy="11" r="1.1" fill="#1a1a1a"/>'
      + (rudolf ? '<circle class="xmas-rnose" cx="58" cy="15.5" r="3.2" fill="#E0201B"/>'
                : '<circle cx="57.5" cy="15.5" r="1.8" fill="#2b1a10"/>')
      + '</g>';
  }
  function svg() {
    const xs = [100, 168, 236, 304];
    const last = xs[xs.length - 1];
    const w = last + 64;
    return { w, html:
      '<svg width="' + w + '" height="64" viewBox="0 -4 ' + w + ' 68" xmlns="http://www.w3.org/2000/svg">'
      + '<style>@keyframes xmasNose{0%,100%{fill:#E0201B;filter:drop-shadow(0 0 1px #ff4d4d)}50%{fill:#FF5A4A;filter:drop-shadow(0 0 5px #ff3b3b)}}'
      + '.xmas-rnose{animation:xmasNose 1.6s ease-in-out infinite}'
      + '@keyframes xmasGlit{0%{opacity:.9;transform:translateX(0)}100%{opacity:0;transform:translateX(-26px)}}'
      + '.xmas-g{animation:xmasGlit 1.1s linear infinite}</style>'
      // glitter bak sleden
      + [[-4, 44, 0], [-10, 52, .35], [-2, 30, .7], [-14, 38, .2], [-8, 58, .55]].map(g =>
          '<circle class="xmas-g" cx="' + g[0] + '" cy="' + g[1] + '" r="1.6" fill="#FFD966" style="animation-delay:' + g[2] + 's"/>').join('')
      // seletøy + tømmer
      + '<path d="M86 42 L' + (last + 46) + ' 42" stroke="#D4A017" stroke-width="1.5"/>'
      + '<path d="M66 30 Q' + Math.round((66 + last + 41) / 2) + ' 20 ' + (last + 41) + ' 38" stroke="#7A4A1E" stroke-width="1" fill="none"/>'
      // gavesekk
      + '<ellipse cx="22" cy="34" rx="13" ry="14" fill="#8B5A2B"/><path d="M15 21 Q22 16 29 21" stroke="#5C3A1E" stroke-width="2" fill="none"/>'
      + '<rect x="8" y="27" width="11" height="10" fill="#2E7D32"/><rect x="12.5" y="27" width="2" height="10" fill="#D4A017"/>'
      + '<rect x="24" y="24" width="10" height="9" fill="#1E5AA8"/><rect x="28" y="24" width="2" height="9" fill="#fff"/>'
      // nissen
      + '<ellipse cx="50" cy="36" rx="11" ry="12" fill="#C8102E"/>'
      + '<circle cx="52" cy="22" r="7" fill="#F4CBA8"/>'
      + '<path d="M45 23 Q46 33 52 34 Q58 33 59 23 Q55 27 52 27 Q49 27 45 23Z" fill="#fff"/>'
      + '<circle cx="54.5" cy="20.5" r="1" fill="#1a1a1a"/><circle cx="56" cy="23.5" r="1.4" fill="#E88A78"/>'
      + '<path d="M44 18 Q46 6 52 4 Q58 3 62 10 Q58 9 57 11 L59 18Z" fill="#C8102E"/><circle cx="62" cy="11" r="2.8" fill="#fff"/>'
      + '<rect x="43" y="16" width="17" height="4.5" rx="2.2" fill="#fff"/>'
      + '<path d="M57 32 L66 30" stroke="#C8102E" stroke-width="4" stroke-linecap="round"/><circle cx="66.5" cy="30" r="2.4" fill="#2E7D32"/>'
      // sleden
      + '<path d="M8 52 L8 36 Q8 31 13 33 L30 40 L66 40 Q74 40 78 31 Q82 24 87 28 Q88 35 82 45 Q77 52 68 52Z" fill="#C8102E" stroke="#8E0B20" stroke-width="1"/>'
      + '<path d="M12 46 L76 46" stroke="#D4A017" stroke-width="1.5"/>'
      + '<line x1="20" y1="52" x2="22" y2="58" stroke="#D4A017" stroke-width="2"/><line x1="64" y1="52" x2="62" y2="58" stroke="#D4A017" stroke-width="2"/>'
      + '<path d="M2 58 L80 58 Q92 58 92 50 Q92 45 87 46" stroke="#D4A017" stroke-width="2.5" fill="none" stroke-linecap="round"/>'
      + xs.map((x, i) => deer(x, i === xs.length - 1)).join('')
      + '</svg>' };
  }
  function garland() {
    const bar = document.querySelector('.contact-bar') || document.querySelector('.site-header');
    if (!bar) return;
    const G = '#1B6B35', R = '#C8102E', Y = '#D4A017';
    const hang = (x, art) => '<line x1="' + x + '" y1="3" x2="' + x + '" y2="9" stroke="' + Y + '" stroke-width="1"/>'
      + '<g transform="translate(' + x + ',9)">' + art + '</g>';
    const ball = '<rect x="-2" y="0" width="4" height="3" fill="' + Y + '"/><circle cx="0" cy="9" r="6.5" fill="#173F2A"/>'
      + '<path d="M-5.5 8 Q0 11 5.5 8" stroke="#fff" stroke-width="1.6" fill="none"/>';
    const heart = '<path d="M0 15 C-9 9 -8 1 -3.5 1 C-1.5 1 0 3 0 4 C0 3 1.5 1 3.5 1 C8 1 9 9 0 15Z" fill="' + R + '"/>'
      + '<path d="M0 10.5 C-4 8 -3.5 4.5 -1.6 4.5 C-.7 4.5 0 5.4 0 6 C0 5.4 .7 4.5 1.6 4.5 C3.5 4.5 4 8 0 10.5Z" fill="#fff"/>';
    const star = '<path d="M0 0 L2.4 5.2 L8 5.8 L3.8 9.6 L5 15 L0 12.2 L-5 15 L-3.8 9.6 L-8 5.8 L-2.4 5.2Z" fill="#E0A030"/>';
    const tree = '<path d="M0 0 L5 6 L2.5 6 L7 11.5 L3 11.5 L8 17 L-8 17 L-3 11.5 L-7 11.5 L-2.5 6 L-5 6Z" fill="' + G + '"/>'
      + '<rect x="-1.3" y="17" width="2.6" height="3" fill="#6B4423"/>';
    const W = 240;
    const tile = '<svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="32" viewBox="0 0 ' + W + ' 32">'
      + '<path d="M-30 3 Q0 11 30 3 Q60 11 90 3 Q120 11 150 3 Q180 11 210 3 Q240 11 270 3" stroke="' + Y + '" stroke-width="1.2" fill="none"/>'
      + hang(30, ball) + hang(90, heart) + hang(150, star) + hang(210, tree) + '</svg>';
    const el = document.createElement('div');
    el.setAttribute('aria-hidden', 'true');
    el.style.cssText = 'position:absolute;left:0;right:0;top:100%;height:32px;pointer-events:none;z-index:3;'
      + 'background:url("data:image/svg+xml,' + encodeURIComponent(tile) + '") repeat-x 0 0';
    bar.style.position = 'relative';
    bar.appendChild(el);
  }

  function snow(hero) {
    const c = document.createElement('canvas');
    c.setAttribute('aria-hidden', 'true');
    c.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:1';
    hero.insertBefore(c, hero.querySelector('.hero-inner')); // bak teksten
    const g = c.getContext('2d');
    const rnd = (a, b) => a + Math.random() * (b - a);
    let w = 0, h = 0, flakes = [];
    function size() {
      const d = Math.min(2, window.devicePixelRatio || 1);
      w = hero.clientWidth; h = hero.clientHeight;
      c.width = w * d; c.height = h * d;
      g.setTransform(d, 0, 0, d, 0, 0);
      const n = Math.min(90, Math.round(w * h / 11000));
      while (flakes.length < n) flakes.push({ x: rnd(0, w), y: rnd(0, h), r: rnd(1, 3), v: rnd(14, 34), a: rnd(0, 6.3), o: rnd(0.45, 0.9) });
      flakes.length = n;
    }
    size();
    window.addEventListener('resize', size);
    let visible = true, last = 0;
    function frame(t) {
      if (!visible) return;
      const dt = Math.min(0.05, (t - last) / 1000 || 0); last = t;
      g.clearRect(0, 0, w, h);
      g.fillStyle = '#fff';
      flakes.forEach(f => {
        f.y += f.v * dt; f.a += dt * 0.8; f.x += Math.sin(f.a) * 9 * dt;
        if (f.y > h + 4) { f.y = -4; f.x = rnd(0, w); }
        g.globalAlpha = f.o;
        g.beginPath(); g.arc(f.x, f.y, f.r, 0, 6.3); g.fill();
      });
      requestAnimationFrame(frame);
    }
    // Tegner bare når bildet er på skjermen — ellers brukes batteri til ingenting.
    if ('IntersectionObserver' in window) {
      visible = false;
      new IntersectionObserver(e => {
        const now = e[e.length - 1].isIntersecting;
        if (now && !visible) { visible = true; requestAnimationFrame(frame); }
        visible = now;
      }).observe(hero);
    } else requestAnimationFrame(frame);
  }

  function sleigh(hero) {
    try { if (sessionStorage.getItem('xmas_sleigh')) return; sessionStorage.setItem('xmas_sleigh', '1'); } catch (e) {}
    if (typeof hero.animate !== 'function') return;
    const vw = hero.clientWidth, scale = vw < 700 ? 0.5 : 0.85, s = svg(), w = s.w * scale;
    const box = document.createElement('div');
    box.setAttribute('aria-hidden', 'true');
    box.style.cssText = 'position:absolute;inset:0;overflow:hidden;pointer-events:none;z-index:1';
    box.innerHTML = '<div style="position:absolute;left:0;top:0;line-height:0;will-change:transform"><div style="transform-origin:0 0;transform:scale(' + scale + ')">' + s.html + '</div></div>';
    hero.insertBefore(box, hero.querySelector('.hero-inner')); // bak teksten
    const frames = [];
    for (let i = 0; i <= 10; i++) {
      const t = i / 10;
      frames.push({ transform: 'translate(' + (-w - 20 + t * (vw + w + 40)) + 'px,' + (58 - 18 * t + Math.sin(t * 9.4) * 6) + 'px) rotate(' + (-2 + Math.cos(t * 9.4) * 2) + 'deg)' });
    }
    const a = box.firstChild.animate(frames, { duration: Math.max(9000, Math.min(17000, vw * 10)), easing: 'linear' });
    a.onfinish = a.oncancel = () => box.remove();
  }

  // Julehilsen formet som en prisboble. Ligger på høyre side av toppbildet; på
  // smale skjermer nederst til høyre, og bildet får litt ekstra høyde hvis bobla
  // ellers ville dekket knapper eller tekst.
  function greeting(hero) {
    const TXT = {
      nb: ['2GM ønsker alle', 'en riktig', 'God Jul', '2GM ønsker alle en riktig God Jul'],
      en: ['2GM wishes', 'everyone a', 'Merry Christmas', '2GM wishes everyone a Merry Christmas'],
    };
    const burst = (n, r1, r2) => {
      let d = '';
      for (let i = 0; i < n * 2; i++) {
        const r = i % 2 ? r2 : r1, v = Math.PI * i / n;
        d += (i ? 'L' : 'M') + (120 + r * Math.sin(v)).toFixed(1) + ' ' + (120 - r * Math.cos(v)).toFixed(1);
      }
      return d + 'Z';
    };
    const dot = (x, y, c) => '<circle cx="' + x + '" cy="' + y + '" r="3.1" fill="' + c + '"/>';
    const tree = '<rect x="115" y="103" width="10" height="11" fill="#6B4423"/>'
      + '<path d="M120 36 L138 60 L130 60 L147 82 L137 82 L155 105 L85 105 L103 82 L93 82 L110 60 L102 60Z" fill="#1B6B35" stroke="#0F4A23" stroke-width="1.5" stroke-linejoin="round"/>'
      + '<path d="M108 64 Q120 73 133 64 M99 87 Q120 98 141 87" stroke="#FFD966" stroke-width="2" fill="none"/>'
      + dot(114, 57, '#FFD966') + dot(127, 78, '#FF6B5E') + dot(109, 80, '#FFD966') + dot(101, 99, '#FF6B5E') + dot(120, 100, '#FFD966') + dot(139, 99, '#FF6B5E')
      + '<path d="M120 22 L123.6 31 L133 31.6 L125.7 37.6 L128.2 47 L120 41.7 L111.8 47 L114.3 37.6 L107 31.6 L116.4 31Z" fill="#FFD966"/>';
    const el = document.createElement('div');
    el.setAttribute('role', 'img');
    const inner = hero.querySelector('.hero-inner');
    function draw() {
      const en = document.documentElement.lang === 'en', t = TXT[en ? 'en' : 'nb'];
      el.setAttribute('aria-label', t[3]);
      const line = (y, size, txt, extra) => '<text x="120" y="' + y + '" font-size="' + size + '" ' + (extra || '') + '>' + txt + '</text>';
      el.innerHTML = '<svg viewBox="0 0 240 240" width="100%" height="100%" style="display:block;filter:drop-shadow(0 6px 14px rgba(0,0,0,.45))">'
        + '<path d="' + burst(22, 119, 104) + '" fill="#FFD966"/><path d="' + burst(22, 113, 99) + '" fill="#C8102E"/>'
        + tree
        + '<g fill="#fff" text-anchor="middle" font-family="-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,Arial,sans-serif" font-weight="700">'
        + line(134, 17, t[0]) + line(153, 17, t[1])
        + (en ? line(176, 25, 'Merry', SCRIPT) + line(200, 25, 'Christmas', SCRIPT) : line(190, 41, t[2], SCRIPT))
        + '</g></svg>';
    }
    const SCRIPT = 'font-family="Georgia,Times New Roman,serif" font-style="italic" fill="#FFE9A8"';
    function place() {
      const vw = hero.clientWidth, wide = vw >= 1000, size = wide ? 250 : vw >= 600 ? 190 : 140;
      inner.style.paddingBottom = '';
      el.style.cssText = 'position:absolute;pointer-events:none;z-index:1;transform:rotate(-8deg);width:' + size + 'px;height:' + size + 'px;'
        + (wide ? 'top:50%;margin-top:-' + (size / 2 - 22) + 'px;right:' + Math.max(24, (vw - 1080) / 2) + 'px' : 'bottom:14px;right:12px');
      if (wide) return;
      // Regnes ut fra bildet, ikke fra bobla selv — den er skalert mens den spretter inn.
      const h = hero.getBoundingClientRect(), b = { left: h.right - 12 - size, top: h.bottom - 14 - size };
      let need = 0;
      inner.querySelectorAll('h1,p,a').forEach(x => {
        const r = x.getBoundingClientRect();
        if (r.width && r.right > b.left - 6 && r.bottom > b.top - 6) need = Math.max(need, r.bottom - b.top + 10);
      });
      if (need) inner.style.paddingBottom = (parseFloat(getComputedStyle(inner).paddingBottom) + need) + 'px';
    }
    draw();
    hero.appendChild(el);
    place();
    window.addEventListener('resize', place);
    // Språkbryteren i site.js endrer <html lang>.
    new MutationObserver(() => { draw(); place(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
    if (typeof el.animate !== 'function' || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)) return;
    el.animate([{ transform: 'scale(.5) rotate(-30deg)' }, { transform: 'scale(1.12) rotate(-4deg)', offset: 0.7 }, { transform: 'scale(1) rotate(-8deg)' }],
      { duration: 700, easing: 'ease-out' });
  }

  garland();
  const hero = document.querySelector('.hero');
  if (hero) greeting(hero);
  if (!hero || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)) return;
  snow(hero);
  setTimeout(() => sleigh(hero), 3000);
})();
