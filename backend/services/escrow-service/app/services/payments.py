"""Payment provider interface.

To add Razorpay Route or Cashfree Easy Split, implement PaymentProvider and
register it in _PROVIDERS. Calls happen while the escrow row is locked and may
be repeated if the database commit fails, so an implementation must be
idempotent per escrow (for example, by sending the escrow ID as its key).
"""

from typing import Protocol

from app.models import EscrowAccount, PaymentProviderName


class PaymentProvider(Protocol):
    """Each method returns the provider's reference for the money movement."""

    async def capture(self, escrow: EscrowAccount) -> str: ...

    async def pay_out(self, escrow: EscrowAccount) -> str: ...

    async def refund(self, escrow: EscrowAccount) -> str: ...


class SimulatedProvider:
    """Moves no money. References derive from the escrow ID, so repeats match."""

    async def capture(self, escrow: EscrowAccount) -> str:
        return f"sim_pay_{escrow.id.hex}"

    async def pay_out(self, escrow: EscrowAccount) -> str:
        return f"sim_payout_{escrow.id.hex}"

    async def refund(self, escrow: EscrowAccount) -> str:
        return f"sim_refund_{escrow.id.hex}"


_PROVIDERS: dict[PaymentProviderName, PaymentProvider] = {
    PaymentProviderName.SIMULATED: SimulatedProvider(),
}


def get_provider(name: PaymentProviderName) -> PaymentProvider:
    return _PROVIDERS[name]
