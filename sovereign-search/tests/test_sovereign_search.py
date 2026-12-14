import unittest

from sovereign_search import (
    AdapterConsentRequired,
    AdapterRegistry,
    CrawlPolicy,
    LocalIndex,
    SearchDocument,
)


class FakeAdapter:
    name = "demo"
    privacy_notice = "Queries are sent to the demo provider; provider-side logging is outside local control."

    def search(self, query, limit=10):
        return []


class SovereignSearchTests(unittest.TestCase):
    def test_url_canonicalization_and_credentials_rejected(self):
        doc = SearchDocument("HTTPS://Example.COM:443/a#fragment", "Title", "body")
        self.assertEqual(doc.url, "https://example.com/a")
        with self.assertRaises(ValueError):
            SearchDocument("https://user:pass@example.com/", "Title", "body")

    def test_content_hash_is_stable(self):
        one = SearchDocument("https://example.com/a", "A", "same text", retrieved_at="2026-01-01T00:00:00+00:00")
        two = SearchDocument("https://example.com/b", "B", "same text", retrieved_at="2026-01-02T00:00:00+00:00")
        self.assertEqual(one.content_sha256, two.content_sha256)

    def test_crawler_is_allowlist_and_robots_gated(self):
        policy = CrawlPolicy(frozenset({"example.com"}), max_bytes=100)
        self.assertTrue(policy.admit("https://example.com/a", robots_allowed=True, content_length=50))
        self.assertFalse(policy.admit("https://other.example/a", robots_allowed=True))
        self.assertFalse(policy.admit("https://example.com/a", robots_allowed=False))
        self.assertFalse(policy.admit("https://example.com/a", robots_allowed=True, content_length=101))
        self.assertFalse(policy.admit("file:///etc/passwd", robots_allowed=True))

    def test_external_adapter_disabled_by_default(self):
        registry = AdapterRegistry()
        registry.register(FakeAdapter())
        with self.assertRaises(AdapterConsentRequired):
            registry.search("demo", "private query")
        with self.assertRaises(AdapterConsentRequired):
            registry.enable("demo", user_consented=False)
        registry.enable("demo", user_consented=True)
        self.assertEqual(registry.search("demo", "query"), [])

    def test_local_index_returns_citable_provenance(self):
        index = LocalIndex()
        try:
            doc = SearchDocument("https://example.com/search", "Sovereign indexing", "Local-first private indexing.")
            index.upsert(doc)
            hits = index.search("private")
            self.assertEqual(len(hits), 1)
            self.assertEqual(hits[0].url, doc.url)
            self.assertEqual(hits[0].content_sha256, doc.content_sha256)
            self.assertEqual(hits[0].source, "local-crawl")
        finally:
            index.close()


if __name__ == "__main__":
    unittest.main()
