#!/usr/bin/env python3
"""Regenerates the Cookbook tab's HTML from cookbook.md with pandoc.

usage: docgen/build_cookbook.py [client|client-dev]

The HTML replaces the `_cookbook_content` template literal on the first line
of app/public/<client>/libs/ui/cookbook.js.
"""
import os
import re
import subprocess
import sys

root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
client = sys.argv[1] if len(sys.argv) > 1 else 'client'

md = os.path.join(root, 'docgen', 'cookbook.md')
js = os.path.join(root, 'app', 'public', client, 'libs', 'ui', 'cookbook.js')

html = subprocess.run(
    ['pandoc', '-f', 'markdown-auto_identifiers', '-t', 'html', md],
    check=True, capture_output=True, text=True).stdout

html = re.sub(r'<!--.*?-->', '', html, flags=re.S)
html = ' '.join(html.split())
# the HTML is inlined in a JS template literal
html = html.replace('\\', '\\\\').replace('`', '\\`').replace('${', '\\${')

with open(js) as f:
    lines = f.read().split('\n')

assert lines[0].startswith('const _cookbook_content = `')
lines[0] = 'const _cookbook_content = `' + html + '`;'

with open(js, 'w') as f:
    f.write('\n'.join(lines))
