// WebMCP: tools that browser agents can call on this page. Where the browser
// has no WebMCP, this does nothing.
(() => {
    const context = window.toolManager || document.modelContext;
    if (!context || typeof context.registerTool !== 'function') return;

    const LOOKS = ['line', 'cobalt wave', 'stripes'];
    const look = () => LOOKS[Number(document.getElementById('sea').dataset.look)] || LOOKS[0];

    const tools = [
        {
            name: 'get_contact_details',
            title: 'Contact details',
            description: 'Gets the ways to reach Joonas Meriläinen, the owner of this site. Use when the user wants to get in touch, or wants the GitHub or LinkedIn profile.',
            inputSchema: { type: 'object', properties: {} },
            outputSchema: {
                type: 'object',
                properties: {
                    name: { type: 'string' },
                    email: { type: 'string', format: 'email' },
                    github: { type: 'string', format: 'uri' },
                    linkedin: { type: 'string', format: 'uri' },
                },
                required: ['name', 'email', 'github', 'linkedin'],
            },
            annotations: { readOnlyHint: true },
            execute: () => ({
                name: 'Joonas Meriläinen',
                email: 'hello@jmerilainen.fi',
                github: 'https://github.com/jmerilainen',
                linkedin: 'https://www.linkedin.com/in/joonasmerilainen/',
            }),
        },
        {
            name: 'change_wave',
            title: 'Change the wave',
            description: 'Morphs the animated wave behind the name into the next of its three looks, the same as clicking the page. Use when the user wants to see the other looks.',
            inputSchema: { type: 'object', properties: {} },
            annotations: { readOnlyHint: false },
            execute: () => {
                const before = look();
                document.querySelector('.change').click();
                const after = look();
                return after === before
                    ? `Still the ${after}: the last change is still morphing. Try again in a few seconds.`
                    : `Changed from the ${before} to the ${after}.`;
            },
        },
    ];
    for (const tool of tools) {
        Promise.resolve()
            .then(() => context.registerTool(tool))
            .catch(() => {});
    }
})();
