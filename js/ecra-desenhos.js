// As ferramentas do gráfico: os botões, a faixa que diz o que fazer a seguir e as janelas para as ajustar. O que se vê desenhado
// está em desenhos.js.
import { el, preco, lerNumero, limitar, diaHora, aviso, botaoIcone } from './util.js';
import { estado, mudarPrefs, guardarDesenho } from './loja.js';
import { NIVEIS } from './calculos.js';
import { nomeNivel, VWAP, ladoVwap } from './desenhos.js';

// Ícones desenhados para esta app, na ideia dos que se usam nos gráficos: níveis entre dois pontos, linha a partir de uma âncora e
// barras de volume deitadas
const svg = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const ICONES = {
  fib: svg('<path d="M3 4.500h13.500M3 9.700h18M3 14.300h18M7.500 19.500H21"/><path d="M6.700 17.600 17.200 6.400" stroke-dasharray="1.600 2.600"/><circle cx="19" cy="4.500" r="2.200"/><circle cx="5" cy="19.500" r="2.200"/>'),
  vwap: svg('<circle cx="4.700" cy="16.500" r="2.200"/><path d="M6.800 15.600c3.400-1.700 4-8.600 7.400-8.600 2.700 0 3.300 4.400 6.800 2.600"/>'),
  perfil: svg('<path d="M4.500 2.500v19"/><path d="M4.500 5h6M4.500 9h11.500M4.500 13H21M4.500 17h8.500" stroke-width="2.600"/>'),
  lixo: svg('<path d="M4 6.500h16M9.500 6.500V4.200h5v2.300M6.200 6.500l.9 13.300h9.800l.9-13.300M10 10.500v5.800M14 10.500v5.800"/>'),
  iman: svg('<path d="M6 3.500v8a6 6 0 0 0 12 0v-8h-4v8a2 2 0 0 1-4 0v-8zM6 7.500h4M14 7.500h4"/>'),
};
const comIcone = (b, i) => { b.insertAdjacentHTML('afterbegin', ICONES[i]); return b; };
const FERRAMENTAS = [['fib', 'Fibonacci', 'Fibonacci', 'Retração de Fibonacci'], ['vwap', 'VWAP', 'VWAP ancorado', 'VWAP ancorado'], ['perfil', 'Perfil', 'Perfil de volume ancorado', 'Perfil de volume ancorado']];
const DADO = matchMedia('(pointer: coarse)');
const toca = (t) => (DADO.matches ? t : t.replace('Toca', 'Clica').replace('toca', 'clica'));

// faixa(texto, botões, classe): escreve na faixa por cima do gráfico; sem texto, esconde-a
export function ecraDesenhos(raiz, { desenhos, caixa, faixa, mudou = () => {} }) {
  const botoes = FERRAMENTAS.map(([tipo, curto, longo, nome]) => comIcone(el('button.ferr', { dataset: { tipo }, title: nome, 'aria-label': nome, onclick: () => (desenhos.modo?.tipo === tipo ? desenhos.largar() : desenhos.comecar(tipo)) }, el('span.curto', {}, curto), el('span.longo', {}, longo)), tipo));
  raiz.append(...botoes);

  const AJUSTAR = { fib: ['Níveis da Fibonacci', niveis], perfil: ['Ajustar o perfil de volume', ajustarPerfil] };
  const botaoAjustar = (tipo) => AJUSTAR[tipo] && botaoIcone('roda', AJUSTAR[tipo][0], AJUSTAR[tipo][1]);
  // VWAP: High ou Low. Sem desenho, fica escolhido para o próximo; com um desenho, muda esse.
  function escolherFonte(d) {
    const atual = d ? ladoVwap(d) : estado.prefs.vwap.fonte;
    return el('div.par', { role: 'radiogroup', 'aria-label': 'Preço de cada vela que conta para o VWAP' }, ...['h', 'l'].map((q) => el('button', { role: 'radio', 'aria-checked': String(q === atual), title: q === 'h' ? 'Conta com o máximo de cada vela' : 'Conta com o mínimo de cada vela',
      onclick: () => { if (d) { guardarDesenho({ ...d, fonte: q }); desenhos.redesenhar(); } else mudarPrefs({ vwap: { fonte: q } }); desenhar(); document.querySelector('#g-faixa .par [aria-checked=true]')?.focus(); } }, el('i', { style: `background: ${VWAP[q].cor}` }), VWAP[q].nome)));
  }
  function botaoIman() {
    const ligado = estado.prefs.iman;
    const nome = ligado ? 'Íman ligado: o ponto salta para o topo ou fundo mais próximo, contando com as wicks' : 'Íman desligado: o ponto fica no preço exato';
    return comIcone(el('button.icone.iman', { type: 'button', 'aria-pressed': String(ligado), title: nome, 'aria-label': nome, onclick: () => { mudarPrefs({ iman: !ligado }); desenhar(); } }), 'iman');
  }
  // O botão da ferramenta já está aceso na barra: aqui basta dizer o passo, em poucas palavras
  const PASSOS = { fib: ['Toca onde começa (nível 1)', 'Agora toca onde acaba (nível 0)'], vwap: ['Toca onde começa'], perfil: ['Toca na vela onde começa'] };
  function descrever(d) {
    const p = (x) => preco(x, desenhos.g.casas);
    if (d.tipo === 'fib') return [el('b', {}, 'Fibonacci'), el('small', {}, `${p(d.a.p)} a ${p(d.b.p)}`)];
    const e = d.tipo === 'perfil' ? desenhos.estadoPerfil(d) : '';
    return [el('b', {}, d.tipo === 'vwap' ? 'VWAP' : 'Perfil de volume'), el('small', {}, `desde ${diaHora(d.a.t * 1000)}${e && ` (${e})`}`)];
  }
  function desenhar() {
    const { modo } = desenhos, d = desenhos.atual();
    for (const b of botoes) b.setAttribute('aria-pressed', String(b.dataset.tipo === modo?.tipo));
    if (modo) faixa(toca(PASSOS[modo.tipo][modo.a ? 1 : 0]), [modo.tipo === 'vwap' && escolherFonte(), botaoIman(), botaoAjustar(modo.tipo), botaoIcone('fechar', 'Cancelar', () => desenhos.largar())].filter(Boolean), 'a-fazer');
    // Para largar o que está escolhido basta tocar fora dele
    else if (d) faixa(descrever(d), [d.tipo === 'vwap' && escolherFonte(d), botaoAjustar(d.tipo), comIcone(el('button.icone.lixo', { title: 'Apagar', 'aria-label': 'Apagar', onclick: () => apagar(d) }), 'lixo')].filter(Boolean), 'escolhido');
    else faixa(null);
    mudou();
  }
  function apagar(d) {
    desenhos.apagar(d.id);
    aviso('Apagado.', '', ['Anular', () => { guardarDesenho(d); desenhos.redesenhar(); }]);
  }
  addEventListener('keydown', (e) => {
    if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName) || document.querySelector('dialog[open]')) return;
    if (e.key === 'Escape') desenhos.largar();
    if ((e.key === 'Delete' || e.key === 'Backspace') && desenhos.atual()) { e.preventDefault(); apagar(desenhos.atual()); }
  });

  // ---------- Janelas ----------
  const caixinha = (texto, ligada) => { const i = el('input', { type: 'checkbox', checked: ligada }); return { el: el('label.escolha', {}, i, texto), i }; };
  const escolha = (nome, opcoes, atual) => {
    const s = el('div.seg', { role: 'radiogroup', 'aria-label': nome }), marcar = () => { [...s.children].forEach((b, i) => b.setAttribute('aria-checked', String(opcoes[i][0] === s.valor))); };
    s.valor = atual;
    s.append(...opcoes.map(([v, t]) => el('button', { type: 'button', role: 'radio', onclick: () => { s.valor = v; marcar(); } }, t))); marcar();
    return s;
  };

  // Níveis da Fibonacci: pôr e tirar, mudar a cor e criar outros
  function niveis() {
    let lista = structuredClone(estado.prefs.fib.niveis);
    const grelha = el('div.niveis'), origem = (n) => NIVEIS.some((x) => x.v === n.v);
    const pintar = () => {
      lista.sort((a, b) => b.v - a.v);
      grelha.replaceChildren(...lista.map((n) => el('div.nivel', {}, el('label.escolha', {}, el('input', { type: 'checkbox', checked: n.on, onchange: (e) => { n.on = e.target.checked; } }), nomeNivel(n.v)),
        origem(n) ? null : el('button.simples', { type: 'button', 'aria-label': `Apagar o nível ${nomeNivel(n.v)}`, title: 'Apagar', onclick: () => { lista = lista.filter((x) => x !== n); pintar(); } }, '×'),
        el('input', { type: 'color', value: n.cor.toLowerCase(), 'aria-label': `Cor do nível ${nomeNivel(n.v)}`, title: 'Mudar a cor', oninput: (e) => { n.cor = e.target.value; } }))));
    };
    pintar();
    const novo = el('input', { type: 'text', inputmode: 'decimal', placeholder: 'Por exemplo 0,702', 'aria-label': 'Nível novo' });
    const juntar = () => {
      const v = Number(lerNumero(novo.value).toFixed(4));
      if (!Number.isFinite(v) || Math.abs(v) > 20) throw new Error('Escreve o nível em número, por exemplo 0,702.');
      const ja = lista.find((n) => n.v === v);
      if (ja) ja.on = true; else lista.push({ v, cor: '#9598a1', on: true });
      novo.value = ''; pintar();
    };
    novo.addEventListener('keydown', (e) => { if (e.key !== 'Enter' || !novo.value.trim()) return; e.preventDefault(); e.stopPropagation(); try { juntar(); } catch (x) { aviso(x.message, 'erro'); } });
    const iman = caixinha('Acertar os pontos ao topo ou fundo mais próximo, contando com as wicks', estado.prefs.iman), direita = caixinha('Prolongar as linhas para a direita', estado.prefs.fib.direita);
    caixa.abrir('Níveis da retração de Fibonacci', [grelha,
      el('div.campo', {}, el('span.rotulo', {}, 'Acrescentar um nível'), el('div.novo-nivel', {}, el('div.entrada', {}, novo), el('button.simples', { type: 'button', onclick: () => { try { juntar(); } catch (x) { aviso(x.message, 'erro'); } } }, 'Acrescentar'))),
      iman.el, direita.el, el('button.simples', { type: 'button', onclick: () => { lista = structuredClone(NIVEIS); pintar(); } }, 'Voltar aos níveis de origem'),
    ], [['Cancelar'], ['Guardar', () => { if (novo.value.trim()) juntar(); mudarPrefs({ iman: iman.i.checked, fib: { niveis: lista, direita: direita.i.checked } }); feito(); }]]);
  }
  function ajustarPerfil() {
    const p = estado.prefs.perfil, s = escolha('Linhas', [[24, '24'], [50, '50'], [100, '100'], [200, '200']], p.linhas), zona = el('input', { type: 'text', inputmode: 'numeric', value: String(p.zona), 'aria-label': 'Zona de valor' });
    const ver = { poc: caixinha('POC', p.poc), vah: caixinha('VAH', p.vah), val: caixinha('VAL', p.val) };
    caixa.abrir('Perfil de volume ancorado', [el('p.s', {}, `Mostra quanto se negociou a cada preço desde a vela que escolheste. ${desenhos.g.fonte === 'hyperliquid' ? 'A verde o volume das velas que subiram, a vermelho o das que desceram.' : 'A verde o que foi comprado a mercado, a vermelho o que foi vendido.'}`),
      el('div.campo', {}, el('span.rotulo', {}, 'Linhas a mostrar'), el('div.linha-3', {}, ver.poc.el, ver.vah.el, ver.val.el), el('small.s', {}, 'POC é o preço com mais volume. VAH e VAL são o topo e o fundo da zona de valor.')),
      el('label.campo', {}, el('span.rotulo', {}, 'Zona de valor'), el('div.entrada', {}, zona, el('span.fim', {}, '% do volume'))),
      el('div.campo', {}, el('span.rotulo', {}, 'Barras (mais barras dão preços mais certos)'), s)], [['Cancelar'], ['Guardar', () => {
      const z = Math.round(lerNumero(zona.value));
      mudarPrefs({ perfil: { linhas: s.valor, zona: Number.isFinite(z) ? limitar(z, 10, 95) : p.zona, poc: ver.poc.i.checked, vah: ver.vah.i.checked, val: ver.val.i.checked } }); feito();
    }]]);
  }
  const feito = () => { desenhos.redesenhar(); desenhar(); };
  return { desenhar };
}
