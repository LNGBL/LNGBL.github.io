import unittest
from decimal import Decimal
from economy import evaluate_price, evaluate_plan_x

class PricingTests(unittest.TestCase):
    def test_popularity_increase_is_five_percent(self):
        result = evaluate_price(market="A", old_price_irt=100000, buyers=16)
        self.assertEqual(result.new_price_irt, 105000)
        self.assertEqual(result.reason, "popularity_increase")

    def test_low_sales_drop_is_eight_percent(self):
        result = evaluate_price(market="B", old_price_irt=100000, buyers=3)
        self.assertEqual(result.new_price_irt, 92000)
        self.assertEqual(result.reason, "low_sales_adjustment")

    def test_cost_floor_prevents_low_sales_price_cut(self):
        result = evaluate_price(market="B", old_price_irt=100000, buyers=1, unit_cost_irt=95000)
        self.assertEqual(result.new_price_irt, 100000)
        self.assertEqual(result.reason, "no_change")

    def test_middle_band_does_not_change_price(self):
        result = evaluate_price(market="A", old_price_irt=100000, buyers=8)
        self.assertEqual(result.new_price_irt, 100000)
        self.assertEqual(result.reason, "no_change")

    def test_lifetime_cap_is_optional_and_respected(self):
        result = evaluate_price(market="A", old_price_irt=155000, buyers=16,
                                lifetime_increase_cap_pct=Decimal("50"), base_price_irt=100000)
        self.assertEqual(result.new_price_irt, 150000)

class PlanXTests(unittest.TestCase):
    def test_plan_x_rejects_market_a(self):
        with self.assertRaises(ValueError):
            evaluate_plan_x(market="A", enabled=True, market_price_irt=1500000,
                            cycle_number=1, thresholds_irt=(1500000,2500000),
                            unit_cost_irt=500000, minimum_margin_irt=100000, auto_review=True)

    def test_plan_x_waits_for_cost_floor(self):
        result = evaluate_plan_x(market="B", enabled=True, market_price_irt=1500000,
                                 cycle_number=1, thresholds_irt=(1500000,2500000),
                                 auto_review=True)
        self.assertFalse(result.eligible)
        self.assertEqual(result.reason, "cost_floor_not_configured")

    def test_plan_x_requires_admin_approved_auto_review(self):
        result = evaluate_plan_x(market="B", enabled=True, market_price_irt=1600000,
                                 cycle_number=1, thresholds_irt=(1500000,2500000),
                                 unit_cost_irt=500000, minimum_margin_irt=100000,
                                 auto_review=False)
        self.assertEqual(result.reason, "review_required")

if __name__ == "__main__":
    unittest.main()
