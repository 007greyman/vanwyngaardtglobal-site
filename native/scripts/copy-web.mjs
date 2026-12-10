// Copies the web app (../staff-app) into www/, which Capacitor bundles into the native app.
// The SQL files, edge functions and README are left out: the app never loads them.
import { cpSync, rmSync, existsSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(dirname(fileURLToPath(import.meta.url)));
const src = join(here, '..', 'staff-app');
const out = join(here, 'www');
const skip = new Set(['supabase', 'README.md']);

if (existsSync(out)) rmSync(out, { recursive: true, force: true });
cpSync(src, out, {
  recursive: true,
  filter: (p) => {
    const rel = relative(src, p);
    return !rel || !skip.has(rel.split(sep)[0]);
  },
});
console.log(`Copied ${src} -> ${out}`);
