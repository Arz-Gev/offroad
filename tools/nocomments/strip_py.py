import ast, io, sys, tokenize
write = '--write' in sys.argv
for f in [a for a in sys.argv[1:] if not a.startswith('--')]:
    raw = open(f, 'rb').read().decode('utf8'); crlf = '\r\n' in raw
    T = raw.replace('\r\n', '\n'); lines = T.split('\n'); cuts = {}
    for tok in tokenize.generate_tokens(io.StringIO(T).readline):
        if tok.type == tokenize.COMMENT:
            r, c = tok.start
            if r <= 2 and (tok.string.startswith('#!') or 'coding' in tok.string): continue
            cuts[r - 1] = c
    out = []
    for i, l in enumerate(lines):
        if i in cuts:
            head = l[:cuts[i]]
            if head.strip() == '':
                if out and out[-1].strip() == '' and i + 1 < len(lines) and lines[i + 1].strip() == '': pass
                continue
            l = head.rstrip()
        out.append(l)
    while out and out[0].strip() == '': out.pop(0)
    res = '\n'.join(out)
    res2 = []
    for l in res.split('\n'):
        if l.strip() == '' and res2 and res2[-1].strip() == '' : continue
        res2.append(l)
    res = '\n'.join(res2) if T.count('\n\n\n') == 0 else res
    assert ast.dump(ast.parse(T)) == ast.dump(ast.parse(res)), f + ': syntax tree changed'
    assert not any(t.type == tokenize.COMMENT for t in tokenize.generate_tokens(io.StringIO(res).readline)), f + ': comments left'
    print(f, len(T), '->', len(res), 'comments', len(cuts))
    if write and res != T: open(f, 'wb').write((res.replace('\n', '\r\n') if crlf else res).encode('utf8'))
