// Gera um bundle de TESTE do app (esbuild + Tailwind v4) para rodar no Chrome do ambiente de testes.
// O build de produção é o do Vite (`npm run build`); este serve apenas porque o ambiente de
// testes não consegue instalar o Vite. O cliente do Supabase é trocado por um "shim" que fala
// com um servidor local ligado a um Postgres REAL (ver server.mjs).
import { build } from 'esbuild';
import { compile } from 'tailwindcss';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const out = process.env.E2E_DIST ?? '/tmp/e2e-dist';
const apiUrl = process.env.E2E_API_URL ?? 'http://127.0.0.1:4173';
const slug = process.env.E2E_SLUG ?? 'barbearia-teste';

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

await build({
  entryPoints: [path.join(root, 'src/main.tsx')],
  bundle: true,
  format: 'esm',
  outfile: path.join(out, 'app.js'),
  jsx: 'automatic',
  loader: { '.css': 'empty' },
  alias: { '@supabase/supabase-js': path.join(root, 'tests/e2e/supabase-shim.ts') },
  define: {
    'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(apiUrl),
    'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify('anon-key-de-teste'),
    'import.meta.env.VITE_DEFAULT_SHOP_SLUG': JSON.stringify(slug),
    'import.meta.env.PROD': 'false',
    'process.env.NODE_ENV': '"development"',
  },
  nodePaths: ['/opt/npm-tools/node_modules'],
  logLevel: 'warning',
});

// --- Tailwind v4 (API programática) --------------------------------------
const twDir = path.dirname(fs.realpathSync(path.join(root, 'node_modules/tailwindcss/package.json')));
const css = fs.readFileSync(path.join(root, 'src/index.css'), 'utf8');
const compiler = await compile(css, {
  base: path.join(root, 'src'),
  loadStylesheet: async (id, base) => {
    const file = id === 'tailwindcss' ? path.join(twDir, 'index.css') : path.resolve(base, id);
    return { path: file, base: path.dirname(file), content: fs.readFileSync(file, 'utf8') };
  },
});

const candidates = new Set();
const walk = (dir) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.(tsx?|html)$/.test(e.name)) {
      for (const tok of fs.readFileSync(p, 'utf8').split(/[\s"'`<>{}=;]+/)) if (tok) candidates.add(tok);
    }
  }
};
walk(path.join(root, 'src'));
// Fontes auto-hospedadas (@fontsource), como no build de produção
let fontCss = '';
fs.mkdirSync(path.join(out, 'files'), { recursive: true });
for (const f of ['archivo/index.css']) {
  const file = path.join(root, 'node_modules/@fontsource-variable', f);
  const dir = path.dirname(file);
  fontCss += fs.readFileSync(file, 'utf8').replace(/url\(\.\/files\/([^)]+)\)/g, (_m, name) => {
    fs.copyFileSync(path.join(dir, 'files', name), path.join(out, 'files', name));
    return `url(/files/${name})`;
  });
}
fs.writeFileSync(path.join(out, 'app.css'), fontCss + compiler.build([...candidates]));

fs.copyFileSync(path.join(root, 'public/logo.svg'), path.join(out, 'logo.svg'));
fs.copyFileSync(path.join(root, 'public/favicon.svg'), path.join(out, 'favicon.svg'));
for (const f of ['icon-192.png', 'icon-512.png', 'apple-touch-icon.png', 'manifest.webmanifest']) fs.copyFileSync(path.join(root, 'public', f), path.join(out, f));
fs.writeFileSync(
  path.join(out, 'index.html'),
  `<!doctype html><html lang="pt-BR"><head><meta charset="UTF-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"/>
<link rel="icon" href="/favicon.svg"/><link rel="stylesheet" href="/app.css"/><title>Fila da Barbearia</title></head>
<body><div id="root"></div><script type="module" src="/app.js"></script></body></html>`,
);
console.log(`bundle de teste pronto em ${out} (${(fs.statSync(path.join(out, 'app.js')).size / 1024).toFixed(0)} KB js, ${(fs.statSync(path.join(out, 'app.css')).size / 1024).toFixed(0)} KB css)`);
