#!/bin/sh
# Builds ../index.html from the source files: one page, no server code. cast.js (the painted cast) is optional.
cd "$(dirname "$0")" && python3 - <<'P'
import os
cast = open('cast.js').read() if os.path.exists('cast.js') else 'const PAINTED = [];\n'
src = open('engine.js').read() + cast + open('app.js').read()
assert '</script' not in src
page = open('page.html').read().replace('/*ENGINE*/', open('engine.js').read()).replace('/*APP*/', cast + open('app.js').read())
open('../index.html', 'w').write(page); print(len(page), 'bytes')
P
