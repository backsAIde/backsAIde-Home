"""Makes the handbooks (PDF) from handbuch.de.md and handbuch.en.md. Usage: python docs/handbuch/bauen.py <folder> <browser.exe>"""
import base64, json, pathlib, re, subprocess, sys, tempfile
import markdown

here = pathlib.Path(__file__).parent
root = here.parent.parent
out = pathlib.Path(sys.argv[1]); out.mkdir(parents=True, exist_ok=True)
version = json.loads((root / 'package.json').read_text('utf8'))['version']
logo = base64.b64encode((root / 'packages/ui/public/logo-hell.svg').read_bytes()).decode()
CSS = '''@page { size: A4; margin: 20mm 20mm 18mm; @bottom-right { content: counter(page); font: 9pt "Segoe UI", sans-serif; color: #666; } }
body { font: 10.5pt/1.55 "Segoe UI", "Noto Sans", sans-serif; color: #1c1c20; }
.logo { width: 62mm; margin: 40mm 0 14mm; } h1 { font-size: 27pt; margin: 0 0 4mm; } .v { font-size: 9.5pt; color: #55555f; }
.toc { break-before: page; } .toc .toc { break-before: auto; } .toc ul { list-style: none; padding: 0; } .toc li { margin: 1.6mm 0; } .toc ul ul { display: none; } .toc a { color: inherit; text-decoration: none; }
.text { break-before: page; } h2 { font-size: 17pt; margin: 10mm 0 3mm; break-after: avoid; } h3 { font-size: 12.5pt; margin: 6mm 0 1.5mm; break-after: avoid; }
p, li { orphans: 3; widows: 3; } li { margin: 1mm 0; } code { font: 9.5pt Consolas, monospace; background: #f1f1f4; padding: .3mm 1.2mm; border-radius: 1mm; overflow-wrap: anywhere; }
table { border-collapse: collapse; width: 100%; margin: 3mm 0; } th, td { text-align: left; padding: 1.8mm 3mm 1.8mm 0; border-bottom: .3mm solid #dcdce2; vertical-align: top; } tr { break-inside: avoid; }
strong { font-weight: 650; }'''
for lang, name, contents in (('de', 'Handbuch', 'Inhalt'), ('en', 'Handbook', 'Contents')):
    text = (here / f'handbuch.{lang}.md').read_text('utf8')
    title, sub, body = re.match(r'# (.+?)\n+(.+?)\n+(.*)', text, re.S).groups()
    md = markdown.Markdown(extensions=['tables', 'toc', 'sane_lists'])
    html = md.convert(body)
    page = f'<!doctype html><html lang="{lang}"><meta charset="utf-8"><title>{title}</title><style>{CSS}</style><img class="logo" alt="backsAIde Home" src="data:image/svg+xml;base64,{logo}"><h1>{title}</h1><p class="v">Version {version} · {sub}</p><div class="toc"><h2>{contents}</h2>{md.toc}</div><div class="text">{html}</div></html>'
    with tempfile.TemporaryDirectory() as t:
        f = pathlib.Path(t) / 'h.html'; f.write_text(page, 'utf8')
        pdf = out / f'backsAIde-Home-{version}-{name}.pdf'
        subprocess.run([sys.argv[2], '--headless=new', '--disable-gpu', '--no-first-run', f'--user-data-dir={t}/profil', '--no-pdf-header-footer', '--generate-pdf-document-outline', f'--print-to-pdf={pdf}', f.as_uri()], check=True, capture_output=True, timeout=90)
        print(pdf.name, pdf.stat().st_size)
