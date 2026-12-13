"""Links on which a family pays HomeCare's fee: Razorpay's, or a pretend page for development.

The links never include the technician's money. Collecting that for someone else needs a
licence (RBI Payment Aggregator Directions), so the family pays the technician directly.
"""

import hashlib
import hmac
import logging
from datetime import datetime
from typing import Any, NamedTuple, Protocol
from uuid import UUID

import httpx

from app.config import Settings
from app.models import PaymentProvider
from homecare_shared.exceptions import AppError

RAZORPAY_URL = "https://api.razorpay.com/v1"

logger = logging.getLogger(__name__)


class Link(NamedTuple):
    id: str
    url: str


class LinkState(NamedTuple):
    is_open: bool
    # The provider's reference for the money. Only when the link was paid in full.
    paid_with: str | None = None


class PaymentLinks(Protocol):
    provider: PaymentProvider

    async def create(
        self, payment_id: UUID, amount_paise: int, description: str, expires_at: datetime
    ) -> Link: ...

    async def look_up(self, link_id: str) -> LinkState: ...

    async def cancel(self, link_id: str) -> LinkState:
        """Afterwards the link is closed, unless it turns out to be paid."""
        ...

    async def aclose(self) -> None: ...


class SimulatedLinks:
    """Moves no money. The "bank" is a page of the web app with a button."""

    provider = PaymentProvider.SIMULATED

    def __init__(self, web_base_url: str) -> None:
        self._web = web_base_url.rstrip("/")

    async def create(
        self, payment_id: UUID, amount_paise: int, description: str, expires_at: datetime
    ) -> Link:
        return Link(f"sim_{payment_id.hex}", f"{self._web}/payments/{payment_id}/test")

    async def look_up(self, link_id: str) -> LinkState:
        return LinkState(is_open=True)

    async def cancel(self, link_id: str) -> LinkState:
        return LinkState(is_open=False)

    async def aclose(self) -> None:
        pass


class RazorpayLinks:
    """https://razorpay.com/docs/api/payments/payment-links/"""

    def __init__(self, client: httpx.AsyncClient, web_base_url: str, *, is_live: bool) -> None:
        self._client = client
        self._web = web_base_url.rstrip("/")
        self.provider = (
            PaymentProvider.RAZORPAY_LIVE if is_live else PaymentProvider.RAZORPAY_TEST
        )

    async def create(
        self, payment_id: UUID, amount_paise: int, description: str, expires_at: datetime
    ) -> Link:
        # No name, phone number or address: Razorpay asks the payer for what it needs.
        link = await self._call(
            "POST",
            "/payment_links",
            {
                "amount": amount_paise,
                "currency": "INR",
                "accept_partial": False,
                "description": description,
                "reference_id": payment_id.hex,
                "expire_by": int(expires_at.timestamp()),
                "reminder_enable": False,
                "callback_url": f"{self._web}/payments/{payment_id}",
                "callback_method": "get",
            },
        )
        return Link(link["id"], link["short_url"])

    async def look_up(self, link_id: str) -> LinkState:
        return read_link(await self._call("GET", f"/payment_links/{link_id}"))

    async def cancel(self, link_id: str) -> LinkState:
        try:
            return read_link(await self._call("POST", f"/payment_links/{link_id}/cancel"))
        except PaymentProviderError:
            # Refused for a link that is paid or expired, so its state is the real answer.
            state = await self.look_up(link_id)
            if state.is_open:
                raise
            return state

    async def aclose(self) -> None:
        await self._client.aclose()

    async def _call(self, method: str, path: str, body: Any = None) -> dict[str, Any]:
        try:
            response = await self._client.request(method, path, json=body)
            response.raise_for_status()
            return response.json()
        except (httpx.HTTPError, ValueError) as exc:
            status = exc.response.status_code if isinstance(exc, httpx.HTTPStatusError) else None
            logger.warning(
                "razorpay call failed",
                extra={"method": method, "status_code": status, "error": type(exc).__name__},
            )
            raise PaymentProviderError from exc


class PaymentProviderError(AppError):
    def __init__(self) -> None:
        super().__init__(
            "The payment service did not answer. Nothing was charged. Try again in a minute.",
            status_code=503,
            error_code="PAYMENT_PROVIDER_UNAVAILABLE",
        )


def read_link(link: dict[str, Any]) -> LinkState:
    """From Razorpay's description of a link, which is the same in calls and webhooks."""
    if link["status"] == "paid":
        payments = link.get("payments") or []
        captured = [item["payment_id"] for item in payments if item.get("status") == "captured"]
        return LinkState(is_open=False, paid_with=captured[0] if captured else link["id"])
    return LinkState(is_open=link["status"] == "created")


def is_signed_by_razorpay(body: bytes, signature: str, webhook_secret: str) -> bool:
    expected = hmac.new(webhook_secret.encode(), body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected.encode(), signature.encode())


def create_payment_links(settings: Settings) -> PaymentLinks | None:
    """None when HomeCare can't take payments: it has no keys and doesn't simulate."""
    if settings.razorpay_key_id and settings.razorpay_key_secret:
        client = httpx.AsyncClient(
            base_url=RAZORPAY_URL,
            auth=(settings.razorpay_key_id, settings.razorpay_key_secret.get_secret_value()),
            timeout=10,
        )
        is_live = not settings.razorpay_key_id.startswith("rzp_test_")
        return RazorpayLinks(client, settings.web_base_url, is_live=is_live)
    if settings.payments_simulated:
        return SimulatedLinks(settings.web_base_url)
    return None
