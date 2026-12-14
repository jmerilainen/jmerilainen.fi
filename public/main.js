(() => {
    const sea = document.getElementById('sea');
    const svg = sea.querySelector('.waves');
    const button = sea.querySelector('.change');
    const NS = 'http://www.w3.org/2000/svg';
    const BANDS = 6;
    const MORPH = 2.8; // seconds
    const COLLAPSE = 1.4; // seconds to flatten before the line springs up
    const SPLASH = 2.2; // seconds of the line's splash before another click is taken
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

    // The three looks. Positions and sizes are in a 1280 x 800 design space
    // and scaled to the viewport in draw().
    const LIGHT = { bg: '#EEF2F7', fg: '#13243F' };
    const COBALT = { bg: '#1F3FD1', fg: '#FFFFFF' };
    const STATES = [
        { ...LIGHT, spread: 0, th: 1.5, full: 0, A: 34, k: 0.008, sp: 1 }, // Viiva: one line
        { ...COBALT, spread: 0, th: 110, full: 1, A: 110, k: 0.006, sp: 0.9 }, // one fat wave
        { ...LIGHT, spread: 1, th: 52, full: 1, A: 26, k: 0.008, sp: 1 }, // stripes
    ];

    // Tiny differences per stripe so they never look perfectly aligned.
    const quirks = Array.from({ length: BANDS }, (_, i) => {
        const r = (n) => {
            const v = Math.sin((i + 1) * 12.9898 + n * 78.233) * 43758.5453;
            return (v - Math.floor(v)) * 2 - 1;
        };
        return { amp: 1 + 0.04 * r(1), k: 1 + 0.012 * r(3), phase: 0.12 * r(4) };
    });

    const paths = Array.from({ length: BANDS }, () => {
        const p = document.createElementNS(NS, 'path');
        svg.appendChild(p);
        return p;
    });

    let current = Math.floor(Math.random() * STATES.length);
    let previous = current;
    let since = -1000;
    let start = performance.now();
    const card = sea.querySelector('.card');
    let W = 0;
    let H = 0;
    let floor = 0; // top of the name and links: the waves stay above it

    const clamp = (v) => Math.max(0, Math.min(1, v));
    const smooth = (v) => v * v * (3 - 2 * v);
    const lerp = (p, q, m) => p + (q - p) * m;
    // Colours blend in OKLab so cobalt to light never passes through grey.
    const toLin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    const toSrgb = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
    const oklab = (hex) => {
        const [r, g, b] = [1, 3, 5].map((i) => toLin(parseInt(hex.slice(i, i + 2), 16) / 255));
        const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
        const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
        const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
        return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
            1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
            0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
    };
    const mix = (p, q, t) => {
        const a = oklab(p);
        const b = oklab(q);
        const [L, A, B] = a.map((v, i) => lerp(v, b[i], t));
        const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
        const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
        const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
        const rgb = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
            -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
            -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
        return `rgb(${rgb.map((v) => Math.round(255 * Math.max(0, Math.min(1, toSrgb(Math.max(0, v)))))).join(',')})`;
    };

    function resize() {
        W = sea.clientWidth;
        H = sea.clientHeight;
        floor = card.offsetTop;
        svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    }

    // The line: a ~ that rolls in place in the middle of the page.
    function viiva(x, t, sx, sa) {
        const cx = W / 2 + 18 * sx * Math.sin(t * 0.31);
        const u = (x - cx) / (270 * sx);
        const env = Math.exp(-u * u * 4);
        return -34 * sa * (0.85 + 0.15 * Math.sin(0.7 * t)) * Math.sin(2 * Math.PI * u - 1.1 * t) * env
            + sa * (1.3 * Math.sin(x / (170 * sx) - 0.9 * t) + 0.7 * Math.sin(x / (77 * sx) + 0.6 * t));
    }

    function draw(now) {
        const t = (now - start) / 1000;
        const a = STATES[previous];
        const b = STATES[current];
        const toLine = b.spread === 0 && b.full === 0 && a !== b;
        // Into the line it happens in two steps: everything collapses flat,
        // then the line throws one big wave and springs into its roll.
        const m = smooth(clamp((t - since) / (toLine ? COLLAPSE : MORPH)));
        const ts = t - since - COLLAPSE;
        const spring = ts <= 0 ? 0 : 1 - Math.exp(-5 * ts) + 4 * Math.exp(-ts) * Math.sin(4.2 * ts);
        const sx = Math.max(W / 1280, 0.45);
        const sa = Math.max(Math.min(W / 1280, H / 800), 0.55);

        // Background and ink blend through the middle of the morph.
        const flip = smooth(clamp((m - 0.3) / 0.4));
        sea.style.setProperty('--bg', mix(a.bg, b.bg, m));
        sea.style.setProperty('--fg', mix(a.fg, b.fg, flip));
        sea.style.setProperty('--ink', mix(a.fg, b.fg, flip));

        const first = Math.max(40, H * 0.0875);
        const last = floor - 90 * sa - 20;
        const step = Math.max(6, Math.round(W / 220));
        for (let i = 0; i < BANDS; i++) {
            const top = [];
            const bottom = [];
            // While collapsing, the old waves keep their own motion and just shrink.
            const spread = toLine ? a.spread * (1 - m) : lerp(a.spread, b.spread, m);
            const full = toLine ? a.full : lerp(a.full, b.full, m);
            const A = (toLine ? a.A * (1 - m) : lerp(a.A, b.A, m)) * sa;
            const th = lerp(a.th > 2 ? a.th * sa : a.th, b.th > 2 ? b.th * sa : b.th, m);
            const k = (toLine ? a.k : lerp(a.k, b.k, m)) / sx;
            const sp = toLine ? a.sp : lerp(a.sp, b.sp, m);
            const lineAmp = toLine ? spring : (A / (34 * sa)) * (1 - full);
            const yc = lerp(floor / 2, first + ((last - first) * i) / (BANDS - 1), spread);
            const q = quirks[i];
            const qa = lerp(1, q.amp, spread);
            const qk = k * lerp(1, q.k, spread);
            const qp = q.phase * spread;
            for (let x = -step; x <= W + step; x += step) {
                const wave = (ph) => qa * A * (Math.sin(x * qk - ph * sp + qp) + 0.3 * Math.sin(x * qk * 2.3 + ph * sp * 0.7 + 1.3 - qp));
                const line = lineAmp ? viiva(x, t, sx, sa) * lineAmp : 0;
                const yt = yc + line + wave(t + i * 0.45 * spread) * full - th / 2;
                const yb = yc + line + wave(t + (i * 0.45 + 0.35) * spread) * full + th / 2;
                top.push(`${x} ${yt.toFixed(1)}`);
                bottom.push(`${x} ${yb.toFixed(1)}`);
            }
            paths[i].setAttribute('d', `M${top.join('L')}L${bottom.reverse().join('L')}Z`);
        }

        if (!reduceMotion.matches) requestAnimationFrame(draw);
    }

    function next() {
        const t = (performance.now() - start) / 1000;
        // Ignore clicks until the current morph (and the line's splash) has finished.
        const intoLine = STATES[current].spread === 0 && STATES[current].full === 0;
        const busy = intoLine ? COLLAPSE + SPLASH : MORPH;
        if (!reduceMotion.matches && t - since < busy) return;
        previous = current;
        current = (current + 1) % STATES.length;
        sea.dataset.look = current;
        since = reduceMotion.matches ? t - 100 : t;
        if (reduceMotion.matches) draw(performance.now());
    }

    sea.addEventListener('click', (event) => {
        if (event.target.closest('a, button, h1')) return;
        next();
    });
    button.addEventListener('click', next);
    window.addEventListener('resize', () => {
        resize();
        if (reduceMotion.matches) draw(performance.now());
    });

    sea.dataset.look = current;
    resize();
    requestAnimationFrame(draw);
})();
