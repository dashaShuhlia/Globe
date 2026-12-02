// Builds dist/globe.iife.min.js (three.js bundled) and dist/globe.esm.js (three.js external).
import { build } from 'esbuild';

const common = { entryPoints: ['src/index.js'], bundle: true, target: 'es2019', legalComments: 'none' };

await build({ ...common, format: 'iife', globalName: 'Globe', minify: true, outfile: 'dist/globe.iife.min.js' });
await build({ ...common, format: 'esm', external: ['three'], minify: true, outfile: 'dist/globe.esm.js' });
console.log('Built dist/');
