// Aba Bot: o que o bot fez, tem aberto e vai fazer. Ele corre no teu servidor (servidor/bot.py), com a app fechada: esta aba só pergunta como está e
// manda-lhe o que mudares. Faz três coisas ao mesmo tempo e com o mesmo dinheiro: compra os pumps (servidor/bot.py e estrategia.py), e vende a descoberto
// antes dos grandes desbloqueios (desbloqueios.py) e as moedas que a Binance vai retirar (retiradas.py).
import { createChart, BaselineSeries, LineStyle, CrosshairMode } from './vendor/lightweight-charts.mjs';
import { el, por, porClasse, porContas, porFilhos, num, preco, dolar, dolarSinal, pct, pctSinal, curto, hora, diaHora, lerNumero, DINHEIRO, paraCampo, aviso, comandos, limitar } from './util.js';
import { moedas } from './mercado.js';
import { nomeCorretora } from './corretoras.js';
import { LETRA } from './grafico.js';
import * as srv from './servidor.js';

const CADA = 10000, DEPRESSA = 2500, DIA = 86400000, POUCAS = 10, ULTIMAS = 6;
const JUNTOS_DESDE = 2.2; // o servidor em que as três coisas passaram a usar a mesma conta
const PORQUES = { corte: 'corte a −50 %', prazo: 'fez 60 dias', retirada: 'a Aster retirou a moeda', sumiu: 'desapareceu da corretora' };
// As que vendeu a descoberto: porque é que as comprou de volta
const COMPROU = { horas: 'passaram seis horas', dia: 'chegou o dia', subiu: 'o preço subiu 50 %', calada: 'a corretora deixou de responder', 'à mão': 'à mão' };
const ESTADOS = { 'por fazer': 'à espera', 'a enviar': 'a enviar…', feito: '', falhou: 'não deu', fora: 'ficou de fora' };
const TOQUE = matchMedia('(pointer: coarse)').matches;
const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const DATA = new Intl.DateTimeFormat('pt-PT', { day: 'numeric', month: 'short' }), data = (t) => DATA.format(t).replace('.', '');
const cor = (x) => (x > 1e-9 ? 'long' : x < -1e-9 ? 'short' : '');
const ha = (t, agora) => { const d = Math.floor((agora - t) / DIA); return d > 1 ? `há ${d} dias` : d === 1 ? 'há 1 dia' : 'hoje'; };
const porque = (x) => PORQUES[x] || (x.startsWith('+') ? `alvo de ${x}` : x.startsWith('nível') ? x.replace(/ \(.*/, '') : x); // o ganho escreve-se ao lado
const saidaDe = (a) => [...new Set(a.saidas.map((s) => porque(s.porque)))].join(' e ');
const multi = (x) => (x < 9000 ? `com ${num(x, 0)} vezes o volume habitual` : 'e antes quase não tinha volume');
const quanto = (x) => (x > 0.99 ? 'tudo' : Math.abs(x - 0.5) < 0.06 ? 'metade' : pct(x, 0));
const pctCurta = (x) => pctSinal(x, Math.abs(x) < 0.0995 ? 1 : 0);
const maiuscula = (t) => t[0].toUpperCase() + t.slice(1);
const eLista = (v, antes = '') => (v.length > 1 ? `${v.slice(0, -1).map((x) => antes + x).join(', ')} e ${antes}${v.at(-1)}` : antes + v[0]);
// A régua de cada aposta vai do corte (metade do preço da compra) ao segundo alvo (seis vezes), em passos iguais para cada duplicação
const REGUA = (x) => limitar(Math.log(x / 0.5) / Math.log(12), 0, 1) * 100;

const INSTALAR = 'git clone https://github.com/pedroiralmeida/futurescockpit\nsudo bash futurescockpit/servidor/instalar.sh --telemovel';
const ATUALIZAR = 'cd futurescockpit && git pull\nsudo bash servidor/instalar.sh';

// verGrafico(moeda) abre-a no gráfico, irConta() abre as ligações às corretoras e ao servidor, lerCodigo() a câmara (ver ecra-conta.js). Devolve { mostrar(sim) }.
export function ecraBot(raiz, { caixa, verGrafico, irConta, lerCodigo }) {
  let visivel = false, b = null, erro = '', relogio = 0, leitura = 0, todas = false, velhas = false, chart = null, linha = null, base = null, posto = '';
  // Com um servidor antigo, os outros dois têm contas à parte: mostra-se só o que é dos pumps, e o que correr para o atualizar
  const juntos = () => parseFloat(b.versao) >= JUNTOS_DESDE;
  const curtas = (quais) => (!juntos() ? [] : [...(b.desbloqueios[quais] || []).map((x) => ({ ...x, de: 'desbloqueio' })), ...(b.retiradas[quais] || []).map((x) => ({ ...x, de: 'retirada' }))]);
  const contas = () => [b.contas, ...(juntos() ? [b.desbloqueios.contas, b.retiradas.contas] : [])].filter(Boolean).reduce((s, c) => ({ fechadas: s.fechadas + c.fechadas, ganhas: s.ganhas + c.ganhas, ganho: s.ganho + c.ganho }));

  // ---------- Falar com ele ----------
  async function ler() {
    clearTimeout(relogio);
    if (!visivel) return;
    const n = ++leitura;
    if (srv.configurado()) {
      if (!srv.servidor.info) await srv.atualizarInfo();
      if (srv.temBot()) {
        try { const r = await srv.bot.ler(); if (n !== leitura) return; b = r; erro = ''; } catch (e) { if (n !== leitura) return; erro = e.message; }
      }
    } else b = null;
    desenhar(); outraVez();
  }
  function outraVez() { clearTimeout(relogio); if (visivel) relogio = setTimeout(ler, b?.a_ver || b?.plano?.estado === 'a executar' || (b && [...b.abertas, ...curtas('abertas')].some((a) => a.a_sair)) || (b?.ligado && !b.lista) ? DEPRESSA : CADA); }
  // Uma mudança: a resposta já traz como ele ficou
  async function pedir(p) { leitura++; try { b = await p; erro = ''; } finally { desenhar(); outraVez(); } }
  const tentar = (p) => pedir(p).then(() => true, (e) => { aviso(e.message, 'erro'); return false; });

  // ---------- Sem servidor, ou com um antigo ----------
  const semBot = el('div.b-sem', { hidden: true });
  function explicar() {
    const versao = srv.servidor.info?.versao, qual = !srv.configurado() ? 'sem' : !srv.servidor.info ? 'erro' : 'velho', marca = `${qual} ${versao} ${srv.servidor.erro}`;
    if (semBot.dataset.marca === marca) return;
    semBot.dataset.marca = marca;
    semBot.replaceChildren(el('h2', {}, qual === 'sem' ? 'O bot corre no teu servidor' : qual === 'erro' ? 'Não consigo falar com o teu servidor' : 'O teu servidor precisa de ser atualizado'),
      ...(qual === 'sem' ? [el('p.s', {}, 'Assim trabalha com a app fechada, de dia e de noite. É uma simulação: usa os preços e os livros de ordens verdadeiros da Aster, mas o dinheiro é a fingir, e não precisas de conta em corretora nenhuma.'),
        el('h3', {}, 'Já o vês noutro dispositivo'), el('ol.passos', {}, el('li', {}, 'Instala aqui a app Tailscale, e entra com a conta que usaste no servidor.'), el('li', {}, 'No outro dispositivo, em Conta, carrega em “Ligar outro dispositivo”.'), el('li', {}, `${TOQUE ? 'Lê o código que lá aparece' : 'Copia a ligação que lá aparece e cola-a aqui'}. Traz o bot e a conta toda.`)),
        el('button.cta', { onclick: lerCodigo }, TOQUE ? 'Ler o código' : 'Ligar este dispositivo'),
        el('h3', {}, 'Ainda não o instalaste'), el('ol.passos', {}, el('li', {}, 'No teu VPS, corre isto:', comandos(INSTALAR)), el('li', {}, 'No fim aparecem um endereço e uma senha. Escreve-os em Conta, Ligar às corretoras.'), el('li', {}, 'Volta aqui e carrega em Ligar.')),
        el('p.s', {}, 'Ele instala também o Tailscale, uma rede privada só entre os teus aparelhos: é por ela que a app lá chega. O resto está ', el('a.ligacao', { href: 'https://github.com/pedroiralmeida/futurescockpit/blob/main/servidor/LEIA-ME.md', target: '_blank', rel: 'noopener' }, 'nas instruções'), '.'),
        el('button.simples', { onclick: irConta }, 'Já instalei, ligar')]
        : qual === 'erro' ? [el('p.s', {}, srv.servidor.erro || 'A ligar…'), el('button.simples', { onclick: irConta }, 'Ver a ligação')]
          : [el('p.s', {}, `Tem a versão ${versao} e o bot veio na ${num(srv.BOT_DESDE, 1).replace(',', '.')}. No VPS, na pasta para onde copiaste o projeto, corre isto. As chaves e a senha ficam como estão.`), comandos(ATUALIZAR), el('button.simples', { onclick: async () => { await srv.atualizarInfo(); ler(); } }, 'Já atualizei')]));
  }

  // ---------- A conta dele ----------
  const total = el('b.sa-grande'), subiu = el('span.b-subiu'), estado = el('p.b-estado'), nums = el('dl.sa-nums'), tela = el('div.b-tela', { hidden: true });
  const botao = el('button.cta', { onclick: ligarOuNao }), alarme = el('div.nota.b-alarme', { hidden: true });
  async function ligarOuNao() {
    if (!b.ligado && !b.desde) return caixa.abrir('Ligar o bot', [
      el('p', {}, `Fica com ${dolar(b.capital, 0)} a fingir e anda sozinho a partir de agora:`),
      el('ul.passos', {}, el('li', {}, `Todos os dias às ${hora(b.proxima)} vê que moedas pequenas explodiram desde a véspera, entre as que têm o perfil dos pumps.`), el('li', {}, `Compra ${pct(b.fresca, 0)} da conta em cada uma, ou ${pct(b.gasta, 0)} se ela já deu muitos pumps. Sem alavancagem.`),
        el('li', {}, b.niveis ? 'Deixa logo postas as vendas: metade no primeiro nível de Fibonacci a partir de +200 % e metade no primeiro a partir de +500 %, um pouco antes de cada um.' : 'Deixa logo postas as vendas: metade a +200 % e metade a +500 %.'), el('li', {}, 'À mesma hora, vende as que estiverem abaixo de −50 % e as que já tiverem 60 dias.'),
        ...(juntos() ? [el('li', {}, 'Ao mesmo tempo, vende a descoberto, com 5 % da conta em cada uma, as moedas que vão ter um grande desbloqueio na semana seguinte e as que a Binance anuncia que vai retirar.')] : [])),
      el('p.s', {}, 'A lista de hoje faz-se já.'),
    ], [['Cancelar'], ['Ligar', () => pedir(srv.bot.mudar({ ligado: true }))]]);
    if (b.ligado && !await caixa.perguntar('Desligar o bot', `Deixa de comprar, e deixa de cortar as que caírem mais de 50 %. As vendas que já estão postas continuam${curtas('abertas').length ? ', e as que vendeu a descoberto fecham à hora marcada' : ''}.`, 'Desligar', 'perigo')) return;
    tentar(srv.bot.mudar({ ligado: !b.ligado }));
  }
  function verConta() {
    const c = b.conta, t = c?.total ?? b.capital, g = t / b.capital - 1, n = b.abertas.length + curtas('abertas').length;
    const preso = c?.preso ?? b.abertas.reduce((s, a) => s + a.valor - vendido(a), 0), aberto = c?.aberto ?? t - (c?.livre ?? t) - preso;
    por(total, dolar(t)); por(subiu, b.desde ? `${pctSinal(g, 1)} desde ${data(b.desde)}` : 'por começar'); porClasse(subiu, `b-subiu ${b.desde && Math.abs(g) >= 0.0005 ? cor(g) : 's'}`);
    const f = contas(), quando = `${new Date(b.proxima).toDateString() === new Date(b.agora).toDateString() ? 'hoje' : 'amanhã'} às ${hora(b.proxima)}`;
    por(estado, erro || (b.a_ver ? 'A fazer a lista de hoje. Demora uns dois minutos.' : !b.ligado ? (b.desde ? 'Desligado: não compra nem corta. As vendas já postas continuam.' : 'Ainda não o ligaste.') : b.erro ? `${b.erro} Vou tentando.` : `Ligado. A próxima lista é ${quando}.`));
    porClasse(estado, `b-estado ${erro || (b.ligado && b.erro) ? 'alerta' : 's'}`);
    porContas(nums, [['Livre', dolar(c?.livre ?? b.capital)], [n === 1 ? 'Em 1 posição' : `Em ${n} posições`, dolar(preso)], ['Em aberto', n ? dolarSinal(aberto) : '–', n ? cor(aberto) : ''],
      ...(f.fechadas ? [['Fechadas com ganho', `${f.ganhas} de ${f.fechadas}`]] : []), ...(b.contas.fechadas ? [['Média dos pumps', pctSinal(b.contas.media, 0), cor(b.contas.media)]] : [])]);
    por(botao, b.ligado ? 'Desligar' : 'Ligar'); porClasse(botao, b.ligado ? 'simples' : 'cta');
    alarme.hidden = !b.travado;
    if (b.travado && alarme.dataset.t !== b.travado) { alarme.dataset.t = b.travado; alarme.replaceChildren(el('b', {}, 'O bot travou'), el('p', {}, `${b.travado} ${b.travado.startsWith('A conta') || !juntos() ? 'Não abre mais nada até o destravares. O que está aberto continua.' : 'Não compra mais pumps até o destravares. O resto continua.'}`), el('button.simples', { onclick: async () => { if (await caixa.perguntar('Voltar a comprar', 'O travão existe para parar quando a estratégia deixa de funcionar. A queda passa a contar a partir do valor de agora.', 'Voltar a comprar')) tentar(srv.bot.mudar({ destravar: true })); } }, 'Voltar a comprar')); }
    curva(t);
  }
  const vendido = (a) => a.valor * a.saidas.reduce((s, x) => s + x.qtd, 0) / a.qtd;

  // O valor da conta em cada dia, à hora da lista, e o de agora
  function curva(t) {
    const p = [...b.dias.map((d) => ({ time: d.hora * 3600, value: d.total })), { time: Math.floor(b.agora / 1000), value: t }];
    tela.hidden = b.dias.length < 2;
    if (tela.hidden) return;
    if (!chart) {
      const eixo = { borderColor: css('--linha') };
      chart = createChart(tela, { autoSize: true, layout: { background: { color: css('--painel') }, textColor: css('--texto-2'), fontFamily: LETRA, fontSize: 11, attributionLogo: false }, grid: { vertLines: { visible: false }, horzLines: { color: css('--grelha') } },
        crosshair: { mode: CrosshairMode.Magnet, vertLine: { color: css('--texto-3'), labelBackgroundColor: css('--aceso') }, horzLine: { visible: false, labelVisible: true } }, rightPriceScale: { ...eixo, minimumWidth: 72 },
        timeScale: { ...eixo, timeVisible: false, fixLeftEdge: true, fixRightEdge: true, tickMarkFormatter: (x) => data(x * 1000) }, localization: { timeFormatter: (x) => diaHora(x * 1000) }, handleScroll: { vertTouchDrag: false } });
      linha = chart.addSeries(BaselineSeries, { lineWidth: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerRadius: 4, priceFormat: { type: 'custom', minMove: 0.01, formatter: (x) => dolar(x, x >= 1000 ? 0 : 2) },
        topLineColor: css('--long'), topFillColor1: `${css('--long')}33`, topFillColor2: `${css('--long')}05`, bottomLineColor: css('--short'), bottomFillColor1: `${css('--short')}05`, bottomFillColor2: `${css('--short')}33` });
    }
    const marca = JSON.stringify([b.capital, p.length, p.at(-2), Math.round(t * 100)]);
    if (marca === posto) return;
    posto = marca;
    if (base) linha.removePriceLine(base);
    linha.applyOptions({ baseValue: { type: 'price', price: b.capital } }); base = linha.createPriceLine({ price: b.capital, color: css('--texto-3'), lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: false });
    linha.setData(p.filter((x, i) => i === p.length - 1 || x.time < p.at(-1).time)); chart.timeScale().fitContent();
  }

  // ---------- A lista do dia ----------
  const hoje = el('div.b-bloco'), tirei = new Set();
  let desenhada = '', deQueDia = 0; // o que se tirou da lista de um dia não conta para a do dia seguinte
  const deQue = (x) => (x.porque ? maiuscula(porque(x.porque)) : `Subiu ${pct(x.sinal.subida, 0)} numa hora, ${data(x.sinal.t)} às ${hora(x.sinal.t)}, ${multi(x.sinal.vezes)}.${x.sinal.fresca ? '' : ' Já deu muitos pumps: metade do tamanho.'}`);
  function verHoje() {
    if (b.plano && b.plano.hora !== deQueDia) { deQueDia = b.plano.hora; tirei.clear(); }
    const p = b.plano, velha = p && b.agora - p.hora * 3600000 >= DIA, marca = JSON.stringify([p, velha, b.ligado, b.travado, [...tirei]]);
    if (marca === desenhada) return;
    desenhada = marca;
    const cab = (t, s) => el('div.sa-titulo', {}, el('h2', {}, t), s && el('span.s', {}, s));
    if (!p) { hoje.replaceChildren(cab('Lista de hoje'), el('p.s', {}, b.ligado ? 'A fazer.' : 'Aparece aqui depois de o ligares.')); return; }
    const espera = p.estado === 'a espera', tudo = [...p.vendas, ...p.compras], porFazer = tudo.filter((x) => x.estado === 'por fazer');
    const ls = tudo.map((x) => {
      const i = espera && x.estado === 'por fazer' && el('input', { type: 'checkbox', checked: !tirei.has(x.moeda), onchange: () => { if (i.checked) tirei.delete(x.moeda); else tirei.add(x.moeda); verHoje(); } });
      const e = x.erro && x.estado !== 'feito' ? x.erro : ESTADOS[x.estado];
      return el(i ? 'label.b-hoje' : 'div.b-hoje', {}, i || el('span.b-que', {}, ['fora', 'falhou'].includes(x.estado) ? 'Fora' : `${x.porque ? 'Vende' : 'Compr'}${x.estado === 'feito' ? (x.porque ? 'u' : 'ou') : x.porque ? '' : 'a'}`), el('span', {}, el('b', {}, i ? `${x.porque ? 'Vender' : 'Comprar'} ${x.moeda}` : x.moeda), el('small', {}, deQue(x)), e && !espera && el(`small${x.estado === 'falhou' ? '.alerta' : ''}`, {}, maiuscula(e))), el('span.b-valor', {}, dolar(x.valor)));
    });
    const vai = porFazer.filter((x) => !tirei.has(x.moeda)), nota = { 'a executar': 'a executar', 'a espera': 'falta confirmares', passou: 'ficou por confirmar' }[p.estado] || `feita ${velha ? `a ${data(p.t)}` : ''} às ${hora(p.t)}`.replace('  ', ' ');
    hoje.replaceChildren(cab(velha ? 'Última lista' : 'Lista de hoje', nota), ...(ls.length ? ls : [el('p.s', {}, b.travado ? 'O bot está travado: não compra.' : 'Nenhuma moeda com o perfil dos pumps explodiu desde ontem. Nada para fazer.')]),
      ...(!espera ? [] : [el('button.cta', { disabled: !vai.length, onclick: () => tentar(srv.bot.confirmar(p.hora, [...tirei])) }, vai.length ? `Confirmar ${vai.length === 1 ? '1 ordem' : `${vai.length} ordens`}` : 'Escolhe pelo menos uma')]));
  }

  // ---------- As posições abertas ----------
  // As linhas ficam feitas e só muda o que está escrito nelas: refeitas a cada leitura, um toque dado nesse instante perdia-se
  const titulo = el('h2'), escala = el('div.b-regua.b-escala', { 'aria-hidden': 'true' }, ...[[0.5, '−50 %'], [1, 'compra'], [3, '+200 %'], [6, '+500 %']].map(([x, t]) => el('span', { style: `left:${REGUA(x)}%` }, t))), abertas = el('div.b-lista'), nenhuma = el('p.s');
  const linhas = new Map();
  function linhaDe(id) {
    if (linhas.has(id)) return linhas.get(id);
    const p = { moeda: el('b'), quando: el('small'), valor: el('span.b-valor'), ganho: el('b.b-ganho'), cheio: el('i'), ponto: el('i.b-ponto'), alvo1: el('i.b-alvo', { style: `left:${REGUA(3)}%` }) };
    p.e = el('button.b-aposta', { onclick: () => detalhes(id) }, el('span.b-nome', {}, p.moeda, ' ', p.quando), p.valor, p.ganho, el('span.b-regua', {}, p.cheio, el('i.b-compra', { style: `left:${REGUA(1)}%` }), p.alvo1, p.ponto));
    linhas.set(id, p);
    return p;
  }
  function linhaCurta(x) {
    const p = linhas.get(x.id) || { moeda: el('b'), quando: el('small'), valor: el('span.b-valor'), ganho: el('b.b-ganho') };
    if (!p.e) { p.e = el('button.b-aposta', { onclick: () => detalhesCurta(x.id) }, el('span.b-nome', {}, p.moeda, ' ', p.quando), p.valor, p.ganho); linhas.set(x.id, p); }
    const g = x.ganho / x.valor;
    por(p.moeda, x.moeda); por(p.quando, x.a_sair ? 'a comprar de volta…' : `vendida, ${fecha(x)}`); por(p.valor, dolar(x.valor)); por(p.ganho, pctCurta(g)); porClasse(p.ganho, `b-ganho ${cor(g)}`);
    return p.e;
  }
  const fecha = (x) => (x.de === 'desbloqueio' ? `fecha a ${data(x.dia * DIA)}` : `fecha às ${hora(x.t + b.retiradas.fica)}`);
  function verAbertas() {
    const vendidas = curtas('abertas').sort((x, y) => y.ganho / y.valor - x.ganho / x.valor), n = b.abertas.length + vendidas.length;
    por(titulo, n ? `Posições abertas (${n})` : 'Posições abertas'); nenhuma.hidden = !!n; escala.hidden = !b.abertas.length;
    por(nenhuma, b.desde ? 'Agora não há nenhuma.' : 'Aparecem aqui assim que ele abrir alguma.');
    const es = [...b.abertas].sort((x, y) => y.agora / y.preco - x.agora / x.preco).map((a) => {
      const p = linhaDe(a.id), x = a.agora / a.preco, r = REGUA(x), z = REGUA(1), dele = a.agora * (a.qtd - a.saidas.reduce((s, y) => s + y.qtd, 0));
      por(p.moeda, a.moeda); por(p.quando, a.a_sair ? 'a vender…' : `${ha(a.t, b.agora)}${a.saidas.length ? ', metade vendida' : ''}`); por(p.valor, dolar(dele)); por(p.ganho, pctCurta(x - 1)); porClasse(p.ganho, `b-ganho ${cor(x - 1)}`);
      const c = `left:${Math.min(r, z).toFixed(1)}%;width:${Math.abs(r - z).toFixed(1)}%;background:var(--${x >= 1 ? 'long' : 'short'})`; if (p.c !== c) { p.c = c; p.cheio.style.cssText = c; p.ponto.style.left = `${limitar(r, 1.5, 98.5).toFixed(1)}%`; }
      porClasse(p.alvo1, a.alvos[0]?.feito ? 'b-alvo feito' : 'b-alvo'); if (a.alvos[0]) p.alvo1.style.left = `${REGUA(a.alvos[0].preco / a.preco).toFixed(1)}%`;
      return p.e;
    });
    porFilhos(abertas, [...es, ...vendidas.map(linhaCurta)]);
    for (const id of [...linhas.keys()]) if (![...b.abertas, ...vendidas].some((a) => a.id === id)) linhas.delete(id);
  }
  const partes = (a) => { // como se vai pagar cada saída, para a janela dos detalhes
    const l = [];
    for (const t of a.alvos) l.push([`Vende ${quanto(t.parte)} ${t.nome.startsWith('nível') ? 'no' : 'a'} ${t.nome}`, `${preco(t.preco)}${t.feito ? ', feito' : t.posta ? '' : ', por pôr'}`]);
    return l;
  };
  function detalhes(id) {
    const a = b.abertas.find((x) => x.id === id) || b.fechadas.find((x) => x.id === id);
    if (!a) return;
    const aberta = a.estado === 'aberta', x = a.agora / a.preco - 1, dl = el('dl.contas'), saiu = a.saidas.map((s) => [`Vendeu ${quanto(s.qtd / a.qtd)}, ${porque(s.porque)}`, `${pctSinal(s.preco / a.preco - 1, 0)}, ${data(s.t)}`]);
    porContas(dl, [['Comprou', `${dolar(a.valor)} a ${preco(a.preco)}, ${diaHora(a.t)}`], ...(aberta ? [['Preço agora', `${preco(a.agora)} (${pctSinal(x, 1)})`, cor(x)]] : [['Ganho', `${dolarSinal(a.ganho)} (${pctSinal(a.ganho / a.valor, 0)})`, cor(a.ganho)]]), ['Chegou a', pctSinal(a.maximo / a.preco - 1, 0)], ...saiu, ...(aberta ? partes(a).filter((l) => !l[1].endsWith('feito')) : []),
      ...(aberta ? [['Corta às ' + hora(b.proxima) + ' se estiver abaixo de', preco(a.preco * 0.5)], ['Sai o mais tardar a', data(a.t + 60 * DIA)]] : []), ['Comissões', dolar(a.comissao + a.saidas.reduce((s, y) => s + y.comissao, 0), 3)], ['Funding', dolarSinal(a.funding, 3), cor(a.funding)]]);
    const ver = moedas.has(a.moeda) && ['Ver no gráfico', () => verGrafico(a.moeda), 'simples'];
    caixa.abrir(a.moeda, [dl], [['Fechar'], ...(ver ? [ver] : []), ...(aberta && !a.a_sair ? [['Vender já', async () => {
      if (await caixa.perguntar(`Vender ${a.moeda} já`, `Vende a mercado tudo o que ainda há, com ${pctSinal(x, 0)}. A estratégia não o faria agora.`, 'Vender já', 'perigo')) tentar(srv.bot.vender(a.id));
    }, 'perigo']] : [])]);
  }

  function detalhesCurta(id) {
    const x = [...curtas('abertas'), ...curtas('fechadas')].find((y) => y.id === id);
    if (!x) return;
    const aberta = x.estado === 'aberta', des = x.de === 'desbloqueio', dela = x.qtd * (x.preco - x.fecho), outro = des ? x.btc.qtd * (x.btc.fecho - x.btc.preco) : 0, dl = el('dl.contas');
    porContas(dl, [['Vendeu', `${dolar(x.valor)} na ${nomeCorretora(x.onde)}, a ${preco(x.preco)}`], ...(des ? [['Comprou de Bitcoin', `${dolar(x.btc.qtd * x.btc.preco)}, a ${preco(x.btc.preco)}`]] : []), ['Quando', diaHora(x.t)], ...(des ? [['Desbloqueio', `${data(x.dia * DIA)}: saem ${pct(x.parte, 0)} das que há`]] : []),
      ...(aberta ? [['Preço agora', preco(x.agora)], ...(des ? [] : [['Compra de volta', diaHora(x.t + b.retiradas.fica)]])] : [['Comprou de volta', `${diaHora(x.fim)}, a ${preco(x.fecho)}: ${COMPROU[x.porque] || x.porque}`]]),
      [des ? `Preço da ${x.moeda}` : 'Preço', dolarSinal(dela, 3), cor(dela)], ...(des ? [['Preço da Bitcoin', dolarSinal(outro, 3), cor(outro)]] : []), aberta && !des ? ['Funding', 'conta-se no fim'] : [des ? 'Funding, dos dois lados' : 'Funding', dolarSinal(x.funding, 3), cor(x.funding)],
      [aberta ? 'Comissões até agora' : 'Comissões', dolar(x.comissao, 3)], ['Ganho', `${dolarSinal(x.ganho, 3)} (${pctSinal(x.ganho / x.valor, 1)})`, cor(x.ganho)]]);
    caixa.abrir(`${x.moeda}, ${des ? 'antes do desbloqueio' : 'retirada pela Binance'}`, [dl], [['Fechar'], ...(moedas.has(x.moeda) ? [['Ver no gráfico', () => verGrafico(x.moeda), 'simples']] : []), ...(aberta && !x.a_sair ? [['Comprar já', async () => {
      if (await caixa.perguntar(`Comprar ${x.moeda} já de volta`, `Fecha esta venda a mercado${des ? ', e a Bitcoin que se comprou com ela' : ''}, com ${pctSinal(x.ganho / x.valor, 1)}. A estratégia não o faria agora.`, 'Comprar já', 'perigo')) tentar(srv.bot.vender(x.id));
    }, 'perigo']] : [])]);
  }

  // ---------- O que faz além dos pumps ----------
  const novidade = el('div.b-bloco', { hidden: true });
  function verNovidade() {
    const falta = parseFloat(b.versao) >= srv.ATUAL ? '' : String(b.versao), [titulo, texto] = juntos() ? ['Há um servidor mais novo', `O teu tem a versão ${falta}, e já há a ${srv.ATUAL.toFixed(1)}, com correções.`]
      : ['O bot já faz mais', `Com o servidor na versão ${JUNTOS_DESDE}, também vende a descoberto as moedas que vão ter um grande desbloqueio e as que a Binance vai retirar, ao mesmo tempo que os pumps e com o mesmo dinheiro.`];
    novidade.hidden = !falta;
    if (!falta || falta === novidade.dataset.de) return;
    novidade.dataset.de = falta; novidade.replaceChildren(el('div.sa-titulo', {}, el('h2', {}, titulo)), el('p.s', {}, `${texto} No VPS, na pasta para onde copiaste o projeto, corre isto:`), comandos(ATUALIZAR));
  }
  const outros = [
    { k: 'desbloqueios', nome: 'Antes dos grandes desbloqueios', oQue: 'Na semana antes de saírem de uma vez muitas moedas novas, o preço costuma cair mais do que o das outras. O bot vende essa moeda a descoberto e compra o mesmo valor de Bitcoin, para se proteger das subidas do mercado. São 5 % da conta de cada lado, e fecha tudo no dia.',
      agora: (r) => (r.proximos.length ? `A seguir: ${eLista(r.proximos.map((p) => `${p.moeda} a ${data(p.dia * DIA)} (${p.fora || `saem ${pct(p.parte, 0)} das que há`})`))}.` : 'Não há nenhum nos próximos dois meses.') + (r.feito ? ` Calendário visto a ${data(r.feito * DIA)}.` : '') },
    { k: 'retiradas', nome: 'Moedas que a Binance retira', oQue: 'Quando a Binance anuncia que vai retirar uma moeda, o preço costuma cair durante horas. O bot espera dez minutos, vende-a a descoberto com 5 % da conta, e compra-a de volta seis horas depois. Resultou nos anúncios dos últimos dois anos; nos de antes, não.',
      agora: (r) => { const u = r.anuncios[0], fora = u ? Object.entries(u.fora) : []; return r.espera.length ? `A Binance vai retirar ${eLista(r.espera[0].moedas, 'a ')}. Vende às ${hora(r.espera[0].as)} o que houver.` : `À espera do próximo anúncio. Costuma haver um ou dois por mês.${fora.length ? ` No de ${data(u.t)} ${fora.length > 1 ? 'ficaram' : 'ficou'} por vender ${eLista(fora.map(([m, x]) => `${m} (${x})`), 'a ')}.` : ''}`; } },
  ].map((o) => ({ ...o, bloco: el('div.b-bloco') }));
  function verOutros() {
    verNovidade();
    for (const o of outros) {
      const r = b[o.k], ha = juntos(); o.bloco.hidden = !ha;
      const marca = ha && JSON.stringify([b.ligado, b.travado, { ...r, abertas: r.abertas?.map((x) => x.ganho), fechadas: 0 }]);
      if (!ha || marca === o.marca) continue;
      o.marca = marca;
      const cab = (fim) => el('div.sa-titulo', {}, el('h2', {}, o.nome), fim);
      if (r.avaria) { o.bloco.replaceChildren(cab(), el('p.alerta', {}, r.avaria)); continue; }
      const g = r.contas.ganho + r.abertas.reduce((s, x) => s + x.ganho, 0), nums = el('dl.sa-nums');
      if (r.contas.fechadas || r.abertas.length) porContas(nums, [['Ganho', dolarSinal(g), cor(g)], ['Abertas', String(r.abertas.length)], ...(r.contas.fechadas ? [['Fechadas com ganho', `${r.contas.ganhas} de ${r.contas.fechadas}`]] : [])]);
      const como = r.erro || (!r.ligado ? `Desligado.${r.abertas.length ? ' O que está aberto fecha à hora marcada.' : ''}` : !b.ligado ? 'Só abre com o bot ligado.' : b.travado.startsWith('A conta') ? 'Parado pelo travão.' : o.agora(r));
      o.bloco.replaceChildren(cab(el('button.mini', { onclick: () => tentar(srv.bot[o.k]({ ligado: !r.ligado })) }, r.ligado ? 'Desligar' : 'Ligar')), el('p.s', {}, o.oQue), ...(nums.children.length ? [nums] : []), el(`p.b-estado.${r.erro ? 'alerta' : 's'}`, {}, como));
    }
  }

  // ---------- A lista de vigia ----------
  const vigiaNota = el('p.s'), vigia = el('div.b-lista'), mais = el('button.simples', { onclick: () => { todas = !todas; verVigia(); } });
  let vistas = '';
  function verVigia() {
    const l = b.lista, f = l?.familia || [], marca = `${l?.hora} ${todas} ${b.abertas.map((a) => a.moeda)}`;
    if (marca === vistas) return;
    vistas = marca; mais.hidden = f.length <= POUCAS; por(mais, todas ? 'Ver menos' : `Ver as ${f.length}`);
    por(vigiaNota, f.length ? `As moedas pequenas que hoje têm o perfil dos pumps. Os pontos, de 4 a 8, dizem quão perto andam de um: não são sinal de compra. O bot compra quando uma explode, se não o tiver feito nos cinco dias antes. Dados da ${l.fonte}, ${data(l.hora * 3600000)}.` : 'As moedas com o perfil dos pumps aparecem aqui com a primeira lista.');
    vigia.replaceChildren(...f.slice(0, todas ? f.length : POUCAS).map((m) => {
      const tem = b.abertas.some((a) => a.moeda === m.moeda), ja = m.explodiu && l.hora * 3600000 - m.explodiu < 5 * DIA && !b.plano?.compras.some((x) => x.moeda === m.moeda);
      return el('button.b-vigia', { disabled: !moedas.has(m.moeda), onclick: () => verGrafico(m.moeda) }, el('span.b-nome', {}, el('b', {}, m.moeda), el('small', {}, [`vale ${curto(m.cap)}\u202f$`, `mexe ${pct(m.mexe, 0)} por dia`, tem ? 'já a tens' : ja ? 'já explodiu esta semana' : '', m.fresca ? '' : 'já deu muitos pumps'].filter(Boolean).join(', '))),
        el('span.b-pontos', { role: 'img', 'aria-label': `${m.pontos} de 8 pontos` }, ...Array.from({ length: 8 }, (_, i) => el(i < m.pontos ? 'i.sim' : 'i'))), el('b', {}, String(m.pontos)));
    }));
  }

  // ---------- As fechadas, o que ele fez, e os ajustes ----------
  const fechadas = el('div.b-bloco'), diario = el('div.b-bloco'), ajustes = el('div.b-bloco');
  let feitas = '', ditas = '';
  function verFechadas() {
    const c = contas(), l = [...b.fechadas, ...curtas('fechadas')].sort((x, y) => y.fim - x.fim), marca = `${c.fechadas} ${l[0]?.id} ${l[0]?.fim} ${velhas}`;
    if (marca === feitas) return;
    feitas = marca; fechadas.hidden = !l.length;
    const porQue = (a) => (a.de ? `${a.de === 'desbloqueio' ? 'Desbloqueio' : 'Saiu da Binance'}, ${COMPROU[a.porque] || a.porque}` : maiuscula(saidaDe(a)));
    fechadas.replaceChildren(el('div.sa-titulo', {}, el('h2', {}, `Posições fechadas (${c.fechadas})`), el('span', { class: cor(c.ganho) }, dolarSinal(c.ganho))),
      ...l.slice(0, velhas ? 100 : ULTIMAS).map((a) => el('button.fechada', { onclick: () => (a.de ? detalhesCurta : detalhes)(a.id) }, el('b', {}, a.moeda), el(`b.${cor(a.ganho) || 's'}`, {}, pctCurta(a.ganho / a.valor)), el('span.s', {}, porQue(a)), el('span.s', {}, `${dolarSinal(a.ganho)}, ${data(a.fim)}`))),
      ...(l.length > ULTIMAS ? [el('button.simples', { onclick: () => { velhas = !velhas; verFechadas(); } }, velhas ? 'Ver menos' : c.fechadas > 100 ? 'Ver as últimas 100' : `Ver as ${l.length}`)] : []));
  }
  function verDiario() {
    const marca = `${b.notas.length} ${b.notas[0]?.t} ${b.notas[0]?.texto}`;
    if (marca === ditas) return;
    ditas = marca; diario.hidden = !b.notas.length;
    diario.replaceChildren(el('div.sa-titulo', {}, el('h2', {}, 'O que o bot fez')), ...b.notas.slice(0, 25).map((n) => el('p.b-nota', {}, el('small', {}, diaHora(n.t)), el(`span${n.tipo === 'erro' ? '.alerta' : ''}`, {}, n.texto))));
  }

  const parte = (k, nome) => { const i = el('input', { type: 'text', inputmode: 'decimal', 'aria-label': nome, onchange: async () => { const x = lerNumero(i.value) / 100; if (!(x >= 0.002 && x <= 0.1)) aviso('Escolhe entre 0,2 % e 10 % da conta.', 'erro'); else await tentar(srv.bot.mudar({ [k]: x })); i.value = paraCampo(b[k] * 100, 2); } }); return i; };
  const fresca = parte('fresca', 'Tamanho de cada aposta, em percentagem'), gasta = parte('gasta', 'Tamanho nas que já deram muitos pumps, em percentagem');
  const confirmar = el('input', { type: 'checkbox', onchange: () => tentar(srv.bot.mudar({ confirmar: confirmar.checked })) });
  const onde = el('div.seg', { role: 'radiogroup', 'aria-label': 'Onde vende' }, ...[[true, 'Fibonacci'], [false, 'Fixo']].map(([v, t]) => el('button', { role: 'radio', dataset: { v }, onclick: () => { if (b.niveis !== v) tentar(srv.bot.mudar({ niveis: v })); } }, t)));
  const avisos = el('button.mini', { onclick: () => mudarAvisos() }), comAvisos = el('small');
  const linhaDeAjuste = (nome, nota, fim) => el('div.c-linha', {}, el('span', {}, nome, el('br'), typeof nota === 'string' ? el('small', {}, nota) : nota), fim);
  ajustes.append(el('div.sa-titulo', {}, el('h2', {}, 'Ajustes')),
    linhaDeAjuste('Cada aposta', 'parte da conta, nas moedas que ainda deram poucos pumps', el('div.entrada', {}, fresca, el('span.fim', {}, '%'))), linhaDeAjuste('Nas que já deram muitos', 'são as que mais vezes falham', el('div.entrada', {}, gasta, el('span.fim', {}, '%'))),
    linhaDeAjuste('Onde vende', 'no primeiro nível de Fibonacci a partir de +200 % e de +500 %, ou certo a +200 % e +500 %. Vale para as próximas compras.', onde),
    el('label.c-linha.b-pedir', {}, el('span', {}, 'Perguntar-me antes de comprar e de cortar', el('br'), el('small', {}, 'Todos os dias mostra a lista e espera pelo teu sim. É assim que vai ser com dinheiro verdadeiro.')), el('span.escolha', {}, confirmar)),
    linhaDeAjuste('Avisos neste dispositivo', comAvisos, avisos),
    el('div.c-linha', {}, el('span', {}, 'Recomeçar a simulação', el('br'), el('small', {}, 'apaga as posições e o histórico do bot')), el('button.mini', { onclick: recomecar }, 'Recomeçar')));
  function recomecar() {
    const i = el('input', { type: 'text', inputmode: 'decimal', 'aria-label': 'Dinheiro a fingir', value: paraCampo(b.capital, 0) }), e = el('p.o-erro');
    caixa.abrir('Recomeçar a simulação', [el('p.s', {}, 'Apaga as posições, o histórico e os resultados do bot. O dinheiro da tua conta simulada não muda.'), el('label.campo', {}, el('span.rotulo', {}, 'Começar com'), el('div.entrada', {}, i, el('span.fim', {}, '$'))), el('p.s', {}, 'Escreve o que pensas pôr a sério: assim os tamanhos já são os verdadeiros. Abaixo de 550 $, as apostas de 1 % não chegam ao mínimo da Aster.'), e],
      [['Cancelar'], ['Recomeçar', async () => { const x = lerNumero(i.value, DINHEIRO); if (!(x >= 100 && x <= 1e6)) { e.textContent = 'Escreve um valor entre 100 $ e 1 000 000 $.'; return false; } await pedir(srv.bot.recomecar(x)); aviso('O bot recomeçou.', 'bom'); return true; }, 'perigo']]);
  }

  // Avisos com a app fechada (Web Push): o browser dá um endereço só deste dispositivo, e o servidor escreve para lá
  const podeAvisar = () => 'PushManager' in window && 'Notification' in window && !!navigator.serviceWorker?.controller;
  const minha = async () => (await (await navigator.serviceWorker.ready).pushManager.getSubscription());
  let endereco = null;
  async function verAvisos() {
    if (podeAvisar() && endereco === null) endereco = await minha().then((s) => s?.endpoint || '', () => '');
    const sim = !!endereco && b.inscritos.includes(endereco);
    avisos.disabled = !podeAvisar(); por(avisos, sim ? 'Desligar' : 'Ligar');
    por(comAvisos, !podeAvisar() ? 'Só na app instalada, ou no site.' : sim ? 'Ligados: compras, vendas, e a lista quando faltar confirmares.' : 'Quando comprar, vender ou precisar de ti, mesmo com a app fechada.');
  }
  async function mudarAvisos() {
    avisos.disabled = true;
    try {
      const r = await navigator.serviceWorker.ready, s = await r.pushManager.getSubscription();
      if (s && b.inscritos.includes(s.endpoint)) { await pedir(srv.bot.avisos({ sair: s.endpoint })); await s.unsubscribe(); endereco = ''; } else {
        if (await Notification.requestPermission() !== 'granted') throw new Error('O browser não deixou. Permite as notificações deste site nas definições dele.');
        if (s) await s.unsubscribe(); // era de outro servidor: com a chave dele, este não lhe conseguia escrever
        const nova = await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b.chave });
        await pedir(srv.bot.avisos(nova.toJSON())); endereco = nova.endpoint; aviso('Ligados. Deve chegar um aviso de teste.', 'bom');
      }
    } catch (e) { aviso(e.name === 'AbortError' ? 'O serviço de avisos do browser não respondeu. Tenta outra vez.' : e.message, 'erro'); }
    verAvisos();
  }
  function verAjustes() {
    for (const [i, k] of [[fresca, 'fresca'], [gasta, 'gasta']]) { const t = paraCampo(b[k] * 100, 2); if (document.activeElement !== i && i.value !== t) i.value = t; }
    for (const x of onde.children) x.setAttribute('aria-checked', String(x.dataset.v === String(b.niveis)));
    confirmar.checked = b.pede; confirmar.disabled = !b.a_fingir; verAvisos();
  }

  // ---------- Juntar tudo ----------
  const cheio = el('div.b-cheio', { hidden: true },
    el('div.b-esq', {}, el('div.b-topo', {}, el('div', {}, el('span.s', {}, 'Conta do bot, a fingir'), el('div.b-total', {}, total, subiu)), botao), estado, alarme, nums, tela, hoje, el('div.b-bloco', {}, el('div.sa-titulo', {}, titulo), nenhuma, escala, abertas), fechadas, ...outros.map((o) => o.bloco), novidade),
    el('div.b-dir', {}, el('div.b-bloco', {}, el('div.sa-titulo', {}, el('h2', {}, 'Lista de vigia')), vigiaNota, vigia, mais), ajustes, diario));
  raiz.append(semBot, cheio);
  function desenhar() {
    if (!visivel) return;
    semBot.hidden = !!b; cheio.hidden = !b;
    if (!b) return explicar();
    verConta(); verHoje(); verAbertas(); verOutros(); verVigia(); verFechadas(); verDiario(); verAjustes();
  }
  srv.servidor.mudou.ouvir(() => { if (visivel && !b) { if (srv.temBot()) ler(); else desenhar(); } else if (!srv.configurado() && b) { b = null; desenhar(); } });

  return { mostrar(sim) { if (sim === visivel) return; visivel = sim; if (sim) { desenhar(); ler(); } else clearTimeout(relogio); } };
}
