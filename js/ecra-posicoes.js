// Posições abertas e ordens à espera. As fechadas estão na aba Resultados.
import { el, por, porClasse, porAtributo, porContas, mira, preco, dolar, dolarSinal, pct, pctSinal, num, quantidade, duracao, diaHora, lerNumero, paraCampo, casasDoPreco, aviso, ICONES, botaoIcone } from './util.js';
import { nomeCorretora } from './corretoras.js';
import { mudou, local, gravarLocal } from './loja.js';
import * as sync from './sincronizar.js';
import { servidor } from './servidor.js';
import * as contas from './contas.js';
import { regua } from './regua.js';
import { grupoSaidas } from './saidas.js';
import { agora } from './hora.js';
import { fundingDe } from './registos.js';

// Os nomes das abas de cima, com quantas há de cada. No telemóvel, os Resultados são a terceira (no PC têm uma aba deles)
export function nomesDasAbas() {
  const n = (v) => (v.length ? ` (${v.length})` : '');
  return { abertas: `Abertas${n(contas.posicoes())}`, ordens: `Ordens${n(contas.ordens())}`, resultados: 'Resultados' };
}

export function ecraPosicoes(raiz, { verMoeda, grafico, caixa, ligarConta, verResultados }) {
  let aba = 'abertas';
  const seg = el('div.abas', { role: 'radiogroup', 'aria-label': 'O que mostrar' }), rotulo = el('span.so-largo'), soma = el('b'), total = el('span.p-resumo', { title: 'O que ganhas ou perdes agora nas posições abertas' }, rotulo, soma), nota = el('div.p-nota', { hidden: true }), corpo = el('div');
  const ABAS = ['abertas', 'ordens'];
  for (const a of ABAS) seg.append(el('button', { role: 'radio', dataset: { a }, onclick: () => { aba = a; desenhar(); } }));
  seg.append(el('button.so-movel', { dataset: { a: 'resultados' }, onclick: verResultados }));
  raiz.append(el('div.p-topo', {}, seg, total), nota, corpo);
  // Diz aqui, onde se dá pela falta das posições, que esta conta não está sincronizada com os outros dispositivos
  function anotar() {
    const l = sync.ligado(), falha = l && local.sync.erro && Date.now() - local.sync.ultima > 60000;
    nota.hidden = contas.real() || !sync.tentou || (l ? !falha : local.sync.calado);
    if (nota.hidden) return;
    nota.replaceChildren(el('span', {}, l ? `Sem sincronizar com os outros dispositivos. ${local.sync.erro}` : 'Esta conta só existe neste browser.'), ...(l ? [] : [
      el('button.mini', { type: 'button', onclick: ligarConta }, 'Ter a mesma em todo o lado'), botaoIcone('fechar', 'Não mostrar mais', () => { local.sync.calado = true; gravarLocal(); anotar(); })]));
  }
  sync.mudouSync.ouvir(anotar);
  let cartoes = new Map(), desenhado = '';

  const DADO = matchMedia('(pointer: coarse)');
  const nomeLado = (p) => (p.lado === 'long' ? 'long' : 'short');
  // Escolha de uma entre várias (botões lado a lado)
  const escolha = (nome, opcoes, atual, aoMudar = () => {}) => {
    const s = el('div.seg', { role: 'radiogroup', 'aria-label': nome }), marcar = () => { [...s.children].forEach((b, i) => b.setAttribute('aria-checked', String(opcoes[i][0] === s.valor))); };
    s.valor = atual;
    s.append(...opcoes.map(([v, t]) => el('button', { type: 'button', role: 'radio', onclick: () => { s.valor = v; marcar(); aoMudar(); } }, t))); marcar();
    return s;
  };

  // ---------- Uma posição ----------
  function cartao(p) {
    const r = regua(), quanto = el('b'), dePartida = el('span'), ganho = el('div.p-ganho', {}, quanto, dePartida), nums = el('dl.p-nums'), casas = casasDoPreco(p.entrada);
    // O stop e o alvo estão sempre à vista, e um toque em cada um abre a janela para o mudar
    const saida = (n, rotulo) => {
      const valor = el('b'), b = el('button.p-saida', { type: 'button', title: `Mudar o ${rotulo.toLowerCase()}`, onclick: () => editar(p, n) }, el('span', {}, rotulo), valor);
      b.insertAdjacentHTML('beforeend', ICONES.lapis);
      // Sem um que feche tudo, diz-se quantos parciais há; eles aparecem um a um por baixo
      return { el: b, acertar(x, partes) { const cor = n === 'stop' ? 'short' : 'long'; por(valor, x > 0 ? preco(x, casas) : partes ? `${partes} ${partes > 1 ? 'parciais' : 'parcial'}` : `sem ${rotulo.toLowerCase()}`); porClasse(valor, x > 0 || partes ? cor : 'sem'); } };
    };
    const stop = saida('stop', 'Stop'), alvo = saida('alvo', 'Alvo'), fechos = el('div.p-fechos');
    let postas = '';
    const c = el('article.pos', {},
      el('div.p-cab', {}, el('button', { onclick: () => verMoeda(p.moeda), title: 'Ver no gráfico' }, el('b', {}, p.moeda), ' ', el(`span.${p.lado}`, {}, `${p.lado === 'long' ? 'Long' : 'Short'} ${num(p.alav, p.alav % 1 > 0.05 ? 1 : 0)}x`), el('span.s', {}, ` na ${nomeCorretora(p.corretora)}`)), ganho),
      r.el, nums,
      el('div.p-acoes', {}, el('div.p-saidas', {}, stop.el, alvo.el), fechos, el('button.mini.p-fechar', { type: 'button', onclick: () => fecharJanela(p) }, 'Fechar')));
    return { el: c, atualizar(q) {
      p = q;
      const m = contas.marca(p), g = contas.ganho(p), liq = contas.liquidacao(p), parado = contas.parado(p);
      // Um ganho feito com um preço que já não é o de agora vê-se apagado, com o tempo que ele tem
      ganho.classList.toggle('parado', !!g && parado > 0);
      quanto.hidden = !g; if (g) { por(quanto, dolarSinal(g.liquido)); porClasse(quanto, g.liquido >= 0 ? 'long' : 'short'); }
      const entrou = (p.eventos || []).reduce((t, x) => (x.pnl === undefined ? t + x.preco * x.qtd : t), 0), margem = entrou > 0 ? entrou / p.alav : p.margem; // a da posição toda: o ganho também conta com as partes que já fecharam
      por(dePartida, !g ? 'à espera do preço' : parado ? `preço de há ${parado < 120 ? `${parado}\u202fs` : duracao(parado * 1000)}` : `${pctSinal(g.liquido / margem, 1)} da margem`);
      const os = [...contas.stops(p), ...contas.fechos(p)], partes = (t) => os.filter((o) => o.tipo === t), longe = (t) => partes(t).at(-1)?.preco;
      r.atualizar({ lado: p.lado, entrada: p.entrada, atual: m, stop: p.stop || longe('stop'), alvo: p.alvo || longe('fecho'), liq, casas });
      porContas(nums, [['Valor', dolar(p.qtd * (m || p.entrada))], ['Margem', dolar(p.margem)], ['Moedas', quantidade(p.qtd)], p.aberta && ['Aberta há', duracao(agora() - p.aberta)], Math.abs(fundingDe(p)) >= 0.005 && ['Funding', `${p.funding.some((x) => x[2]) ? '≈\u202f' : ''}${dolarSinal(fundingDe(p))}`]].filter(Boolean));
      stop.acertar(p.stop, partes('stop').length); alvo.acertar(p.alvo, partes('fecho').length);
      // Os stops e os alvos parciais. Só se refazem quando mudam, para um toque no x não se perder quando chega um preço.
      const marca = JSON.stringify(os.map((o) => [o.id, o.preco, o.qtd])) + p.qtd;
      if (marca !== postas) {
        postas = marca;
        fechos.replaceChildren(...os.map((o) => { const n = o.tipo === 'stop' ? 'Stop' : 'Alvo'; return el('div.p-fecho', {}, el('button', { type: 'button', title: `Mudar este ${n.toLowerCase()}`, onclick: () => editar(p, n.toLowerCase()) }, el(`span.${o.tipo === 'stop' ? 'short' : 'long'}`, {}, n), ' ', el('b', {}, pct(Math.min(1, o.qtd / p.qtd), 0)), ' a ', el('b', {}, preco(o.preco, casas))),
          botaoIcone('fechar', `Tirar o ${n.toLowerCase()} a ${preco(o.preco, casas)}`, async () => { try { await contas.cancelar(o); aviso(`${n} parcial de ${p.moeda} tirado.`); } catch (e) { aviso(e.message, 'erro'); } })); }));
        fechos.hidden = !os.length;
      }
    } };
  }

  // ---------- Fechar: a mercado ou com uma ordem a limite ----------
  function fecharJanela(p, antes = {}) {
    const casas = casasDoPreco(p.entrada), longo = p.lado === 'long';
    const erro = el('p.o-erro'), nota = el('small.s');
    const campo = el('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', value: antes.preco > 0 ? paraCampo(antes.preco, casas) : '', placeholder: 'preço', 'aria-label': 'Preço da ordem', oninput: () => dizer() });
    const como = escolha('Como fechar', [['mercado', 'A mercado'], ['limite', 'A limite']], antes.tipo || 'mercado', () => dizer());
    const quanto = escolha('Quanto fechar', [[0.25, '25 %'], [0.5, '50 %'], [0.75, '75 %'], [1, '100 %']], antes.fracao || 1, () => dizer());
    const noGrafico = mira(async () => {
      const guardado = { tipo: 'limite', fracao: quanto.valor };
      caixa.fechar(); verMoeda(p.moeda);
      const px = await grafico.pedirPreco(`${DADO.matches ? 'Toca' : 'Clica'} no preço a que queres fechar`);
      const agora = contas.posicoes().find((x) => x.id === p.id);
      if (agora) fecharJanela(agora, { ...guardado, preco: px > 0 ? px : undefined });
    });
    const limite = el('div.campo', {}, el('span.rotulo', {}, `Preço (${longo ? 'acima' : 'abaixo'} do atual)`), el('div.entrada', {}, campo, noGrafico));
    let botao = null;
    function dizer() {
      const m = contas.marca(p), aLimite = como.valor === 'limite', fr = quanto.valor, px = aLimite ? lerNumero(campo.value, m) : m, qtd = p.qtd * fr;
      limite.hidden = !aLimite; erro.textContent = '';
      if (botao) botao.textContent = aLimite ? (px > 0 ? `Pôr ordem a ${preco(px, casas)}` : 'Pôr ordem') : `Fechar ${fr === 1 ? 'tudo' : pct(fr, 0)} a mercado`;
      if (!(px > 0)) { nota.textContent = aLimite ? `${quantidade(qtd)} ${p.moeda}. Escolhe o preço a que queres fechar.` : 'À espera do preço.'; return; }
      nota.textContent = `${quantidade(qtd)} ${p.moeda} (${dolar(px * qtd)}). Resultado estimado: ${dolarSinal(contas.resultadoDe(p, px, qtd, aLimite))}, já com as comissões.`;
    }
    const d = caixa.abrir(`Fechar ${p.moeda} ${nomeLado(p)}`, [
      el('p.s', {}, `${p.lado === 'long' ? 'Long' : 'Short'} de ${quantidade(p.qtd)} ${p.moeda} na ${nomeCorretora(p.corretora)}, aberto a ${preco(p.entrada, casas)}.${contas.real() ? ` ${contas.quemPaga(p.corretora)}` : ''}`),
      como, el('div.campo', {}, el('span.rotulo', {}, 'Quanto'), quanto), limite, nota, erro,
    ], [['Cancelar'], ['Fechar', async () => {
      const fr = quanto.valor, dizerFr = fr === 1 ? 'tudo' : pct(fr, 0);
      try {
        if (como.valor === 'limite') {
          const px = lerNumero(campo.value, contas.marca(p));
          if (!(px > 0)) throw new Error('Escreve o preço a que queres fechar, ou escolhe-o no gráfico.');
          await contas.fecharLimite(p, { preco: px, fracao: fr });
          aviso(`Ordem posta: fechar ${fr === 1 ? 'tudo' : dizerFr} de ${p.moeda} a ${preco(px, casas)}.`, 'bom');
        } else {
          const x = await contas.fechar(p, fr);
          if (!contas.real()) { const u = x.eventos.at(-1); if (u.motivo === 'liquidada') aviso(`${p.moeda}: o preço já tinha passado a liquidação. A posição foi liquidada e a margem perdeu-se.`, 'mau'); else { const deu = contas.resultadoDe(x, u.preco, u.qtd); aviso(`${p.moeda}: fechaste ${dizerFr} a ${preco(u.preco)}, ${dolarSinal(deu)}.`, deu >= 0 ? 'bom' : 'mau'); } } else aviso(`Ordem para fechar ${dizerFr} enviada.`);
        }
      } catch (e) { erro.textContent = e.message; return false; }
      return true;
    }]]);
    botao = d.querySelector('.d-fim .cta');
    d.addEventListener('close', contas.preparar(p.corretora, p.moeda), { once: true });
    botao.addEventListener('pointerdown', () => { if (como.valor === 'mercado') contas.adiantar(p.corretora, p.moeda); });
    dizer();
  }

  // ---------- Mudar o stop e o alvo de uma posição já aberta ----------
  // Cada stop e cada alvo tem um preço e a parte da posição que fecha. Pode haver vários. 'antes' traz o que já se tinha escrito,
  // quando se volta de escolher um preço no gráfico.
  function editar(p, foco, antes) {
    const casas = casasDoPreco(p.entrada), erro = el('p.o-erro'), g = {};
    const nota = (l) => {
      if (!(l.preco > 0)) return '';
      const outras = g[l.que].linhas.filter((x) => x !== l && x.parte < 0.9995).reduce((t, x) => t + x.parte, 0), resto = l.parte >= 0.9995 && outras > 0, parte = resto ? Math.max(0, 1 - outras) : l.parte;
      return `Fecha ${resto ? `o resto, ${pct(parte, 0)}` : pct(parte, 0)}: ${dolarSinal(contas.resultadoDe(p, l.preco, p.qtd * parte, l.que === 'alvo' && l.parte < 0.9995))} (preço a ${pctSinal(l.preco / (contas.marca(p) || p.entrada) - 1)})`;
    };
    const escolher = async (l) => {
      const copia = Object.fromEntries(['stop', 'alvo'].map((q) => [q, g[q].linhas.map(({ id, preco, parte, qtd }) => ({ id, preco, parte, qtd }))])), k = g[l.que].linhas.indexOf(l);
      caixa.fechar(); verMoeda(p.moeda);
      const px = await grafico.pedirPreco(`${DADO.matches ? 'Toca' : 'Clica'} no gráfico para escolher: ${l.que}`);
      const agora = contas.posicoes().find((x) => x.id === p.id);
      if (!agora) return;
      if (px > 0) copia[l.que][k].preco = Number(px.toFixed(casas));
      editar(agora, l.que, copia);
    };
    for (const q of ['stop', 'alvo']) g[q] = grupoSaidas(q, { casas: () => casas, perto: () => contas.marca(p) || p.entrada, mudou: () => { erro.textContent = ''; }, aoEscolher: escolher, nota, livre: true });
    const linhaDe = (o) => ({ id: o.id, preco: o.preco, parte: Math.min(1, o.qtd / p.qtd), qtd: o.qtd });
    g.stop.por(antes?.stop || [...contas.stops(p).map(linhaDe), ...(p.stop > 0 ? [{ preco: p.stop }] : [])]);
    g.alvo.por(antes?.alvo || [...contas.fechos(p).map(linhaDe), ...(p.alvo > 0 ? [{ preco: p.alvo }] : [])]);
    caixa.abrir(`Stop e alvo de ${p.moeda}`, [el('p.s', {}, `${p.lado === 'long' ? 'Long' : 'Short'} aberto a ${preco(p.entrada, casas)}. Escolhe o preço e quanto da posição fecha aí.`), g.stop.el, g.alvo.el, erro],
      [['Cancelar'], ['Guardar', async () => {
        const agora = contas.posicoes().find((x) => x.id === p.id), st = g.stop.ler(), al = g.alvo.ler();
        try {
          if (!agora) throw new Error('Essa posição já não está aberta.');
          if (st.erro || al.erro) throw new Error(st.erro || al.erro);
          await contas.porSaidas(agora, { stop: st.cheio, alvo: al.cheio, partes: [...st.partes, ...al.partes].map((x) => ({ id: x.id, que: x.que, preco: x.preco, qtd: x.qtd ?? agora.qtd * x.parte })) });
          aviso(`Stop e alvo de ${p.moeda} guardados.`, 'bom');
        } catch (e) { erro.textContent = e.message; return false; }
        return true;
      }]]);
    // No computador o campo em que se tocou fica logo pronto a escrever; no telemóvel não, para o teclado não tapar a janela
    if (!DADO.matches) { const i = (g[foco] || g.stop).linhas[0].i; i.focus(); i.select(); }
  }

  // ---------- Listas ----------
  const chave = (p) => `${p.id}|${p.lado}|${num(p.alav, 1)}`; // o que está escrito no topo do cartão
  function desenhar() {
    anotar();
    const ps = contas.posicoes(), os = contas.ordens();
    const nomes = nomesDasAbas();
    for (const b of seg.children) { por(b, nomes[b.dataset.a]); porAtributo(b, 'aria-checked', b.dataset.a === aba); }
    // Só se refaz o que mudou: as contas reais leem-se de cinco em cinco segundos e um toque a meio disso perdia-se
    const marca = `${aba}|${contas.real()}|${servidor.erro}|${aba === 'abertas' ? ps.map(chave) : JSON.stringify(os)}`;
    if (marca === desenhado) return numeros();
    desenhado = marca;
    if (aba === 'abertas') {
      const antes = cartoes;
      cartoes = new Map(ps.map((p) => [chave(p), antes.get(chave(p)) || cartao(p)]));
      corpo.replaceChildren(ps.length ? el('div.p-lista', {}, ...[...cartoes.values()].map((c) => c.el)) : el('p.vazio', {}, contas.real() && servidor.erro ? servidor.erro : 'Não tens posições abertas. Escolhe uma moeda e abre um long ou um short: aparece aqui com o stop, o alvo e a liquidação à escala.'));
    } else {
      // As de entrada abrem uma posição; os alvos e os stops parciais (tipos 'fecho' e 'stop') fecham parte de uma que já existe
      corpo.replaceChildren(os.length ? el('div.fechadas', {}, ...os.map((o) => el('div.fechada', {}, el('span', {}, el('button.f-moeda', { type: 'button', title: 'Ver no gráfico', onclick: () => verMoeda(o.moeda) }, el('b', {}, o.moeda)), ' ', o.pid || o.tipo ? el(`span.${o.tipo === 'stop' ? 'short' : 'long'}`, {}, o.tipo === 'stop' ? 'Stop parcial' : 'Alvo parcial') : el(`span.${o.lado}`, {}, o.lado === 'long' ? 'Long' : 'Short'), ` a ${preco(o.preco)}`), el('button.mini', { onclick: async () => { try { await contas.cancelar(o); aviso(`Ordem de ${o.moeda} cancelada.`); } catch (e) { aviso(e.message, 'erro'); } } }, 'Cancelar'),
        el('span.s', {}, o.pid || o.tipo ? `${quantidade(o.qtd)} ${o.moeda} do ${o.lado} na ${nomeCorretora(o.corretora)}` : `${dolar(o.valor)} a ${num(o.alav, 0)}x na ${nomeCorretora(o.corretora)}`), el('span.s', {}, o.criada ? diaHora(o.criada) : ''))))
        : el('p.vazio', {}, 'Não tens ordens limite à espera.'));
    }
    numeros();
  }
  function numeros() {
    const ps = contas.posicoes();
    for (const p of ps) cartoes.get(chave(p))?.atualizar(p);
    const gs = ps.map(contas.ganho).filter(Boolean);
    const falta = gs.length < ps.length, x = gs.reduce((s, y) => s + y.liquido, 0);
    por(rotulo, !ps.length ? '' : falta ? 'Em aberto: à espera dos preços' : 'Em aberto: '); // no telemóvel só cabe o valor
    por(soma, !ps.length || falta ? '' : dolarSinal(x)); porClasse(soma, x >= 0 ? 'long' : 'short');
  }
  mudou.ouvir(desenhar);
  servidor.mudou.ouvir(() => { if (contas.real()) desenhar(); });
  desenhar();
  return { desenhar, numeros, abrir(a) { aba = a; desenhar(); } };
}
