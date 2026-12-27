#!/usr/bin/env python3
"""Génère dist/stickman-elementaire.html : le jeu complet en un seul fichier."""
import pathlib, re
root = pathlib.Path(__file__).resolve().parent.parent
def module(name):
    s = (root / 'src' / name).read_text()
    s = re.sub(r"^import .*$\n", "", s, flags=re.M)
    s = re.sub(r"^export (const|let|var|function|class) ", r"\1 ", s, flags=re.M)
    return s
render = module('render.js')
render = re.sub(r"\bBLAST\b", "BLAST_R", render)
render = re.sub(r"\bclamp\b", "clampR", render)
inp = re.sub(r"\bclamp\b", "clampI", module('input.js'))
assets = module('assets-da1.js') if (root/'src'/'assets-da1.js').exists() else ''
decor = module('assets-decor.js') if (root/'src'/'assets-decor.js').exists() else ''
js = "\n".join([module('elements.js'), inp, module('interactions.js'), assets, decor,
                module('journal.js'), module('perf.js'), render,
                re.sub(r'\bclamp\b', 'clampA', module('audio.js')), module('game.js')])
html = (root / 'index.html').read_text()
css = (root / 'styles.css').read_text()
html = html.replace('<link rel="stylesheet" href="styles.css">', f"<style>\n{css}\n</style>")
html = html.replace('<script type="module" src="src/game.js"></script>',
                    f'<script type="module">\n{js}\n</script>')
out = root / 'dist' / 'stickman-elementaire.html'
out.parent.mkdir(exist_ok=True)
out.write_text(html)
print(out, len(html), 'octets')
