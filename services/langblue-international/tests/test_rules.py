import os
import sys
import unittest

os.environ.setdefault("SUPABASE_URL", "https://example.supabase.co")
os.environ.setdefault("SUPABASE_SERVICE_ROLE_KEY", "test-service-role-key")
os.environ.setdefault("langBlueIntelP_token", "test-telegram-token")
os.environ.setdefault("TELEGRAM_WEBHOOK_SECRET", "test-webhook-secret")
os.environ.setdefault("LANGBLUE_ADMIN_SECRET", "test-admin-secret")
os.environ.setdefault("PUBLIC_BASE_URL", "https://example.test")

sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))
import app


class PricingRulesTests(unittest.TestCase):
    def test_country_tiers(self):
        self.assertEqual(app.tier_for("GB"), (1, 1))
        self.assertEqual(app.tier_for("IS"), (1, 1))
        self.assertEqual(app.tier_for("SG"), (2, 4))
        self.assertEqual(app.tier_for("KR"), (2, 4))
        self.assertEqual(app.tier_for("SA"), (3, 7))
        self.assertEqual(app.tier_for("SY"), (3, 7))
        self.assertEqual(app.tier_for("DE"), (4, 10))

    def test_stars_round_up(self):
        self.assertEqual(app.final_price(6, 1), 7)
        self.assertEqual(app.final_price(10, 4), 11)
        self.assertEqual(app.final_price(17, 7), 19)
        self.assertEqual(app.final_price(67, 10), 74)

    def test_live_stars_are_disabled_by_default(self):
        self.assertFalse(app.PAYMENTS_ENABLED)

    def test_activation_hash_is_sha256_hex(self):
        value = app.token_hash("test-code")
        self.assertEqual(len(value), 64)
        self.assertTrue(all(c in "0123456789abcdef" for c in value))


if __name__ == "__main__":
    unittest.main()
