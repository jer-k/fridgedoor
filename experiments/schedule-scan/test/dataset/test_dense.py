"""Check the training distribution, date conventions and target selection."""

import unittest
from collections import Counter
from datetime import date

import dense


class DenseTests(unittest.TestCase):
    def test_mix_and_labels(self):
        self.assertEqual(
            Counter(dense.FAMILIES),
            {
                "dense": 2500,
                "school": 2000,
                "sports": 2000,
                "names": 1500,
                "columns": 1000,
                "photo": 1000,
            },
        )
        for index in range(10000):
            doc = dense.schedule(index)
            events = doc["events"]
            if doc["layout"] == "dense":
                self.assertTrue(15 <= len(events) <= 30)
            if doc["layout"] == "school":
                self.assertEqual(
                    doc["years"], events[0]["date"][:4] + "–" + events[-1]["date"][:4]
                )
            expected = [
                (r["date"], r["title"]) for r in doc["rows"] if not r["canceled"]
            ]
            self.assertEqual([(r["date"], r["title"]) for r in events], expected)
            self.assertEqual(len(set(expected)), len(expected))

    def test_printed_dates(self):
        for i in range(0, 10000, 37):
            doc = dense.schedule(i)
            for row in doc["rows"]:
                start = date.fromisoformat(row["date"])
                self.assertIn(str(start.year), doc["years"])
                printed = row["printed"].split(" – ")[0]
                self.assertIn(
                    printed,
                    [
                        start.strftime(fmt)
                        for fmt in (
                            dense.SCHOOL_DATES
                            if doc["layout"] == "school"
                            else dense.DATES
                        )
                    ],
                )
