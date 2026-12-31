# Um GitHub a fingir, para as provas da sincronização: só o que a app usa dele. Não é uma prova.
import base64, hashlib, json, re

TOKEN, REPO = 'github_pat_TESTE' + '0' * 60, 'alguem/dados'
bs = lambda t: t if isinstance(t, bytes) else t.encode() # o que está guardado, em bytes
sha = lambda t: hashlib.sha1(bs(t)).hexdigest()
CAB = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': 'ETag'}

class GitHub:
    """O que a app usa da API do GitHub: ler e gravar um ficheiro num ramo, e criar esse ramo"""
    def __init__(self): self.ramos, self.trees, self.commits, self.log = {'main': {'forja-dados.json': '{"forja":1}'}}, {}, {}, []; self.publico = self.cai = self.grande = False
    async def __call__(self, rota):
        r = rota.request; u, m = r.url.split('api.github.com')[1], r.method
        async def da(st, j=None, h={}): await rota.fulfill(status=st, headers={**CAB, **h}, json=j if j is not None else {})
        if m == 'OPTIONS': return await rota.fulfill(status=204, headers=CAB)
        if self.cai: return await rota.abort()
        if r.headers.get('authorization') != 'Bearer ' + TOKEN: return await da(401)
        if not u.startswith('/repos/' + REPO): return await da(404)
        c, corpo = u[len('/repos/' + REPO):], r.post_data_json if r.post_data else None; self.log.append((m, c.split('?')[0]))
        if c == '': return await da(200, {'private': not self.publico, 'default_branch': 'main'})
        if c == '/git/trees': s = sha(json.dumps(corpo)); self.trees[s] = corpo['tree'][0]['content']; return await da(201, {'sha': s})
        if c == '/git/commits': s = sha('c' + corpo['tree']); self.commits[s] = self.trees[corpo['tree']]; return await da(201, {'sha': s})
        if c == '/git/refs':
            n = corpo['ref'].replace('refs/heads/', '')
            if n in self.ramos: return await da(422, {'message': 'Reference already exists'})
            self.ramos[n] = {'futurescockpit.json': self.commits[corpo['sha']]}; return await da(201, {'ref': corpo['ref']})
        if c.startswith('/git/blobs/'):
            t = next((t for f in self.ramos.values() for t in f.values() if sha(t) == c.split('/')[-1]), None)
            return await (da(200, {'content': base64.b64encode(bs(t)).decode(), 'encoding': 'base64'}) if t else da(404))
        x = re.match(r'/contents/([^?]+)(?:\?ref=(\w+))?$', c); f, ref = x[1], x[2] or (corpo or {}).get('branch') or 'main'
        if ref not in self.ramos: return await da(404, {'message': 'No commit found for the ref'})
        R = self.ramos[ref]
        if m == 'GET':
            if f not in R: return await da(404)
            t = R[f]; e = f'"{sha(t)}"'
            if r.headers.get('if-none-match') == e: return await rota.fulfill(status=304, headers={**CAB, 'etag': e})
            return await da(200, {'sha': sha(t), 'size': len(t), 'encoding': 'none' if self.grande else 'base64', 'content': '' if self.grande else base64.encodebytes(bs(t)).decode()}, {'etag': e})
        if f in R and corpo.get('sha') != sha(R[f]): return await da(409, {'message': 'does not match'})
        R[f] = base64.b64decode(corpo['content']); await da(200, {'content': {'sha': sha(R[f])}, 'commit': {'sha': 'x'}})
