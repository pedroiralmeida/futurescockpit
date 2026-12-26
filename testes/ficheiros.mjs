// Confirma que o sw.js guarda todos os ficheiros de que a app precisa, e só ficheiros que existem.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
const raiz = new URL('..', import.meta.url), sw = readFileSync(new URL('sw.js', raiz), 'utf8');
const lista = new Set([...sw.matchAll(/'\.\/([^']*)'/g)].map((m) => m[1]).filter(Boolean));
const precisos = ['index.html', 'manifest.webmanifest', 'dados/mercados.json'];
for (const p of ['js', 'js/vendor', 'css', 'fonts', 'icons']) for (const f of readdirSync(new URL(p + '/', raiz))) if (/\.(js|mjs|css|woff2|png|svg)$/.test(f)) precisos.push(`${p}/${f}`);
const faltam = precisos.filter((f) => !lista.has(f)), aMais = [...lista].filter((f) => !existsSync(new URL(f, raiz)));
if (faltam.length || aMais.length) { console.error('Faltam no sw.js:', faltam, 'Não existem:', aMais); process.exit(1); }
console.log(`${precisos.length} ficheiros, todos guardados`);
