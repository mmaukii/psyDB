from cryptography.fernet import Fernet, InvalidToken

from config import get_encryption_key


SENSITIVE_PROGRAMMVARIABLE_NAMES = {"pdf_owner_password"}
MASKED_SECRET_VALUE = "********"
_SECRET_PREFIX = "enc::"


def is_sensitive_programmvariable(name):
    return str(name or "") in SENSITIVE_PROGRAMMVARIABLE_NAMES


def is_encrypted_secret_value(value):
    return str(value or "").startswith(_SECRET_PREFIX)


def _get_fernet():
    key = get_encryption_key()
    if not key:
        return None
    try:
        return Fernet(key.encode("utf-8"))
    except Exception:
        return None


def encrypt_secret_value(value):
    raw_value = "" if value is None else str(value)
    if raw_value == "":
        return ""
    if is_encrypted_secret_value(raw_value):
        return raw_value

    fernet = _get_fernet()
    if fernet is None:
        return raw_value

    token = fernet.encrypt(raw_value.encode("utf-8")).decode("utf-8")
    return f"{_SECRET_PREFIX}{token}"


def decrypt_secret_value(value):
    stored_value = "" if value is None else str(value)
    if stored_value == "":
        return ""
    if not is_encrypted_secret_value(stored_value):
        return stored_value

    token = stored_value[len(_SECRET_PREFIX):]
    fernet = _get_fernet()
    if fernet is None:
        return ""

    try:
        return fernet.decrypt(token.encode("utf-8")).decode("utf-8")
    except (InvalidToken, ValueError):
        return ""


def get_masked_secret_value(value):
    if value is None:
        return ""
    text = str(value).strip()
    if text == "":
        return ""
    return MASKED_SECRET_VALUE
