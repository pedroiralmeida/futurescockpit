// Os programas das skills (.claude/skills): trazer o que há de novo sem perder nada (puxar.sh) e não publicar chaves, dados pessoais nem uma
// versão que não se instala (conferir.mjs). Cada caso corre num repositório descartável, com um "GitHub" a fingir ao lado.
import { spawnSync } from 'node:child_process';
import { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { certo, fim } from './base.mjs';

const SKILLS = join(dirname(fileURLToPath(import.meta.url)), '..', '.claude', 'skills'), T = mkdtempSync(join(tmpdir(), 'skills-'));
process.on('exit', () => rmSync(T, { recursive: true, force: true }));
const PUBLICO = 'noreply@anthropic.com', PESSOAL = 'alguem@example.org';
writeFileSync(join(T, 'config'), `[user]\n\tname = Alguém\n\temail = ${PESSOAL}\n[init]\n\tdefaultBranch = main\n[advice]\n\tdetachedHead = false\n`);
const env = { ...process.env, GIT_CONFIG_GLOBAL: join(T, 'config'), GIT_CONFIG_NOSYSTEM: '1', GIT_EDITOR: 'true', LC_ALL: 'C.UTF-8' };
for (const k of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE']) delete env[k];
const corre = (onde, ...c) => { const r = spawnSync(c[0], c.slice(1), { cwd: onde, env, encoding: 'utf8' }); return { rc: r.status, t: (r.stdout || '') + (r.stderr || '') }; };
const linha = (n, t) => (x) => x.replace(new RegExp(`^linha ${n}$`, 'm'), `linha ${n} ${t}`);

let casos = 0;
/** Um repositório com ficheiros, e outro dispositivo que já publicou uma mudança na linha 19 do f.txt (e o que se passar em 'remoto') */
function novo({ remoto = {}, atras = true } = {}) {
  const p = join(T, `caso${++casos}`), aqui = join(p, 'aqui'), outro = join(p, 'outro'); mkdirSync(p);
  const g = (onde) => (...a) => { const r = corre(onde, 'git', ...a); if (r.rc) throw new Error(`git ${a.join(' ')}: ${r.t}`); return r.t; };
  const e = (onde) => ({ git: g(onde), ler: (f) => readFileSync(join(onde, f), 'utf8'), ha: (f) => existsSync(join(onde, f)), apagar: (f) => rmSync(join(onde, f)),
    por(f, t) { mkdirSync(dirname(join(onde, f)), { recursive: true }); writeFileSync(join(onde, f), typeof t === 'function' ? t(this.ler(f)) : t); },
    gravar(m, quem = PUBLICO) { this.git('add', '-A'); this.git('-c', `user.email=${quem}`, 'commit', '-qm', m); } });
  g(p)('init', '-q', '--bare', 'github.git'); g(p)('clone', '-q', 'github.git', 'aqui');
  const a = { ...e(aqui), pasta: aqui, puxar: (...x) => corre(aqui, 'bash', join(SKILLS, 'pull/puxar.sh'), ...x), conferir: () => corre(aqui, 'node', join(SKILLS, 'commit/conferir.mjs')) };
  a.por('f.txt', Array.from({ length: 20 }, (_, i) => `linha ${i + 1}\n`).join('')); a.por('g.txt', 'g\n'); a.por('h.txt', 'h\n');
  a.por('js/main.js', "const VERSAO = '1.2.0';\n"); a.por('css/app.css', 'a{}\n'); a.por('fonts/letra.woff2', 'x\n');
  a.por('sw.js', "const VERSAO = 'futurescockpit-v1.2.0';\nconst FIXOS = 'futurescockpit-fixos-2';\nconst CODIGO = ['./', './js/main.js', './css/app.css', './fonts/letra.woff2'];\n");
  a.por('README.md', '# App\n\n## O que mudou na versão 1.2\n'); a.por('servidor/servidor.py', 'VERSAO = "1.5"\n'); a.por('servidor/LEIA-ME.md', 'esta é a 1.5\n');
  a.por('servidor/instalar.sh', 'install "$ORIGEM"/servidor/{servidor}.py\n'); a.por('dados/desbloqueios.json', '[]\n');
  a.gravar('base'); a.git('push', '-q', 'origin', 'main');
  if (atras) {
    g(p)('clone', '-q', 'github.git', 'outro'); const b = e(outro); b.por('f.txt', linha(19, 'REMOTO'));
    for (const [f, t] of Object.entries(remoto)) b.por(f, t);
    b.gravar('de outro dispositivo'); b.git('push', '-q', 'origin', 'main');
  }
  return a;
}
const estado = (a) => a.git('status', '--short').trimEnd(), stash = (a) => a.git('stash', 'list').trim();

// ---------- puxar.sh ----------
{
  const a = novo({ atras: false }), r = a.puxar(); certo('em dia: não faz nada', r.rc === 0 && /Já está em dia/.test(r.t), r.t); certo('  e não há nada para continuar', a.puxar('--continuar').rc === 2);
}
{ // O programa de onde isto veio desfazia aqui o commit que ainda não tinha seguido, e dizia que tinha corrido bem
  const a = novo(); a.por('f.txt', linha(2, 'COMMIT')); a.gravar('meu'); a.por('f.txt', linha(10, 'POR GRAVAR')); const r = a.puxar(), t = a.ler('f.txt');
  certo('um commit por enviar, uma mudança por gravar e o que chegou, no mesmo ficheiro: ficam os três', r.rc === 0 && ['2 COMMIT', '10 POR GRAVAR', '19 REMOTO'].every((x) => t.includes(`linha ${x}\n`)), r.t + t);
  certo('  e por gravar só está o que estava', a.git('diff', '-U0').split('\n').filter((l) => /^[-+]linha/.test(l)).join() === '-linha 10,+linha 10 POR GRAVAR', a.git('diff'));
  certo('  sem deixar nada no stash', !stash(a)); certo('  e o commit volta a ser assinado sem o email de quem está na máquina', a.git('log', '-1', '--format=%ce').trim() === PUBLICO, a.git('log', '-1', '--format=%ce'));
}
{
  const a = novo(); a.por('f.txt', linha(10, 'POR GRAVAR')); a.git('add', 'f.txt'); a.por('novo.txt', 'n\n'); a.git('add', 'novo.txt'); a.por('solto.txt', 's\n'); a.apagar('g.txt'); const r = a.puxar();
  certo('o que já estava no índice, os ficheiros novos e os apagados continuam assim', r.rc === 0 && a.ler('f.txt').includes('linha 10 POR GRAVAR') && a.ler('f.txt').includes('linha 19 REMOTO') && a.ha('novo.txt') && a.ha('solto.txt') && !a.ha('g.txt') && !stash(a), r.t + estado(a));
}
{
  const a = novo(); a.apagar('g.txt'); a.por('f.txt', linha(10, 'POR GRAVAR')); const antes = estado(a); a.git('remote', 'set-url', 'origin', join(T, 'nao-existe.git')); const r = a.puxar();
  certo('sem rede, não se mexe em nada', r.rc === 2 && estado(a) === antes && !stash(a), r.t + estado(a));
}
{
  const a = novo(); a.por('f.txt', linha(19, 'MEU')); a.gravar('meu'); a.por('h.txt', 'por gravar\n'); const r = a.puxar();
  certo('um commit que choca: para, e diz em que ficheiro', r.rc === 1 && /CONFLITO/.test(r.t) && /f\.txt/.test(r.t), r.t); certo('  e enquanto não se resolver não recomeça', a.puxar().rc === 1 && /<<<<<<</.test(a.ler('f.txt')));
  certo('  nem se continua com as marcas do conflito lá dentro', a.puxar('--continuar').rc === 1 && /<<<<<<</.test(a.ler('f.txt')));
  a.por('f.txt', (t) => t.replace(/^(?:<{7}|={7}|>{7}).*\n/gm, '')); const s = a.puxar('--continuar'); certo('  resolvido, continua e fica em dia', s.rc === 0 && /Trazido: 1 commits/.test(s.t) && a.puxar().rc === 0, s.t);
  certo('  assinado sem o email de quem está na máquina', a.git('log', '-1', '--format=%ae %ce').trim() === `${PUBLICO} ${PUBLICO}`, a.git('log', '-1', '--format=%ae %ce'));
  certo('  e o que estava por gravar volta sozinho', a.ler('h.txt') === 'por gravar\n' && estado(a) === ' M h.txt' && !stash(a), estado(a) + stash(a));
}
{
  const a = novo(); a.por('f.txt', linha(19, 'POR GRAVAR')); a.por('h.txt', 'mais\n'); const r = a.puxar();
  certo('o que está por gravar choca: para, com os dois lados à vista', r.rc === 1 && /REMOTO/.test(a.ler('f.txt')) && /POR GRAVAR/.test(a.ler('f.txt')) && a.ler('h.txt') === 'mais\n', r.t); certo('  e há uma cópia do que estava', /autostash/.test(stash(a)));
  a.git('reset', '-q'); const c = a.conferir(); certo('  e um conflito esquecido não se publica', c.rc === 1 && /f\.txt:\d+: ficou um conflito por resolver/.test(c.t), c.t); certo('  e a cópia esquecida no stash lembra-se', /AVISO: ficou uma cópia/.test(a.puxar().t));
}
{
  const a = novo({ remoto: { 'solto.txt': 'do outro\n' } }); a.por('solto.txt', 'meu\n'); a.por('h.txt', 'mais\n'); const r = a.puxar();
  certo('um ficheiro novo que também chegou: não se passa por cima do meu', r.rc === 2 && a.ler('solto.txt') === 'meu\n' && a.ler('h.txt') === 'mais\n' && !stash(a), r.t + estado(a));
}
{
  const a = novo(); a.por('f.txt', linha(2, 'COMMIT')); a.gravar('meu'); a.por('h.txt', 'por gravar\n'); const gancho = join(a.pasta, '.git/hooks/post-checkout'); writeFileSync(gancho, '#!/bin/sh\nkill -9 $PPID\n'); chmodSync(gancho, 0o755);
  a.puxar(); rmSync(gancho); certo('a máquina vai abaixo a meio: na vez seguinte dá por isso', a.ler('h.txt') === 'h\n' && a.puxar().rc === 1, estado(a));
  a.git('rebase', '--abort'); certo('  e desistindo volta tudo', a.ler('h.txt') === 'por gravar\n' && a.ler('f.txt').includes('linha 2 COMMIT') && !stash(a), estado(a));
}
{
  const a = novo({ remoto: { 'CLAUDE.md': 'regras\n', 'js/main.js': "const VERSAO = '1.3.0';\n" } }), antes = a.git('rev-parse', 'HEAD'), r = a.puxar('--ver');
  certo('--ver só mostra o que viria', r.rc === 0 && /de outro dispositivo/.test(r.t) && a.git('rev-parse', 'HEAD') === antes, r.t);
  const s = a.puxar(); certo('ao trazer, diz a versão nova e manda reler o CLAUDE.md', /App: 1\.2\.0 -> 1\.3\.0/.test(s.t) && /CLAUDE\.md mudou/.test(s.t), s.t);
}
{
  const a = novo(); a.git('checkout', '-q', '--detach'); certo('fora de um ramo, não faz nada', a.puxar().rc === 2); a.git('checkout', '-q', '-b', 'experiencia'); certo('num ramo que só há aqui, também não', a.puxar().rc === 0);
}

// ---------- conferir.mjs ----------
// As chaves a fingir fazem-se aqui: escritas por extenso, este ficheiro não passava na própria prova
const hex = (n) => '0x' + 'a1'.repeat(n / 2), base64 = 'Ab1/'.repeat(21) + 'Ab==', confere = (muda, op = {}) => { const a = novo({ atras: false, ...op }); muda(a); return a.conferir(); };
const passa = (nome, muda) => { const r = confere(muda); certo(nome, r.rc === 0 && !/AVISO|BLOQUEIO/.test(r.t), r.t); }, avisa = (nome, quer, muda) => { const r = confere(muda); certo(nome, r.rc === 0 && quer.test(r.t), r.t); };
const trava = (nome, quer, muda, op) => { const r = confere(muda, op); certo(nome, r.rc === 1 && quer.test(r.t), r.t); return r; };
const subir = (a, v) => { a.por('js/main.js', `const VERSAO = '${v}';\n`); a.por('sw.js', (t) => t.replace('v1.2.0', `v${v}`)); };

passa('sem nada por enviar, passa', () => {}); passa('uma nota no README não pede versão nova', (a) => a.por('README.md', (t) => t + 'mais\n'));
trava('a app mudou e a versão não', /a app mudou e a versão continua na 1\.2\.0/, (a) => a.por('css/app.css', 'b{}\n')); trava('  nem se já estiver num commit', /a app mudou/, (a) => { a.por('css/app.css', 'b{}\n'); a.gravar('x'); });
trava('  nem com um número menor', /a app mudou/, (a) => { a.por('css/app.css', 'b{}\n'); subir(a, '1.1.9'); }); passa('com um número maior passa, e a 1.10 vem depois da 1.2', (a) => { a.por('css/app.css', 'b{}\n'); subir(a, '1.10.0'); a.por('README.md', (t) => t + '\n## O que mudou na versão 1.10\n'); });
avisa('uma versão nova que o README não conta', /falta dizer o que mudou na versão 1\.3/, (a) => subir(a, '1.3.0')); trava('uma letra nova com o mesmo número em FIXOS', /FIXOS/, (a) => { a.por('fonts/letra.woff2', 'y\n'); subir(a, '1.2.1'); });
trava('um ficheiro do servidor que o instalador não leva', /não instala o novo\.py/, (a) => a.por('servidor/novo.py', 'x = 1\n')); trava('  ou um que leva e já não existe', /já não existe/, (a) => a.por('servidor/instalar.sh', 'install "$ORIGEM"/servidor/{servidor,velho}.py\n'));
avisa('o servidor muda sem subir a versão', /a versão não subiu/, (a) => a.por('servidor/servidor.py', (t) => t + 'x = 1\n')); avisa('  e a 1.10 é menos do que a 1.5', /a versão não subiu \(1\.10\)/, (a) => a.por('servidor/servidor.py', 'VERSAO = "1.10"\n'));
trava('um ficheiro que se corria e deixou de se poder correr', /correr\.sh: deixou de se poder correr/, (a) => { a.por('correr.sh', 'echo\n'); chmodSync(join(a.pasta, 'correr.sh'), 0o755); a.gravar('x'); a.git('push', '-q', 'origin', 'main'); chmodSync(join(a.pasta, 'correr.sh'), 0o644); a.gravar('y'); });
trava('com commits por trazer, primeiro traz-se', /puxar\.sh/, (a) => a.git('fetch', '-q'), { atras: true });

for (const [nome, chave] of [['a chave de uma wallet', hex(64)], ['a chave da Kraken', base64], ['um token do GitHub', 'ghp_' + 'a1B2'.repeat(9)], ['uma senha', `senha = "${'x9K_'.repeat(8)}"`], ['uma chave privada', '-----BEGIN EC ' + 'PRIVATE KEY-----'], ['o endereço do Tailscale', 'https://casa.tail12ab' + 'cd.ts.net']]) {
  const r = trava(`não passa ${nome}`, /BLOQUEIO  notas\.md:2: parece/, (a) => a.por('notas.md', `x\n${chave}\n`)); certo('  e não se escreve qual é', !r.t.includes(chave), r.t);
}
trava('nem num commit por enviar que outro já apagou', /js\/x\.js:1: parece a chave/, (a) => { a.por('js/x.js', hex(64)); a.gravar('x'); a.apagar('js/x.js'); a.gravar('y'); });
trava('um commit com o email de quem está na máquina', /leva um email que ainda não é público/, (a) => { a.por('README.md', 'x\n'); a.gravar('x', PESSOAL); });
trava('um ficheiro com os dados de quem usa a app', /servidor\/dados\.json: é um ficheiro de quem usa/, (a) => a.por('servidor/dados.json', '{}\n')); trava('  também o dos desbloqueios que o servidor grava', /de quem usa/, (a) => a.por('desbloqueios.json', '{}\n')); passa('  mas o das datas é do projeto', (a) => a.por('dados/desbloqueios.json', '[1]\n'));
avisa('um email', /notas\.md:1: tem um email/, (a) => a.por('notas.md', 'fala com alguem@' + 'gmail.com\n')); avisa('um endereço de rede privada', /rede privada/, (a) => a.por('notas.md', 'está em 100.101' + '.2.3\n')); avisa('uma imagem', /é uma imagem/, (a) => a.por('imagens/x.png', 'x'));
passa('código normal não dá avisos', (a) => a.por('notas.md', "const token = await pedirToken(); senha = secrets.token_urlsafe(24)\nimport x from 'https://cdn.jsdelivr.net/npm/react@18.3.1'\nsha256:" + 'ab12'.repeat(16) + '\nversão 1.10.4 de 10.1\n'));

fim();
