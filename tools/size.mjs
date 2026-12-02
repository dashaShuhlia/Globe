// Prints raw, gzip and brotli sizes of every file in dist/.
import { readdirSync, readFileSync } from 'node:fs';
import { gzipSync, brotliCompressSync, constants } from 'node:zlib';

const kb = (n) => (n / 1024).toFixed(1) + ' KB';
for (const name of readdirSync('dist')) {
  const buf = readFileSync('dist/' + name);
  const gz = gzipSync(buf, { level: 9 }).length;
  const br = brotliCompressSync(buf, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length;
  console.log(`${name.padEnd(24)} raw ${kb(buf.length).padStart(9)}  gzip ${kb(gz).padStart(8)}  br ${kb(br).padStart(8)}`);
}
