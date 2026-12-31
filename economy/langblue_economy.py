"""LangBlue economic engine reference implementation.

This module is deterministic and deliberately does not infer a user's market.
All monetary amounts are integer Toman. It is a calculation core, not a payment processor.
"""
from dataclasses import dataclass
from decimal import Decimal, ROUND_HALF_UP
from typing import Literal

Market = Literal["A", "B"]

@dataclass(frozen=True)
class PriceDecision:
    old_price_irt: int
    new_price_irt: int
    buyers: int
    reason: str
    change_pct: Decimal

def evaluate_price(*, market: Market, old_price_irt: int, buyers: int,
                   popularity_threshold: int = 16, low_sales_threshold: int = 3,
                   increase_step_pct: Decimal = Decimal("5"),
                   low_sales_drop_pct: Decimal = Decimal("8"),
                   lifetime_increase_cap_pct: Decimal | None = None,
                   base_price_irt: int | None = None,
                   unit_cost_irt: int | None = None) -> PriceDecision:
    if market not in ("A", "B"):
        raise ValueError("market must be A or B")
    if min(old_price_irt, buyers, popularity_threshold, low_sales_threshold) < 0:
        raise ValueError("prices and counts cannot be negative")
    if old_price_irt == 0:
        raise ValueError("old_price_irt must be positive")
    if increase_step_pct <= 0 or increase_step_pct > 50:
        raise ValueError("increase_step_pct must be in (0, 50]")
    if low_sales_drop_pct < 0 or low_sales_drop_pct > 8:
        raise ValueError("low_sales_drop_pct must be in [0, 8]")
    if buyers >= popularity_threshold:
        proposed = int((Decimal(old_price_irt) * (1 + increase_step_pct / 100)).quantize(Decimal("1"), rounding=ROUND_HALF_UP))
        if lifetime_increase_cap_pct is not None:
            if base_price_irt is None or base_price_irt <= 0:
                raise ValueError("base_price_irt required when lifetime cap is set")
            cap = int((Decimal(base_price_irt) * (1 + lifetime_increase_cap_pct / 100)).quantize(Decimal("1"), rounding=ROUND_HALF_UP))
            proposed = min(proposed, cap)
        reason = "popularity_increase" if proposed > old_price_irt else "no_change"
        change = (Decimal(proposed - old_price_irt) * 100 / old_price_irt)
        return PriceDecision(old_price_irt, proposed, buyers, reason, change)
    if buyers <= low_sales_threshold and low_sales_drop_pct > 0:
        proposed = int((Decimal(old_price_irt) * (1 - low_sales_drop_pct / 100)).quantize(Decimal("1"), rounding=ROUND_HALF_UP))
        if unit_cost_irt is not None and proposed < unit_cost_irt:
            return PriceDecision(old_price_irt, old_price_irt, buyers, "no_change", Decimal("0"))
        return PriceDecision(old_price_irt, max(0, proposed), buyers, "low_sales_adjustment", Decimal("-") * low_sales_drop_pct)
    return PriceDecision(old_price_irt, old_price_irt, buyers, "no_change", Decimal("0"))

@dataclass(frozen=True)
class PlanXDecision:
    eligible: bool
    market_id: str
    cycle_number: int
    market_price_irt: int
    payable_price_irt: int
    support_amount_irt: int
    reason: str

def evaluate_plan_x(*, market: Market, enabled: bool, market_price_irt: int,
                    cycle_number: int, thresholds_irt: tuple[int, ...],
                    reset_payable_price_irt: int = 750_000,
                    unit_cost_irt: int | None = None,
                    minimum_margin_irt: int | None = None,
                    auto_review: bool = False) -> PlanXDecision:
    if market != "B":
        raise ValueError("Plan X is only available in Market B")
    if not enabled:
        return PlanXDecision(False, "B", cycle_number, market_price_irt, market_price_irt, 0, "disabled")
    if cycle_number < 1 or cycle_number > len(thresholds_irt) or cycle_number > 2:
        return PlanXDecision(False, "B", cycle_number, market_price_irt, market_price_irt, 0, "threshold_not_configured")
    threshold = thresholds_irt[cycle_number - 1]
    if market_price_irt < threshold:
        return PlanXDecision(False, "B", cycle_number, market_price_irt, market_price_irt, 0, "threshold_not_reached")
    if unit_cost_irt is None or minimum_margin_irt is None:
        return PlanXDecision(False, "B", cycle_number, market_price_irt, market_price_irt, 0, "cost_floor_not_configured")
    if reset_payable_price_irt < unit_cost_irt + minimum_margin_irt:
        return PlanXDecision(False, "B", cycle_number, market_price_irt, market_price_irt, 0, "blocked_cost_floor")
    if not auto_review:
        return PlanXDecision(False, "B", cycle_number, market_price_irt, market_price_irt, 0, "review_required")
    return PlanXDecision(True, "B", cycle_number, market_price_irt, reset_payable_price_irt,
                         max(0, market_price_irt - reset_payable_price_irt), "eligible")
