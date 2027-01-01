"""Check generated labels without requiring fonts, model weights or network access."""

import unittest
from collections import Counter
from datetime import date

from documents import DATES, FAMILIES, schedule


class DocumentTests(unittest.TestCase):
    def test_document_labels(self):
        families = Counter()
        for index in range(10000):
            doc = schedule(index)
            families[doc["family"]] += 1
            expected = []
            for row in doc["rows"]:
                if row["title"] == "New Year's Day":
                    self.assertEqual(doc["heading"], "Holiday Schedule")
                if not row["canceled"]:
                    expected.append({"date": row["date"], "title": row["title"]})
            self.assertTrue(expected)
            self.assertEqual(doc["events"], expected)
            self.assertEqual(
                len({(e["date"], e["title"]) for e in expected}), len(expected)
            )
        self.assertEqual(families, dict.fromkeys(FAMILIES, 2000))

    def test_printed_dates(self):
        for index in range(200):
            doc = schedule(index)
            for row in doc["rows"]:
                day = date.fromisoformat(row["date"])
                self.assertIn(str(day.year), doc["years"])
                formats = (*DATES, "%b %-d", "%a, %b %-d, %Y")
                self.assertIn(row["printed"], [day.strftime(fmt) for fmt in formats])
                if "–" in doc["years"]:
                    self.assertIn(day.strftime("%y"), row["printed"])
