// Guarda a app no dispositivo, para abrir logo e funcionar mesmo sem rede (os preços, claro, precisam de rede).
// Quando mudares algum ficheiro, sobe a VERSAO: é isso que leva a versão nova aos dispositivos.
const VERSAO = 'futurescockpit-v1.6.4';
const FIXOS = 'futurescockpit-fixos-2'; // letra, ícones e a biblioteca do gráfico: quase nunca mudam. Se mudarem, sobe este número.

// Todos os ficheiros da app têm de estar numa destas listas (testes/ficheiros.mjs confirma)
const CODIGO = [
  './', './index.html', './manifest.webmanifest', './css/app.css', './dados/mercados.json',
  './js/analise.js', './js/caixa.js', './js/calculos.js', './js/conta.js', './js/contas.js', './js/corretoras.js', './js/desenhos.js', './js/ecra-conta.js',
  './js/ecra-desenhos.js', './js/ecra-moedas.js', './js/ecra-ordem.js', './js/ecra-posicoes.js', './js/ecra-quentes.js', './js/ecra-resultados.js', './js/funding.js', './js/grafico.js',
  './js/indicadores.js', './js/divergencias.js', './js/instalar.js', './js/liquidacoes.js', './js/loja.js', './js/main.js', './js/mercado.js', './js/oi.js', './js/pegas.js', './js/quentes.js', './js/regua.js', './js/rota.js', './js/servidor.js', './js/sincronizar.js', './js/util.js',
];
const PARADOS = [
  './js/vendor/lightweight-charts.mjs', './fonts/inter-latin.woff2',
  './icons/icon.svg', './icons/icon-192.png', './icons/icon-512.png', './icons/icon-maskable-512.png', './icons/apple-touch-icon.png',
];

// 'reload' vai mesmo ao servidor, em vez de aproveitar uma cópia antiga que o browser ainda tenha
const fresco = (u) => new Request(u, { cache: 'reload' });

// Guarda o que ainda não estiver guardado
const guardar = (nome, lista) => caches.open(nome).then((c) => Promise.all(lista.map(async (u) => { if (!(await c.match(u))) await c.add(fresco(u)); })));

self.addEventListener('install', (e) => {
  e.waitUntil(Promise.all([caches.open(VERSAO).then((c) => c.addAll(CODIGO.map(fresco))), guardar(FIXOS, PARADOS)]).then(() => self.skipWaiting()));
});

// Outra app deste site pode apagar as caches todas quando se atualiza (a Forja faz isso). Por isso, cada vez que esta abre,
// confirma que continua tudo guardado.
self.addEventListener('message', (e) => {
  if (e.data === 'conferir') e.waitUntil(Promise.all([guardar(VERSAO, CODIGO), guardar(FIXOS, PARADOS)]).catch(() => { /* sem rede: fica para a próxima */ }));
});

self.addEventListener('activate', (e) => {
  // As outras apps deste site têm as suas caches: aqui só se apagam as antigas desta
  e.waitUntil(caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => k.startsWith('futurescockpit-') && k !== VERSAO && k !== FIXOS).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  // Preços, corretoras e servidor passam sempre direto
  if (e.request.method !== 'GET' || u.origin !== self.location.origin || !u.pathname.startsWith(new URL('./', self.location).pathname)) return;
  const pedido = e.request.mode === 'navigate' && !/\.\w+$/.test(u.pathname) ? './index.html' : e.request;
  e.respondWith((async () => {
    for (const nome of [VERSAO, FIXOS]) {
      const r = await (await caches.open(nome)).match(pedido, { ignoreSearch: true });
      if (r) return r;
    }
    return fetch(e.request);
  })());
});
