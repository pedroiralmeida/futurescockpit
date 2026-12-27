// Passar a usar uma corretora que não é uma das três escolhidas, porque só ela tem a moeda que se quer negociar.
// Se já houver três, uma delas sai. Na simulação, o dinheiro que lá estava livre vai com a troca.
import { el, dolar, aviso } from './util.js';
import { CORRETORAS, IDS, corretorasDe, moedasEm, nomeCorretora } from './corretoras.js';
import { estado, mudarPrefs } from './loja.js';
import * as sim from './conta.js';
import * as contas from './contas.js';
import { contaEnvio, moedasEntre, validarEnvio } from './envios.js';

const MAX = 3;
// moeda: a que se quer negociar. depois(): chamado quando a troca fica feita.
export function usarCorretora(caixa, id, moeda, depois = () => {}) {
  const ativas = estado.prefs.ativas, real = contas.real(), nome = nomeCorretora(id);
  const por = (sai) => {
    // Na simulação, o que lá estava livre vai para a corretora nova
    const envio = sai && !real && { de: sai, para: id, moeda: moedasEntre(sai, id)[0], valor: Math.floor(sim.livre(sai) * 100) / 100 };
    if (envio && !validarEnvio({ ...envio, livre: sim.livre(sai) })) {
      sim.transferir(envio, nomeCorretora);
      aviso(`A usar a ${nome} em vez da ${nomeCorretora(sai)}, com ${dolar(contaEnvio(envio).chega)}.`, 'bom');
    } else aviso(sai ? `A usar a ${nome} em vez da ${nomeCorretora(sai)}.` : `A ${nome} passou a contar.`, 'bom');
    mudarPrefs({ ativas: IDS.filter((x) => (ativas.includes(x) && x !== sai) || x === id) });
    depois();
  };
  if (ativas.length < MAX) return por(null);
  const livres = ativas.filter((x) => !contas.ocupada(x)).sort((a, b) => moedasEm(a) - moedasEm(b));
  let sai = livres[0]; // a que tem menos moedas é a que faz menos falta
  const ls = ativas.map((x) => {
    const o = contas.ocupada(x), i = el('input', { type: 'radio', name: 'sai', checked: x === sai, disabled: !!o, onchange: () => { sai = x; } });
    return el('label.corretora.sai', {}, i, el('span', {}, nomeCorretora(x), el('small', {}, o || `${moedasEm(x)} moedas, ${CORRETORAS[x].ue ? 'regulada na UE' : 'sem regulação na UE'}`)), el('span', {}, dolar(contas.saldo(x))));
  });
  caixa.abrir(`Usar a ${nome}`, [
    el('p.s', {}, `${moeda} ${corretorasDe(moeda).length === 1 ? 'só ' : ''}existe na ${nome}, que tem ${moedasEm(id)} moedas. A app usa três corretoras de cada vez: escolhe a que sai.`),
    el('div.corretoras', { role: 'radiogroup', 'aria-label': 'A que sai' }, ...ls),
    el('p.s', {}, livres.length ? (real ? 'O dinheiro que lá tens fica onde está.' : `O dinheiro livre dela passa para a ${nome}, com a comissão de levantar.`) : 'Tens posições ou ordens nas três. Fecha primeiro as de uma delas.'),
  ], [['Cancelar'], ...(livres.length ? [['Trocar', () => por(sai)]] : [])]);
}
