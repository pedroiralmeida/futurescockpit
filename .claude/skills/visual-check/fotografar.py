#!/usr/bin/env python3
"""Abre a app num Chrome a sério, fotografa os ecrãs que se pedirem e mede o que as regras do visual (CLAUDE.md) mandam. Usa-o o /visual-check.

    venv/bin/python .claude/skills/visual-check/fotografar.py [pc|tel] [ecrã…] [opções] [https://… para ver o que está publicado]

    ecrãs       grafico indicadores quentes alta posicoes resultados bot saldos conta (por omissão, todos)
    --posicoes  com posições, um trade fechado e dinheiro a fingir
    --moeda SOL --tf 4h --largura 360
    --tocar S   depois de abrir o ecrã, carrega no seletor S (pode repetir-se, pela ordem)
    --js E      corre a expressão E na página e escreve o que ela der (pode repetir-se)

Os preços são os verdadeiros. As fotografias ficam em FOTOS (por omissão, /tmp/futurescockpit). Sai com 1 se houver erros na consola ou medidas fora das regras.
"""
import argparse, json, os, sys
RAIZ = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))
sys.path.insert(0, os.path.join(RAIZ, 'testes', 'ecra'))
ECRAS = ['grafico', 'indicadores', 'quentes', 'alta', 'posicoes', 'resultados', 'bot', 'saldos', 'conta']
a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
a.add_argument('que', nargs='*'); a.add_argument('--posicoes', action='store_true'); a.add_argument('--moeda', default='BTC'); a.add_argument('--tf', default='15m')
a.add_argument('--largura', type=int); a.add_argument('--tocar', action='append', default=[]); a.add_argument('--js', action='append', default=[])
A = a.parse_args(); quais = [q for q in A.que if q in ECRAS] or ECRAS
if maus := [q for q in A.que if q not in ECRAS + ['pc', 'tel'] and not q.startswith('http')]: a.error(f'não conheço: {", ".join(maus)}')
import base
from base import FOTOS, correr, ok, posicao
from bolsas import Bolsas
base.REDE += ('Failed to fetch',)  # uma bolsa que não responde a esta máquina não é um erro do visual

# O que se vê mesmo, e está fora das regras: a sair do ecrã pela direita, ou pequeno demais para um dedo
MEDIDAS = """movel => {
  const visto = (e) => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width && r.height && s.visibility === 'visible' && +s.opacity > .05 && r.bottom > 0 && r.top < innerHeight && r.left < innerWidth; };
  const desliza = (e) => { for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) if (/auto|scroll|hidden|clip/.test(getComputedStyle(p).overflowX)) return true; return false; };
  const nome = (e) => (e.getAttribute('aria-label') || e.innerText || e.title || e.className || e.tagName).toString().trim().split('\\n')[0].slice(0, 30);
  const m = { largo: document.documentElement.scrollWidth - innerWidth, fora: [], pequenos: [] };
  for (const e of document.querySelectorAll('body *')) { if (!visto(e)) continue; const r = e.getBoundingClientRect(); if (r.right > innerWidth + 1 && !desliza(e)) m.fora.push(`${nome(e)} (+${Math.round(r.right - innerWidth)})`); }
  // Conta onde o dedo acerta, e não o que se vê: um botão pequeno pode ter uma margem à volta, e uma caixa de escolher tem o nome dela. As ligações no meio de um texto ficam de fora
  const acerta = (e, x, y) => { const t = document.elementFromPoint(x, y); return !!t && (t === e || e.contains(t) || t.closest('label')?.control === e); };
  if (movel) for (const e of document.querySelectorAll('button, a[href], select, input:not([type=hidden])')) {
    if (!visto(e) || getComputedStyle(e).display === 'inline') continue;
    const r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2; if (!acerta(e, x, y)) continue; // está por baixo de outra coisa
    let alto = 1; for (const s of [-1, 1]) for (let d = 1; d <= 24; d++) { const v = y + s * d; if (v < 0 || v >= innerHeight) { alto += 24 - d; break; } if (!acerta(e, x, v)) break; alto++; }
    if (alto < 39) m.pequenos.push(`${nome(e)} (${alto})`);
  }
  return m; }"""

def semear(s, px):
    from time import time
    t = int(time() * 1000); ps = [posicao('a1', A.moeda, 'long', 'hyperliquid', 3, 500, px * .99, t, stop=px * .96, alvo=px * 1.04), posicao('a2', A.moeda, 'short', 'kraken', 5, 300, px * .995, t, stop=px * 1.03)]
    fim = {**posicao('h1', A.moeda, 'long', 'kraken', 3, 400, px * .97, t, horas=9), 'estado': 'fechada', 'qtd': 0, 'saida': px * .985, 'fechada': t - 6 * 3600000, 'motivo': 'fechada por ti', 'realizado': 6}
    s['sim']['posicoes'] = {p['id']: p for p in [*ps, fim]}

async def prova(e, p, url):
    await e.abrir(p, url, moeda=A.moeda, tf=A.tf, antes=Bolsas().ligar, largura=A.largura)
    if A.posicoes: await e.semear(semear)
    for q in quais:
        if q == 'conta': await e.toque('.ver-conta:visible' if e.movel else '#abrir-conta', 700)
        else: await e.ir(q, 2500)
        for s in A.tocar: await e.toque(s, 700)
        for x in A.js: print(f'  {x[:60]} =', json.dumps(await e.pg.evaluate(x), ensure_ascii=False)[:1500])
        await e.foto(q); m = await e.pg.evaluate(MEDIDAS, e.movel); print(f'  {q}: {os.path.join(FOTOS, f"{q}-{e.nome}.png")}')
        ok(f'{e.nome}: {q} cabe na largura do ecrã', m['largo'] <= 0 and not m['fora'], (m['largo'], m['fora'][:8]))
        if e.movel: ok(f'{e.nome}: {q}, botões com 40 px de altura', not m['pequenos'], ', '.join(m['pequenos'][:14]))
    await e.fechar()
correr(prova)
