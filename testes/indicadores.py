"""Compara os indicadores da app com as contas de referência: talib.RSI e a soma acumulada de 2*taker_buy - volume."""
import json, subprocess, requests, numpy as np, talib, pathlib
AQUI = pathlib.Path(__file__).parent
mau = 0
for simbolo, tf in (("BTCUSDT", "15m"), ("SOLUSDT", "5m"), ("PEPEUSDT", "1h"), ("ENAUSDT", "15m")):
    k = requests.get("https://data-api.binance.vision/api/v3/klines", params={"symbol": simbolo, "interval": tf, "limit": 1000}, timeout=30).json()
    velas = [dict(t=x[0] // 1000, o=float(x[1]), h=float(x[2]), l=float(x[3]), c=float(x[4]), v=float(x[5]), vc=float(x[9])) for x in k]
    out = json.loads(subprocess.run(["node", str(AQUI / "indicadores.mjs")], input=json.dumps(velas), capture_output=True, text=True, check=True).stdout)
    c = np.array([v["c"] for v in velas]); vol = np.array([v["v"] for v in velas]); tk = np.array([v["vc"] for v in velas])
    for n in (14, 8, 21):
        ref = talib.RSI(c, timeperiod=n); meu = np.array([np.nan if x is None else x for x in out["rsi"][str(n)]], dtype=float)
        vivo = np.array([np.nan if x is None else x for x in out["vivo"][str(n)]], dtype=float)
        d, d2 = np.nanmax(np.abs(ref - meu)), np.nanmax(np.abs(ref - vivo)); igual = (np.isnan(ref) == np.isnan(meu)).all()
        ok = d < 1e-9 and d2 < 1e-9 and igual; mau += not ok
        print("  ok " if ok else "FALHOU", simbolo, tf, f"RSI {n}: diferença máxima {d:.1e}, vela a vela {d2:.1e}, último {meu[-1]:.2f}")
    bot = np.cumsum(2.0 * tk - vol); meu = np.array(out["cvd"], dtype=float); esc = max(1, np.abs(bot).max())
    ok = np.max(np.abs(bot - meu)) / esc < 1e-12; mau += not ok
    print("  ok " if ok else "FALHOU", simbolo, tf, f"CVD: diferença máxima {np.max(np.abs(bot-meu))/esc:.1e}, último {meu[-1]:.2f}")
    m = np.array(out["cvdAncora"], dtype=float); ok = np.max(np.abs((bot - bot[499]) - m)) / esc < 1e-12; mau += not ok
    print("  ok " if ok else "FALHOU", simbolo, tf, "CVD não muda de forma quando se carregam velas antigas")
    dia = np.array([v["t"] // 86400 for v in velas]); dd = 2 * tk - vol
    ref = np.concatenate([np.cumsum(dd[dia == x]) for x in np.unique(dia)]); ok = np.max(np.abs(ref - np.array(out["cvdDia"], dtype=float))) / esc < 1e-12; mau += not ok
    print("  ok " if ok else "FALHOU", simbolo, tf, "CVD a reiniciar todos os dias")
raise SystemExit(1 if mau else 0)
