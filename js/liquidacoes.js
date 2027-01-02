// Liquidações: posições que as bolsas fecharam à força por falta de margem. Liquidar um long é uma venda forçada (aparece nas quedas);
// liquidar um short é uma compra forçada (aparece nas subidas).
//
// Lê-se diretamente das bolsas que as publicam sem pedir chave. O que cada uma dá, e o que NÃO dá:
//   Binance  em direto. Só publica UMA liquidação por símbolo em cada segundo (a maior): numa cascata, o total fica abaixo do real.
//            Não tem história: só conta o que acontecer com a app aberta.
//   Bybit    em direto, todas (juntas de meio em meio segundo). Não tem história.
//   OKX      em direto, mas não todas (diz ela na documentação; a 2/1/2027 vinha cerca de metade do valor). Os pedidos trazem-nas: guarda cerca de um dia,
//            e dá 100 de cada vez (em BTC, umas 7 horas por pedido). O que fica gravado de moedas que não se estão a ver tem só as que vieram em direto.
//   Gate     em direto, todas. Guarda a soma por período (5 minutos a 1 dia) até 180 dias para trás, e uma a uma por pedido.
//   Bitget   em direto. Só a maior de longs e a maior de shorts de cada par em cada segundo. Não entra em "todas" enquanto não se
//            vir a funcionar (ver TODAS).
// O que se vê em direto fica guardado neste browser (ver liq-gravadas.js), e é daí que vêm, para trás, as da Binance e as da Bybit.
// A Hyperliquid e a MEXC não publicam liquidações, e a BitMEX e a Kraken ficaram de fora (não se conseguiu vê-las a mandar dados).
// Por isso "todas" quer dizer "as bolsas que as publicam", nunca o mercado inteiro. E para trás do momento em que a app abriu, uma
// vela só tem o que a Gate e a OKX guardam e o que esta app já tinha visto: essas velas saem marcadas como parciais.
import { pedir } from './util.js';
import { moedas, dadosDe } from './mercado.js';
import { simboloBybit, NA_BYBIT } from './oi.js';
import { gravar, lerGravadas, podeGravar, unir, semBuracos } from './liq-gravadas.js';

export const NOMES_LIQ = { binance: 'Binance', bybit: 'Bybit', okx: 'OKX', gate: 'Gate', bitget: 'Bitget' };
// As que se somam quando se pede "todas"
export const TODAS = ['binance', 'bybit', 'okx', 'gate'];
// As que vale a pena ir guardando: a Binance e a Bybit não têm história, e a OKX só tem cerca de um dia
export const GRAVAM = ['binance', 'bybit', 'okx'];
const GATE = 'https://api.gateio.ws/api/v4/futures/usdt', OKX = 'https://www.okx.com/api/v5/public';
const LIMITE_GATE = 180 * 86400 - 86400; // a Gate recusa pedidos para lá de 180 dias
// As somas da Gate andam cerca de um minuto atrasadas: a linha do período que começa em T junta as liquidações de [T − 60 s, T + período − 60 s).
// Medido a 26/12/2026 contra as liquidações uma a uma (BTC e ETH, 6 horas): as somas batem ao contrato com um desvio entre 49 e 66 segundos.
const DESVIO_GATE = 60;
const DIA_OKX = 23.5 * 3600e3; // a OKX guarda as das últimas 24 horas; a meia hora é folga
// A mesma moeda pode chamar-se PEPE, 1000PEPE, PEPE1000… Sem a lista da bolsa, pergunta-se por todos e fica o que responder.
const nomes = (moeda) => [moeda, `1000${moeda}`, `${moeda}1000`, `10000${moeda}`, `1000000${moeda}`];
const n = Number;

// ---------- Ler o que cada bolsa manda ----------
// Cada função recebe uma mensagem e devolve uma lista de { t, bolsa, simbolo, lado, preco, valor }:
//   t      instante da liquidação, em milissegundos
//   lado   QUEM FOI LIQUIDADO: 'long' (venda forçada) ou 'short' (compra forçada)
//   preco  o que a bolsa dá: na Binance o preço médio a que a ordem foi executada; nas outras o preço de falência da posição
//          (ou o da ordem), que fica uns décimos de por cento ao lado do mercado
//   valor  tamanho em dólares (quantidade × preço)
export const ler = {
  // S é o lado da ORDEM de liquidação: SELL fecha um long. q e z vêm na unidade do símbolo (em 1000PEPEUSDT, milhares de PEPE), tal
  // como o preço, por isso o valor em dólares sai certo sem mais contas.
  binance(m) {
    const d = m.data || m, o = d.o;
    if (d.e !== 'forceOrder' || !o) return [];
    const q = n(o.z) > 0 ? n(o.z) : n(o.q), p = n(o.ap) > 0 ? n(o.ap) : n(o.p);
    return [{ t: n(o.T), bolsa: 'binance', simbolo: o.s, lado: o.S === 'SELL' ? 'long' : 'short', preco: p, valor: q * p }];
  },
  // Aqui S é o lado da POSIÇÃO: Buy quer dizer que foi liquidado um long. v vem na unidade do símbolo; p é o preço de falência.
  bybit(m) {
    if (!String(m.topic).startsWith('allLiquidation.')) return [];
    return (m.data || []).map((x) => ({ t: n(x.T), bolsa: 'bybit', simbolo: x.s, lado: x.S === 'Buy' ? 'long' : 'short', preco: n(x.p), valor: n(x.v) * n(x.p) }));
  },
  // Serve para a mensagem em direto e para a resposta do pedido. sz vem em contratos: cada um vale 'contrato' moedas (ctVal × ctMult).
  // posSide diz o lado da posição; em contas de posição única vem 'net', e aí usa-se o lado da ordem (sell fecha um long).
  okx(m, contrato) {
    return (m.data || []).flatMap((x) => (x.details || []).map((d) => ({
      t: n(d.ts), bolsa: 'okx', simbolo: x.instId, lado: d.posSide === 'long' || (d.posSide !== 'short' && d.side === 'sell') ? 'long' : 'short', preco: n(d.bkPx), valor: n(d.sz) * contrato * n(d.bkPx),
    })));
  },
  // Em direto: size é o tamanho da ORDEM em contratos, com sinal. Positivo é uma compra, que fecha um short. Cada contrato vale
  // 'mult' moedas. Um browser não pode mandar o cabeçalho que pede as casas decimais, por isso o tamanho vem arredondado para baixo.
  gate(m, mult) {
    if (m.channel !== 'futures.public_liquidates' || m.event !== 'update') return [];
    return (m.result || []).map((x) => ({ t: n(x.time), bolsa: 'gate', simbolo: x.contract, lado: n(x.size) > 0 ? 'short' : 'long', preco: n(x.price), valor: Math.abs(n(x.size)) * mult * n(x.price) }));
  },
  // Pedido liq_orders: aqui size é a POSIÇÃO (negativa num short) e order_size a ordem que a fechou. O instante vem em segundos.
  gateRest(lista, mult) {
    return (Array.isArray(lista) ? lista : []).map((x) => ({ t: n(x.time) * 1000, bolsa: 'gate', simbolo: x.contract, lado: n(x.size) < 0 ? 'short' : 'long', preco: n(x.order_price), valor: Math.abs(n(x.order_size)) * mult * n(x.order_price) }));
  },
  // side é o lado da POSIÇÃO (buy = long liquidado) e amount já vem em dólares (USDT)
  bitget(m) {
    if (m.arg?.topic !== 'liquidation' || !Array.isArray(m.data)) return [];
    return m.data.map((x) => ({ t: n(x.ts), bolsa: 'bitget', simbolo: x.symbol, lado: x.side === 'buy' ? 'long' : 'short', preco: n(x.price), valor: n(x.amount) }));
  },
};

// ---------- Ligação em direto ----------
// Volta a ligar-se sozinha, com a espera a crescer até 30 segundos. 'pulso' é o que se manda de 20 em 20 segundos para a bolsa não
// fechar a ligação por estar calada, e para se saber pela resposta que continua viva. Se passar mais de um minuto sem chegar nada, é
// dada como morta e abre-se outra. caiu(desde) recebe o instante da última coisa que chegou: daí para a frente pode faltar alguma
// liquidação. Devolve { parar, acordar }.
const CALADA = 65000, CALADA_ESCONDIDA = 125000; // com a página escondida, o browser só deixa bater o pulso uma vez por minuto
function ligacao(url, { abriu, chegou, caiu = () => {}, pulso }) {
  let ws, parado = false, falhas = 0, espera, vigia, ultima = 0, aberta = 0, largar = null;
  const mandar = (m) => { if (ws?.readyState === 1) ws.send(typeof m === 'string' ? m : JSON.stringify(m)); };
  const bater = () => { if (pulso) mandar(typeof pulso === 'function' ? pulso() : pulso); };
  function abrir() {
    if (parado) return;
    let acabou = false, esta;
    const voltar = () => {
      if (acabou) return;
      acabou = true; clearInterval(vigia); if (largar === voltar) largar = null;
      try { esta?.close(); } catch { /* já estava fechada */ }
      if (parado) return;
      if (aberta && Date.now() - aberta > 10000) falhas = 0; // esteve ligada um bocado: a próxima tentativa é logo
      const desde = aberta ? ultima : 0;
      aberta = 0; caiu(desde); espera = setTimeout(abrir, Math.min(30000, 1000 * 2 ** falhas++));
    };
    try { esta = ws = new WebSocket(url); } catch { return voltar(); }
    largar = voltar;
    esta.onopen = () => {
      if (acabou) return;
      ultima = aberta = Date.now(); abriu?.(mandar);
      vigia = setInterval(() => { bater(); if (Date.now() - ultima > (globalThis.document?.hidden ? CALADA_ESCONDIDA : CALADA)) voltar(); }, 20000);
    };
    esta.onmessage = (m) => {
      if (acabou) return; // uma ligação dada como morta que afinal ainda fala: já há outra a ouvir o mesmo
      ultima = Date.now(); falhas = 0;
      if (m.data === 'pong') return;
      let d;
      try { d = JSON.parse(m.data); } catch { return; }
      try { chegou(d, mandar); } catch (e) { console.warn(e); }
    };
    esta.onerror = voltar; esta.onclose = voltar;
  }
  abrir();
  return {
    parar: () => { parado = true; clearTimeout(espera); clearInterval(vigia); try { ws?.close(); } catch { /* já estava fechada */ } },
    // Depois de o telemóvel adormecer, uma ligação pode estar morta sem o saber. Em vez de a deitar abaixo (perdia-se o que chegasse
    // entretanto), pergunta-se: se em 5 segundos não chegar nada, abre-se outra. Se estava à espera para tentar, tenta já.
    acordar: () => {
      if (parado) return;
      if (!aberta) { if (ws?.readyState !== 0) { clearTimeout(espera); abrir(); } return; }
      const antes = ultima, minha = largar;
      if (Date.now() - antes < 5000) return; // chegou alguma coisa há instantes
      bater();
      setTimeout(() => { if (ultima === antes && largar === minha) minha?.(); }, 5000);
    },
  };
}

// ---------- História da Gate ----------
// A Gate dá as liquidações já somadas por período. Usa-se o maior período que caiba certo dentro de uma vela; o período que ainda está
// a decorrer vem a zeros, por isso desce-se para períodos mais finos até aos 5 minutos, e o resto pede-se liquidação a liquidação.
// Por causa do atraso de um minuto, uma liquidação mesmo no fim de uma vela pode aparecer na vela seguinte.
// Não se usam períodos maiores do que 15 minutos: a Gate dá às vezes as somas de 1 hora, de 4 horas e de 1 dia a zero ou a meio (a do dia 9/12/2026 da BTC
// vinha a zero, e foram 25 milhões), e conta-as todas ao preço do fim do período.
const DEGRAUS = [900, 300], NOME = { 300: '5m', 900: '15m' };
export function escada(s) {
  const p0 = DEGRAUS.find((p) => p <= s && s % p === 0);
  return p0 ? [...new Set([p0, Math.min(p0, 3600), 300])] : []; // velas de 1 minuto: nenhum período cabe
}

// As liquidações de uma moeda. Uso:
//   const liq = new Liquidacoes('BTC', { so: 'todas', mudou: () => pintar(liq.porVela(velas, s)) });
//   liq.seguir(); await liq.historia(velas[0].t, s); ... liq.parar();
export class Liquidacoes {
  // so: 'todas' (as de TODAS) ou 'binance'. bolsas: lista à medida, em vez de 'so'. mudou(): há dados novos (no máximo 4 vezes por segundo).
  // guarda: o que se vir em direto fica gravado neste browser.
  constructor(moeda, { so = 'todas', bolsas, mudou = () => {}, guarda = false } = {}) {
    Object.assign(this, {
      moeda, bolsas: bolsas || (so === 'binance' ? ['binance'] : TODAS), aoMudar: mudou,
      eventos: [], vistos: new Set(), minutos: new Map(), blocos: new Map(), gate: { s: null, de: null, corte: null }, okxDesde: null, okxAte: 0, contratos: {},
      estado: {}, vivo: {}, caiuEm: {}, buracos: [], ligacoes: {}, parado: false, aAvisar: null,
      guarda: guarda && podeGravar(), guardado: {}, nasceu: Date.now(), gravadas: { minutos: [], bocados: {}, de: Infinity },
    });
    for (const b of this.bolsas) this.estado[b] = 'a ligar'; // depois: 'ligada' ou 'não tem' (a moeda não existe nessa bolsa)
  }

  // ---------- Estado de cada bolsa ----------
  avisar() { if (this.aAvisar || this.parado) return; this.aAvisar = setTimeout(() => { this.aAvisar = null; if (!this.parado) this.aoMudar(); }, 250); }
  ligou(b) {
    const agora = Date.now(), caiu = this.caiuEm[b];
    this.estado[b] = 'ligada'; this.vivo[b] ??= agora; delete this.caiuEm[b];
    if (caiu) this.falha(b, caiu, agora);
    this.avisar();
  }
  // desde: instante da última coisa que chegou pela ligação. O que a bolsa tenha mandado depois disso perdeu-se.
  desligou(b, desde) {
    if (this.parado || this.estado[b] === 'não tem') return;
    if (this.estado[b] === 'ligada') this.caiuEm[b] = Math.min(desde || Infinity, Date.now());
    this.estado[b] = 'a ligar'; this.avisar();
  }
  naoTem(b) { this.estado[b] = 'não tem'; this.ligacoes[b]?.parar(); this.avisar(); }
  // A ligação esteve em baixo entre dois instantes. A Gate e a OKX deixam ir buscar o que se perdeu; nas outras fica um buraco.
  falha(b, de, ate) {
    const buraco = () => { this.buracos.push({ bolsa: b, de, ate }); this.avisar(); };
    if (b === 'gate') this.contratoGate().then((c) => this.eventosGate(c, Math.floor(de / 1000), Math.floor(ate / 1000), true)).catch(buraco);
    else if (b === 'okx') this.historiaOkx(de).catch(buraco);
    else buraco();
  }
  fontes() { return this.bolsas.filter((b) => this.estado[b] === 'ligada'); }

  // ---------- Em direto ----------
  seguir() {
    this.aSeguir = true;
    for (const b of this.bolsas) if (!this.ligacoes[b]) this[`seguir_${b}`]();
    if (!this.guarda || this.relogio) return;
    this.juntarGravadas(this.nasceu - 3 * 864e5, this.nasceu); // já, antes de se começar a gravar por cima
    this.relogio = setInterval(() => this.guardar(), 60000);
  }
  // Espera (no máximo ms) que uma bolsa diga se está ligada ou se não tem a moeda
  async esperar(b, ms) { for (let i = 0; this.aSeguir && this.estado[b] === 'a ligar' && i < ms / 100; i++) await new Promise((ok) => setTimeout(ok, 100)); }
  parar() { this.guardar(); clearInterval(this.relogio); this.parado = true; clearTimeout(this.aAvisar); for (const l of Object.values(this.ligacoes)) l.parar(); }
  // Depois de o telemóvel adormecer ou de a rede voltar: confirma que cada ligação está viva e abre outra se não estiver
  acordar() { for (const l of Object.values(this.ligacoes)) l.acordar(); }

  seguir_binance() {
    // Se a app leu a lista de futuros da Binance e a moeda não está lá, não existe. Se não a conseguiu ler (há redes onde a Binance
    // recusa esses pedidos), pergunta-se pelos nomes possíveis: a ligação em direto costuma passar na mesma.
    const f = dadosDe(this.moeda)?.futuros, lista = [...moedas.values()].some((m) => m.futuros);
    if (lista && !f) return this.naoTem('binance');
    // Junto com as liquidações pede-se o preço de referência ("markPrice"), que a Binance manda de 3 em 3 segundos por cada símbolo
    // que exista. Serve para duas coisas: saber que a ligação está viva (podem passar horas sem uma liquidação) e, sem a lista, saber
    // se a moeda existe lá. O do BTC entra para comparar: se ele chega e o da moeda não, a moeda não existe.
    const ss = f ? [f.s] : nomes(this.moeda).map((x) => `${x}USDT`), guia = f || ss.includes('BTCUSDT') ? [] : ['BTCUSDT'];
    const fluxos = [...ss.map((x) => `${x.toLowerCase()}@forceOrder`), ...[...ss, ...guia].map((x) => `${x.toLowerCase()}@markPrice`)];
    let existe = false, guias = 0;
    this.ligacoes.binance = ligacao(`wss://fstream.binance.com/market/stream?streams=${fluxos.join('/')}`, {
      abriu: () => { existe = false; guias = 0; if (f) this.ligou('binance'); }, // a Binance não confirma a subscrição nem avisa que um símbolo não existe
      chegou: (m) => {
        const d = m.data || m;
        if (d.e === 'markPriceUpdate') {
          if (ss.includes(d.s)) { if (!existe && !f) this.ligou('binance'); existe = true; } else if (!f && !existe && ++guias >= 3) this.naoTem('binance');
          return;
        }
        this.juntar(ler.binance(m).filter((e) => ss.includes(e.simbolo)));
      },
      caiu: (desde) => this.desligou('binance', desde),
    });
  }
  seguir_bybit() {
    const ss = nomes(NA_BYBIT[this.moeda] || this.moeda).map((x) => `${x}USDT`);
    let resposta = {}, certo = null; // certo: o único nome que é mesmo desta moeda (a ONUSDT é uma ação)
    simboloBybit(this.moeda).then((f) => { certo = f?.s || 'nenhum'; }, () => { /* sem se saber, contam todos */ });
    this.ligacoes.bybit = ligacao('wss://stream.bybit.com/v5/public/linear', {
      pulso: { op: 'ping' },
      // Um pedido por nome: se fossem todos no mesmo, um que não existisse deitava abaixo os outros
      abriu: (mandar) => { resposta = {}; for (const x of ss) mandar({ op: 'subscribe', req_id: x, args: [`allLiquidation.${x}`] }); },
      chegou: (m) => {
        if (m.op === 'subscribe') {
          resposta[m.req_id] = m.success;
          if (m.success) this.ligou('bybit'); else if (ss.every((x) => resposta[x] === false)) this.naoTem('bybit');
          return;
        }
        this.juntar(ler.bybit(m).filter((e) => !certo || e.simbolo === certo));
      },
      caiu: (desde) => this.desligou('bybit', desde),
    });
  }
  async seguir_okx() {
    const c = await this.comContrato('okx');
    if (!c) return;
    this.ligacoes.okx = ligacao('wss://ws.okx.com/ws/v5/public', {
      pulso: 'ping', // sem isto fecha ao fim de 30 segundos calada
      // O canal manda as liquidações de todos os contratos perpétuos (não aceita escolher um): ficam só as desta moeda
      abriu: (mandar) => mandar({ op: 'subscribe', args: [{ channel: 'liquidation-orders', instType: 'SWAP' }] }),
      chegou: (m) => {
        if (m.event === 'subscribe') return this.ligou('okx');
        if (m.event) return;
        this.juntar(ler.okx(m, c.mult).filter((e) => e.simbolo === c.nome), true);
      },
      caiu: (desde) => this.desligou('okx', desde),
    });
  }
  async seguir_gate() {
    const c = await this.comContrato('gate');
    if (!c) return;
    const agora = () => Math.floor(Date.now() / 1000);
    this.ligacoes.gate = ligacao('wss://fx-ws.gateio.ws/v4/ws/usdt', {
      pulso: () => ({ time: agora(), channel: 'futures.ping' }),
      abriu: (mandar) => mandar({ time: agora(), channel: 'futures.public_liquidates', event: 'subscribe', payload: [c.nome] }),
      chegou: (m) => {
        if (m.channel !== 'futures.public_liquidates') return;
        if (m.event === 'subscribe') return m.error ? this.naoTem('gate') : this.ligou('gate');
        this.juntar(ler.gate(m, c.mult));
      },
      caiu: (desde) => this.desligou('gate', desde),
    });
  }
  seguir_bitget() {
    const s = `${this.moeda}USDT`;
    this.ligacoes.bitget = ligacao('wss://ws.bitget.com/v3/ws/public', {
      pulso: 'ping',
      abriu: (mandar) => mandar({ op: 'subscribe', args: [{ instType: 'usdt-futures', topic: 'liquidation', symbol: s }] }),
      chegou: (m) => {
        if (m.event === 'subscribe') return this.ligou('bitget');
        if (m.event === 'error') return this.naoTem('bitget');
        this.juntar(ler.bitget(m).filter((e) => e.simbolo === s));
      },
      caiu: (desde) => this.desligou('bitget', desde),
    });
  }

  // ---------- Contratos ----------
  // Quantas moedas vale um contrato em cada bolsa. null quer dizer que a moeda não existe lá.
  contratoGate() {
    return (this.contratos.gate ||= pedir(`${GATE}/contracts/${this.moeda}_USDT`).then((c) => (c.contract_type === 'stocks' ? null : { nome: c.name, mult: n(c.quanto_multiplier) }), // uma ação com a mesma sigla não é esta moeda
      (e) => { if (e.status === 400 || e.status === 404) return null; delete this.contratos.gate; throw e; }));
  }
  contratoOkx() {
    return (this.contratos.okx ||= pedir(`${OKX}/instruments?instType=SWAP&instId=${this.moeda}-USDT-SWAP`).then((r) => { const c = r.data?.[0]; return c && c.instCategory !== '3' ? { nome: c.instId, mult: n(c.ctVal) * n(c.ctMult || 1) } : null; },
      (e) => { if (e.status === 400 || e.status === 404) return null; delete this.contratos.okx; throw e; }));
  }
  // Para ligar é preciso o contrato. Se o pedido falhar por falta de rede, tenta-se outra vez daí a 15 segundos.
  async comContrato(b) {
    try {
      const c = await (b === 'gate' ? this.contratoGate() : this.contratoOkx());
      if (!c) this.naoTem(b);
      return this.parado ? null : c;
    } catch (e) { console.warn(e); if (!this.parado) setTimeout(() => { if (!this.parado && !this.ligacoes[b]) this[`seguir_${b}`](); }, 15000); return null; }
  }

  // ---------- Guardar ----------
  // unicos: deita fora as repetidas. Só é preciso onde a mesma liquidação pode chegar por dois caminhos (em direto e por pedido).
  juntar(lista, unicos = false) {
    let novos = 0;
    for (const e of lista) {
      if (!(e.valor > 0) || !(e.t > 0)) continue;
      if (unicos) { const k = `${e.bolsa}|${e.t}|${e.lado}|${e.preco}|${e.valor.toFixed(2)}`; if (this.vistos.has(k)) continue; this.vistos.add(k); }
      let i = this.eventos.length; // chegam quase sempre por ordem: o sítio procura-se a partir do fim
      while (i > 0 && this.eventos[i - 1].t > e.t) i--;
      this.eventos.splice(i, 0, e); novos++;
    }
    if (this.eventos.length > 40000) this.arrumar(this.eventos.splice(0, 10000));
    if (novos) this.avisar();
    return novos;
  }

  // Numa sessão longa as liquidações soltas mais antigas saem da lista, mas não das contas: ficam somadas minuto a minuto. (As velas
  // começam todas num minuto certo, e o corte das somas da Gate também, por isso um minuto nunca fica dividido.)
  arrumar(antigas) {
    for (const e of antigas) {
      const t = Math.floor(e.t / 60000) * 60, k = `${e.bolsa}|${t}`;
      let m = this.minutos.get(k);
      if (!m) this.minutos.set(k, (m = { t, bolsa: e.bolsa, longs: 0, shorts: 0 }));
      m[e.lado === 'long' ? 'longs' : 'shorts'] += e.valor;
    }
  }

  // ---------- Gravar o que se viu ----------
  // De minuto a minuto, e ao parar. O minuto que ainda está a decorrer grava-se outra vez no seguinte, já com o resto.
  async guardar() {
    if (!this.guarda) return;
    const agora = Date.now();
    await Promise.all(GRAVAM.filter((b) => this.bolsas.includes(b)).map(async (b) => {
      const inicio = this.desdeQuando(b), de = Math.max(inicio ?? Infinity, this.guardado[b] ?? 0), ate = this.caiuEm[b] ?? agora;
      if (!(ate > de)) return;
      const desde = Math.max(inicio, Math.floor(de / 60000) * 60000), minutos = new Map();
      for (let i = this.eventos.length - 1; i >= 0 && this.eventos[i].t >= desde; i--) {
        const e = this.eventos[i], t = Math.floor(e.t / 60000) * 60;
        if (e.bolsa !== b) continue;
        const m = minutos.get(t) || minutos.set(t, { t, longs: 0, shorts: 0 }).get(t);
        m[e.lado === 'long' ? 'longs' : 'shorts'] += e.valor;
      }
      await gravar(this.moeda, b, [...minutos.values()], semBuracos([desde, ate], this.buracos.filter((x) => x.bolsa === b).map((x) => [x.de, x.ate])));
      this.guardado[b] = ate;
    })).catch((e) => console.warn(e));
  }
  // Traz o que ficou gravado de outras vezes, até ao momento em que esta começou a ouvir. Instantes em milissegundos.
  async juntarGravadas(de, ate) {
    // Um pedido de cada vez; o segundo só vai buscar o que estiver para trás do que já se tem
    return (this.aJuntar = (this.aJuntar || Promise.resolve()).then(async () => {
      const g = this.gravadas, quais = this.bolsas.filter((b) => GRAVAM.includes(b));
      if (!quais.length || de >= g.de) return;
      const x = await lerGravadas(this.moeda, quais, de, Math.min(ate, this.nasceu, g.de)), bs = {};
      for (const b of quais) { const v = unir([...(x.bocados[b] || []), ...(g.bocados[b] || [])]); if (v.length) bs[b] = v; }
      this.gravadas = { minutos: [...x.minutos.filter((m) => !g.minutos.some((y) => y.t === m.t && y.bolsa === m.bolsa)), ...g.minutos], bocados: bs, de };
    }).catch((e) => console.warn(e)));
  }

  // ---------- História ----------
  // Vai buscar o que as bolsas guardam, para o painel não começar vazio. de: instante da primeira vela (segundos); s: segundos de cada
  // vela. Pode chamar-se outra vez: com um 'de' mais antigo vai buscar só o que falta para trás; de tempos a tempos (uns minutos),
  // troca as liquidações soltas da Gate pelas somas certas. Se o tempo das velas mudar, recomeça.
  // Para um período que já passou (o gráfico de um trade fechado), dá-se também o fim, 'ate', e não se segue nada em direto: contam as
  // bolsas que ainda guardam esse tempo e as que esta app estava a ouvir na altura.
  async historia(de, s, ate) {
    await this.juntarGravadas(de * 1000, ate ? ate * 1000 : Infinity);
    if (ate) this.bolsas = this.bolsas.filter((b) => b === 'gate' || this.gravadas.bocados[b] || (b === 'okx' && ate > Date.now() / 1000 - 20 * 3600));
    const r = await Promise.allSettled([this.bolsas.includes('gate') ? this.historiaGate(de, s, ate) : null, this.bolsas.includes('okx') && !(ate < Date.now() / 1000 - 20 * 3600) ? this.historiaOkx(de * 1000, ate && ate * 1000) : null]);
    for (const x of r) if (x.status === 'rejected') console.warn(x.reason);
    this.lida = true; this.falhou = r.some((x) => x.status === 'rejected');
    this.avisar();
  }
  async historiaGate(de, s, ate = Infinity) {
    const c = await this.contratoGate(), g = this.gate;
    if (!c) { if (!this.aSeguir) this.naoTem('gate'); return; }
    await this.esperar('gate', 4000); // com a ligação em direto já aberta, não se perde nada entre o pedido e ela
    const agora = Math.floor(Date.now() / 1000);
    const fim = Math.min(Math.floor(agora / 300) * 300 - 300, Math.floor(ate / 300) * 300); // o período de 5 minutos que acabou de fechar ainda pode não estar somado
    de = Math.max(de, Math.ceil((agora - LIMITE_GATE) / 86400) * 86400);
    if (de >= ate) return;
    const degraus = escada(s), p0 = degraus[0];
    if (g.s !== s || (g.de !== null && p0 && de < g.de && g.de % p0)) { this.blocos.clear(); Object.assign(g, { s, de: null, corte: null }); }
    if (g.corte === null) { // primeira vez
      let a = degraus.length ? de : Math.max(de, Math.min(agora, ate) - 6 * 3600), primeiro = null; // sem somas (velas de 1 minuto), ficam as últimas 6 horas, uma a uma
      for (const p of degraus) {
        a = Math.ceil(a / p) * p;
        const b = Math.floor(fim / p) * p;
        if (b > a) { await this.blocosGate(c, p, a, b); primeiro ??= a; a = b; }
      }
      await this.eventosGate(c, a - DESVIO_GATE, Math.min(agora + 1, ate)); // as somas acabam um minuto antes do corte
      g.de = primeiro ?? a; g.corte = a;
      return;
    }
    if (p0 && de < g.de) { const a = Math.ceil(de / p0) * p0; if (a < g.de) { await this.blocosGate(c, p0, a, g.de); g.de = a; } } // mais para trás
    if (degraus.length && fim > g.corte) { await this.blocosGate(c, 300, g.corte, fim); g.corte = fim; } // para a frente
  }
  // Somas dos períodos de p segundos que começam em [a, b). Cada linha traz a hora a que o período começou.
  async blocosGate(c, p, a, b) {
    const pedidos = [];
    for (let x = a; x < b; x += 2000 * p) pedidos.push(pedir(`${GATE}/contract_stats?contract=${c.nome}&interval=${NOME[p]}&from=${x}&limit=${Math.min(2000, Math.round((b - x) / p))}`));
    for (const k of (await Promise.all(pedidos)).flat()) if (k.time >= a && k.time < b) this.blocos.set(`${k.time}|${p}`, { t: k.time, p, longs: n(k.long_liq_usd), shorts: n(k.short_liq_usd) });
  }
  // Liquidações uma a uma entre dois instantes (segundos). Cada pedido leva no máximo uma hora. Não entra o que a ligação em direto já
  // apanhou: fica só o que é anterior a ela ('falha': só o que caiu no tempo em que esteve em baixo, sem os segundos das pontas).
  async eventosGate(c, a, b, falha = false) {
    if (!c) return;
    const vivo = this.vivo.gate ? Math.floor(this.vivo.gate / 1000) : Infinity, es = [];
    // Vêm mil no máximo, as mais recentes: numa hora agitada continua-se a pedir, da mais antiga das que vieram para trás
    for (let x = a, k = 0; x < b && k < 6; x += 3600, k++) for (let fim = Math.min(b, x + 3600), r; fim >= x; fim = Math.min(fim - 1, ...r.map((e) => e.t / 1000))) {
      es.push(...(r = ler.gateRest(await pedir(`${GATE}/liq_orders?contract=${c.nome}&from=${x}&to=${fim}&limit=1000`), c.mult)));
      if (r.length < 1000) break;
    }
    this.juntar(es.filter((e) => (falha ? e.t / 1000 > a && e.t / 1000 < b : e.t / 1000 >= a && e.t / 1000 < vivo)), true);
  }
  // As da OKX vêm de 100 em 100, das mais recentes para trás, e ela só guarda as do último dia. Num dia agitado, as de BTC passam das mil:
  // vai-se até 'de' (milissegundos), e o que já se tem não se pede outra vez. ate: num trade fechado, onde acaba o que interessa.
  async historiaOkx(de, ate = Infinity) {
    const c = await this.contratoOkx(), agora = Date.now(), dia = agora - DIA_OKX;
    if (!c) { if (!this.aSeguir) this.naoTem('okx'); return; }
    // De 'antes' para trás até 'fim'. andou(t): já se tem tudo desde t.
    const paraTras = async (antes, fim, andou = () => {}) => {
      for (let pagina = 0; pagina < 40 && antes > fim; pagina++) {
        // 'after' dá as anteriores a esse instante. Com mais um milissegundo, não se perdem as que caíram no mesmo e ficaram para a página seguinte.
        const es = ler.okx(await pedir(`${OKX}/liquidation-orders?instType=SWAP&instFamily=${this.moeda}-USDT&state=filled&limit=100${antes < Infinity ? `&after=${antes + 1}` : ''}`), c.mult);
        this.juntar(es.filter((e) => e.simbolo === c.nome), true);
        const t = es.reduce((x, e) => Math.min(x, e.t), antes);
        if (es.length < 100) return andou(Math.min(t, dia)); // não há mais: é o dia todo
        andou(t); antes = t < antes ? t : t - 1;
      }
    };
    if (this.okxDesde !== null) await paraTras(Infinity, this.okxAte); // primeiro, o que houve desde a última vez
    this.okxAte = Math.max(this.okxAte, agora);
    if ((this.okxDesde ?? Infinity) > Math.max(de, dia)) await paraTras(this.okxDesde ?? ate, de, (t) => { this.okxDesde = Math.min(this.okxDesde ?? Infinity, t); this.avisar(); });
  }

  // ---------- Ler ----------
  // Desde quando (milissegundos) esta bolsa tem tudo. null: ainda não tem nada.
  desdeQuando(b) {
    if (b === 'gate' && this.gate.de !== null) return this.gate.de * 1000;
    if (b === 'okx' && this.okxDesde !== null) return Math.min(this.okxDesde, this.vivo.okx ?? Infinity);
    return this.vivo[b] ?? null;
  }
  // Os bocados de tempo (milissegundos) que se têm desta bolsa: o que ficou gravado de outras vezes e, daí para a frente, o de agora
  bocadosDe(b) {
    const desde = this.desdeQuando(b), g = this.gravadas.bocados[b] || [];
    return desde === null ? g : unir([...g.map(([x, y]) => [x, Math.min(y, desde)]), [desde, Infinity]]);
  }
  // Esta bolsa tem tudo entre dois instantes (milissegundos)? E alguma coisa?
  cobre(b, de, ate, bs = this.bocadosDe(b)) { return bs.some(([x, y]) => de >= x && ate <= y) && !this.buracos.some((x) => x.bolsa === b && x.de < ate && x.ate > de); }
  toca(b, de, ate) { return this.bocadosDe(b).some(([x, y]) => x < ate && y > de); }
  // Liquidações de cada vela, em dólares: [{ t, longs, shorts, parcial }], para um painel de barras (longs liquidados para baixo ou a
  // vermelho, shorts liquidados a verde). velas: [{ t }] por ordem, de s segundos cada. 'parcial' quer dizer que nessa vela falta pelo
  // menos uma das bolsas: ainda não estava a ser seguida, ou a ligação caiu e não deu para recuperar.
  porVela(velas, s) {
    const r = velas.map((v) => ({ t: v.t, longs: 0, shorts: 0, parcial: false }));
    if (!r.length) return r;
    const onde = (seg) => { // a vela que contém este instante
      let a = 0, b = r.length - 1;
      if (seg < r[0].t || seg >= r[b].t + s) return -1;
      while (a < b) { const m = (a + b + 1) >> 1; if (r[m].t <= seg) a = m; else b = m - 1; }
      return seg < r[a].t + s ? a : -1;
    };
    for (const k of this.blocos.values()) { const i = onde(k.t); if (i >= 0) { r[i].longs += k.longs; r[i].shorts += k.shorts; } }
    const corte = ((this.gate.corte ?? 0) - DESVIO_GATE) * 1000;
    for (const m of this.minutos.values()) {
      if (m.bolsa === 'gate' && m.t * 1000 < corte) continue; // já está nas somas
      const i = onde(m.t);
      if (i >= 0) { r[i].longs += m.longs; r[i].shorts += m.shorts; }
    }
    for (const e of this.eventos) {
      if (e.bolsa === 'gate' && e.t < corte) continue; // já está nas somas
      const i = onde(e.t / 1000);
      if (i >= 0) r[i][e.lado === 'long' ? 'longs' : 'shorts'] += e.valor;
    }
    for (const m of this.gravadas.minutos) {
      const desde = this.desdeQuando(m.bolsa), i = desde !== null && m.t * 1000 >= desde ? -1 : onde(m.t); // daí para a frente já se têm por outro lado
      if (i >= 0) { r[i].longs += m.longs; r[i].shorts += m.shorts; }
    }
    const ativas = this.bolsas.filter((b) => this.estado[b] !== 'não tem').map((b) => [b, this.bocadosDe(b)]);
    for (const x of r) x.parcial = ativas.some(([b, bs]) => !this.cobre(b, x.t * 1000, (x.t + s) * 1000, bs));
    return r;
  }
  // As últimas liquidações, da mais recente para a mais antiga, para uma lista em direto
  ultimas(quantas = 50) { return this.eventos.slice(-quantas).reverse(); }
}
