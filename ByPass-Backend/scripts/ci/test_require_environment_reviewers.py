import unittest

from require_environment_reviewers import has_required_reviewers


class RequiredReviewerTests(unittest.TestCase):
    def test_requires_at_least_one_reviewer_rule(self):
        config = {
            "protection_rules": [
                {"type": "required_reviewers", "reviewers": [{"type": "User"}]}
            ]
        }
        self.assertTrue(has_required_reviewers(config))

    def test_fails_when_no_reviewer_rule_exists(self):
        self.assertFalse(has_required_reviewers({"protection_rules": []}))

    def test_fails_when_reviewer_list_is_empty(self):
        config = {
            "protection_rules": [
                {"type": "required_reviewers", "reviewers": []}
            ]
        }
        self.assertFalse(has_required_reviewers(config))

    def test_ignores_other_protection_rules(self):
        config = {
            "protection_rules": [{"type": "wait_timer", "wait_timer": 10}]
        }
        self.assertFalse(has_required_reviewers(config))

    def test_rejects_malformed_environment_data(self):
        self.assertFalse(has_required_reviewers(None))
        self.assertFalse(has_required_reviewers({"protection_rules": {}}))


if __name__ == "__main__":
    unittest.main()
