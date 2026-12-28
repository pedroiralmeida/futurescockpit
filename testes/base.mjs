// O mínimo de browser que os módulos precisam para correr em Node
globalThis.localStorage = { d: {}, getItem(k) { return this.d[k] ?? null; }, setItem(k, v) { this.d[k] = String(v); }, removeItem(k) { delete this.d[k]; } };
// Quem ouve o quê na janela, para as provas poderem fazer de conta que aconteceu: ouvem.storage({ key, newValue })
export const ouvem = {}; globalThis.addEventListener = (nome, f) => { ouvem[nome] = f; };
let n = 0, maus = 0;
export function certo(nome, ok, extra = '') { n++; if (!ok) maus++; console.log(ok ? '  ok ' : 'FALHOU', nome, ok ? '' : extra); }
export const perto = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(a), Math.abs(b));
export const fim = () => { console.log(`${n - maus}/${n} certos`); process.exitCode = maus ? 1 : 0; };
