// Se a app não abrir (um ficheiro que não chegou, uma versão com um erro), não pode ficar um ecrã vazio com posições abertas. Este ficheiro corre
// antes dos outros e não precisa de nenhum: volta a tentar uma vez, recua para a versão que funcionava (ver sw.js) e, se nem assim, mostra as
// posições que há e o que se pode fazer. main.js avisa que abriu com data-pronta.
(() => {
  const DEMORA = 25000, CORRETORAS = { kraken: ['Kraken', 'https://pro.kraken.com/'], bitstamp: ['Bitstamp', 'https://www.bitstamp.net/'], hyperliquid: ['Hyperliquid', 'https://app.hyperliquid.xyz/portfolio'], lighter: ['Lighter', 'https://app.lighter.xyz/'], okx: ['OKX', 'https://my.okx.com/'], aster: ['Aster', 'https://www.asterdex.com/'] };
  const pronta = () => document.documentElement.dataset.pronta === '1', sw = () => navigator.serviceWorker && navigator.serviceWorker.controller;
  const ler = (k) => { try { return JSON.parse(localStorage.getItem(k)) || {}; } catch { return {}; } };
  const nota = (k, v) => { try { if (v !== undefined) sessionStorage.setItem(k, v); return sessionStorage.getItem(k); } catch { return 'nao da'; } }; // sem sítio onde anotar, não se recarrega sozinha: podia ser para sempre
  const el = (tag, texto, pai) => { const e = document.createElement(tag); if (texto) e.textContent = texto; if (pai) pai.append(e); return e; };
  let tratado = false;

  const perguntar = (o) => new Promise((ok) => { const c = new MessageChannel(); c.port1.onmessage = (e) => ok(e.data); setTimeout(ok, 3000, ''); sw().postMessage(o, [c.port2]); });
  async function falhou(motivo) {
    if (tratado || pronta()) return;
    tratado = true; console.error('A app não abriu:', motivo);
    // A primeira vez pode ter sido só a rede. Sem a app guardada e sem rede, recarregar deixava o ecrã de erro do browser.
    if (!nota('fc.arranque') && (sw() || navigator.onLine)) { nota('fc.arranque', '1'); return setTimeout(() => location.reload(), 1200); }
    if (sw() && nota('fc.arranque') === '1') {
      const r = await perguntar(nota('fc.outra') ? 'recuar mesmo' : 'recuar');
      if (r === 'outra') { nota('fc.outra', '1'); return location.reload(); } // entretanto entrou outra versão, talvez a que corrige esta: experimenta-se
      if (r === 'sim') { nota('fc.arranque', '2'); return location.reload(); }
    }
    mostrar(motivo);
  }

  // Apaga só os ficheiros da app que o browser guardou, e vai buscá-los outra vez. Nas posições e nas ligações não se mexe.
  async function reparar() {
    try { for (const k of await caches.keys()) if (k.startsWith('futurescockpit-')) await caches.delete(k); } catch { /* este browser não guarda */ }
    try { for (const r of await navigator.serviceWorker.getRegistrations()) if (r.scope === new URL('./', location.href).href) await r.unregister(); } catch { /* idem */ }
    const fs = [...document.querySelectorAll('link[rel=modulepreload], link[rel=stylesheet], script[src]')].map((x) => x.href || x.src);
    await Promise.all([location.pathname, ...fs].map((u) => fetch(u, { cache: 'reload' }).catch(() => {})));
    location.reload();
  }

  function mostrar(motivo) {
    if (document.getElementById('avaria')) return;
    const estado = ler('futurescockpit.estado.v1'), sim = estado.sim || {}, local = ler('futurescockpit.local.v1'), real = local.modo === 'real' && local.servidor && local.servidor.url;
    const ps = Object.values(sim.posicoes || {}).filter((p) => p && p.estado === 'aberta' && p.moeda), n = (x) => Number(x).toLocaleString('pt-PT', { maximumSignificantDigits: 8 });
    const d = el('div', '', document.body); d.id = 'avaria'; d.setAttribute('role', 'alertdialog');
    const c = el('div', '', d); el('h2', motivo === 'demora' ? 'A app está a demorar a abrir' : 'A app não abriu', c);
    el('p', motivo === 'demora' ? 'A ligação pode estar lenta. Assim que chegar tudo, isto desaparece.' : navigator.onLine ? 'Não chegou tudo, ou há um erro nesta versão. O que tens guardado não se perdeu.' : 'Estás sem internet, e faltam ficheiros da app neste dispositivo. O que tens guardado não se perdeu.', c);
    if (real) {
      el('p', 'As posições verdadeiras estão nas corretoras, com os stops que lá ficaram postos. Podes vê-las e fechá-las no site delas:', c);
      const l = el('p', '', c), ids = estado.prefs && Array.isArray(estado.prefs.ativas) ? estado.prefs.ativas : [];
      ids.filter((id) => CORRETORAS[id]).forEach((id, i) => { if (i) l.append(', '); const a = el('a', CORRETORAS[id][0], l); a.href = CORRETORAS[id][1]; a.target = '_blank'; a.rel = 'noopener'; a.className = 'ligacao'; });
    } else if (ps.length) {
      el('p', 'Posições abertas na conta simulada. Quando a app abrir, vê o que aconteceu entretanto e conta os stops e os alvos.', c);
      const l = el('ul', '', c);
      for (const p of ps) { const li = el('li', '', l); el('b', p.moeda, li); li.append(` ${p.lado === 'long' ? 'Long' : 'Short'} na ${(CORRETORAS[p.corretora] || [p.corretora])[0]}`); el('small', `Aberto a ${n(p.entrada)}${p.stop ? `. Stop a ${n(p.stop)}` : '. Sem stop'}${p.alvo ? `. Alvo a ${n(p.alvo)}` : ''}`, li); }
    }
    const b = el('button', 'Tentar outra vez', c); b.className = 'cta'; b.onclick = () => { nota('fc.arranque', ''); location.reload(); };
    if (navigator.onLine && motivo !== 'demora') { const r = el('button', 'Ir buscar a app outra vez', c); r.className = 'simples'; r.onclick = () => { r.disabled = true; r.textContent = 'A ir buscar…'; nota('fc.arranque', ''); reparar(); }; }
  }

  // Um ficheiro que não chega (ou um que ele pede) dá erro no próprio <script>. Um erro no código chega aqui sem alvo, mas também chegam os de
  // coisas que não são da app (extensões do browser): só contam os dela, e se ao fim de uns segundos não tiver mesmo aberto.
  const nosso = (f) => String(f || '').startsWith(new URL('./', location.href).href);
  addEventListener('error', (e) => { if (e.target !== window) { if (e.target.tagName === 'SCRIPT') falhou(e.target.src); } else if (nosso(e.filename)) setTimeout(falhou, 4000, e.message); }, true);
  setTimeout(() => { if (!pronta() && !tratado) mostrar('demora'); }, DEMORA);
  new MutationObserver((_, o) => { if (!pronta()) return; o.disconnect(); nota('fc.arranque', ''); nota('fc.outra', ''); const a = document.getElementById('avaria'); if (a) a.remove(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-pronta'] });
})();
