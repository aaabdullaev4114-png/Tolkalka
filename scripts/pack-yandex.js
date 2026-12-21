// Builds the client and packs dist/ into mini-arena-yandex.zip (index.html at the zip root).
import { execSync } from 'node:child_process';
import { createWriteStream, existsSync, readFileSync, statSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ZipArchive } from 'archiver';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
let url = process.env.VITE_SERVER_URL;
const envFile = resolve(root, '.env');
if (!url && existsSync(envFile)) {
  const m = readFileSync(envFile, 'utf8').match(/^VITE_SERVER_URL=(.+)$/m);
  if (m) url = m[1].trim();
}
if (!url || !/^wss:\/\//.test(url)) {
  console.error('ERROR: set VITE_SERVER_URL=wss://your-server/ws (in env or .env). Yandex Games requires a secure wss:// backend.');
  process.exit(1);
}
console.log('Server URL:', url);
execSync('npx vite build', { cwd: root, stdio: 'inherit', env: { ...process.env, VITE_SERVER_URL: url } });
const out = resolve(root, 'mini-arena-yandex.zip');
const zip = new ZipArchive({ zlib: { level: 9 } });
const stream = createWriteStream(out);
zip.pipe(stream);
zip.directory(resolve(root, 'dist'), false);
await zip.finalize();
await new Promise((r) => stream.on('close', r));
console.log(`Done: ${out} (${(statSync(out).size / 1024).toFixed(0)} kB)`);
