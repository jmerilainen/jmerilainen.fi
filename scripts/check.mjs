// Checks that hand-written agent files stay in step with each other.
// Run with `npm test`. There is no build step, so this is the guard instead.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { FILES } from '../middleware.js';

const root = new URL('../public/', import.meta.url);
const read = (path) => readFileSync(new URL(path, root));
const site = 'https://jmerilainen.fi';
let failures = 0;
const fail = (message) => {
    failures += 1;
    console.error(`✗ ${message}`);
};

// Every skill digest in the discovery index matches the file it points to.
const index = JSON.parse(read('.well-known/agent-skills/index.json'));
for (const skill of index.skills) {
    const path = skill.url.replace(`${site}/`, '');
    const digest = `sha256:${createHash('sha256').update(read(path)).digest('hex')}`;
    if (digest !== skill.digest) fail(`${skill.name}: digest should be ${digest}`);
}

// Every JSON file parses.
for (const path of ['.well-known/ai-catalog.json']) {
    try {
        JSON.parse(read(path));
    } catch (error) {
        fail(`${path}: ${error.message}`);
    }
}

// The contact links agree across the page, its Markdown twin and llms.txt.
const html = read('index.html').toString();
for (const path of ['index.md', 'llms.txt']) {
    const text = read(path).toString();
    for (const link of ['https://github.com/jmerilainen', 'https://www.linkedin.com/in/joonasmerilainen/', 'hello@jmerilainen.fi']) {
        if (!text.includes(link)) fail(`${path}: missing ${link}`);
    }
}
for (const link of ['https://github.com/jmerilainen', 'https://www.linkedin.com/in/joonasmerilainen/']) {
    if (!html.includes(link)) fail(`index.html: missing ${link}`);
}

// Subresource Integrity hashes in index.html match the files.
for (const [, path, integrity] of html.matchAll(/(?:src|href)="(\/[^"]+)" integrity="([^"]+)"/g)) {
    const expected = `sha384-${createHash('sha384').update(read(path.slice(1))).digest('base64')}`;
    if (integrity !== expected) fail(`index.html: integrity for ${path} should be ${expected}`);
}

// The middleware's list of served paths matches the files in public/.
const walk = (dir) =>
    readdirSync(new URL(dir, root), { withFileTypes: true }).flatMap((entry) =>
        entry.isDirectory() ? walk(`${dir}${entry.name}/`) : [`/${dir}${entry.name}`],
    );
const served = new Set(walk(''));
for (const path of served) if (!FILES.includes(path)) fail(`middleware.js FILES is missing ${path}`);
for (const path of FILES) if (path !== '/' && !served.has(path)) fail(`middleware.js FILES lists ${path}, which is not in public/`);

if (failures) process.exit(1);
console.log('✓ site files are consistent');
