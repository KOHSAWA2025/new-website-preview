#!/usr/bin/env python3
"""Builds public/atlas/models.js and scenes.json from the Instrument Atlas project (MIT, Di Hu).
Keeps only the model types the public demonstration uses, and removes maker and model names,
because the demonstration shows representative equipment. Usage: build-atlas.py <instrument-atlas/app>"""
import json, re, sys, pathlib
src = pathlib.Path(sys.argv[1]); out = pathlib.Path(__file__).resolve().parent.parent / 'public/atlas'
specs = {s['twin_id']: s for s in json.loads((src/'data/twins.json').read_text())['specs']}
used, flows = {'generic_box'}, []
for name in ('assay', 'open_bench', 'analytical'):
    w = json.loads((src/f'data/worlds/{name}.json').read_text()); ids = [s['id'] for s in w['stations']]; st = []
    for i, s in enumerate(w['stations']):
        sp = specs[s['id']]; used.add(sp['archetype'])
        f = dict(sp.get('features') or {}); f.update(s.get('features') or {})
        if s['id'] == w['mover']: f['stations'] = False if sp['archetype'] == 'six_axis_arm' else 'none'
        for k, v in list(f.items()):
            if v == 'lidded': f[k] = 'plate'
        c = dict(sp.get('colors') or {}); c['accent'] = '#1b7f5c'
        st.append({'spec': {'twin_id': f'{name}-{i}', 'archetype': sp['archetype'], 'dims_mm': sp['dims_mm'], 'features': f, 'colors': c},
                   'x': s['x'], 'z': s['z'], 'ry': s.get('ry', 0), 'dock': (s.get('dock') or {}).get('at'), 'mover': s['id'] == w['mover']})
    flows.append({'key': name, 'view': w['view'], 'stations': st,
                  'steps': [{'station': ids.index(x['station']), 'seconds': x['seconds'], 'plate': x.get('plate', True)} for x in w['steps']]})
parts = re.split(r'(?m)^(?=/\* ---- \w+ ---- \*/$)', (src/'js/twins.js').read_text())
head = ("/*! Adapted from Autonomous Lab Instruments, (c) 2026 Di Hu, MIT License (see LICENSE.txt). "
        "Changes by Os' LAB: unused model types and maker names removed. Drawings, not simulations. */\n")
keep = [p for p in parts[1:] if re.match(r'/\* ---- (\w+)', p)[1] in used | {'kit', 'view'}]
(out/'models.js').write_text(head + ''.join(keep))
(out/'scenes.json').write_text(json.dumps(flows, separators=(',', ':')))
print(sorted(used), (out/'models.js').stat().st_size)
