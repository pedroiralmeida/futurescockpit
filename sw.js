// Guarda a app no dispositivo, para abrir logo e funcionar mesmo sem rede (os preços, claro, precisam de rede).
// Quando mudares algum ficheiro, sobe a VERSAO: é isso que leva a versão nova aos dispositivos.
//
// Com posições abertas, uma versão nova com um erro não pode deixar ninguém sem app. Por isso só se instala uma versão que tenha chegado
// inteira, e guarda-se a última que se viu a abrir: se a nova não abrir, volta-se a ela (ver js/arranque.js).
const VERSAO = 'futurescockpit-v1.16.10';
const FIXOS = 'futurescockpit-fixos-2'; // letra, ícones e a biblioteca do gráfico: quase nunca mudam. Se mudarem, sobe este número.
const NOTAS = 'futurescockpit-notas'; // { boa: a última versão que abriu, recuou: a que não abriu }

// Todos os ficheiros da app têm de estar numa destas listas (testes/ficheiros.mjs confirma)
const CODIGO = [
  './', './index.html', './manifest.webmanifest', './css/app.css', './dados/mercados.json',
  './js/analise.js', './js/arranque.js', './js/atualizar.js', './js/cadeia.js', './js/caixa.js', './js/calculos.js', './js/conta.js', './js/contas.js', './js/copia.js', './js/corretoras.js', './js/desenhos.js', './js/ecra-conta.js',
  './js/alta.js', './js/capitalizacao.js', './js/fila.js', './js/ecra-alta.js', './js/ecra-bot.js', './js/ecra-lista.js', './js/ecra-desenhos.js', './js/ecra-moedas.js', './js/ecra-ordem.js', './js/ecra-posicoes.js', './js/ecra-quentes.js', './js/ecra-resultados.js', './js/ecra-saldos.js', './js/envios.js', './js/funding.js', './js/funding-pago.js', './js/grafico.js',
  './js/hora.js', './js/indicadores.js', './js/divergencias.js', './js/instalar.js', './js/ler-codigo.js', './js/liq-gravadas.js', './js/liquidacoes.js', './js/loja.js', './js/main.js', './js/mercado.js', './js/oi.js', './js/oi-antigo.js', './js/pegas.js', './js/qr.js', './js/quentes.js', './js/registos.js', './js/regua.js', './js/relogio.js',
  './js/rota.js', './js/saidas.js', './js/servidor.js', './js/sincronizar.js', './js/usar.js', './js/util.js', './js/vigia.js', './js/wallets.js',
];
const PARADOS = [
  './js/vendor/lightweight-charts.mjs', './fonts/inter-latin.woff2',
  './icons/icon.svg', './icons/icon-192.png', './icons/icon-512.png', './icons/icon-maskable-512.png', './icons/apple-touch-icon.png',
];

// ---------- Que versão se usa ----------
let notas = null;
const lerNotas = () => (notas ||= caches.open(NOTAS).then((c) => c.match('notas')).then((r) => (r ? r.json() : {})).catch(() => ({})));
async function anotar(x) { const n = { ...(await lerNotas()), ...x }; notas = Promise.resolve(n); await (await caches.open(NOTAS)).put('notas', new Response(JSON.stringify(n))); }
async function emUso() { const n = await lerNotas(); return n.recuou === VERSAO && n.boa && n.boa !== VERSAO && (await caches.has(n.boa)) ? n.boa : VERSAO; }

// ---------- Guardar ----------
// Vai mesmo buscar o ficheiro ao servidor. O 'reload' salta a cópia do browser; a versão no endereço salta a do GitHub, que pode ter
// até dez minutos: sem isso, logo depois de se publicar, guardavam-se ficheiros antigos misturados com novos.
async function buscar(c, u) {
  const r = await fetch(`${u}?v=${VERSAO}`, { cache: 'reload' });
  if (!r.ok) throw new Error(`${r.status} em ${u}`);
  // Um servidor a meio de publicar, ou uma rede de hotel que responde a tudo com a página dela: não é a app
  if (/\.m?js$/.test(u) && !/javascript/.test(r.headers.get('content-type') || '')) throw new Error(`${u} não é código`);
  if (u === './js/main.js' && !(await r.clone().text()).includes(`const VERSAO = '${VERSAO.split('-v')[1]}'`)) throw new Error('main.js é de outra versão');
  await c.put(u, r);
}

// Guarda o que ainda não estiver guardado
const guardar = (nome, lista) => caches.open(nome).then((c) => Promise.all(lista.map(async (u) => { if (!(await c.match(u))) await buscar(c, u); })));

self.addEventListener('install', (e) => {
  e.waitUntil(Promise.all([caches.open(VERSAO).then((c) => Promise.all(CODIGO.map((u) => buscar(c, u)))), guardar(FIXOS, PARADOS)]).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  // As outras apps deste site têm as suas caches: aqui só se apagam as antigas desta, menos a última que se sabe que abre. Quem vem de uma versão
  // que ainda não tomava nota disso (até à 1.8.2) estava a usá-la, por isso ela abre.
  e.waitUntil((async () => {
    const minhas = (await caches.keys()).filter((k) => k.startsWith('futurescockpit-'));
    let { boa } = await lerNotas();
    if (!boa) { boa = minhas.filter((k) => /-v[\d.]+$/.test(k) && k !== VERSAO).at(-1); if (boa) await anotar({ boa }); }
    for (const k of minhas) if (![VERSAO, FIXOS, NOTAS, boa].includes(k)) await caches.delete(k);
    await self.clients.claim();
  })());
});

// ---------- Falar com a app ----------
const servidas = new Set(); // as páginas que abriram com os ficheiros desta versão
let semNome = false; // este browser não diz que página é
self.addEventListener('message', (e) => {
  const responder = (x) => e.ports[0]?.postMessage(x);
  if (e.data === 'versao') e.waitUntil(emUso().then(responder));
  // Outra app deste site pode apagar as caches todas quando se atualiza (a Forja faz isso). Por isso, cada vez que esta abre,
  // confirma que continua tudo guardado.
  if (e.data === 'conferir') e.waitUntil(Promise.all([guardar(VERSAO, CODIGO), guardar(FIXOS, PARADOS)]).catch(() => { /* sem rede: fica para a próxima */ }));
  // Esta versão abriu: é a ela que se volta se a próxima não abrir, e a anterior já não faz falta
  if (e.data === `abriu ${VERSAO}`) e.waitUntil(lerNotas().then(async (n) => {
    if (n.boa === VERSAO) return;
    await anotar({ boa: VERSAO, recuou: '' });
    if (n.boa) await caches.delete(n.boa);
  }));
  // Esta não abriu: usa-se a anterior, até sair outra. 'sim' se houver para onde voltar. Se a página que falhou não era desta versão, a culpa não é
  // dela: entrou enquanto a outra ainda estava a falhar, e pode ser a correção. Responde-se 'outra', e a página experimenta com ela.
  if (e.data === 'recuar' || e.data === 'recuar mesmo') e.waitUntil(lerNotas().then(async (n) => {
    if (e.data === 'recuar' && !semNome && e.source && !servidas.has(e.source.id)) return responder('outra');
    const ha = n.recuou !== VERSAO && n.boa && n.boa !== VERSAO && (await caches.has(n.boa));
    if (ha) await anotar({ recuou: VERSAO });
    responder(ha ? 'sim' : 'nao');
  }));
  // Quem carrega em Atualizar quer a mais nova: se se tinha recuado dela, dá-se-lhe outra oportunidade
  if (e.data === 'insistir') e.waitUntil(lerNotas().then(async (n) => {
    const ha = n.recuou === VERSAO;
    if (ha) await anotar({ recuou: '' });
    responder(ha ? 'sim' : 'nao');
  }));
});

// ---------- Avisos do bot ----------
// Chegam do servidor, cifrados, mesmo com a app fechada (ver servidor/notificar.py). Tocar neles abre a app na aba do bot.
self.addEventListener('push', (e) => {
  let texto = 'O bot tem novidades.';
  try { texto = e.data.json().texto || texto; } catch { /* veio vazio */ }
  e.waitUntil(self.registration.showNotification('Bot', { body: texto, icon: './icons/icon-192.png', lang: 'pt-PT' }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (js) => {
    const j = js.find((x) => x.url.startsWith(self.registration.scope));
    if (!j) return self.clients.openWindow('./?ir=bot');
    await j.focus(); j.postMessage('ir bot');
  }));
});

self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  // Preços, corretoras e servidor passam sempre direto
  if (e.request.method !== 'GET' || u.origin !== self.location.origin || !u.pathname.startsWith(new URL('./', self.location).pathname)) return;
  const pagina = e.request.mode === 'navigate' && !/\.\w+$/.test(u.pathname), pedido = pagina ? './index.html' : e.request;
  e.respondWith((async () => {
    const uso = await emUso(), provada = (await lerNotas()).boa === uso;
    if (pagina && uso === VERSAO) { if (e.resultingClientId) servidas.add(e.resultingClientId); else semNome = true; }
    for (const nome of [uso, FIXOS]) {
      const r = await (await caches.open(nome)).match(pedido, { ignoreSearch: true });
      if (!r) continue;
      // Enquanto não se sabe se esta versão abre, o browser não pode ficar com os ficheiros dela em memória: ao voltar à anterior, usava-os
      return provada || nome === FIXOS ? r : new Response(r.body, { status: r.status, statusText: r.statusText, headers: { ...Object.fromEntries(r.headers), 'cache-control': 'no-store' } });
    }
    // Sem cópia guardada, confirma-se com o servidor se a que o browser tem ainda serve: senão, misturavam-se ficheiros de duas versões
    return pagina ? fetch(e.request) : fetch(e.request.url, { cache: 'no-cache' });
  })());
});
