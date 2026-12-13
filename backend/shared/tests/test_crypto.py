import pytest

from homecare_shared import crypto


@pytest.fixture(autouse=True)
def key(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("DATA_ENCRYPTION_KEY", "test-data-key-0123456789abcdef0123456789")
    crypto.get_crypto_settings.cache_clear()


def test_round_trip_differs_each_time() -> None:
    first, second = (crypto.encrypt("माँ का घर", "homes.address_line") for _ in range(2))
    assert first != second and "घर" not in first
    assert crypto.decrypt(first, "homes.address_line") == "माँ का घर"


def test_a_value_belongs_to_its_column() -> None:
    sealed = crypto.encrypt("+910000000001", "users.phone")
    with pytest.raises(ValueError, match="another key"):
        crypto.decrypt(sealed, "users.full_name")


def test_changed_or_plain_values_are_refused() -> None:
    sealed = crypto.encrypt("Asha", "users.full_name")
    flipped = sealed[:-6] + ("A" if sealed[-6] != "A" else "B") + sealed[-5:]
    with pytest.raises(ValueError, match="another key"):
        crypto.decrypt(flipped, "users.full_name")
    with pytest.raises(ValueError, match="not encrypted"):
        crypto.decrypt("Asha", "users.full_name")


def test_another_key_opens_nothing(monkeypatch: pytest.MonkeyPatch) -> None:
    sealed, lookup = crypto.encrypt("Asha", "users.full_name"), crypto.phone_hash("+91")
    monkeypatch.setenv("DATA_ENCRYPTION_KEY", "other-data-key-0123456789abcdef012345678")
    crypto.get_crypto_settings.cache_clear()
    assert crypto.phone_hash("+91") != lookup
    with pytest.raises(ValueError, match="another key"):
        crypto.decrypt(sealed, "users.full_name")
