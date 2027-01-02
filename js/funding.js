// Funding: a taxa que quem está long paga a quem está short em cada pagamento (ou o contrário, quando é negativa), e a hora do
// próximo pagamento. Chega em direto das duas bolsas. A MEXC só se deixa ler por esta via: os outros endereços recusam sites.
import { pedir } from './util.js';
import { dadosDe } from './mercado.js';

// A mesma moeda pode chamar-se PEPE, 1000PEPE ou 1000000PEPE. Sem a lista da bolsa, pergunta-se por todos e fica o que responder.
const possiveis = (moeda) => ['', '1000', '10000', '1000000'].map((n) => n + moeda);
// E há as que têm lá um nome só da MEXC. Sem isto, a app dizia que ela não as tinha. (Vistas uma a uma a 2/1/2027, pelo preço de uma semana.)
const NA_MEXC = { TRUMP: 'TRUMPOFFICIAL', PUMP: 'PUMPFUN', FIL: 'FILECOIN', ZK: 'ZKSYNC', MON: 'MONAD', OPEN: 'OPENLEDGER', SOON: 'SOONNETWORK', NEIRO: 'NEIROCTO', ARC: 'ARCSOL', RAYSOL: 'RAY', BROCCOLI714: 'BROCCOLI', DODOX: 'DODO', DATAIP: 'DATA' };

// A MEXC só diz a hora do pagamento de minuto a minuto. Guarda-se a última: enquanto não passar, continua certa.
const CHAVE = 'futurescockpit.funding.v1';
const lembrar = () => { try { return JSON.parse(localStorage.getItem(CHAVE)) || {}; } catch { return {}; } };
function guardar(moeda, proximo) {
  const agora = Date.now(), g = Object.fromEntries(Object.entries(lembrar()).filter(([, t]) => t > agora));
  if (g[moeda] === proximo) return;
  try { localStorage.setItem(CHAVE, JSON.stringify({ ...g, [moeda]: proximo })); } catch { /* sem espaço: não faz mal */ }
}

// A MEXC disse que os dados em direto dos futuros passavam de JSON para Protobuf a 1 de dezembro de 2026. A 2 de janeiro ainda vinham dos dois modos: pede-se o novo, e lê-se o que vier.
// Uma mensagem em Protobuf são campos com número: aqui só interessam o canal (2), a taxa (2102) e o resumo da moeda (2017), e dentro deles o nome, a taxa e a hora.
function campos(b) {
  const m = new Map(); let i = 0;
  const numero = () => { for (let x = 0, vez = 1; ; vez *= 128) { const c = b[i++]; x += (c & 127) * vez; if (!(c > 127)) return x; } }; // às multiplicações: uma hora em ms não cabe em 32 bits
  while (i < b.length) {
    const k = numero(), tipo = k % 8;
    if (tipo === 0) m.set((k - tipo) / 8, numero()); else if (tipo === 2) { const q = numero(); m.set((k - tipo) / 8, b.subarray(i, (i += q))); } else if (tipo === 1) i += 8; else if (tipo === 5) i += 4; else throw new Error('mensagem que não se percebe');
  }
  return m;
}
export function daMexc(d) {
  if (typeof d === 'string') return JSON.parse(d);
  const m = campos(new Uint8Array(d)), t = (x) => (x ? new TextDecoder().decode(x) : ''), taxa = m.has(2102) && campos(m.get(2102)), resumo = m.has(2017) && campos(m.get(2017));
  if (taxa) { const s = taxa.get(3) || 0; return { channel: 'push.funding.rate', symbol: t(taxa.get(1)), data: { rate: t(taxa.get(2)), nextSettleTime: s < 1e11 ? s * 1000 : s } }; } // a definição dela diz segundos, e manda milissegundos
  return resumo ? { channel: 'push.ticker', symbol: t(resumo.get(1)), data: { fundingRate: t(resumo.get(17)) } } : { channel: t(m.get(2)) };
}

// Ligação que volta a ligar-se sozinha. falhou(n) diz quantas vezes seguidas não deu.
function ligar(url, { abriu, chegou, falhou = () => {}, ler = JSON.parse }) {
  let ws, parado = false, falhas = 0, espera, vigia;
  (function abrir() {
    if (parado) return;
    try { ws = new WebSocket(url); ws.binaryType = 'arraybuffer'; } catch { return voltar(); }
    ws.onopen = () => { abriu?.((m) => ws.send(JSON.stringify(m))); vigia = setInterval(() => { if (ws.readyState === 1 && url.includes('mexc')) ws.send('{"method":"ping"}'); }, 15000); };
    ws.onmessage = (m) => { falhas = 0; try { chegou(ler(m.data), (x) => ws.send(JSON.stringify(x))); } catch (e) { console.warn(e); } };
    ws.onclose = voltar;
    function voltar() { clearInterval(vigia); if (parado) return; espera = setTimeout(abrir, Math.min(30000, 1000 * 2 ** falhas++)); falhou(falhas); }
  })();
  return () => { parado = true; clearTimeout(espera); clearInterval(vigia); try { ws?.close(); } catch { /* já estava fechada */ } };
}

// Chama cb({ binance, mexc }) quando alguma coisa muda. Cada um é { taxa, proximo } (proximo em milissegundos, ou null enquanto não se
// souber), null enquanto não responder e false se a moeda não existir lá. Devolve a função que para.
export function seguirFunding(moeda, cb) {
  const dados = { binance: null, mexc: null }, f = dadosDe(moeda)?.futuros;
  const mudar = (bolsa, x) => { dados[bolsa] = x === false ? false : { ...(dados[bolsa] || { proximo: null }), ...x }; cb(dados); };

  const nomesB = f ? [f.s] : possiveis(moeda).map((n) => `${n}USDT`);
  let certoB = null, semB, aPerguntar = false, parado = false;
  const pararB = ligar(`wss://fstream.binance.com/market/stream?streams=${nomesB.map((s) => `${s.toLowerCase()}@markPrice`).join('/')}`, {
    // A Binance não avisa que uma moeda não existe: simplesmente não responde
    abriu: () => { clearTimeout(semB); semB = setTimeout(() => { if (!certoB) mudar('binance', false); }, 12000); },
    falhou: (n) => { clearTimeout(semB); if (n >= 2) perguntarB(); },
    chegou: ({ data: d }) => {
      if (d?.e !== 'markPriceUpdate' || (certoB && d.s !== certoB)) return;
      certoB = d.s;
      if (d.r !== '' && Number(d.T) > 0) mudar('binance', { taxa: Number(d.r), proximo: Number(d.T) });
    },
  });
  // Há redes que não deixam passar ligações em direto: aí pergunta-se, a cada nova tentativa de ligar (de 30 em 30 segundos)
  async function perguntarB() {
    if (aPerguntar) return;
    aPerguntar = true;
    for (const s of certoB ? [certoB] : nomesB) {
      try {
        const d = await pedir(`https://fapi.binance.com/fapi/v1/premiumIndex?symbol=${s}`);
        if (parado || !(d.nextFundingTime > 0)) continue;
        certoB = s; mudar('binance', { taxa: Number(d.lastFundingRate), proximo: Number(d.nextFundingTime) }); break;
      } catch { /* tenta o nome seguinte */ }
    }
    aPerguntar = false;
  }

  const nomesM = possiveis(NA_MEXC[moeda] || moeda).map((n) => `${n}_USDT`), sabido = lembrar()[moeda];
  let certoM = null, recusas = 0, semM;
  const pararM = ligar('wss://contract.mexc.com/edge?Trans-Protocol=Protobuf', {
    ler: daMexc,
    abriu: (mandar) => { recusas = 0; clearTimeout(semM); semM = setTimeout(() => { if (!certoM) mudar('mexc', false); }, 75000); for (const s of certoM ? [certoM] : nomesM) { mandar({ method: 'sub.ticker', param: { symbol: s } }); mandar({ method: 'sub.funding.rate', param: { symbol: s } }); } },
    falhou: () => clearTimeout(semM),
    chegou: (m, mandar) => {
      if (m.channel === 'rs.error' && /not exist/i.test(m.data)) { if (++recusas >= nomesM.length * 2 && !certoM) mudar('mexc', false); return; }
      if (!['push.ticker', 'push.funding.rate'].includes(m.channel) || (certoM && m.symbol !== certoM)) return;
      certoM = m.symbol;
      if (m.channel === 'push.ticker') {
        // Traz logo a taxa, mas repete-se a cada segundo: serve só para não esperar pelo aviso do funding, que vem de minuto a minuto
        mudar('mexc', { taxa: Number(m.data.fundingRate), ...(sabido > Date.now() ? { proximo: sabido } : {}) });
        mandar({ method: 'unsub.ticker', param: { symbol: m.symbol } });
      } else { mudar('mexc', { taxa: Number(m.data.rate), proximo: Number(m.data.nextSettleTime) }); guardar(moeda, Number(m.data.nextSettleTime)); }
    },
  });
  return () => { parado = true; clearTimeout(semB); clearTimeout(semM); pararB(); pararM(); };
}

// Quanto falta, como nas corretoras: 02:14:33
export function contagem(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map((x) => String(x).padStart(2, '0')).join(':');
}
