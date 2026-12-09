from app.models import EscrowStatus
from homecare_shared.exceptions import ConflictError

ALLOWED_TRANSITIONS: dict[EscrowStatus, frozenset[EscrowStatus]] = {
    EscrowStatus.CREATED: frozenset({EscrowStatus.FUNDED}),
    EscrowStatus.FUNDED: frozenset({EscrowStatus.PROOF_LOCKED, EscrowStatus.DISPUTED}),
    EscrowStatus.PROOF_LOCKED: frozenset({EscrowStatus.RELEASED, EscrowStatus.DISPUTED}),
    EscrowStatus.DISPUTED: frozenset({EscrowStatus.RELEASED, EscrowStatus.REFUNDED}),
    EscrowStatus.RELEASED: frozenset(),
    EscrowStatus.REFUNDED: frozenset(),
}


def ensure_transition(current: EscrowStatus, target: EscrowStatus) -> None:
    allowed = ALLOWED_TRANSITIONS[current]
    if target not in allowed:
        raise ConflictError(
            f"Escrow cannot move from {current} to {target}",
            error_code="INVALID_STATE_TRANSITION",
            details={"from_state": current, "to_state": target, "allowed": sorted(allowed)},
        )
