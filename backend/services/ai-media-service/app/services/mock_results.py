"""Canned answers for mock mode, one diagnosis per category."""

from app.models import RepairCategory
from app.services.vision_schemas import (
    AssetLabelResult,
    CostRange,
    DiagnosisResult,
    InvoiceLineItem,
    InvoiceResult,
    LikelyCause,
    SparePart,
)


def _diagnosis(
    causes: list[tuple[str, float, str]],
    cost: tuple[int, int],
    parts: list[tuple[str, int, int]],
    confidence: float,
    onsite: bool,
    questions: list[str],
) -> DiagnosisResult:
    return DiagnosisResult(
        likely_causes=[
            LikelyCause(cause=cause, probability=probability, explanation=explanation)
            for cause, probability, explanation in causes
        ],
        estimated_cost_band_inr=CostRange(min_inr=cost[0], max_inr=cost[1]),
        expected_spare_parts=[
            SparePart(part_name=name, typical_mrp_min_inr=low, typical_mrp_max_inr=high)
            for name, low, high in parts
        ],
        confidence_score=confidence,
        requires_onsite_inspection=onsite,
        questions_to_ask_technician=questions,
    )


DIAGNOSES: dict[RepairCategory, DiagnosisResult] = {
    RepairCategory.AC: _diagnosis(
        [
            ("Dirty filters and coils", 0.5, "Dust blocks the airflow, so the room cools slowly."),
            ("Weak run capacitor", 0.3, "The compressor struggles to start after voltage dips."),
            ("Refrigerant leak", 0.2, "Gas escapes through a joint. It is never simply used up."),
        ],
        (600, 3500),
        [("Run capacitor (35-50 MFD)", 250, 600), ("Refrigerant R32 top-up", 1500, 2800)],
        0.72,
        True,
        [
            "Can you show me the gas pressure on the gauge before you add any gas?",
            "If gas is low, where is the leak, and will you repair it before refilling?",
            "Can I see the old capacitor and its reading on your meter?",
            "What warranty do you give on the gas and the part, in writing?",
        ],
    ),
    RepairCategory.GEYSER: _diagnosis(
        [
            ("Scaled or burnt heating element", 0.6, "Hard water coats the element until it fails."),
            ("Faulty thermostat", 0.3, "The geyser cuts off too early or does not switch on."),
        ],
        (500, 2200),
        [("Heating element (2 kW)", 350, 900), ("Thermostat", 200, 500)],
        0.7,
        True,
        [
            "Can you test the element with a multimeter in front of me?",
            "Is the new part ISI marked, and can I see the MRP on its box?",
            "Will you also check the earthing and the safety valve?",
        ],
    ),
    RepairCategory.ELECTRICAL_DB: _diagnosis(
        [
            ("Overloaded circuit", 0.45, "Too many heavy appliances share one MCB."),
            ("Worn MCB or loose terminal", 0.4, "A loose joint heats up and trips the breaker."),
            ("Earth leakage", 0.15, "An appliance or damp wiring leaks current to earth."),
        ],
        (300, 2500),
        [("MCB (16-32 A)", 150, 450), ("RCCB (40 A)", 1400, 2600)],
        0.58,
        True,
        [
            "Which circuit trips, and what load did you measure on it?",
            "Is the new MCB the right rating for this wire size, not just a bigger one?",
            "Can you show me the burnt or loose part before you replace it?",
        ],
    ),
    RepairCategory.PLUMBING: _diagnosis(
        [
            ("Worn washer or cartridge", 0.6, "Hard water wears the seal, so the tap drips."),
            ("Loose or cracked joint", 0.4, "Water seeps from the connection under pressure."),
        ],
        (200, 1500),
        [("Tap cartridge", 120, 450), ("Connection pipe", 120, 350)],
        0.76,
        False,
        [
            "Can this be fixed with a washer or cartridge instead of a whole new tap?",
            "Is the visiting charge included in the repair price?",
            "Will you run the water for five minutes so I can check for leaks?",
        ],
    ),
    RepairCategory.RO: _diagnosis(
        [
            ("Clogged sediment or carbon filter", 0.6, "Flow drops when the pre-filters fill up."),
            ("Exhausted RO membrane", 0.4, "Water tastes salty when the membrane wears out."),
        ],
        (500, 3200),
        [("Sediment and carbon filter set", 350, 900), ("RO membrane (80 GPD)", 900, 2000)],
        0.74,
        False,
        [
            "What is the TDS of the tap water and of the purified water, on your meter?",
            "Which filters are due by date, and which can wait?",
            "Can I see the sealed box and MRP of the new membrane?",
        ],
    ),
    RepairCategory.OTHER: _diagnosis(
        [
            ("Normal wear of a moving part", 0.5, "Parts loosen or wear out with regular use."),
            ("Installation fault", 0.3, "The item may not have been fitted or levelled properly."),
        ],
        (300, 3000),
        [],
        0.35,
        True,
        [
            "Can you show me exactly what has failed?",
            "Can it be repaired, and what would that cost compared with replacing it?",
            "Will you give me an itemised bill with part prices and labour separately?",
        ],
    ),
}

INVOICE = InvoiceResult(
    vendor_name="Shree Ganesh Refrigeration",
    bill_date="2026-11-14",
    line_items=[
        InvoiceLineItem(name="AC jet service", qty=1, price_inr=599),
        InvoiceLineItem(name="Run capacitor 45 MFD", qty=1, price_inr=450),
        InvoiceLineItem(name="Visiting charge", qty=1, price_inr=200),
    ],
    total_inr=1249,
)

ASSET_LABEL = AssetLabelResult(
    brand="Voltas",
    model_number="185V-DZU",
    serial_number="4512093B24A001873",
    manufacturing_year=2024,
)
