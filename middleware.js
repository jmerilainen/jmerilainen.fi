// Vercel Routing Middleware (edge runtime). Agents that ask for Markdown get
// the page's Markdown twin. Static files are served before vercel.json
// rewrites run, so the negotiation has to happen here.
export const config = { matcher: '/' };

export default function middleware(request) {
    const accept = request.headers.get('accept') || '';
    if (!/\btext\/markdown\b/i.test(accept)) return undefined;
    return new Response(null, {
        headers: { 'x-middleware-rewrite': new URL('/index.md', request.url).toString() },
    });
}
