// Funding: a taxa que quem está long paga a quem está short em cada pagamento (ou o contrário, quando é negativa), e a hora do
// próximo pagamento. Chega em direto das duas bolsas. A MEXC só se deixa ler por esta via: os outros endereços recusam sites.
import { moedas } from './mercado.js';

// A mesma moeda pode chamar-se PEPE, 1000PEPE ou 1000000PEPE. Sem a lista da bolsa, pergunta-se por todos e fica o que responder.
const possiveis = (moeda) => ['', '1000', '10000', '1000000'].map((n) => n + moeda);

// A MEXC só diz a hora do pagamento de minuto a minuto. Guarda-se a última: enquanto não passar, continua certa.
const CHAVE = 'futurescockpit.funding.v1';
const lembrar = () => { try { return JSON.parse(localStorage.getItem(CHAVE)) || {}; } catch { return {}; } };
function guardar(moeda, proximo) {
  const agora = Date.now(), g = Object.fromEntries(Object.entries(lembrar()).filter(([, t]) => t > agora));
  if (g[moeda] === proximo) return;
  try { localStorage.setItem(CHAVE, JSON.stringify({ ...g, [moeda]: proximo })); } catch { /* sem espaço: não faz mal */ }
}

// Ligação que volta a ligar-se sozinha
function ligar(url, { abriu, chegou }) {
  let ws, parado = false, falhas = 0, espera, vigia;
  (function abrir() {
    if (parado) return;
    try { ws = new WebSocket(url); } catch { return voltar(); }
    ws.onopen = () => { abriu?.((m) => ws.send(JSON.stringify(m))); vigia = setInterval(() => { if (ws.readyState === 1 && url.includes('mexc')) ws.send('{"method":"ping"}'); }, 15000); };
    ws.onmessage = (m) => { falhas = 0; try { chegou(JSON.parse(m.data), (x) => ws.send(JSON.stringify(x))); } catch (e) { console.warn(e); } };
    ws.onclose = voltar;
    function voltar() { clearInterval(vigia); if (!parado) espera = setTimeout(abrir, Math.min(30000, 1000 * 2 ** falhas++)); }
  })();
  return () => { parado = true; clearTimeout(espera); clearInterval(vigia); try { ws?.close(); } catch { /* já estava fechada */ } };
}

// Chama cb({ binance, mexc }) quando alguma coisa muda. Cada um é { taxa, proximo } (proximo em milissegundos, ou null enquanto não se
// souber), null enquanto não responder e false se a moeda não existir lá. Devolve a função que para.
export function seguirFunding(moeda, cb) {
  const dados = { binance: null, mexc: null }, f = moedas.get(moeda)?.futuros;
  const mudar = (bolsa, x) => { dados[bolsa] = x === false ? false : { ...(dados[bolsa] || { proximo: null }), ...x }; cb(dados); };

  const nomesB = f ? [f.s] : possiveis(moeda).map((n) => `${n}USDT`);
  let certoB = null;
  const pararB = ligar(`wss://fstream.binance.com/market/stream?streams=${nomesB.map((s) => `${s.toLowerCase()}@markPrice`).join('/')}`, {
    chegou: ({ data: d }) => {
      if (d?.e !== 'markPriceUpdate' || (certoB && d.s !== certoB)) return;
      certoB = d.s;
      if (d.r !== '' && Number(d.T) > 0) mudar('binance', { taxa: Number(d.r), proximo: Number(d.T) });
    },
  });
  // A Binance não avisa que uma moeda não existe: simplesmente não responde
  const semB = setTimeout(() => { if (!certoB) mudar('binance', false); }, 12000);

  const nomesM = possiveis(moeda).map((n) => `${n}_USDT`), sabido = lembrar()[moeda];
  let certoM = null, recusas = 0;
  const pararM = ligar('wss://contract.mexc.com/edge', {
    abriu: (mandar) => { recusas = 0; for (const s of certoM ? [certoM] : nomesM) { mandar({ method: 'sub.ticker', param: { symbol: s } }); mandar({ method: 'sub.funding.rate', param: { symbol: s } }); } },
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
  const semM = setTimeout(() => { if (!certoM) mudar('mexc', false); }, 75000);
  return () => { clearTimeout(semB); clearTimeout(semM); pararB(); pararM(); };
}

// Quanto falta, como nas corretoras: 02:14:33
export function contagem(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map((x) => String(x).padStart(2, '0')).join(':');
}
