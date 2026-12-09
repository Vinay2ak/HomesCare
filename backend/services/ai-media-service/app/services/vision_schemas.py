"""Structured output that the model must return. Field descriptions are sent to it."""

from datetime import date
from typing import Annotated, Self

from pydantic import AfterValidator, BaseModel, Field, model_validator

Rupees = Annotated[int, Field(ge=0, le=10_000_000)]
Fraction = Annotated[float, Field(ge=0, le=1)]


class LikelyCause(BaseModel):
    cause: str
    probability: Fraction
    explanation: str = Field(description="Plain language, one or two sentences")


class CostRange(BaseModel):
    min_inr: Rupees
    max_inr: Rupees

    @model_validator(mode="after")
    def _ordered(self) -> Self:
        if self.max_inr < self.min_inr:
            raise ValueError("max_inr is below min_inr")
        return self


class SparePart(BaseModel):
    part_name: str
    typical_mrp_min_inr: Rupees
    typical_mrp_max_inr: Rupees

    @model_validator(mode="after")
    def _ordered(self) -> Self:
        if self.typical_mrp_max_inr < self.typical_mrp_min_inr:
            raise ValueError("typical_mrp_max_inr is below typical_mrp_min_inr")
        return self


class DiagnosisResult(BaseModel):
    likely_causes: list[LikelyCause] = Field(
        min_length=1, max_length=5, description="Most probable first"
    )
    estimated_cost_band_inr: CostRange = Field(
        description="Labour plus parts, as a range covering the likely causes"
    )
    expected_spare_parts: list[SparePart] = Field(max_length=10)
    confidence_score: Fraction
    requires_onsite_inspection: bool
    questions_to_ask_technician: list[str] = Field(min_length=3, max_length=4)


def _iso_date_or_none(value: str | None) -> str | None:
    try:
        return date.fromisoformat(value).isoformat() if value else None
    except ValueError:
        return None


class InvoiceLineItem(BaseModel):
    name: str
    qty: float = Field(ge=0)
    price_inr: Rupees = Field(description="Line total, rounded to the nearest rupee")


class InvoiceResult(BaseModel):
    vendor_name: str | None = Field(description="null if not legible")
    bill_date: Annotated[str | None, AfterValidator(_iso_date_or_none)] = Field(
        description="YYYY-MM-DD, or null if not legible. Indian bills write day first."
    )
    line_items: list[InvoiceLineItem] = Field(max_length=100)
    total_inr: Rupees | None = Field(
        description="Printed grand total, rounded to the nearest rupee; null if not legible"
    )


class AssetLabelResult(BaseModel):
    brand: str | None = Field(description="null if not legible")
    model_number: str | None = Field(description="null if not legible")
    serial_number: str | None = Field(description="null if not legible")
    manufacturing_year: Annotated[int, Field(ge=1950, le=2100)] | None = Field(
        description="null if not printed or encoded on the label"
    )
