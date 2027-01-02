// Os registos das posições e das ordens simuladas: ver se estão inteiros, e juntar duas versões do mesmo registo quando dois dispositivos
// mexeram nele sem saberem um do outro. A regra é não se perder nada do que aconteceu, porque é daí que sai o saldo.
const num = Number.isFinite;
export const objeto = (x) => !!x && typeof x === 'object' && !Array.isArray(x);

// Um registo estragado não se mostra nem entra nas contas, mas também não se apaga
const base = (x) => objeto(x) && !!x.id && !!x.moeda && !!x.corretora && (x.lado === 'long' || x.lado === 'short');
export const posicaoBoa = (p) => base(p) && (p.estado === 'aberta' || p.estado === 'fechada') && [p.qtd, p.entrada, p.margem, p.comissoes, p.realizado].every(num) && p.entrada > 0 && p.qtd >= 0 && Array.isArray(p.eventos);
// Só as que fecham têm posição e quantidade; nas de entrada há registos antigos com tipo 'limite', e outros sem nenhum
export const ordemBoa = (o) => base(o) && o.preco > 0 && (o.tipo === 'fecho' || o.tipo === 'stop' ? !!o.pid && o.qtd > 0 : o.valor > 0 && o.alav > 0);

// O que uma posição já pagou (negativo) ou recebeu de funding
export const fundingDe = (p) => (Array.isArray(p.funding) ? p.funding.reduce((s, x) => s + (num(x?.[1]) ? x[1] : 0), 0) : 0);
// Quantas moedas tinha a posição num instante
export const quantasEm = (p, t) => p.eventos.reduce((s, e) => (e.t > t ? s : e.pnl === undefined ? s + e.qtd : s - e.qtd), 0);
// O funding de uma posição (p) contou com as moedas que se julgava haver em cada hora: aqui acerta-se às que afinal havia (fica: a mesma posição, com mais alguma coisa que lhe aconteceu)
const fundingPara = (p, fica) => (p.fundingFeito || ![p, fica].every(posicaoBoa) ? p.funding : p.funding.map((f) => { const era = quantasEm(p, f[0]), ha = Math.max(0, quantasEm(fica, f[0])); return era > 0 && Math.abs(era - ha) > era * 1e-9 ? [f[0], (f[1] * ha) / era, f[2]] : f; }));
// O de dois dispositivos: cada pagamento uma vez. Vale mais o que a corretora disse do que uma estimativa, e a soma final do que as partes.
function juntarFunding(a, b, fica) {
  if (!a.funding || !b.funding || !!a.fundingFeito !== !!b.fundingFeito || a.fundingFeito) { const x = a.fundingFeito === b.fundingFeito ? (a.funding ? (b.funding ? maisNovo(a, b) : a) : b) : a.fundingFeito ? a : b; return { funding: x.funding, fundingFeito: x.fundingFeito }; }
  const t = new Map();
  for (const x of [...fundingPara(a, fica), ...fundingPara(b, fica)]) { const y = t.get(x[0]); if (!y || x[2] < y[2] || (x[2] === y[2] && x[1] < y[1])) t.set(x[0], x); }
  return { funding: [...t.values()].sort((x, y) => x[0] - y[0]) };
}

const sinal = (lado) => (lado === 'long' ? 1 : -1);
const entra = (e) => e.tipo === 'abrir' || e.tipo === 'reforço';
// O que identifica um acontecimento. Uma ordem ou uma parte que os dois dispositivos executaram é um só; os outros têm um nome próprio (k), dado
// quando acontecem. Os que vêm de versões antigas da app reconhecem-se pela hora e pelo preço.
const chave = (e) => (e.o ? `o${e.o}` : e.k || `${e.t}|${e.preco}`);

// Com a mesma hora e conteúdo diferente, escolhe-se sempre o mesmo dos dois, para todos os dispositivos ficarem com o mesmo
export const maisNovo = (x, y) => { const d = (y?.upd || 0) - (x?.upd || 0); return d ? (d > 0 ? y : x) : JSON.stringify(y) > JSON.stringify(x) ? y : x; };
// A hora do que resulta de juntar dois: a seguir às duas, e igual em todos os dispositivos que façam a mesma conta
const depois = (a, b) => Math.max(a.upd || 0, b.upd || 0) + 1;

// Pela ordem em que aconteceram. No mesmo instante, as entradas vêm primeiro: num salto do preço, um reforço e o stop que fecha tudo têm a mesma hora.
export const porOrdem = (es) => { const abre = (e) => (e.tipo === 'abrir' ? 0 : 1), sai = (e) => (entra(e) ? 0 : 1); return es.sort((e, f) => abre(e) - abre(f) || e.t - f.t || sai(e) - sai(f) || (chave(e) < chave(f) ? -1 : 1)); };

// Refaz uma posição a partir do que lhe aconteceu, por ordem. O que se tentou fechar a mais do que havia não conta, mas fica anotado (em quer,
// quanto se queria fechar; em sobras, o que não chegou a contar): pode vir a contar quando se souber de um reforço feito noutro dispositivo.
export function refazer(p0, eventos) {
  const s = sinal(p0.lado), p = { ...p0, qtd: 0, entrada: 0, margem: 0, comissoes: 0, realizado: 0, eventos: [], sobras: [], estado: 'aberta' };
  for (const k of ['fechada', 'saida', 'motivo']) delete p[k];
  // Da mesma saída, um dispositivo que estava a ver o preço sabe mais do que um que fez as contas depois, pelas velas: a dele conta primeiro, e à outra só fica o que ele não sabia que lá
  // havia (um reforço feito noutro sítio). Se entre as duas houve uma entrada, não é a mesma: são duas
  const deTodo = (e) => !entra(e) && (e.tipo === 'fecho' || e.todo), entradas = eventos.filter((e) => entra(e) && !e.noutra), fila = [], espera = new Map();
  const mesma = (e, f) => !entradas.some((g) => g.t > Math.min(e.t, f.t) && g.t <= Math.max(e.t, f.t));
  for (const [i, e] of eventos.entries()) {
    const j = deTodo(e) && e.estimado ? eventos.findLastIndex((f) => deTodo(f) && !f.estimado && mesma(e, f)) : -1;
    if (j > i) espera.set(j, [...(espera.get(j) || []), e]); else fila.push(e, ...(espera.get(i) || []));
  }
  for (const e0 of fila) {
    const { quer, resto: _, ...e } = e0;
    if (e.noutra) { p.sobras.push(e0); continue; } // uma ordem que contou noutra posição (ver umaVezSo)
    if (entra(e)) {
      const valor = e.preco * e.qtd;
      if (!(p.qtd > 0)) p.margem = 0; // a que lá está é a da parte que já fechou
      p.margem += e.margem ?? valor / p0.alav; p.entrada = (p.entrada * p.qtd + valor) / (p.qtd + e.qtd); p.qtd += e.qtd; p.comissoes += e.comissao;
      p.eventos.push({ ...e, tipo: p.eventos.length ? 'reforço' : 'abrir' });
      continue;
    }
    if (!(p.qtd > 0)) { p.sobras.push(e0); continue; }
    const pedida = quer ?? e.qtd, qtd = Math.min(pedida, p.qtd), tudo = p.qtd - qtd <= p.qtd * 1e-9, pnl = s * (e.preco - p.entrada) * qtd, comissao = (e.comissao * qtd) / e.qtd;
    // Numa liquidação perde-se a margem toda: o que sobrava dela fica com a corretora
    const resto = e.motivo === 'liquidada' && tudo ? Math.max(0, p.margem + pnl) : 0;
    p.realizado += pnl; p.comissoes += comissao + resto;
    p.eventos.push({ ...e, tipo: tudo ? 'fecho' : 'parcial', qtd, comissao, pnl, ...(deTodo(e) ? { todo: true } : {}), ...(pedida > qtd * (1 + 1e-9) ? { quer: pedida } : {}), ...(resto ? { resto } : {}) });
    p.margem *= tudo ? 1 : 1 - qtd / p.qtd; p.qtd = tudo ? 0 : p.qtd - qtd;
    if (!tudo) continue;
    const saidas = p.eventos.filter((x) => !entra(x));
    Object.assign(p, { estado: 'fechada', fechada: e.t, motivo: e.motivo, saida: saidas.reduce((t, x) => t + x.preco * x.qtd, 0) / saidas.reduce((t, x) => t + x.qtd, 0) });
  }
  if (p.qtd > 0) { p.alav = (p.entrada * p.qtd) / p.margem; for (const k of ['fechada', 'saida', 'motivo']) delete p[k]; p.estado = 'aberta'; } // um reforço feito depois de o outro a fechar
  if (!p.sobras.length) delete p.sobras;
  return p;
}

// posto: a hora a que se pôs o stop e o alvo que lá estão (numa ordem, o preço). com: quais eram. As versões da app de antes da 1.16.3 mudam o stop e deixam ficar a hora
// antiga, e um stop subido agora disparava com o preço de antes: se não bater certo, só se sabe que foi até à última mudança (upd).
export const quais = (x) => [x.stop, x.alvo, x.preco].join('|');
export const desdeQuando = (x) => (x.posto > 0 && x.com === quais(x) ? Math.min(x.posto, x.upd || 0) : x.upd || 0);
// O stop e o alvo (ou o preço) são os de quem lhes mexeu por último, e não os da versão mais recente: essa pode ser de quem, sem saber da mudança, só fechou uma parte
function comOsUltimos(x, a, b) {
  const [ta, tb] = [a, b].map(desdeQuando), s = ta === tb ? maisNovo(a, b) : ta > tb ? a : b, posto = Math.max(ta, tb);
  return quais(x) === quais(s) && desdeQuando(x) === posto ? x : { ...x, stop: s.stop, alvo: s.alvo, ...(s.preco > 0 ? { preco: s.preco } : {}), posto, com: quais(s), upd: depois(a, b) };
}
export function juntarPosicao(a, b) {
  const x = juntarAcontecimentos(a, b);
  if (x.anulada || !(a.funding || b.funding)) return x;
  const f = juntarFunding(a, b, x);
  if (x.estado === 'aberta') f.fundingFeito = undefined;
  if (JSON.stringify([x.funding, x.fundingFeito]) === JSON.stringify([f.funding, f.fundingFeito])) return x;
  const y = { ...x, ...f, upd: Math.max(x.upd || 0, depois(a, b)) };
  if (!y.fundingFeito) delete y.fundingFeito;
  return y;
}
function juntarAcontecimentos(a, b) {
  // Uma simulação recomeçada não volta por haver um dispositivo que ainda não sabia
  if (a.anulada || b.anulada) { const x = a.anulada && b.anulada ? maisNovo(a, b) : a.anulada ? a : b, y = x === a ? b : a; return (x.upd || 0) > (y.upd || 0) || y.anulada ? x : { ...x, upd: depois(a, b) }; }
  const novo = maisNovo(a, b);
  if (!posicaoBoa(a) || !posicaoBoa(b)) return posicaoBoa(a) === posicaoBoa(b) ? novo : posicaoBoa(a) ? a : b;
  const de = (p) => [...p.eventos, ...(p.sobras || [])], ea = de(a), eb = de(b), ka = new Set(ea.map(chave)), kb = new Set(eb.map(chave)), aTem = [...kb].every((k) => ka.has(k)), bTem = [...ka].every((k) => kb.has(k));
  if (aTem && bTem) return novo.estado === 'aberta' ? comOsUltimos(novo, a, b) : novo; // aconteceu o mesmo nas duas: só mudou o stop ou o alvo, e vale o último
  let x = aTem ? a : b;
  if (!aTem && !bTem) {
    // Do mesmo acontecimento nas duas, fica o que foi visto em direto, o primeiro e o que queria fechar mais
    const todos = new Map(), melhor = (e, f) => (!!e.estimado !== !!f.estimado ? !e.estimado : e.t !== f.t ? e.t < f.t : (e.quer ?? e.qtd) !== (f.quer ?? f.qtd) ? (e.quer ?? e.qtd) > (f.quer ?? f.qtd) : JSON.stringify(e) < JSON.stringify(f));
    for (const e of [...ea, ...eb]) { const k = chave(e), t = todos.get(k); if (!t || melhor(e, t)) todos.set(k, e); }
    x = refazer(novo, porOrdem([...todos.values()]));
  }
  x = x === novo ? novo : { ...x, upd: depois(a, b) };
  return x.estado === 'aberta' ? comOsUltimos(x, a, b) : x;
}

// Uma ordem de entrada só entra numa posição. Dois dispositivos que a executem sem saberem um do outro podem pô-la em duas: num reforçou a que lá
// estava, e no outro essa já tinha fechado e abriu-se uma nova. Fica a que a ordem abriu (se nenhuma abriu, a primeira em que entrou); nas outras, a
// entrada passa para as sobras, marcada, e a posição refaz-se sem ela. Só depende do que aconteceu, para dar o mesmo em todos os dispositivos.
export function umaVezSo(posicoes, ordens) {
  const onde = new Map(), repetidas = new Map();
  for (const p of Object.values(posicoes)) {
    if (p.anulada || !posicaoBoa(p)) continue;
    for (const e of p.sobras ? [...p.eventos, ...p.sobras] : p.eventos) {
      if (!e.o || !entra(e)) continue;
      const x = { p, t: e.t }, antes = onde.get(e.o);
      if (!antes) onde.set(e.o, x); else if (repetidas.has(e.o)) repetidas.get(e.o).push(x); else repetidas.set(e.o, [antes, x]);
    }
  }
  for (const [o, xs] of repetidas) {
    const dona = (xs.find((x) => x.p.id === `p${o}`) || xs.sort((a, b) => a.t - b.t || (a.p.id < b.p.id ? -1 : 1))[0]).p.id, dela = (e) => e.o === o && entra(e);
    for (const { p: { id } } of xs) {
      const p = posicoes[id], conta = id === dona; // pode já ter mudado aqui, por causa de outra ordem
      if (p.eventos.some(dela) === conta) continue;
      const todos = [...p.eventos, ...(p.sobras || [])].map((e) => { if (!dela(e)) return e; const { noutra: _, ...x } = e; return conta ? x : { ...x, noutra: true }; });
      const q = refazer(p, porOrdem(todos)); posicoes[id] = { ...q, ...(p.funding ? { funding: fundingPara(p, q) } : {}), upd: (p.upd || 0) + 1 };
    }
    // Os stops e alvos parciais que vinham com a ordem são da posição em que ela ficou
    for (let i = 0, x; (x = ordens[`${o}-${i}`]); i++) if (x.pid !== dona && !x.anulada) ordens[x.id] = { ...x, pid: dona, upd: (x.upd || 0) + 1 };
  }
}

// Uma ordem que já executou ou que se cancelou não volta a ficar à espera
export function juntarOrdem(a, b) {
  if (a.anulada || b.anulada) return juntarPosicao(a, b);
  const espera = (o) => ['pendente', 'fecho', 'stop'].includes(o.estado), novo = maisNovo(a, b);
  if (espera(a) === espera(b)) return espera(a) ? comOsUltimos(novo, a, b) : novo;
  const x = espera(a) ? b : a;
  return x === novo ? novo : { ...x, upd: depois(a, b) };
}
