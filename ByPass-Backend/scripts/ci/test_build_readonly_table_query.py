import json
import unittest
from unittest.mock import patch

from build_readonly_table_query import PlanError, build_plan


class ReadOnlyQueryPlanTests(unittest.TestCase):
    def setUp(self):
        self.queries = []

        def fake_query(project_ref, query):
            self.queries.append((project_ref, query))
            if "FROM pg_database" in query:
                return [{"database_name": "postgres"}]
            if "current_database()" in query and "information_schema" not in query:
                return [{"database_name": "postgres"}]
            if "has_table_privilege" in query:
                return [{"can_select": True}]
            return [{"column_name": "id"}, {"column_name": "display name"}]

        self.query_patch = patch(
            "build_readonly_table_query.run_readonly_query",
            side_effect=fake_query,
        )
        self.query_patch.start()
        self.addCleanup(self.query_patch.stop)

    def build(self, **overrides):
        values = {
            "project_ref": "a" * 20,
            "environment": "production",
            "database": "postgres",
            "schema": "public",
            "table": "drivers",
            "columns_json": json.dumps(["id", "display name"]),
            "row_limit": "50",
        }
        values.update(overrides)
        return build_plan(**values)

    def test_builds_quoted_bounded_select_after_live_metadata_validation(self):
        plan = self.build()
        self.assertEqual(
            plan["sql"],
            'SELECT "id", "display name" FROM "public"."drivers" LIMIT 50;',
        )
        self.assertEqual(plan["operation"], "SELECT")
        self.assertEqual(len(self.queries), 4)
        self.assertTrue(all(query_ref == "a" * 20 for query_ref, _ in self.queries))

    def test_rejects_database_not_in_live_catalog(self):
        with self.assertRaisesRegex(PlanError, "not currently available"):
            self.build(database="other")

    def test_rejects_table_or_column_not_in_live_catalog(self):
        with patch(
            "build_readonly_table_query.run_readonly_query",
            side_effect=[
                [{"database_name": "postgres"}],
                [{"database_name": "postgres"}],
                [],
            ],
        ):
            with self.assertRaisesRegex(PlanError, "base table"):
                self.build()

        with self.assertRaisesRegex(PlanError, "no longer available"):
            self.build(columns_json=json.dumps(["missing"]))

    def test_rejects_tables_without_live_select_permission(self):
        with patch(
            "build_readonly_table_query.run_readonly_query",
            side_effect=[
                [{"database_name": "postgres"}],
                [{"database_name": "postgres"}],
                [{"column_name": "id"}, {"column_name": "display name"}],
                [{"can_select": False}],
            ],
        ):
            with self.assertRaisesRegex(PlanError, "does not have SELECT permission"):
                self.build()

    def test_rejects_non_select_shaped_or_unbounded_inputs(self):
        with self.assertRaisesRegex(PlanError, "whole number"):
            self.build(row_limit="1; DELETE FROM drivers")
        with self.assertRaisesRegex(PlanError, "between 1 and 100"):
            self.build(row_limit="101")

    def test_metadata_queries_are_read_only(self):
        self.build()
        self.assertEqual(len(self.queries), 4)


if __name__ == "__main__":
    unittest.main()
