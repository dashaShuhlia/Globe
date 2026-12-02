// Dev check: opens a test page in headless Chrome (swiftshader) and prints console lines starting with DBG.
// Usage: node tools/browser-test.mjs /abs/path/page.html [hash]. Needs puppeteer-core and a local Chrome.
import puppeteer from 'puppeteer-core';
const [,, file, mode] = process.argv;
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage();
await p.setViewport({ width: 800, height: 600 });
p.on('console', (m) => { const t = m.text(); if (t.startsWith('DBG')) console.log(t.replace(/,"grab".*}}/, '}')); });
p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
await p.goto('file://' + file + '#' + mode);
await new Promise((r) => setTimeout(r, 6000));
await p.screenshot({ path: '/tmp/p.png' });
await b.close();
