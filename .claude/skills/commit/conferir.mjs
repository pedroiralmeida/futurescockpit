#!/usr/bin/env node
// Confere o que vai seguir para o GitHub antes de seguir: o repositório é público, e o que lá entra uma vez já não se tira. Usa-o o /commit.
//
//   node .claude/skills/commit/conferir.mjs
//
// Vê os ficheiros por gravar e os commits por enviar. BLOQUEIO: assim não se publica (sai com 1). AVISO: é para ver um a um.
// De uma chave diz só onde está, nunca o valor. As provas estão em testes/skills.test.mjs.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { basename } from 'node:path';

const git = (...a) => execFileSync('git', ['-c', 'core.quotePath=false', ...a], { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] });
const linhas = (t) => t.split('\n').filter(Boolean);
process.chdir(git('rev-parse', '--show-toplevel').trim());
const ler = (f) => (existsSync(f) ? readFileSync(f, 'utf8') : ''), publicado = (f) => { try { return git('show', `origin/main:${f}`); } catch { return ''; } };
const bloqueios = new Set(), avisos = new Set();
if (+git('rev-list', '--count', 'HEAD..origin/main')) bloqueios.add('há commits no GitHub que ainda não estão aqui: primeiro .claude/skills/pull/puxar.sh');

// ---------- O que se vai publicar ----------
const novos = linhas(git('ls-files', '--others', '--exclude-standard')), commits = linhas(git('rev-list', 'origin/main..HEAD'));
const mudados = [...new Set([...linhas(git('diff', '--name-only', 'origin/main')), ...novos])];
// Todas as linhas acrescentadas: também as de um commit por enviar que outro a seguir já apagou, porque vão as duas
function* acrescentadas() {
  for (const t of [git('log', '-p', '-U0', '--format=', '--no-color', '--no-ext-diff', 'origin/main..HEAD'), git('diff', '-U0', '--no-color', '--no-ext-diff', 'HEAD')]) {
    let f = '', n = 0;
    for (const l of t.split('\n')) {
      if (l.startsWith('+++ ')) f = l.slice(4).replace(/^b\//, '').trim();
      else if (l.startsWith('@@')) n = +l.match(/\+(\d+)/)[1];
      else if (l.startsWith('+')) yield [f, n++, l.slice(1)];
    }
  }
  for (const f of novos) { const t = readFileSync(f); if (!t.includes(0)) for (const [i, l] of t.toString('utf8').split('\n').entries()) yield [f, i + 1, l]; }
}

// ---------- Chaves e dados pessoais ----------
const CHAVES = [
  ['a chave privada de uma wallet', /\b0x[0-9a-f]{64}\b/i],
  ['uma chave da Kraken', /(?<![A-Za-z0-9+/])[A-Za-z0-9+/]{86}==/],
  ['um token do GitHub', /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})/],
  ['uma chave privada', /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----/],
  ['uma senha ou uma chave', /(?:senha|password|secret|segredo|token|api_?key|chave|private_?key)["'\]]*\s*[:=]\s*["'`]?(?=[A-Za-z0-9+/_-]*\d)(?=[A-Za-z0-9+/_-]*[A-Za-z])[A-Za-z0-9+/_-]{20,}/i],
  ['o endereço do servidor na rede privada', /\b[a-z0-9-]+\.(?:tail[0-9a-f]{4,}|[a-z]+-[a-z]+)\.ts\.net\b/],
];
const PESSOAIS = [
  ['um email', /(?<![\w.+-])(?!git@|noreply@)[\w.+-]+@(?!example\.)[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}\b/i],
  ['um endereço de rede privada', /(?<![\d.])(?:10\.\d+|192\.168|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7]))\.\d+\.\d+(?![\d.])/],
  ['a pasta de uma pessoa', /\/(?:home|Users)\/[a-z][\w-]*\//i],
  ['um endereço de wallet (ou de um contrato)', /\b0x[0-9a-f]{40}\b/i],
];
for (const [f, n, l] of acrescentadas()) {
  for (const [o, r] of CHAVES) if (r.test(l)) bloqueios.add(`${f}:${n}: parece ${o}`);
  for (const [o, r] of PESSOAIS) if (r.test(l)) avisos.add(`${f}:${n}: tem ${o}`);
  if (/^(?:<{7}|>{7})(?: |$)/.test(l)) bloqueios.add(`${f}:${n}: ficou um conflito por resolver`);
}
// O que o servidor grava, e o ficheiro que se sincroniza entre dispositivos: chaves, posições e saldos de quem usa a app
const DE_QUEM_USA = /^(?:dados|bot|aster-a-fingir|pares|retiradas|futurescockpit)\.(?:json|bak)$|^desbloqueios\.bak$|^\.env|\.(?:pem|key|p12|log|bak)$/;
for (const f of mudados.filter(existsSync)) {
  if (DE_QUEM_USA.test(basename(f)) || (basename(f) === 'desbloqueios.json' && f !== 'dados/desbloqueios.json')) bloqueios.add(`${f}: é um ficheiro de quem usa a app, não do projeto`);
  else if (/\.(?:png|jpe?g|webp|gif)$/i.test(f)) avisos.add(`${f}: é uma imagem. Vê se não mostra saldos, posições nem endereços`);
}
// Um commit leva o email de quem o fez, e isso não se vê no diff
const conhecidos = new Set(linhas(git('log', '--format=%ae%n%ce', 'origin/main')));
for (const c of commits) if (linhas(git('log', '-1', '--format=%ae%n%ce', c)).some((e) => !conhecidos.has(e))) bloqueios.add(`commit ${c.slice(0, 7)}: leva um email que ainda não é público. Refazê-lo com a identidade do costume`);

// Quem reescreve um ficheiro inteiro tira-lhe a permissão de correr, e os comandos do CLAUDE.md deixam de funcionar (aconteceu ao testes/correr.sh)
for (const l of linhas(git('diff', '--summary', 'origin/main'))) { const f = l.match(/^ mode change 100755 => 100644 (.+)$/)?.[1]; if (f) bloqueios.add(`${f}: deixou de se poder correr. Resolve-se com chmod +x ${f}`); }

// ---------- Versões ----------
const versao = (t) => t.match(/^const VERSAO = '(?:futurescockpit-v)?([\d.]+)'/m)?.[1] || '', fixos = (t) => +t.match(/futurescockpit-fixos-(\d+)/)?.[1] || 0;
const maior = (a, b) => { const [x, y] = [a, b].map((v) => v.split('.').map(Number)); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
const sw = ler('sw.js'), daApp = new Set(['sw.js', ...[...sw.matchAll(/'\.\/([^']+)'/g)].map((m) => m[1])]), v = versao(ler('js/main.js'));
if (mudados.some((f) => daApp.has(f))) {
  const la = versao(publicado('js/main.js'));
  if (!maior(v, la)) bloqueios.add(`a app mudou e a versão continua na ${v} (no ar está a ${la}): sem um número maior, os dispositivos ficam com a antiga`);
  else if (!ler('README.md').includes(`versão ${v.split('.').slice(0, 2).join('.')}`)) avisos.add(`README.md: falta dizer o que mudou na versão ${v.split('.').slice(0, 2).join('.')}`);
}
if (mudados.some((f) => /^(?:fonts|icons|js\/vendor)\//.test(f)) && fixos(sw) <= fixos(publicado('sw.js'))) bloqueios.add('sw.js: mudou a letra, um ícone ou uma biblioteca, e o número em FIXOS é o mesmo');
const doServidor = (t) => t.match(/^VERSAO = "([\d.]+)"/m)?.[1] || '', s = doServidor(ler('servidor/servidor.py'));
// A app compara as versões do servidor como números: a 1.10 ficava antes da 1.5
if (mudados.some((f) => /^servidor\/[^/]+\.py$/.test(f)) && !(+s > +doServidor(publicado('servidor/servidor.py')))) avisos.add(`servidor/servidor.py: o servidor mudou e a versão não subiu (${s}). Se a app conta com isto, tem de subir`);
if (s && !ler('servidor/LEIA-ME.md').includes(`esta é a ${s}`)) avisos.add(`servidor/LEIA-ME.md: a versão que lá diz não é a do servidor (${s})`);
const instala = ler('servidor/instalar.sh').match(/servidor\/\{([^}]+)\}\.py/)?.[1].split(',') || [];
if (instala.length) {
  const ha = readdirSync('servidor').filter((x) => x.endsWith('.py')).map((x) => x.slice(0, -3));
  for (const f of ha) if (!instala.includes(f)) bloqueios.add(`servidor/instalar.sh: não instala o ${f}.py, e o servidor não arranca sem ele`);
  for (const f of instala) if (!ha.includes(f)) bloqueios.add(`servidor/instalar.sh: quer instalar o ${f}.py, que já não existe`);
}

for (const a of avisos) console.log(`AVISO     ${a}`);
for (const b of bloqueios) console.log(`BLOQUEIO  ${b}`);
console.log(bloqueios.size ? 'Assim não se publica.' : `Pode seguir: ${mudados.length} ficheiros e ${commits.length} commits por enviar, sem chaves${avisos.size ? '. Vê os avisos' : ' nem dados pessoais'}.`);
process.exit(bloqueios.size ? 1 : 0);
