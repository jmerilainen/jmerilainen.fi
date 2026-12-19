// Checks that hand-written files stay in step with each other.
// Run with `npm test`. There is no build step, so this is the guard instead.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const root = new URL('../public/', import.meta.url);
const read = (path) => readFileSync(new URL(path, root));
let failures = 0;
const fail = (message) => {
    failures += 1;
    console.error(`✗ ${message}`);
};

// Subresource Integrity hashes in index.html match the files.
const html = read('index.html').toString();
for (const [, path, integrity] of html.matchAll(/(?:src|href)="(\/[^"]+)" integrity="([^"]+)"/g)) {
    const expected = `sha384-${createHash('sha384').update(read(path.slice(1))).digest('base64')}`;
    if (integrity !== expected) fail(`index.html: integrity for ${path} should be ${expected}`);
}

if (failures) process.exit(1);
console.log('✓ site files are consistent');
