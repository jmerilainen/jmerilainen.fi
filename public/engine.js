// Runs as a worker for main.js. Tells the page whether WebGL runs on a GPU
// ('webgl') or in software ('2d'), without blocking the page while it checks.
let answer = 'webgl';
try {
    const gl = new OffscreenCanvas(1, 1).getContext('webgl');
    if (!gl) {
        answer = '2d';
    } else {
        const info = gl.getExtension('WEBGL_debug_renderer_info');
        const name = String(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
        if (/swiftshader|llvmpipe|softpipe|software|basic render/i.test(name)) answer = '2d';
        const lose = gl.getExtension('WEBGL_lose_context');
        if (lose) lose.loseContext();
    }
} catch {
    // No OffscreenCanvas WebGL here: let the page try WebGL itself.
}
postMessage(answer);
