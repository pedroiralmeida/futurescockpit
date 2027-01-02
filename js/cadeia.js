// Quanto USDC e USDT tem um endereço, lido diretamente das redes (é informação pública), e ver se um endereço está bem escrito.
// Só se carrega quando é preciso.
const REDES = {
  arbitrum: { nome: 'Arbitrum', nos: ['https://arb1.arbitrum.io/rpc', 'https://arbitrum-one-rpc.publicnode.com'], USDC: ['0xaf88d065e77c8cC2239327C5EDb3A432268e5831', 6], USDT: ['0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9', 6] },
  ethereum: { nome: 'Ethereum', nos: ['https://ethereum-rpc.publicnode.com'], USDC: ['0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', 6], USDT: ['0xdAC17F958D2ee523a2206206994597C13D831ec7', 6] },
  base: { nome: 'Base', nos: ['https://mainnet.base.org', 'https://base-rpc.publicnode.com'], USDC: ['0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', 6], USDT: ['0xfde4C96c8593536E31F229EA8f37b2ADa2699bb2', 6] },
  bnb: { nome: 'BNB Chain', nos: ['https://bsc-dataseed.bnbchain.org', 'https://bsc-rpc.publicnode.com'], USDC: ['0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d', 18], USDT: ['0x55d398326f99059fF775485246999027B3197955', 18] },
};

async function perguntar(nos, contrato, endereco) {
  let erro;
  for (const no of nos) {
    try {
      const r = await fetch(no, { method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(9000),
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_call', params: [{ to: contrato, data: `0x70a08231${endereco.slice(2).toLowerCase().padStart(64, '0')}` }, 'latest'] }) }); // balanceOf(endereço)
      const j = await r.json();
      if (!/^0x[0-9a-f]+$/i.test(j.result || '')) throw new Error(j.error?.message || 'sem resposta');
      return BigInt(j.result);
    } catch (e) { erro = e; }
  }
  throw erro;
}

// { arbitrum: { USDC, USDT }, … } só com as redes onde há alguma coisa, e as que não responderam em falhas
export async function saldosDe(endereco) {
  const saldos = {}, falhas = [];
  await Promise.all(Object.entries(REDES).map(async ([rede, x]) => {
    try {
      const [USDC, USDT] = await Promise.all(['USDC', 'USDT'].map(async (m) => Number(await perguntar(x.nos, x[m][0], endereco)) / 10 ** x[m][1]));
      if (USDC > 0.005 || USDT > 0.005) saldos[rede] = { USDC, USDT };
    } catch { falhas.push(rede); }
  }));
  return { saldos, falhas };
}
// O que se fica a saber de uma wallet depois de a ler. antes: o que já se sabia. De uma rede que não respondeu fica o que lá havia: um zero parecia dinheiro que
// tinha desaparecido. falhas: os nomes das que não responderam.
export function juntarLeitura(antes, { saldos, falhas }) {
  const redes = { ...saldos, ...Object.fromEntries(falhas.filter((r) => antes?.redes[r]).map((r) => [r, antes.redes[r]])) };
  const soma = (m) => Object.values(redes).reduce((s, x) => s + x[m], 0);
  return { USDC: soma('USDC'), USDT: soma('USDT'), arbitrum: redes.arbitrum, redes, falhas: falhas.map((r) => REDES[r].nome) };
}

// ---------- Endereços ----------
// Um endereço traz uma verificação nas maiúsculas e minúsculas (EIP-55), que apanha uma letra trocada. Faz-se com o Keccak-256.
const M = (1n << 64n) - 1n, roda = (x, n) => ((x << BigInt(n)) | (x >> BigInt(64 - n))) & M;
const RODAR = [0, 1, 62, 28, 27, 36, 44, 6, 55, 20, 3, 10, 43, 25, 39, 41, 45, 15, 21, 8, 18, 2, 61, 56, 14];
const VOLTAS = [0x1n, 0x8082n, 0x800000000000808an, 0x8000000080008000n, 0x808bn, 0x80000001n, 0x8000000080008081n, 0x8000000000008009n, 0x8an, 0x88n, 0x80008009n, 0x8000000an, 0x8000808bn, 0x800000000000008bn, 0x8000000000008089n, 0x8000000000008003n, 0x8000000000008002n, 0x8000000000000080n, 0x800an, 0x800000008000000an, 0x8000000080008081n, 0x8000000000008080n, 0x80000001n, 0x8000000080008008n];
export function keccak256(texto) {
  const b = [...new TextEncoder().encode(texto)], taxa = 136, a = Array(25).fill(0n);
  b.push(1); while (b.length % taxa) b.push(0); b[b.length - 1] |= 0x80;
  for (let i = 0; i < b.length; i += taxa) {
    for (let j = 0; j < taxa; j++) a[j >> 3] ^= BigInt(b[i + j]) << BigInt(8 * (j % 8));
    for (const rc of VOLTAS) {
      const c = [0, 1, 2, 3, 4].map((x) => a[x] ^ a[x + 5] ^ a[x + 10] ^ a[x + 15] ^ a[x + 20]);
      for (let k = 0; k < 25; k++) a[k] ^= c[(k + 4) % 5] ^ roda(c[(k % 5 + 1) % 5], 1);
      const t = Array(25);
      for (let x = 0; x < 5; x++) for (let y = 0; y < 5; y++) t[y + 5 * ((2 * x + 3 * y) % 5)] = roda(a[x + 5 * y], RODAR[x + 5 * y]);
      for (let k = 0; k < 25; k++) { const y = k - (k % 5); a[k] = t[k] ^ (~t[y + ((k + 1) % 5)] & M & t[y + ((k + 2) % 5)]); }
      a[0] ^= rc;
    }
  }
  let h = '';
  for (let i = 0; i < 32; i++) h += Number((a[i >> 3] >> BigInt(8 * (i % 8))) & 255n).toString(16).padStart(2, '0');
  return h;
}
// O endereço com as maiúsculas certas, ou null se estiver mal escrito
export function enderecoCerto(texto) {
  const a = texto.trim();
  if (!/^0x[0-9a-fA-F]{40}$/.test(a)) return null;
  const s = a.slice(2), m = s.toLowerCase(), h = keccak256(m), certo = [...m].map((c, i) => (parseInt(h[i], 16) >= 8 ? c.toUpperCase() : c)).join('');
  return s === m || s === s.toUpperCase() || s === certo ? `0x${certo}` : null;
}
