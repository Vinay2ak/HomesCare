"""What the AI can be asked, and canned answers for mock mode."""

import logging
from dataclasses import dataclass
from typing import Protocol

from pydantic import BaseModel

from app.config import Settings
from app.models import RepairCategory
from app.services import mock_results
from app.services.documents import Document
from app.services.vision_schemas import AssetLabelResult, DiagnosisResult, InvoiceResult

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class VisionAnswer[T: BaseModel]:
    result: T
    model_used: str


class VisionService(Protocol):
    async def diagnose(
        self, category: RepairCategory, description: str, photos: list[Document]
    ) -> VisionAnswer[DiagnosisResult]: ...

    async def extract_invoice(self, document: Document) -> VisionAnswer[InvoiceResult]: ...

    async def extract_asset_label(self, photo: Document) -> VisionAnswer[AssetLabelResult]: ...

    async def aclose(self) -> None: ...


class MockVisionService:
    """Ignores the photos. `model_used` is "mock", so callers can tell."""

    async def diagnose(
        self, category: RepairCategory, description: str, photos: list[Document]
    ) -> VisionAnswer[DiagnosisResult]:
        return VisionAnswer(mock_results.DIAGNOSES[category], "mock")

    async def extract_invoice(self, document: Document) -> VisionAnswer[InvoiceResult]:
        return VisionAnswer(mock_results.INVOICE, "mock")

    async def extract_asset_label(self, photo: Document) -> VisionAnswer[AssetLabelResult]:
        return VisionAnswer(mock_results.ASSET_LABEL, "mock")

    async def aclose(self) -> None: ...


def create_vision_service(settings: Settings) -> VisionService:
    if settings.use_mock_ai:
        logger.warning("AI mock mode is on: answers are canned")
        return MockVisionService()
    # Imported only here: Google's library takes memory that a small server needs elsewhere.
    from app.services.gemini import GeminiVisionService

    return GeminiVisionService(settings.gemini_api_key.get_secret_value(), settings.gemini_model)
