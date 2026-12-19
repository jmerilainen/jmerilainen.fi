// Vercel Routing Middleware (edge runtime). Agents that ask for Markdown get
// Markdown: the page's twin for /, and a short Markdown 404 for paths that
// don't exist. Static files are served before vercel.json rewrites run, so
// the negotiation has to happen here. Browsers are never touched.

export const config = { matcher: '/:path*' };

// Every path the site serves. `npm test` keeps this in step with public/.
export const FILES = [
    '/',
    '/index.html',
    '/index.md',
    '/llms.txt',
    '/robots.txt',
    '/sitemap.xml',
    '/style.css',
    '/main.js',
    '/favicon.svg',
    '/apple-touch-icon.png',
    '/og.png',
    '/404.html',
    '/engine.js',
    '/tools.js',
    '/fonts/archivo-expanded-800.woff2',
    '/fonts/hanken-grotesk-500.woff2',
    '/.well-known/ai-catalog.json',
    '/.well-known/security.txt',
    '/.well-known/agent-skills/index.json',
    '/.well-known/agent-skills/contact-joonas/SKILL.md',
];

const NOT_FOUND = `# Page not found

jmerilainen.fi is a one-page site. Read [the home page](https://jmerilainen.fi/index.md) or [llms.txt](https://jmerilainen.fi/llms.txt) instead.
`;

export default function middleware(request) {
    const accept = request.headers.get('accept') || '';
    if (!/\btext\/markdown\b/i.test(accept)) return undefined;
    const { pathname } = new URL(request.url);
    if (pathname === '/') {
        return new Response(null, {
            headers: { 'x-middleware-rewrite': new URL('/index.md', request.url).toString() },
        });
    }
    if (FILES.includes(pathname)) return undefined;
    return new Response(NOT_FOUND, {
        status: 404,
        headers: { 'content-type': 'text/markdown; charset=utf-8', vary: 'Accept' },
    });
}
