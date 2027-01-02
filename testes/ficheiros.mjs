// Confirma que o sw.js guarda todos os ficheiros de que a app precisa, e só ficheiros que existem; que a versão é a mesma nos dois sítios; e que
// o index.html pede de uma vez todos os módulos do arranque; e que tudo o que um ficheiro importa de outro existe lá.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
const raiz = new URL('..', import.meta.url), ler = (f) => readFileSync(new URL(f, raiz), 'utf8'), sw = ler('sw.js');
const lista = new Set([...sw.matchAll(/'\.\/([^']*)'/g)].map((m) => m[1]).filter(Boolean));
const precisos = ['index.html', 'manifest.webmanifest', 'dados/mercados.json'];
for (const p of ['js', 'js/vendor', 'css', 'fonts', 'icons']) for (const f of readdirSync(new URL(p + '/', raiz))) if (/\.(js|mjs|css|woff2|png|svg)$/.test(f)) precisos.push(`${p}/${f}`);
const erros = [], dizer = (o, l) => { if (l.length) erros.push(`${o}: ${l.join(', ')}`); };
dizer('Faltam no sw.js', precisos.filter((f) => !lista.has(f))); dizer('Estão no sw.js mas não existem', [...lista].filter((f) => !existsSync(new URL(f, raiz))));
const v = ler('js/main.js').match(/const VERSAO = '([^']+)'/)?.[1], w = sw.match(/const VERSAO = 'futurescockpit-v([^']+)'/)?.[1];
if (!v || v !== w) erros.push(`A versão não é a mesma: ${v} em js/main.js e ${w} em sw.js`);
const noServidor = ler('servidor/servidor.py').match(/^VERSAO = "([^"]+)"/m)?.[1], naApp = ler('js/servidor.js').match(/\bATUAL = ([\d.]+)/)?.[1]; // é por esta que a app diz que há um servidor mais novo
if (!naApp || Number(naApp) !== Number(noServidor)) erros.push(`A versão do servidor não é a mesma: ${noServidor} em servidor/servidor.py e ${naApp} em js/servidor.js (ATUAL)`);
const modulos = new Set(), seguir = (f) => { if (modulos.has(f)) return; modulos.add(f); if (f.includes('vendor')) return; for (const m of ler(f).matchAll(/^import (?:[^;]*? from )?'\.\/([^']+)'/gm)) seguir(`js/${m[1]}`); };
seguir('js/main.js');
const pedidos = new Set([...ler('index.html').matchAll(/<link rel="modulepreload" href="([^"]+)">/g)].map((m) => m[1]));
dizer('Faltam no index.html (modulepreload)', [...modulos].filter((f) => f !== 'js/main.js' && !pedidos.has(f))); dizer('Estão a mais no index.html', [...pedidos].filter((f) => !modulos.has(f)));
// Aqui não há página, por isso quase todos param ao procurá-la. Só conta não haver o ficheiro, ou não haver nele o nome que se pede: isso vê-se antes.
for (const m of precisos.filter((x) => /^js\/[^/]+\.js$/.test(x))) { const e = await import(new URL(m, raiz)).then(() => null, (x) => x); if (e instanceof SyntaxError || e?.code === 'ERR_MODULE_NOT_FOUND') erros.push(`${m}: ${e.message}`); }
// Estas medidas contam com a barra de endereço do Chrome, que a app instalada não tem, e ao abrir enganam-se: ver o body, no css
dizer('Medidas do ecrã que falham na app instalada (usar % ou svh)', [...ler('css/app.css').replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/[\d.]+(?:dvh|lvh|vh)\b/g)].map((m) => m[0]));
if (erros.length) { console.error(erros.join('\n')); process.exit(1); }
console.log(`${precisos.length} ficheiros, todos guardados; ${modulos.size} módulos no arranque; versão ${v}`);
process.exit(0); // alguns módulos deixam relógios a andar
