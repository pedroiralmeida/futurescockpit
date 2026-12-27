// As wallets que o utilizador juntou à app: um nome e um endereço, que é público. A app nunca pede nem guarda a chave de uma wallet.
// Os endereços de depósito que as corretoras dão ficam guardados da mesma maneira, com o nome 'd-' e o da corretora.
import { estado, gravar, carimbo } from './loja.js';
import { nomeCorretora } from './corretoras.js';
import { eWallet } from './envios.js';
import { id as novoId } from './util.js';

export { eWallet };
export const wallets = () => Object.values(estado.wallets).filter((w) => eWallet(w.id) && !w.apagada).sort((a, b) => a.criada - b.criada);
export const nomeConta = (id) => (eWallet(id) ? estado.wallets[id]?.nome || 'wallet apagada' : nomeCorretora(id));
export const enderecoDe = (id) => estado.wallets[eWallet(id) ? id : `d-${id}`]?.endereco || '';
export const curtoEndereco = (a) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : '');

export function guardarWallet({ id = `w-${novoId()}`, nome, endereco = '' }) {
  const antes = estado.wallets[id];
  estado.wallets[id] = { id, nome, endereco, criada: antes?.criada || Date.now(), upd: carimbo(antes) };
  gravar();
  return id;
}
export const guardarDeposito = (corretora, endereco) => guardarWallet({ id: `d-${corretora}`, nome: '', endereco });
export function apagarWallet(id) { estado.wallets[id] = { id, apagada: true, nome: estado.wallets[id]?.nome, upd: carimbo(estado.wallets[id]) }; gravar(); }
