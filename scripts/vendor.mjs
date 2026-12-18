#!/usr/bin/env node
// Rebuilds or checks the pinned third-party libraries in ../vendor.
//
//   node scripts/vendor.mjs          verify vendor/ against vendor/vendor-lock.json
//   node scripts/vendor.mjs --update re-download the pinned npm packages, copy the
//                                    files into vendor/ and rewrite the lock file
//
// Versions are pinned in PACKAGES below and in the folder names. To move to a new
// version: change it here, update the <script>/<link> paths in index.html and the
// VENDOR list in sw.js, bump the app version, then run with --update.
// Needs Node 18+ and npm (npm checks each tarball against the registry's integrity hash).

import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, copyFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const VENDOR = join(ROOT, 'vendor');
const LOCK = join(VENDOR, 'vendor-lock.json');

// package spec -> { dir: folder under vendor/, files: { 'path in package': 'path in folder' } }
const PACKAGES = {
    'plotly.js-dist-min@2.27.0': {
        dir: 'plotly-2.27.0',
        files: { 'plotly.min.js': 'plotly.min.js', 'LICENSE': 'LICENSE' }
    },
    'jspdf@2.5.1': {
        dir: 'jspdf-2.5.1',
        files: { 'dist/jspdf.umd.min.js': 'jspdf.umd.min.js', 'LICENSE': 'LICENSE' }
    },
    'jspdf-autotable@3.5.31': {
        dir: 'jspdf-autotable-3.5.31',
        files: { 'dist/jspdf.plugin.autotable.min.js': 'jspdf.plugin.autotable.min.js', 'LICENSE.txt': 'LICENSE.txt' }
    },
    '@fortawesome/fontawesome-free@6.4.0': {
        dir: 'fontawesome-free-6.4.0',
        files: {
            'css/fontawesome.min.css': 'css/fontawesome.min.css',
            'css/solid.min.css': 'css/solid.min.css',
            'css/regular.min.css': 'css/regular.min.css',
            'webfonts/fa-solid-900.woff2': 'webfonts/fa-solid-900.woff2',
            'webfonts/fa-regular-400.woff2': 'webfonts/fa-regular-400.woff2',
            'LICENSE.txt': 'LICENSE.txt'
        }
    }
};

const sha384 = file => 'sha384-' + createHash('sha384').update(readFileSync(file)).digest('base64');

function update() {
    const work = mkdtempSync(join(tmpdir(), 'tcc-vendor-'));
    const lock = { generated: new Date().toISOString().slice(0, 10), packages: {} };
    try {
        for (const [spec, { dir, files }] of Object.entries(PACKAGES)) {
            const out = JSON.parse(execFileSync('npm', ['pack', spec, '--json', '--pack-destination', work], { encoding: 'utf8' }))[0];
            const unpack = join(work, dir);
            mkdirSync(unpack, { recursive: true });
            execFileSync('tar', ['xzf', join(work, out.filename), '-C', unpack]);
            const entry = { integrity: out.integrity, files: {} };
            for (const [from, to] of Object.entries(files)) {
                const dest = join(VENDOR, dir, to);
                mkdirSync(dirname(dest), { recursive: true });
                copyFileSync(join(unpack, 'package', from), dest);
                entry.files[`${dir}/${to}`] = sha384(dest);
            }
            lock.packages[spec] = entry;
            console.log(`updated ${spec}`);
        }
    } finally { rmSync(work, { recursive: true, force: true }); }
    writeFileSync(LOCK, JSON.stringify(lock, null, 2) + '\n');
    console.log(`wrote ${LOCK}`);
}

function check() {
    const lock = JSON.parse(readFileSync(LOCK, 'utf8'));
    let bad = 0;
    for (const [spec, entry] of Object.entries(lock.packages)) {
        for (const [file, hash] of Object.entries(entry.files)) {
            const p = join(VENDOR, file);
            const ok = existsSync(p) && sha384(p) === hash;
            if (!ok) { bad++; console.error(`MISMATCH ${spec}: ${file}`); }
        }
    }
    if (bad) { console.error(`${bad} vendored file(s) do not match vendor-lock.json`); process.exit(1); }
    console.log('All vendored files match vendor-lock.json');
}

if (process.argv.includes('--update')) update(); else check();
