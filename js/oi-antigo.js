// Open interest da Binance com mais de 30 dias. A API dela não vai tão atrás, mas em data.binance.vision há um ficheiro por dia e por
// moeda, com um ponto a cada 5 minutos: um CSV dentro de um zip, com uns 11 KB. O da BTC começa a 1/9/2020 e o das outras a 1/12/2021.
// Este módulo só se carrega quando se recua no gráfico até lá.
import { dormir, mediana } from './util.js';

const SITIO = 'https://data.binance.vision/data/futures/um/daily/metrics', PASSO = 300;

// Tira o único ficheiro que cada zip traz
async function abrirZip(buf) {
  const d = new DataView(buf);
  let i = buf.byteLength - 22;
  while (i >= 0 && d.getUint32(i, true) !== 0x06054b50) i--; // a marca do fim, que diz onde está o índice
  if (i < 0) throw new Error('o zip veio estragado');
  const c = d.getUint32(i + 16, true), metodo = d.getUint16(c + 10, true), tamanho = d.getUint32(c + 20, true), l = d.getUint32(c + 42, true);
  const dados = new Uint8Array(buf, l + 30 + d.getUint16(l + 26, true) + d.getUint16(l + 28, true), tamanho);
  return metodo ? new Response(new Blob([dados]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text() : new TextDecoder().decode(dados);
}

// Cada linha: hora, símbolo, contratos em moedas, os mesmos em dólares, e outras colunas. Nem sempre vêm por ordem.
// Devolve [[instante, moedas, preço dessa altura]].
function lerLinhas(texto) {
  const r = [];
  for (const l of texto.split('\n')) {
    const [hora, , moedas, dolares] = l.split(',', 4), q = Number(moedas), t = Math.round(Date.parse(`${hora?.trim().replace(' ', 'T')}Z`) / 1000 / PASSO) * PASSO;
    if (t > 0 && q > 0) r.push([t, q, Number(dolares) / q]);
  }
  return r.sort((a, b) => a[0] - b[0]);
}

async function lerDia(s, dia) {
  for (let n = 0; ; n++) {
    try {
      // Um dia que já passou quase nunca muda: serve a cópia do browser, se a houver
      const r = await fetch(`${SITIO}/${s}/${s}-metrics-${dia}.zip`, { cache: 'force-cache', signal: AbortSignal.timeout(20000) });
      if (r.status === 404) return []; // a moeda ainda não existia, ou falta esse dia
      if (!r.ok) throw new Error(`os ficheiros da Binance responderam ${r.status}`);
      return lerLinhas(await abrirZip(await r.arrayBuffer()));
    } catch (e) { if (n) throw e; await dormir(600); }
  }
}

// Em alguns ficheiros cada linha traz a hora do ponto anterior: a das 10:00 foi lida às 10:05. O valor em dólares a dividir pelas
// moedas é o preço dessa altura; comparado com as aberturas das velas, vê-se qual das duas horas é a certa. Devolve os segundos a somar.
export function acertoDaHora(linhas, aberturas) {
  const erro = (mais) => {
    const r = [];
    for (const [t, , px] of linhas) { const a = aberturas.get(t + mais); if (a > 0 && px > 0) r.push(Math.log(px / a)); }
    if (r.length < 12) return NaN;
    const m = mediana(r);
    return mediana(r.map((x) => Math.abs(x - m)));
  };
  return erro(PASSO) * 2 < erro(0) ? PASSO : 0;
}

async function emFila(lista, quantos, fn) {
  const r = [];
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(quantos, lista.length) }, async () => { while (i < lista.length) { const k = i++; r[k] = await fn(lista[k]); } }));
  return r;
}

// Os pontos entre dois instantes (em segundos), de p em p segundos: [[instante, moedas]]. e: quantas moedas são uma unidade do contrato.
// aberturas: Map de instante -> preço de abertura das velas do gráfico, para acertar a hora; sem ele não se acerta (nas velas grandes,
// cinco minutos não se notam).
export async function pontosAntigos(s, e, p, de, ate, aberturas) {
  const dias = [];
  for (let d = Math.floor((de - PASSO) / 86400) * 86400; d <= ate; d += 86400) {
    // Com um ponto por dia (velas de uma semana) seriam milhares de ficheiros: chegam as segundas, onde as velas começam, e as quintas
    if (p < 86400 || [1, 4].includes(new Date(d * 1000).getUTCDay())) dias.push(new Date(d * 1000).toISOString().slice(0, 10));
  }
  const r = await emFila(dias, 16, (dia) => lerDia(s, dia));
  return r.flatMap((linhas) => { const mais = aberturas ? acertoDaHora(linhas, aberturas) : 0; return linhas.map(([t, q]) => [t + mais, q * e]).filter(([t]) => t % p === 0 && t >= de && t <= ate); });
}
