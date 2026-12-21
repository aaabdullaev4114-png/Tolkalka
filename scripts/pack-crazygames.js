// Builds a single self-contained index.html (inline CSS + JS, no Yandex SDK tag) and zips it for CrazyGames.
import { execSync } from 'node:child_process';
import { createWriteStream, existsSync, readFileSync, writeFileSync, readdirSync, statSync, rmSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ZipArchive } from 'archiver';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
let url = process.env.VITE_SERVER_URL;
const envFile = resolve(root, '.env');
if (!url && existsSync(envFile)) { const m = readFileSync(envFile, 'utf8').match(/^VITE_SERVER_URL=(.+)$/m); if (m) url = m[1].trim(); }
if (!url || !/^wss:\/\//.test(url)) { console.error('ERROR: set VITE_SERVER_URL=wss://your-server/ws'); process.exit(1); }
rmSync(resolve(root, 'dist-cg'), { recursive: true, force: true });
execSync('npx vite build -c vite.cg.config.js', { cwd: root, stdio: 'inherit', env: { ...process.env, VITE_SERVER_URL: url } });
const dir = resolve(root, 'dist-cg');
const files = readdirSync(resolve(dir, 'assets'));
const js = readFileSync(resolve(dir, 'assets', files.find((f) => f.endsWith('.js'))), 'utf8').replace(/<\/script/gi, '<\\/script');
const cssFile = files.find((f) => f.endsWith('.css'));
const css = cssFile ? readFileSync(resolve(dir, 'assets', cssFile), 'utf8') : ''; // iife builds may inline CSS into the JS
let html = readFileSync(resolve(dir, 'index.html'), 'utf8');
html = html
  .replace(/<script[^>]*src="\/sdk\.js"[^>]*><\/script>/, '')
  .replace(/<script[^>]*src="\.\/assets\/[^"]+\.js"[^>]*><\/script>/, '')
  .replace(/<link[^>]*rel="stylesheet"[^>]*>/, () => (css ? `<style>${css}</style>` : ''))
  .replace('</body>', () => `<script>${js}</script>\n</body>`);
if (/\/assets\//.test(html.replace(js, '').replace(css, ''))) console.warn('WARNING: leftover /assets/ reference');
writeFileSync(resolve(dir, 'index.html'), html);
rmSync(resolve(dir, 'assets'), { recursive: true, force: true });
const out = resolve(root, 'mini-arena-crazygames.zip');
const zip = new ZipArchive({ zlib: { level: 9 } });
const stream = createWriteStream(out);
zip.pipe(stream); zip.directory(dir, false); await zip.finalize();
await new Promise((r) => stream.on('close', r));
console.log(`Done: ${out} (${(statSync(out).size / 1024).toFixed(0)} kB)`);
