// Divergências do RSI: o preço faz um novo extremo e o RSI não o acompanha. Contas puras, sem rede nem ecrã, para se poderem testar.
//
// É o sistema do bot de 15 minutos (bot15m: _find_rsi_pivots e _detect_rsi_divergence_core em Source/polymarket/utils.py, na forma em
// que o bot as usa para desenhar, enumerate_rsi_divergences), com os valores do "RSI Divergence Indicator" do TradingView nos
// parâmetros que os dois têm em comum:
//   esq, dir   velas de cada lado para um ponto do RSI ser pivot (Pivot Lookback Left / Right: 5 e 5)
//   min, max   velas ENTRE os dois pivots de uma divergência (Min / Max of Lookback Range: 5 e 60)
//   bull, bear, bullEscondida, bearEscondida   que tipos se procuram (Plot Bullish, Plot Bearish, e as duas "Hidden")
//
// Como funciona:
//  1. Pivots: procuram-se no RSI, não no preço. Um pivot alto é maior do que as 'esq' velas antes e do que as 'dir' velas depois
//     (baixo: menor). Só se conhece 'dir' velas mais tarde.
//  2. Divergência: compara-se cada pivot com os pivots anteriores do mesmo género, do mais recente para o mais antigo, e fica o
//     primeiro que diverge. O preço lê-se nas mesmas velas dos pivots.
//       bull           (pivots baixos)  preço mais baixo e RSI mais alto     aviso de subida
//       bear           (pivots altos)   preço mais alto e RSI mais baixo     aviso de descida
//       bullEscondida  (pivots baixos)  preço mais alto e RSI mais baixo     continuação da subida
//       bearEscondida  (pivots altos)   preço mais baixo e RSI mais alto     continuação da descida
//  3. Linha limpa: a divergência só vale se o RSI, entre os dois pivots, não furar a linha que os une por mais de 'limpa' pontos.
//
// Onde o bot e o indicador do TradingView não fazem o mesmo, vale o bot, e cada diferença tem uma opção para quem quiser o outro:
//                           bot (por omissão)                               TradingView
//   preco    'fecho'        fecho da vela do pivot                          'pavio': máximo nos pivots altos, mínimo nos baixos
//   antigos  true           se o pivot anterior não divergir (ou estiver    false: só o pivot imediatamente anterior
//                           perto de mais), tenta os mais antigos, até 'max'
//   limpa    1              linha limpa, com 1 ponto de RSI de tolerância   null: não existe
//   empates  false          com dois valores iguais, nenhum é pivot         true: um valor igual à esquerda não impede o pivot
// Com as quatro trocadas ({ ...OPCOES_TV }), o resultado é igual, vela a vela, ao do indicador do TradingView.
//
// O bot tem mais três coisas, que aqui só aparecem se se pedirem ou como campos de cada divergência:
//   - Confirmação mais rápida em zonas extremas: 'dir' pode ser { normal, obOs, muito } (no bot 3, 1 e 1 nas normais). Um pivot
//     com o RSI para lá de zonas.ob / zonas.os vale com 'obOs' velas à direita, e para lá de zonas.muitoOb / muitoOs com 'muito'.
//     As bear e as bullEscondida olham para as zonas de cima; as bull e as bearEscondida para as de baixo.
//   - classe: 'small' quando há 'pequena' velas ou menos entre os pivots, senão 'regular'.
//   - zona: a que o bot põe no nome do sinal ('very_ob', 'ob', 'very_os', 'os' ou 'weak'), com os dois pivots dentro dela (ambas).
// O que NÃO se trouxe, por só fazer sentido para apostar em direto: o bot refaz a conta a cada vela numa janela curta (com o RSI
// a começar dentro dela) e só aproveita divergências cujo pivot tenha no máximo 5 velas (max_staleness).

export const OPCOES = {
  esq: 5, dir: 5, min: 5, max: 60, bull: true, bear: true, bullEscondida: false, bearEscondida: false,
  preco: 'fecho', antigos: true, limpa: 1, empates: false,
  zonas: { ob: 60, os: 33, muitoOb: 80, muitoOs: 16 }, pequena: 1, ambas: true, // rsi_div_zones, small_lookback_threshold e rsi_zone_require_both do bot
};
export const OPCOES_TV = { preco: 'pavio', antigos: false, limpa: null, empates: true };
// O que se escreve junto ao pivot novo (igual no TradingView e nos gráficos do bot)
export const ETIQUETAS = { bull: 'Bull', bear: 'Bear', bullEscondida: 'H Bull', bearEscondida: 'H Bear' };

const TIPOS = [['bull', false, false], ['bullEscondida', false, true], ['bear', true, true], ['bearEscondida', true, false]]; // [tipo, pivots altos?, zonas de cima?]

// velas: [{ t, o, h, l, c }]. rsi: um valor por vela (null, undefined ou NaN enquanto não há RSI). opcoes: ver OPCOES; mais
//   fim  quantas velas contam (por omissão todas). Na app a última vela ainda está a formar-se: com fim = velas.length − 1 só entram
//        velas fechadas, e nada do que se desenha muda depois (é o "Wait for timeframe closes", e é o que o bot faz).
// Devolve { pivots: [{ i, tipo: 'alto' | 'baixo' }], divs: [{ tipo, de, ate, confirmada, distancia, classe, zona }] }, tudo em
// índices de velas e por ordem: de = pivot anterior, ate = pivot novo, confirmada = vela em cujo fecho a divergência fica conhecida,
// distancia = velas entre os dois pivots. A linha desenha-se de (velas[de].t, rsi[de]) a (velas[ate].t, rsi[ate]).
export function divergencias(velas, rsi, opcoes = {}) {
  const o = { ...OPCOES, ...opcoes, zonas: { ...OPCOES.zonas, ...opcoes.zonas } }, z = o.zonas;
  const n = Math.max(0, Math.min(o.fim ?? velas.length, velas.length, rsi.length));
  const D = typeof o.dir === 'number' ? { normal: o.dir, obOs: o.dir, muito: o.dir } : { normal: o.dir.normal, obOs: o.dir.obOs ?? o.dir.normal, muito: o.dir.muito ?? o.dir.obOs ?? o.dir.normal };
  const dMin = Math.min(D.normal, D.obOs, D.muito), dMax = Math.max(D.normal, D.obOs, D.muito);
  const v = new Float64Array(n);
  for (let i = 0; i < n; i++) v[i] = typeof rsi[i] === 'number' ? rsi[i] : NaN;

  // Pivots de um género, com as velas seguidas à direita que cada um domina (até dMax). Qualquer comparação com NaN falha, por isso
  // um pivot nunca se apoia em velas sem RSI.
  const procurar = (alto) => {
    const s = alto ? 1 : -1, ps = [];
    for (let i = o.esq; i < n - dMin; i++) {
      const x = s * v[i];
      let k = 1;
      while (k <= o.esq && (o.empates ? x >= s * v[i - k] : x > s * v[i - k])) k++;
      if (k <= o.esq) continue;
      let d = 0;
      while (d < dMax && i + d + 1 < n && x > s * v[i + d + 1]) d++;
      if (d >= dMin) ps.push({ i, d });
    }
    return ps;
  };
  const altos = procurar(true), baixos = procurar(false);

  // O RSI fura a linha entre os dois pivots por mais do que a tolerância?
  const fura = (a, b, alto) => {
    const va = v[a], vb = v[b], vao = b - a;
    for (let k = 1; k < vao; k++) {
      const linha = va + ((vb - va) * k) / vao;
      if (alto ? v[a + k] > linha + o.limpa : v[a + k] < linha - o.limpa) return true;
    }
    return false;
  };
  const preco = (i, alto) => (o.preco === 'pavio' ? (alto ? velas[i].h : velas[i].l) : velas[i].c);

  const divs = [];
  for (const [tipo, alto, cima] of TIPOS) {
    if (!o[tipo]) continue;
    const ps = alto ? altos : baixos; // nos tipos que olham para as zonas de cima (bear e bullEscondida), o preço do pivot novo é mais alto e o RSI mais baixo
    for (let p = 1; p < ps.length; p++) {
      const ate = ps[p].i, x = v[ate];
      // Quantas velas à direita este pivot precisa, conforme a zona em que o RSI está
      const muito = cima ? x >= z.muitoOb : x <= z.muitoOs, forte = muito || (cima ? x >= z.ob : x <= z.os);
      const dir = muito ? dMin : forte ? Math.min(D.normal, D.obOs) : D.normal;
      if (ps[p].d < dir) continue;
      const pa = preco(ate, alto);
      for (let q = p - 1; q >= 0; q--) {
        const de = ps[q].i, distancia = ate - de - 1;
        if (distancia > o.max) break;
        if (distancia >= o.min) {
          const y = v[de], pd = preco(de, alto);
          if ((cima ? pa > pd && x < y : pa < pd && x > y) && (o.limpa === null || o.limpa === undefined || !fura(de, ate, alto))) {
            const dentro = (r, m) => (cima ? r >= (m ? z.muitoOb : z.ob) : r <= (m ? z.muitoOs : z.os)), nas = (m) => (o.ambas ? dentro(x, m) && dentro(y, m) : dentro(x, m) || dentro(y, m));
            divs.push({ tipo, de, ate, confirmada: ate + dir, distancia, classe: distancia <= o.pequena ? 'small' : 'regular', zona: nas(true) ? (cima ? 'very_ob' : 'very_os') : nas(false) ? (cima ? 'ob' : 'os') : 'weak' });
            break;
          }
        }
        if (!o.antigos) break;
      }
    }
  }
  divs.sort((a, b) => a.ate - b.ate || a.de - b.de);
  const pivots = [...altos.map((p) => ({ i: p.i, tipo: 'alto' })), ...baixos.map((p) => ({ i: p.i, tipo: 'baixo' }))].sort((a, b) => a.i - b.i);
  return { pivots, divs };
}
