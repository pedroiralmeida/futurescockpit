// Passar USDC e USDT de uma conta para outra (corretoras e wallets): que moeda cada uma aceita, quanto custa e quanto demora.
//
// Usa-se sempre a rede Arbitrum One. É a única que todas estas corretoras têm, custa cêntimos e demora minutos; com uma rede só, não há
// maneira de mandar para a rede errada, que é como se perde dinheiro nisto.
//
// Na UE, as corretoras reguladas não trabalham com USDT. Os números são de dezembro de 2026, das páginas das corretoras (os da Bitstamp e
// da Lighter são aproximados): o que conta é o que a corretora mostrar na altura.
import { dolar } from './util.js';

export const REDE = 'Arbitrum One';
// taxa: o que cobra por levantar. min: o mínimo que levanta. entraMin: o mínimo que dá por recebido (menos do que isso perde-se).
// sai e entra: os minutos que costuma demorar a mandar e a receber.
// wallet: não dá um endereço de depósito. O dinheiro entra a partir da wallet com que lá se entra, e é para ela que sai.
const SITIOS = {
  kraken: { moedas: ['USDC'], taxa: 1, min: 4, entraMin: 1, sai: 5, entra: 5, site: 'https://pro.kraken.com/' },
  bitstamp: { moedas: ['USDC'], taxa: 1, min: 1, entraMin: 1, sai: 10, entra: 5, site: 'https://www.bitstamp.net/' },
  hyperliquid: { moedas: ['USDC'], taxa: 1, min: 2, entraMin: 5, sai: 5, entra: 1, wallet: true, site: 'https://app.hyperliquid.xyz/portfolio' },
  lighter: { moedas: ['USDC'], taxa: 1, min: 4, entraMin: 5, sai: 3, entra: 5, site: 'https://app.lighter.xyz/' },
  okx: { moedas: ['USDC'], taxa: 0.1, min: 1, entraMin: 1, sai: 5, entra: 5, site: 'https://my.okx.com/' },
  aster: { moedas: ['USDC', 'USDT'], taxa: 0.51, min: 1, entraMin: 1, sai: 1, entra: 6, wallet: true, site: 'https://www.asterdex.com/' },
};
// Numa wallet, enviar paga-se em ETH (o gás, uns cêntimos): não sai do que se manda
const WALLET = { moedas: ['USDC', 'USDT'], taxa: 0, min: 0, entraMin: 0, sai: 1, entra: 1, gas: true };

export const eWallet = (id) => String(id).startsWith('w-');
export const sitio = (id) => (eWallet(id) ? WALLET : SITIOS[id]);
export const moedasEntre = (de, para) => sitio(de).moedas.filter((m) => sitio(para).moedas.includes(m));
export const contaEnvio = ({ de, para, valor }) => ({ taxa: sitio(de).taxa, chega: Math.max(0, valor - sitio(de).taxa), minutos: sitio(de).sai + sitio(para).entra, gas: !!sitio(de).gas });

// O que impede um envio, ou '' se nada o impedir. livre: quanto há para sair, nessa moeda. nome(id): como se chama a conta.
export function validarEnvio({ de, para, moeda, valor, livre }, nome = (id) => id) {
  if (!de || !para || de === para) return 'Escolhe duas contas diferentes.';
  const a = sitio(de), b = sitio(para);
  for (const [s, id] of [[a, de], [b, para]]) if (!s.moedas.includes(moeda)) return `A ${nome(id)} só trabalha com ${s.moedas.join(' e ')}.`;
  if (!(valor > 0)) return 'Escreve quanto queres passar.';
  if (valor > livre + 1e-6) return `Só tens ${dolar(livre)} livres ${eWallet(de) ? `em ${moeda} na ${nome(de)}` : `na ${nome(de)}`}.`;
  if (valor < a.min) return `A ${nome(de)} não levanta menos de ${dolar(a.min)}.`;
  if (valor - a.taxa < b.entraMin) return `A ${nome(para)} só recebe a partir de ${dolar(b.entraMin)}: menos do que isso perde-se.`;
  return '';
}
