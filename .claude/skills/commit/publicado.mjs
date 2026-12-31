#!/usr/bin/env node
// Espera que o site já dê a versão que está nesta pasta. Usa-o o /commit, depois do push.
//
//   node .claude/skills/commit/publicado.mjs [minutos]      (por omissão, 5)
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

process.chdir(execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim());
const SITIO = 'https://pedroiralmeida.github.io/futurescockpit/', FICHEIROS = ['js/main.js', 'sw.js'], prazo = (+process.argv[2] || 5) * 60000;
const versao = (t) => t.match(/^const VERSAO = '(?:futurescockpit-v)?([\d.]+)'/m)?.[1];
// O número no endereço salta a cópia que o GitHub guarda até dez minutos
const la = (f) => fetch(`${SITIO}${f}?v=${Date.now()}`, { cache: 'no-store', signal: AbortSignal.timeout(15000) }).then((r) => (r.ok ? r.text() : '')).then(versao, () => undefined);
const quero = versao(readFileSync('js/main.js', 'utf8')), t0 = Date.now(), segundos = () => Math.round((Date.now() - t0) / 1000);
let v;
do {
  v = await Promise.all(FICHEIROS.map(la));
  if (v.every((x) => x === quero)) { console.log(`No ar: ${quero} (ao fim de ${segundos()} s)`); process.exit(0); }
  await new Promise((r) => setTimeout(r, 5000));
} while (Date.now() - t0 < prazo);
console.log(`Passaram ${segundos()} s e o site ainda não dá a ${quero}: ${FICHEIROS.map((f, i) => `${f} ${v[i] || 'sem resposta'}`).join(', ')}. Ver em https://github.com/pedroiralmeida/futurescockpit/actions`);
process.exit(1);
