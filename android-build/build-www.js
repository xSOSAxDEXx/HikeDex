// Copies the HikeDex web app into www/ for the Android app, with the map and server libraries
// bundled in (so the app works offline from the first launch), and writes version.json.
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), www = path.join(root, 'www');
const SKIP = new Set(['www', 'android', 'android-build', 'node_modules', 'supabase', '.github', '.git', 'package.json', 'package-lock.json',
  'capacitor.config.json', '.gitignore', 'README.md']);

fs.rmSync(www, { recursive: true, force: true });
fs.mkdirSync(path.join(www, 'vendor', 'images'), { recursive: true });
for (const f of fs.readdirSync(root)) {
  if (SKIP.has(f)) continue;
  const src = path.join(root, f);
  if (fs.statSync(src).isFile()) fs.copyFileSync(src, path.join(www, f));
}
const nm = path.join(root, 'node_modules');
fs.copyFileSync(path.join(nm, 'leaflet/dist/leaflet.js'), path.join(www, 'vendor/leaflet.js'));
fs.copyFileSync(path.join(nm, 'leaflet/dist/leaflet.css'), path.join(www, 'vendor/leaflet.css'));
for (const img of fs.readdirSync(path.join(nm, 'leaflet/dist/images'))) fs.copyFileSync(path.join(nm, 'leaflet/dist/images', img), path.join(www, 'vendor/images', img));
fs.copyFileSync(path.join(nm, '@supabase/supabase-js/dist/umd/supabase.js'), path.join(www, 'vendor/supabase.js'));

let html = fs.readFileSync(path.join(www, 'index.html'), 'utf8');
html = html.replace('https://unpkg.com/leaflet@1.9.4/dist/leaflet.css', 'vendor/leaflet.css')
           .replace('https://unpkg.com/leaflet@1.9.4/dist/leaflet.js', 'vendor/leaflet.js')
           .replace('https://unpkg.com/@supabase/supabase-js@2/dist/umd/supabase.js', 'vendor/supabase.js');
if (html.includes('unpkg.com')) throw new Error('index.html still points at unpkg.com');
fs.writeFileSync(path.join(www, 'index.html'), html);

const code = parseInt(process.env.VERSION_CODE || '1', 10);
fs.writeFileSync(path.join(www, 'version.json'), JSON.stringify({ versionCode: code, versionName: `1.0.${code}`, built: new Date().toISOString() }));
console.log('www ready, versionCode', code);
