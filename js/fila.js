// Pedidos às bolsas em fila, para as abas que veem centenas de moedas (Hot coins, Em alta): poucos de cada vez, uns segundos entre os da
// Hyperliquid, que deixa fazer poucos por minuto, e uma pausa quando uma bolsa pede para abrandar. Com o ecrã escondido ou sem rede não arranca
// nenhum. Um que falhou só se repete mais tarde, cada vez com mais intervalo (1, 2, 4… até 15 minutos).
//
// opcoes: aoMesmoTempo (pedidos em simultâneo), esperaHl (segundos entre os da Hyperliquid), agora() em segundos, escondido(), emLinha() e
// acabou(chave), que se chama depois de cada um. Cada pedido tem uma chave: o que vem antes do | é o tipo ('d|BTC').
export function criarFila({ aoMesmoTempo, esperaHl, agora, escondido, emLinha, acabou }) {
  const pendentes = new Map(), aCorrer = new Map(), falhas = new Map();
  const pausas = {}; // por bolsa: até quando não se lhe pede nada
  let ligada = false, ativos = 0, seguidas = 0, proximoHl = 0, espera = null;

  const depois = (s) => { clearTimeout(espera); espera = setTimeout(encher, s * 1000 + 20); };
  // Arranca pedidos até ao máximo em simultâneo
  function encher() {
    clearTimeout(espera); espera = null;
    if (!ligada || escondido() || !emLinha()) return;
    const t = agora();
    let hl = false, acorda = Infinity; // acorda: quando vale a pena voltar a olhar para a fila
    for (const [chave, tarefa] of pendentes) {
      if (ativos >= aoMesmoTempo) break;
      if (t < pausas[tarefa.fonte]) { acorda = Math.min(acorda, pausas[tarefa.fonte]); continue; }
      if (tarefa.fonte === 'hyperliquid') { // um de cada vez, com intervalo
        if (hl || t < proximoHl) { acorda = Math.min(acorda, Math.max(proximoHl, t + 0.03)); continue; }
        hl = true; proximoHl = t + esperaHl;
      }
      pendentes.delete(chave); correr(chave, tarefa);
    }
    if (acorda < Infinity) depois(acorda - t);
  }
  async function correr(chave, tarefa) {
    ativos++; aCorrer.set(chave, tarefa);
    try { await tarefa.fazer(); falhas.delete(chave); seguidas = 0; } catch (e) {
      const n = (falhas.get(chave)?.n || 0) + 1;
      falhas.set(chave, { n, ate: agora() + Math.min(900, 60 * 2 ** (n - 1)) }); seguidas++;
      if (e?.status === 429 || e?.status === 418) pausas[tarefa.fonte] = agora() + 90; // essa bolsa pediu para abrandar
    }
    ativos--; aCorrer.delete(chave);
    acabou(chave);
  }

  return {
    encher,
    ligar() { ligada = true; seguidas = 0; },
    // Deixa de pedir. O que estiver a meio acaba.
    parar() { ligada = false; clearTimeout(espera); espera = null; pendentes.clear(); },
    por(chave, fonte, fazer) { pendentes.set(chave, { fonte, fazer }); },
    // Se vale a pena pedir isto: não está já na fila, nem a meio, nem falhou há pouco
    pode: (chave) => !pendentes.has(chave) && !aCorrer.has(chave) && !(falhas.get(chave)?.ate > agora()),
    // Quantos pedidos de um tipo estão na fila ou a meio. semHl: sem contar com os da Hyperliquid.
    faltam: (tipo, semHl) => [...pendentes, ...aCorrer].filter(([k, x]) => k.startsWith(tipo) && !(semHl && x.fonte === 'hyperliquid')).length,
    parada: () => !pendentes.size && !ativos,
    esquecer: () => falhas.clear(),
    seguidas: () => seguidas, // quantos falharam uns a seguir aos outros
  };
}
