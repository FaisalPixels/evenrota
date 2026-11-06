#!/usr/bin/env python3
"""Build the unpublished static site from the reviewed Markdown drafts."""

import argparse
import html
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PAGES = {"privacy": "evenrota-privacy-policy.md", "support": "evenrota-support.md"}
LINK = re.compile(r"\[([^\]]+)\]\(([^\s)]+)\)")


def inline(value):
    parts, offset = [], 0
    for match in LINK.finditer(value):
        parts.append(emphasis(value[offset:match.start()]))
        label, url = match.groups()
        if not (url.startswith(("https://", "mailto:")) or url in ("privacy.html", "support.html")):
            raise ValueError(f"Unsupported link: {url}")
        parts.append(f'<a href="{html.escape(url, quote=True)}">{emphasis(label)}</a>')
        offset = match.end()
    parts.append(emphasis(value[offset:]))
    return "".join(parts)


def emphasis(value):
    escaped = html.escape(value)
    escaped = re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", escaped)
    return re.sub(r"`([^`]+)`", r"<code>\1</code>", escaped)


def slug(value):
    return re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-")


def render_markdown(source):
    source = source.replace("**[PUBLIC_SUPPORT_URL]**", "[Support](support.html)")
    source = source.replace("**[PUBLIC_PRIVACY_POLICY_URL]**", "[Privacy Policy](privacy.html)")
    source = source.replace("[EFFECTIVE_DATE]", "Not yet effective — publication draft")
    if re.search(r"\[[A-Z_]+\]", source):
        raise ValueError("Unresolved owner field in page source")
    blocks, contents, used = [], [], set()
    for block in re.split(r"\n\s*\n", source.strip()):
        lines = block.splitlines()
        if lines[0].startswith("# "):
            continue
        if lines[0].startswith(">"):
            if not all(line.startswith(">") for line in lines):
                raise ValueError("Mixed draft notice block")
            notice = " ".join(line.removeprefix("> ").removeprefix(">").strip() for line in lines)
            blocks.append(f'<aside class="note">{inline(notice)}</aside>')
            continue
        if lines[0].startswith("## ") and len(lines) == 1:
            title = lines[0][3:]
            identifier = slug(title)
            if identifier in used:
                raise ValueError(f"Duplicate heading: {title}")
            used.add(identifier)
            contents.append((identifier, title))
            blocks.append(f'<h2 id="{identifier}">{inline(title)}</h2>')
        elif lines[0].startswith("- "):
            items = []
            for line in lines:
                if line.startswith("- "):
                    items.append(line[2:])
                elif line.startswith("  "):
                    items[-1] += " " + line.strip()
                else:
                    raise ValueError("Unsupported list continuation")
            blocks.append("<ul>" + "".join(f"<li>{inline(item)}</li>" for item in items) + "</ul>")
        else:
            if any(line.startswith(("#", "```", "|", "<")) for line in lines):
                raise ValueError("Unsupported Markdown block")
            blocks.append(f'<p>{inline(" ".join(lines))}</p>')
    return "\n".join(blocks), contents


def stylesheet():
    tokens = json.loads((ROOT / "design/tokens.json").read_text())["color"]
    roles = ("home-canvas", "home-on-canvas", "home-highlight", "home-on-highlight",
             "canvas", "surface", "surface-2", "text", "muted", "line")
    def theme(mode):
        return ";".join(f"--{role}:{tokens[role]['$value'][mode]}" for role in roles)
    css = (ROOT / "scripts/public-site.css").read_text()
    return ":root{" + theme("light") + "}\n@media(prefers-color-scheme:dark){:root{" + theme("dark") + "}}\n" + css


def page(title, description, active, content):
    links = [("index", "Overview"), ("privacy", "Privacy"), ("support", "Support")]
    nav = ""
    for key, label in links:
        current = ' aria-current="page"' if key == active else ""
        nav += f'<a href="{key}.html"{current}>{label}</a>'
    return f'''<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="description" content="{html.escape(description, quote=True)}">
<title>{html.escape(title)} · Evenrota</title>
<style>{stylesheet()}</style>
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header><div class="wrap header-inner"><a class="wordmark" href="index.html">Evenrota<span>iPhone · Local-first</span></a>
<nav aria-label="Main navigation">{nav}</nav></div></header>
<div class="draft"><div class="wrap"><strong>Publication draft — not live.</strong> Prepared for review, not an announcement of app availability. Subscription features and this policy require final-release verification before publication.</div></div>
<main id="main" class="wrap" tabindex="-1">{content}</main>
<footer class="wrap"><div><strong>Evenrota</strong><p>Faisal Saeed Alqahtani<br><a href="mailto:Faisal1420h@outlook.com">Faisal1420h@outlook.com</a></p></div>
<div><a href="privacy.html">Privacy Policy</a><a href="support.html">Support</a><a href="#main">Back to top ↑</a></div></footer>
</body></html>
'''


def build(output):
    output.mkdir(parents=True, exist_ok=True)
    home = '''<section class="hero"><p class="eyebrow">Privacy &amp; support</p>
<h1>Your Rota.<br>Your device.<br>Your control.</h1>
<p class="lede">Clear information about your data, your subscription and getting help with Evenrota for iPhone.</p>
<div class="actions"><a class="button" href="support.html">Get support <span aria-hidden="true">↗</span></a><a class="secondary" href="privacy.html">Read our privacy draft <span aria-hidden="true">→</span></a></div></section>
<section class="cards" aria-label="Explore Evenrota information">
<a class="card" href="privacy.html"><span class="eyebrow">01 / Privacy</span><h2>Local-first.<br>Clearly explained.</h2><p>Where Department data lives, how backups work and what Apple handles.</p><span class="card-link">Read the policy <span aria-hidden="true">→</span></span></a>
<a class="card" href="support.html"><span class="eyebrow">02 / Support</span><h2>A little help.<br>Without your data.</h2><p>Backup guidance, Apple subscription help and a direct way to contact the developer.</p><span class="card-link">Find help <span aria-hidden="true">→</span></span></a></section>
<aside class="note"><strong>Keep personal information out of support requests.</strong><p>Use invented examples and redacted screenshots. Never send patient information, real Doctor lists, full backups or Apple Account credentials.</p></aside>'''
    (output / "index.html").write_text(page("Privacy & support", "Evenrota iPhone privacy and support publication draft.", "index", home))
    for key, filename in PAGES.items():
        rendered, contents = render_markdown((ROOT / "docs/research" / filename).read_text())
        title = "Privacy Policy" if key == "privacy" else "Support"
        intro = "Your information, explained." if key == "privacy" else "Help that respects your data."
        toc = "".join(f'<li><a href="#{identifier}">{html.escape(label)}</a></li>' for identifier, label in contents)
        content = f'''<section class="page-heading"><p class="eyebrow">Evenrota / {title}</p><h1>{title}</h1><p class="lede">{intro}</p></section>
<div class="document"><aside class="contents"><nav aria-label="On this page"><h2>On this page</h2><ul>{toc}</ul></nav></aside><article aria-label="{title}">{rendered}</article></div>'''
        (output / f"{key}.html").write_text(page(title, f"Evenrota iPhone {title.lower()} — publication draft.", key, content))
    (output / "robots.txt").write_text("User-agent: *\nDisallow: /\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=ROOT / "docs/site")
    build(parser.parse_args().output)
