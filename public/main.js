(() => {
    const sea = document.getElementById('sea');
    const svg = sea.querySelector('.waves');
    const button = sea.querySelector('.change');
    const NS = 'http://www.w3.org/2000/svg';
    const BANDS = 6;
    const MORPH = 2.8; // seconds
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

    const paths = Array.from({ length: BANDS }, () => {
        const p = document.createElementNS(NS, 'path');
        svg.appendChild(p);
        return p;
    });

    let current = Math.floor(Math.random() * STATES.length);
    let previous = current;
    let since = -Infinity;
    let start = performance.now();
    const card = sea.querySelector('.card');
    let W = 0;
    let H = 0;
    let floor = 0; // top of the name and links: the waves stay above it

    const clamp = (v) => Math.max(0, Math.min(1, v));
    const smooth = (v) => v * v * (3 - 2 * v);
    const lerp = (p, q, m) => p + (q - p) * m;
    const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    const mix = (p, q, m) => {
        const a = rgb(p);
        const b = rgb(q);
        return `rgb(${a.map((v, i) => Math.round(lerp(v, b[i], m))).join(',')})`;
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
        const m = smooth(clamp((t - since) / MORPH));
        const toLine = b.spread === 0 && b.full === 0 && a !== b;
        const sx = Math.max(W / 1280, 0.45);
        const sa = Math.max(Math.min(W / 1280, H / 800), 0.55);

        // Landing in the line it overshoots and wobbles like a plucked string,
        // then settles into the gentle roll.
        const ts = t - since - MORPH * 0.7;
        const settle = toLine && ts > 0 ? Math.exp(-0.7 * ts) * Math.min(1, ts * 5) : 0;
        const pluck = (x) => settle
            ? sa * (180 * Math.cos(ts * 5.2) * Math.sin((Math.PI * 2 * x) / W + 0.4)
                + 50 * Math.sin(ts * 8.5 + 1) * Math.sin((Math.PI * 5 * x) / W + 0.6)) * settle
            : 0;
        const boost = 1 + 2.5 * settle * Math.cos(ts * 5);

        // Background blends; the ink flips quickly halfway so it never goes muddy.
        const flip = smooth(clamp((m - 0.4) / 0.2));
        sea.style.setProperty('--bg', mix(a.bg, b.bg, m));
        sea.style.setProperty('--fg', mix(a.fg, b.fg, flip));
        sea.style.setProperty('--ink', mix(a.fg, b.fg, flip));

        const step = Math.max(6, Math.round(W / 220));
        for (let i = 0; i < BANDS; i++) {
            const top = [];
            const bottom = [];
            for (let x = -step; x <= W + step; x += step) {
                const mm = m;
                const spread = lerp(a.spread, b.spread, mm);
                const full = lerp(a.full, b.full, mm);
                const A = lerp(a.A, b.A, mm) * sa;
                const th = lerp(a.th, b.th, mm) * (a.th > 2 || b.th > 2 ? sa : 1);
                const k = lerp(a.k, b.k, mm) / sx;
                const sp = lerp(a.sp, b.sp, mm);
                const first = Math.max(40, H * 0.0875);
                const last = floor - 90 * sa - 20;
                const yc = lerp(floor / 2, first + ((last - first) * i) / (BANDS - 1), spread);
                const wave = (ph) => A * Math.sin(x * k - ph * sp) + A * 0.3 * Math.sin(x * k * 2.3 + ph * sp * 0.7 + 1.3);
                const line = viiva(x, t, sx, sa) * boost * (A / (34 * sa)) * (1 - full) + pluck(x);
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
        previous = current;
        current = (current + 1) % STATES.length;
        sea.dataset.look = current;
        since = reduceMotion.matches ? t - MORPH : t;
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
