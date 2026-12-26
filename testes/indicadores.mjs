import { rsi, Rsi, cvd } from '../js/indicadores.js';
import { readFileSync } from 'node:fs';
const v = JSON.parse(readFileSync(0, 'utf8')), c = v.map((x) => x.c), out = { rsi: {}, vivo: {} };
for (const n of [14, 8, 21]) {
  out.rsi[n] = rsi(c, n);
  // Como na app: carrega o histórico e depois cada vela vai mudando de preço até fechar
  const r = new Rsi(n).carregar(c.slice(0, 300));
  for (let i = 300; i < c.length; i++) { r.atualizar(c[i - 1]); r.novaVela(v[i].o); r.atualizar(v[i].h); r.atualizar(v[i].l); r.atualizar(c[i]); }
  out.vivo[n] = r.valores;
}
out.cvd = cvd(v); out.cvdAncora = cvd(v, { ancora: v[500].t }); out.cvdDia = cvd(v, { reinicio: 'dia' });
process.stdout.write(JSON.stringify(out));
