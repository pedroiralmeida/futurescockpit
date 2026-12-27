// Código QR de um texto, para passar uma ligação do ecrã do computador para a câmara do telemóvel. Segue a norma ISO/IEC 18004: texto
// em bytes, correção de erros baixa (L), versões 1 a 20 (até 858 letras).
const EC = [7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28]; // bytes de correção por bloco, em cada versão
const BLOCOS = [1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8];

const alinhas = (v) => (v > 1 ? Math.floor(v / 7) + 2 : 0);
function cabem(v) { // bytes que cabem numa versão, contando dados e correção
  const n = alinhas(v);
  return Math.floor(((16 * v + 128) * v + 64 - (n ? (25 * n - 10) * n - 55 : 0) - (v >= 7 ? 36 : 0)) / 8);
}
const deDados = (v) => cabem(v) - EC[v - 1] * BLOCOS[v - 1];

// ---------- Correção de erros (Reed-Solomon) ----------
function vezes(a, b) {
  let z = 0;
  for (let i = 7; i >= 0; i--) z = ((z << 1) ^ ((z >>> 7) * 0x11d)) ^ (((b >>> i) & 1) * a);
  return z;
}
function gerador(grau) {
  const g = new Array(grau).fill(0); g[grau - 1] = 1;
  for (let i = 0, r = 1; i < grau; i++, r = vezes(r, 2)) for (let j = 0; j < grau; j++) g[j] = vezes(g[j], r) ^ (g[j + 1] || 0);
  return g;
}
function resto(dados, g) {
  const r = new Array(g.length).fill(0);
  for (const b of dados) { const f = b ^ r.shift(); r.push(0); g.forEach((c, i) => { r[i] ^= vezes(c, f); }); }
  return r;
}

function codificar(texto) {
  const bytes = [...new TextEncoder().encode(texto)], cabeca = (v) => 4 + (v < 10 ? 8 : 16);
  let v = 1;
  while (v <= 20 && Math.ceil((cabeca(v) + bytes.length * 8) / 8) > deDados(v)) v++;
  if (v > 20) throw new Error('O texto é grande demais para um código QR.');
  const bits = [], por = (x, n) => { for (let i = n - 1; i >= 0; i--) bits.push((x >>> i) & 1); }, total = deDados(v) * 8;
  por(4, 4); por(bytes.length, cabeca(v) - 4); for (const b of bytes) por(b, 8);
  por(0, Math.min(4, total - bits.length)); por(0, (8 - (bits.length % 8)) % 8);
  for (let p = 0xec; bits.length < total; p ^= 0xec ^ 0x11) por(p, 8);
  const dados = []; for (let i = 0; i < bits.length; i += 8) dados.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  // Parte-se em blocos, junta-se a correção a cada um e intercalam-se
  const nb = BLOCOS[v - 1], ne = EC[v - 1], tudo = cabem(v), curtos = nb - (tudo % nb), curto = Math.floor(tudo / nb), g = gerador(ne), blocos = [];
  for (let i = 0, k = 0; i < nb; i++) {
    const d = dados.slice(k, k + curto - ne + (i < curtos ? 0 : 1)); k += d.length;
    const c = resto(d, g); if (i < curtos) d.push(null);
    blocos.push([...d, ...c]);
  }
  const fim = [];
  for (let i = 0; i < blocos[0].length; i++) for (const b of blocos) if (b[i] !== null) fim.push(b[i]);
  return { v, bytes: fim };
}

// ---------- Desenho ----------
const MASCARAS = [(x, y) => (x + y) % 2, (x, y) => y % 2, (x) => x % 3, (x, y) => (x + y) % 3, (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2,
  (x, y) => ((x * y) % 2) + ((x * y) % 3), (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2];

// Devolve uma matriz [linha][coluna] com 1 no que é escuro
export function qr(texto) {
  const { v, bytes } = codificar(texto), n = 17 + 4 * v;
  const m = Array.from({ length: n }, () => new Array(n).fill(0)), fixo = Array.from({ length: n }, () => new Array(n).fill(false));
  const por = (x, y, c) => { if (x >= 0 && y >= 0 && x < n && y < n) { m[y][x] = c ? 1 : 0; fixo[y][x] = true; } };
  for (let i = 0; i < n; i++) { por(6, i, i % 2 === 0); por(i, 6, i % 2 === 0); }
  for (const [cx, cy] of [[3, 3], [n - 4, 3], [3, n - 4]]) for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) { const d = Math.max(Math.abs(dx), Math.abs(dy)); por(cx + dx, cy + dy, d !== 2 && d !== 4); }
  const na = alinhas(v), passo = na > 1 ? Math.floor((v * 4 + na * 2 + 1) / (na * 2 - 2)) * 2 : 0, pos = na ? [6] : [];
  for (let p = n - 7; pos.length < na; p -= passo) pos.splice(1, 0, p);
  pos.forEach((x, i) => pos.forEach((y, j) => {
    if ((!i && !j) || (!i && j === na - 1) || (i === na - 1 && !j)) return; // aí estão os três quadrados grandes
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) por(x + dx, y + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }));
  const formato = (mascara) => {
    const d = (1 << 3) | mascara; let r = d;
    for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537);
    const b = ((d << 10) | r) ^ 0x5412, bit = (i) => (b >>> i) & 1;
    for (let i = 0; i <= 5; i++) por(8, i, bit(i));
    por(8, 7, bit(6)); por(8, 8, bit(7)); por(7, 8, bit(8));
    for (let i = 9; i < 15; i++) por(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) por(n - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) por(8, n - 15 + i, bit(i));
    por(8, n - 8, 1);
  };
  formato(0); // reserva o lugar
  if (v >= 7) {
    let r = v; for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1f25);
    const b = (v << 12) | r;
    for (let i = 0; i < 18; i++) { const c = (b >>> i) & 1, a = n - 11 + (i % 3), o = Math.floor(i / 3); por(a, o, c); por(o, a, c); }
  }
  // Os dados sobem e descem em colunas de duas, da direita para a esquerda
  let i = 0;
  for (let dir = n - 1; dir >= 1; dir -= 2) {
    if (dir === 6) dir = 5;
    for (let k = 0; k < n; k++) for (let j = 0; j < 2; j++) {
      const x = dir - j, y = ((dir + 1) & 2) === 0 ? n - 1 - k : k;
      if (!fixo[y][x] && i < bytes.length * 8) { m[y][x] = (bytes[i >>> 3] >>> (7 - (i & 7))) & 1; i++; }
    }
  }
  const trocar = (k) => { for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (!fixo[y][x] && MASCARAS[k](x, y) === 0) m[y][x] ^= 1; };
  // Fica a máscara que dá o desenho mais fácil de ler
  let melhor = 0, menos = Infinity;
  for (let k = 0; k < 8; k++) { trocar(k); formato(k); const p = defeitos(m, n); if (p < menos) { menos = p; melhor = k; } trocar(k); }
  trocar(melhor); formato(melhor);
  return m;
}
function defeitos(m, n) {
  let p = 0, escuros = 0;
  for (const linhas of [m, m[0].map((_, x) => m.map((l) => l[x]))]) for (const l of linhas) {
    for (let a = 0; a < n;) { let b = a; while (b < n && l[b] === l[a]) b++; if (b - a >= 5) p += b - a - 2; a = b; }
    const s = l.join(''); for (const alvo of ['10111010000', '00001011101']) for (let a = s.indexOf(alvo); a >= 0; a = s.indexOf(alvo, a + 1)) p += 40;
  }
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { escuros += m[y][x]; if (x && y && m[y][x] === m[y][x - 1] && m[y][x] === m[y - 1][x] && m[y][x] === m[y - 1][x - 1]) p += 3; }
  return p + Math.floor(Math.abs((escuros * 20) / (n * n) - 10)) * 10;
}

// O desenho em SVG, com a margem branca que as câmaras precisam
export function qrSvg(texto) {
  const m = qr(texto), n = m.length + 8;
  let d = '';
  m.forEach((l, y) => { for (let x = 0; x < l.length; x++) if (l[x]) { let f = x; while (l[f]) f++; d += `M${x + 4} ${y + 4}h${f - x}v1h${x - f}z`; x = f; } });
  return `<svg viewBox="0 0 ${n} ${n}" role="img" aria-label="Código QR" shape-rendering="crispEdges"><rect width="${n}" height="${n}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}
