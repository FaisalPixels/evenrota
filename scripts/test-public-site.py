#!/usr/bin/env python3
"""Focused source/output checks for the unpublished static site."""

import importlib.util
import sys
import tempfile
import unittest
from html.parser import HTMLParser
from pathlib import Path

sys.dont_write_bytecode = True
SPEC = importlib.util.spec_from_file_location("site_builder", Path(__file__).with_name("build-public-site.py"))
BUILDER = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(BUILDER)


class Document(HTMLParser):
    def __init__(self, source):
        super().__init__()
        self.links, self.ids, self.tags, self.text, self.metas = [], [], [], [], []
        self.feed(source)

    def handle_starttag(self, tag, attrs):
        values = dict(attrs)
        self.tags.append(tag)
        if "id" in values:
            self.ids.append(values["id"])
        if tag == "a":
            self.links.append(values.get("href", ""))
        if tag == "meta":
            self.metas.append(values)

    def handle_data(self, data):
        self.text.append(data)


class PublicSiteTests(unittest.TestCase):
    def test_generated_output_matches_sources(self):
        with tempfile.TemporaryDirectory() as directory:
            target = Path(directory)
            BUILDER.build(target)
            for path in target.iterdir():
                with self.subTest(path=path.name):
                    self.assertEqual(path.read_bytes(), (BUILDER.ROOT / "docs/site" / path.name).read_bytes())

    def test_navigation_and_no_runtime_dependencies(self):
        folder = BUILDER.ROOT / "docs/site"
        for path in folder.glob("*.html"):
            with self.subTest(path=path.name):
                source = path.read_text()
                doc = Document(source)
                self.assertEqual(doc.tags.count("h1"), 1)
                self.assertEqual(len(doc.ids), len(set(doc.ids)))
                self.assertFalse(set(doc.tags) & {"script", "iframe", "img", "link", "form"})
                self.assertNotRegex(source, r"(?i)@import|url\(")
                self.assertIn({"name": "robots", "content": "noindex, nofollow"}, doc.metas)
                self.assertIn("Publication draft — not live.", "".join(doc.text))
                self.assertIn("mailto:Faisal1420h@outlook.com", doc.links)
                for href in doc.links:
                    if href.startswith(("https://", "mailto:")):
                        continue
                    file, _, fragment = href.partition("#")
                    destination = folder / file if file else path
                    self.assertTrue(destination.is_file(), href)
                    if fragment:
                        self.assertIn(fragment, Document(destination.read_text()).ids)
                self.assertNotRegex(source, r"\[(?:PUBLIC_[A-Z_]+|EFFECTIVE_DATE)\]")

    def test_draft_warnings_and_unresolved_date_remain_visible(self):
        folder = BUILDER.ROOT / "docs/site"
        support = " ".join(Document((folder / "support.html").read_text()).text)
        privacy = " ".join(Document((folder / "privacy.html").read_text()).text)
        self.assertIn("planned release features, not integrated app features yet", support)
        self.assertIn("approve the support-data practices", privacy)
        self.assertIn("Not yet effective — publication draft", privacy)
        self.assertIn("Disallow: /", (folder / "robots.txt").read_text())

    def test_renderer_escapes_text_and_rejects_unsafe_links(self):
        self.assertEqual(BUILDER.inline("A & B < C"), "A &amp; B &lt; C")
        with self.assertRaises(ValueError):
            BUILDER.inline("[unsafe](javascript:alert)")
        with self.assertRaises(ValueError):
            BUILDER.render_markdown("[UNRESOLVED_OWNER_FIELD]")


if __name__ == "__main__":
    unittest.main()
