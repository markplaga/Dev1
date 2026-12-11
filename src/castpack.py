#!/usr/bin/env python3
"""Packs painted characters into src/cast.js for the built-in cast.
Usage: castpack.py LIST DIR...
LIST has one line per character, in cast order: key, then the display name (key and name separated by a tab).
Each DIR may hold KEY.json (a character as the app saves it, textures as data URLs) and KEY-bg.webp (its background)."""
import sys, json, os, base64
STYLES = {'photo': 'Photorealistic', 'film3d': '3D animated film', 'clay': 'Claymation', 'storybook': 'Painted storybook', 'anime': 'Anime', 'comic': 'Comic book', 'paper': 'Paper cut-out', 'flat': 'Flat cartoon'}
def find(dirs, f):
    for d in dirs:
        p = os.path.join(d, f)
        if os.path.exists(p): return p
    raise SystemExit('missing ' + f)
lst, dirs, out = sys.argv[1], sys.argv[2:], []
for line in open(lst):
    if not line.strip(): continue
    key, name = line.rstrip('\n').split('\t')
    style = key.rsplit('-', 1)[1]; label = f'{name} · {STYLES[style]}'
    rig = json.load(open(find(dirs, key + '.json')))['rig']; rig['name'] = label[:40]
    bg = 'data:image/webp;base64,' + base64.b64encode(open(find(dirs, key + '-bg.webp'), 'rb').read()).decode()
    out.append({'key': key, 'name': label[:40], 'style': style, 'rig': rig, 'bg': bg})
here = os.path.dirname(os.path.abspath(__file__))
with open(os.path.join(here, 'cast.js'), 'w') as f:
    f.write('/* Painted cast: built by src/castpack.py; each character was painted by Spicy as a parts sheet and rigged by the app. */\n')
    f.write('const PAINTED = ' + json.dumps(out, separators=(',', ':')) + ';\n')
print(len(out), 'characters', os.path.getsize(os.path.join(here, 'cast.js')) // 1024, 'KB')
