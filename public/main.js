(() => {
    const sea = document.getElementById('sea');
    const canvas = sea.querySelector('.waves');
    const button = sea.querySelector('.change');
    const BANDS = 6;
    // Timing and water. A change morphs one look into the next. At the
    // moment of release the water gets a push: a real (simulated) wave starts
    // in the middle, runs out to both sides, bounces back and slowly calms.
    const P = {
        morph: 2.8, // seconds from one look to the next
        collapse: 2.4, // seconds for the stripes to merge into the line
        release: 0.6, // how far into the change the push happens (0-1)
        speed: 0.45, // how fast the push travels (screen widths per second)
        settle: 8, // seconds for the water to calm down again
        ripple: 0.4, // 0 = one clean swell, 1 = trailing ripples like water
        width: 0.1, // how wide the push is (share of the screen)
        lineSplash: 70, // height of the splash into the line (px at 1280 wide)
        stripeSplash: 0, // into the stripes: only the line splashes
        fatSplash: 0, // into the cobalt wave
    };
    window.waveTuning = P;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

    // The three looks. Positions and sizes are in a 1280 x 800 design space
    // and scaled to the viewport in draw().
    const LIGHT = { bg: '#EEF2F7', fg: '#13243F' };
    const COBALT = { bg: '#1F3FD1', fg: '#FFFFFF' };
    const STATES = [
        { ...LIGHT, spread: 0, th: 1.5, full: 0, A: 34, k: 0.008, sp: 1 }, // Viiva: one line
        { ...COBALT, spread: 0, th: 110, full: 1, A: 110, k: 0.006, sp: 0.9 }, // one fat wave
        { ...LIGHT, spread: 1, th: 58, full: 1, A: 26, k: 0.008, sp: 1 }, // stripes
    ];

    // Tiny differences per stripe so they never look perfectly aligned.
    const quirks = Array.from({ length: BANDS }, (_, i) => {
        const r = (n) => {
            const v = Math.sin((i + 1) * 12.9898 + n * 78.233) * 43758.5453;
            return (v - Math.floor(v)) * 2 - 1;
        };
        return { amp: 1 + 0.04 * r(1), k: 1 + 0.012 * r(3), phase: 0.12 * r(4) };
    });


    let current = Math.floor(Math.random() * STATES.length);
    let previous = current;
    let since = -1000;
    let pending = false;
    let lastT = 0;
    let simDebt = 0;
    let lastColours = -1;
    let ink = [0, 0, 0];
    let dpr = 1;
    let start = performance.now();
    const card = sea.querySelector('.card');
    const root = document.documentElement;
    const themeColor = document.querySelector('meta[name="theme-color"]');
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
        return rgb.map((v) => Math.round(255 * Math.max(0, Math.min(1, toSrgb(Math.max(0, v))))));
    };
    const css = (rgb) => `rgb(${rgb.join(',')})`;

    function resize() {
        W = sea.clientWidth;
        H = sea.clientHeight;
        floor = card.offsetTop;
        // Past 2x the extra pixels are barely visible but cost every frame.
        dpr = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.round(W * dpr);
        canvas.height = Math.round(H * dpr);
        if (gl) gl.viewport(0, 0, canvas.width, canvas.height);
    }

    // Drawing. The page works out each band's top and bottom edge on the
    // CPU (a few hundred numbers) and hands them to the GPU as one strip of
    // triangles per band, so filling the screen costs the CPU nothing.
    // Without WebGL the same edges are filled with a 2D canvas.
    const verts = new Float32Array(4096 * 4 * BANDS);
    let gl = null;
    let ctx = null;
    let glBuffer = null;
    let glRes = null;
    let glInk = null;
    function setupGL() {
        gl = canvas.getContext('webgl', { antialias: true, alpha: true, premultipliedAlpha: true, powerPreference: 'low-power' });
        if (!gl) return false;
        const shader = (type, src) => {
            const sh = gl.createShader(type);
            gl.shaderSource(sh, src);
            gl.compileShader(sh);
            return sh;
        };
        const prog = gl.createProgram();
        gl.attachShader(prog, shader(gl.VERTEX_SHADER, `
            attribute vec2 p;
            uniform vec2 res;
            void main() { gl_Position = vec4(p.x / res.x * 2.0 - 1.0, 1.0 - p.y / res.y * 2.0, 0.0, 1.0); }`));
        gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, `
            precision mediump float;
            uniform vec3 ink;
            void main() { gl_FragColor = vec4(ink, 1.0); }`));
        gl.linkProgram(prog);
        if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
            gl = null;
            return false;
        }
        gl.useProgram(prog);
        glBuffer = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, glBuffer);
        gl.bufferData(gl.ARRAY_BUFFER, verts.byteLength, gl.DYNAMIC_DRAW);
        const loc = gl.getAttribLocation(prog, 'p');
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
        glRes = gl.getUniformLocation(prog, 'res');
        glInk = gl.getUniformLocation(prog, 'ink');
        gl.clearColor(0, 0, 0, 0);
        return true;
    }
    // ?engine=2d or ?engine=webgl forces one, to compare the two on a device.
    const params = new URLSearchParams(location.search);
    // WebGL is the better engine on a real GPU. Where the browser runs WebGL
    // in software (a blocklisted GPU, some virtual machines, headless test
    // browsers), it is far slower than the 2D canvas: creating the context
    // alone blocked the page for over 150 ms. A worker checks which kind we
    // have, so the check itself never blocks the page.
    function pickEngine() {
        return new Promise((resolve) => {
            const forced = params.get('engine');
            if (forced === '2d' || forced === 'webgl') return resolve(forced);
            if (typeof OffscreenCanvas === 'undefined' || !window.Worker) return resolve('webgl');
            let worker;
            try {
                worker = new Worker('/engine.js');
            } catch {
                return resolve('webgl');
            }
            let timer = 0;
            const done = (engine) => {
                clearTimeout(timer);
                worker.terminate();
                resolve(engine);
            };
            timer = setTimeout(() => done('webgl'), 1000);
            worker.onmessage = (event) => done(event.data === '2d' ? '2d' : 'webgl');
            worker.onerror = () => done('webgl');
        });
    }
    canvas.addEventListener('webglcontextlost', (event) => event.preventDefault());
    canvas.addEventListener('webglcontextrestored', () => {
        setupGL();
        resize();
    });

    // Fill the bands: verts holds, per band, n pairs of (top x, y, bottom x, y).
    function paint(bands, n) {
        const count = bands * n * 2;
        if (gl) {
            gl.clear(gl.COLOR_BUFFER_BIT);
            gl.uniform2f(glRes, W, H);
            gl.uniform3f(glInk, ink[0] / 255, ink[1] / 255, ink[2] / 255);
            gl.bufferSubData(gl.ARRAY_BUFFER, 0, verts.subarray(0, count * 2));
            for (let i = 0; i < bands; i++) gl.drawArrays(gl.TRIANGLE_STRIP, i * n * 2, n * 2);
            return;
        }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, W, H);
        ctx.fillStyle = css(ink);
        for (let i = 0; i < bands; i++) {
            const o = i * n * 4;
            ctx.beginPath();
            ctx.moveTo(verts[o], verts[o + 1]);
            for (let j = 1; j < n; j++) ctx.lineTo(verts[o + j * 4], verts[o + j * 4 + 1]);
            for (let j = n - 1; j >= 0; j--) ctx.lineTo(verts[o + j * 4 + 2], verts[o + j * 4 + 3]);
            ctx.closePath();
            ctx.fill();
        }
    }

    // Wave lengths for the line: a narrow band around the ~, speeds from
    // the deep-water rule (speed grows with the square root of length).
    const SEA = [0.3, 2.1, 4.4, 1.2, 5.5, 3.3, 0.8].map((p, i, all) => {
        const k = 0.75 + (0.5 * i) / (all.length - 1);
        return { k, w: 1.1 * Math.sqrt(k), p, a: Math.exp(-(((i - 3) / 1.0) ** 2)) };
    });
    const seaSum = SEA.reduce((n, c) => n + c.a, 0);
    SEA.forEach((c) => { c.a *= 1.4 / seaSum; });

    // The line: a ~ in the middle of the page that moves like real sea.
    function viiva(x, t, sx, sa) {
        // Deep-water behaviour: a handful of wave lengths travel
        // together, each at its own speed (longer waves are faster). Where
        // they line up, a group of bigger crests forms; crests grow at the
        // back of a group, roll through it and fade at the front, and the
        // groups themselves come and go slowly. Crests are a little peaked.
        const u = (x - W / 2) / (270 * sx);
        const env = Math.exp(-u * u * 3);
        let v = 0;
        for (const c of SEA) v += c.a * Math.sin(2 * Math.PI * c.k * u - c.w * (t + 60) + c.p);
        v += 0.15 * (v * v - 0.3);
        return -34 * sa * env * v
            + sa * (1.3 * Math.sin(x / (170 * sx) - 0.9 * t) + 0.7 * Math.sin(x / (77 * sx) + 0.6 * t));
    }

    // The water: a string of points across (and a bit beyond) the screen,
    // moved by the wave equation with a little stiffness, which makes the
    // shorter ripples run ahead like on real water, and slow damping.
    const N = 280;
    const U0 = -0.2;
    const DU = 1.4 / N;
    const sim = new Float32Array(N + 1);
    const simPrev = new Float32Array(N + 1);
    const shown = new Float32Array(N + 1);
    const vel = new Float32Array(N + 1);
    let pushes = []; // { at, x, size }
    let simT = 0;

    function stepWater(dt) {
        const c2 = (P.speed / DU) ** 2;
        const k4 = (P.ripple * 3e-6) / DU ** 4;
        const damp = 6 / P.settle;
        for (let j = 2; j < N - 1; j++) {
            const lap = sim[j - 1] - 2 * sim[j] + sim[j + 1];
            const bi = sim[j - 2] - 4 * sim[j - 1] + 6 * sim[j] - 4 * sim[j + 1] + sim[j + 2];
            vel[j] += dt * (c2 * lap - k4 * bi - damp * vel[j]);
        }
        let force = 0;
        for (const p of pushes) {
            // Each push is a soft shove lasting about half a second.
            const r = (simT - p.at) / 0.5;
            if (r < 0 || r > 1) continue;
            const f = Math.sin(Math.PI * r) * p.size;
            for (let j = 1; j < N; j++) {
                const d = (U0 + j * DU - p.x) / P.width;
                vel[j] += dt * f * Math.exp(-d * d);
            }
            force++;
        }
        if (pushes.length && simT - pushes[0].at >= 1) pushes = pushes.filter((p) => simT - p.at < 1);
        simPrev.set(sim);
        for (let j = 1; j < N; j++) sim[j] += dt * vel[j];
        simT += dt;
        return force;
    }

    // Push strength that gives roughly the asked height in pixels.
    const pushFor = (px) => px * 4.5 * P.speed / P.width;

    // Work arrays for the drawing, made once so frames create no garbage
    // (clean-up pauses show up as the odd skipped frame).
    const MAXP = 4096; // matches the size of verts
    const xs = new Float64Array(MAXP);
    const base = new Float64Array(MAXP);
    const ups = new Float64Array(MAXP);
    const downs = new Float64Array(MAXP);

    const water = (x) => {
        const f = (x / W - U0) / DU;
        const j = Math.max(0, Math.min(N - 1, Math.floor(f)));
        return shown[j] + (shown[j + 1] - shown[j]) * (f - j);
    };

    function draw(now) {
        if (!gl && !ctx) return; // the engine isn't picked yet
        const t = (now - start) / 1000;
        const a = STATES[previous];
        const b = STATES[current];
        // Into the line the stripes merge into one thin wave, then the line splashes.
        const toLine = b.spread === 0 && b.full === 0 && a !== b;
        const dur = toLine ? P.collapse : P.morph;
        const s = t - since;
        const m = smooth(clamp(s / dur));
        // Queue the push for this change once its release moment comes.
        if (pending && s >= P.release * dur) {
            const size = pushFor(b.full ? (b.spread ? P.stripeSplash : P.fatSplash) : P.lineSplash);
            const x = 0.5 + (Math.random() - 0.5) * 0.16;
            pushes.push({ at: simT, x, size });
            pending = false;
        }
        // Fixed steps for the water, so it runs at the same pace on 60 Hz,
        // 120 Hz or a stuttering screen.
        simDebt = Math.min(0.1, simDebt + Math.max(0, t - lastT));
        lastT = t;
        while (simDebt >= 0.004) {
            stepWater(0.004);
            simDebt -= 0.004;
        }
        // The water moves in fixed steps, but frames don't land on them:
        // show the water between its last two steps so it glides instead
        // of moving 4 steps one frame and 5 the next.
        const between = simDebt / 0.004;
        for (let j = 0; j <= N; j++) shown[j] = simPrev[j] + (sim[j] - simPrev[j]) * between;
        const sx = Math.max(W / 1280, 0.6);
        const sa = Math.max(Math.min(W / 1280, H / 800), 0.55);

        // Background and ink blend through the middle of the morph.
        const flip = smooth(clamp((m - 0.3) / 0.4));
        // Only touch the styles while the colours actually change.
        const colours = previous * 1e8 + current * 1e7 + Math.round(m * 1000) * 1e3 + Math.round(flip * 1000);
        if (colours !== lastColours) {
            lastColours = colours;
            ink = mix(a.fg, b.fg, flip);
            // On the root, so the page behind the browser bars and the
            // overscroll (which iOS Safari paints from the body) follow too.
            const bg = css(mix(a.bg, b.bg, m));
            root.style.setProperty('--bg', bg);
            root.style.setProperty('--ink', css(ink));
            if (themeColor) themeColor.content = bg;
        }

        const first = Math.max(40, H * 0.0875);
        const last = floor - 90 * sa - 20;
        const step = Math.max(4, Math.round(W / 260));
        // Into the line the stripes merge back together the way they split
        // out of the fat wave, thinning as they go.
        const spread = lerp(a.spread, b.spread, m);
        const full = toLine ? a.full * (1 - smooth(clamp((m - 0.45) / 0.55))) : lerp(a.full, b.full, m);
        const A = (toLine ? a.A : lerp(a.A, b.A, m)) * sa;
        const th = lerp(a.th > 2 ? a.th * sa : a.th, b.th > 2 ? b.th * sa : b.th, m);
        const k = (toLine ? a.k : lerp(a.k, b.k, m)) / sx;
        const sp = toLine ? a.sp : lerp(a.sp, b.sp, m);
        const lineAmp = toLine ? smooth(clamp((m - 0.5) / 0.5)) : (A / (34 * sa)) * (1 - full);
        // The fat wave is drawn like a brush stroke: its thickness is measured
        // across the curve, not straight up and down, so slopes stay fat.
        const brush = full * (1 - spread);
        // The line and the water are the same for every band: work them out once.
        // The water only shows on the line: leaving the line, its splash
        // fades out with the morph instead of tossing the thick wave around.
        const wet = lerp(a === STATES[0] ? 1 : 0, b === STATES[0] ? 1 : 0, m);
        let n = 0;
        for (let x = -2 * step - th; x <= W + 2 * step + th && n < MAXP; x += step) {
            xs[n] = x;
            base[n] = (lineAmp ? viiva(x, t, sx, sa) * lineAmp : 0) + (wet ? water(x) * sa * wet : 0);
            n++;
        }
        // With no spread all six bands sit on top of each other: draw just one.
        const bands = spread < 0.002 ? 1 : BANDS;
        for (let i = 0; i < bands; i++) {
            const yc = lerp(floor / 2, first + ((last - first) * i) / (BANDS - 1), spread);
            const q = quirks[i];
            const qa = lerp(1, q.amp, spread);
            const qk = k * lerp(1, q.k, spread);
            const qp = q.phase * spread;
            const phUp = (t + i * 0.45 * spread) * sp;
            const phDown = (t + (i * 0.45 + 0.48) * spread) * sp;
            const amp = qa * A * full;
            for (let j = 0; j < n; j++) {
                const x = xs[j];
                const line = yc + base[j];
                if (!full) {
                    ups[j] = line;
                    downs[j] = line;
                    continue;
                }
                const kx = x * qk;
                // The cobalt wave's crests each get a slightly different height.
                ups[j] = line + amp * (1 + brush * 0.1 * Math.sin((kx - phUp) / 2.6 + 0.5))
                    * (Math.sin(kx - phUp + qp) + 0.3 * Math.sin(kx * 2.3 + phUp * 0.7 + 1.3 - qp));
                downs[j] = line + amp * (1 + brush * 0.1 * Math.sin((kx - phDown) / 2.6 + 0.5))
                    * (Math.sin(kx - phDown + qp) + 0.3 * Math.sin(kx * 2.3 + phDown * 0.7 + 1.3 - qp));
            }
            // The brush part pushes each edge out along the curve's normal,
            // so slopes stay as fat as crests.
            const flat = (1 - brush) * th / 2;
            const half = brush * th / 2;
            const o = i * n * 4;
            for (let j = 0; j < n; j++) {
                const p = j ? j - 1 : 0;
                const q = j < n - 1 ? j + 1 : n - 1;
                const dx = xs[q] - xs[p];
                let dy = ups[q] - ups[p];
                let len = Math.sqrt(dx * dx + dy * dy) || 1;
                verts[o + j * 4] = xs[j] + (dy / len) * half;
                verts[o + j * 4 + 1] = ups[j] - flat - (dx / len) * half;
                dy = downs[q] - downs[p];
                len = Math.sqrt(dx * dx + dy * dy) || 1;
                verts[o + j * 4 + 2] = xs[j] - (dy / len) * half;
                verts[o + j * 4 + 3] = downs[j] + flat + (dx / len) * half;
            }
        }
        paint(bands, n);
    }

    // Ask for the next frame before drawing this one, so a hiccup in one
    // frame can never stop the animation.
    let running = false;
    function frame(now) {
        if (reduceMotion.matches) {
            running = false;
        } else {
            requestAnimationFrame(frame);
        }
        const before = stats ? performance.now() : 0;
        draw(now);
        if (stats) stats(now, performance.now() - before);
    }

    // ?stats shows frame timing over the last 5 seconds: how many frames
    // came late (took over 1.5x the usual frame time) and the worst gap.
    const stats = params.has('stats') && (() => {
        const box = document.createElement('div');
        box.style.cssText = 'position:fixed;top:8px;right:8px;z-index:9;padding:6px 8px;font:12px/1.4 ui-monospace,monospace;background:rgba(0,0,0,.7);color:#fff;border-radius:4px;pointer-events:none;white-space:pre';
        document.body.appendChild(box);
        const gaps = [];
        const work = [];
        let prev = 0;
        let shown = 0;
        return (now, ms) => {
            if (prev) gaps.push([now, now - prev]);
            work.push([now, ms]);
            while (work.length && now - work[0][0] > 5000) work.shift();
            prev = now;
            while (gaps.length && now - gaps[0][0] > 5000) gaps.shift();
            if (now - shown < 500 || gaps.length < 10) return;
            shown = now;
            const d = gaps.map((g) => g[1]).sort((x, y) => x - y);
            const usual = d[d.length >> 1];
            const late = d.filter((g) => g > usual * 1.5).length;
            const w = work.map((x) => x[1]).sort((x, y) => x - y);
            box.textContent = `${gl ? 'WebGL' : '2D'}  ${Math.round(1000 / usual)} fps\nlate frames ${late} / ${d.length}\nworst gap ${d[d.length - 1].toFixed(0)} ms\nour work ${w[w.length >> 1].toFixed(1)} ms, max ${w[w.length - 1].toFixed(1)}`;
        };
    })();
    function run() {
        if (running || reduceMotion.matches) return;
        running = true;
        requestAnimationFrame(frame);
    }

    function next() {
        const t = (performance.now() - start) / 1000;
        // Ignore clicks until the current change has finished.
        const intoLine = STATES[current].spread === 0 && STATES[current].full === 0;
        const s = t - since;
        if (!reduceMotion.matches && s < (intoLine && previous !== current ? P.collapse : P.morph)) return;
        pending = !reduceMotion.matches;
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
        draw(performance.now());
    });
    // The waves stop above the name. Measure again once the web fonts are in,
    // in case the swap moved it.
    if (document.fonts) document.fonts.ready.then(() => { floor = card.offsetTop; });
    reduceMotion.addEventListener('change', run);
    window.addEventListener('pageshow', run);

    sea.dataset.look = current;
    pickEngine().then((engine) => {
        if (engine === '2d' || !setupGL()) ctx = canvas.getContext('2d');
        resize();
        draw(performance.now());
        run();
    });
})();
