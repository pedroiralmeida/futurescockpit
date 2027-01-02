// Contas sobre os trades já fechados: resumo, evolução do PnL e filtros. Sem ecrã nem rede, para se poderem testar.
//
// PnL (profit and loss) é o ganho ou a perda. Aqui é sempre líquido, ou seja, já sem as comissões e com o funding.
import { fundingDe } from './registos.js';

const DIA = 86400e3;

// Um trade fechado, com o que é preciso para o analisar. Numa liquidação, o que sobrava da margem (resto) está guardado nas comissões, mas não é uma
export function trade(p) {
  const entradas = p.eventos.filter((e) => e.pnl === undefined), valor = entradas.reduce((s, e) => s + e.preco * e.qtd, 0);
  const margem = entradas.reduce((s, e) => s + (e.margem ?? (e.preco * e.qtd) / (p.alav || 1)), 0), funding = fundingDe(p), pnl = p.realizado - p.comissoes + funding;
  return { id: p.id, moeda: p.moeda, lado: p.lado, corretora: p.corretora, alav: p.alav, entrada: p.entrada, saida: p.saida, valor, margem, aberta: p.aberta, fechada: p.fechada,
    pnl, daMargem: margem > 0 ? pnl / margem : 0, comissoes: p.comissoes - p.eventos.reduce((s, e) => s + (e.resto || 0), 0), funding, fundingEstimado: (p.funding || []).some((x) => x[2]), stop: p.stop, alvo: p.alvo, motivo: p.motivo, estimado: !!p.eventos.at(-1)?.estimado, eventos: p.eventos };
}
// Do mais antigo para o mais recente. dias = 0 é desde sempre
export const filtrar = (ts, { dias = 0, moeda = '', agora = Date.now() } = {}) => ts
  .filter((t) => (!dias || t.fechada >= agora - dias * DIA) && (!moeda || t.moeda === moeda)).sort((a, b) => a.fechada - b.fechada);

export function resumo(ts) {
  const g = ts.filter((t) => t.pnl > 0), p = ts.filter((t) => t.pnl <= 0), soma = (v) => v.reduce((s, t) => s + t.pnl, 0);
  // Maior queda: quanto o PnL chegou a cair desde o ponto mais alto que já tinha atingido
  let acumulado = 0, topo = 0, queda = 0;
  for (const t of ts) { acumulado += t.pnl; topo = Math.max(topo, acumulado); queda = Math.max(queda, topo - acumulado); }
  return { n: ts.length, ganhos: g.length, total: soma(ts), comissoes: ts.reduce((s, t) => s + t.comissoes, 0), queda,
    ganhoMedio: g.length ? soma(g) / g.length : null, perdaMedia: p.length ? soma(p) / p.length : null, relacao: g.length && soma(p) < 0 ? soma(g) / -soma(p) : null };
}

// Pontos para o gráfico: { t: segundos, pnl, total, trades: [...] }, precedidos de um ponto a zero onde a conta começa.
export function porTrade(ts) {
  let total = 0, antes = 0;
  const pontos = ts.map((x) => {
    antes = Math.max(antes + 1, Math.floor(x.fechada / 1000)); // dois trades fechados no mesmo segundo precisam de tempos diferentes
    return { t: antes, pnl: x.pnl, total: (total += x.pnl), trades: [x] };
  });
  return pontos.length ? [{ t: Math.min(Math.floor(ts[0].aberta / 1000), pontos[0].t - 1), pnl: null, total: 0, trades: [] }, ...pontos] : [];
}
// Um ponto por dia (dia do relógio de quem usa a app), incluindo os dias sem trades, para o tempo andar sempre ao mesmo passo
const diaDe = (ms) => { const d = new Date(ms); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 1000; };
export function porDia(ts, agora = Date.now()) {
  if (!ts.length) return [];
  const dias = new Map();
  for (const x of ts) { const d = diaDe(x.fechada); dias.set(d, [...(dias.get(d) || []), x]); }
  const primeiro = diaDe(ts[0].fechada), ultimo = Math.max(diaDe(agora), diaDe(ts.at(-1).fechada));
  const pontos = [{ t: primeiro - 86400, pnl: null, total: 0, trades: [] }];
  let total = 0;
  for (let d = primeiro; d <= ultimo; d += 86400) {
    const v = dias.get(d) || [], pnl = v.reduce((s, x) => s + x.pnl, 0);
    pontos.push({ t: d, pnl: v.length ? pnl : null, total: (total += pnl), trades: v });
  }
  return pontos;
}
export const diasComTrades = (ts) => new Set(ts.map((t) => diaDe(t.fechada))).size;
