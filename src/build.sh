#!/bin/sh
# Builds ../index.html from the three source files: one page, no server code.
cd "$(dirname "$0")" && python3 - <<'P'
src = open('engine.js').read() + open('app.js').read()
assert '</script' not in src
page = open('page.html').read().replace('/*ENGINE*/', open('engine.js').read()).replace('/*APP*/', open('app.js').read())
open('../index.html', 'w').write(page); print(len(page), 'bytes')
P
