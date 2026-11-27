#!/usr/bin/env python3
"""Write the install-page config from environment variables.

Empty URLs stay empty. Any other value must be a real https URL printed by
eas or vercel. This script does not invent download links.
"""

from __future__ import annotations

import ipaddress
import json
import os
import re
import sys
from pathlib import Path
from urllib.parse import urlsplit

BANNED_HOSTS = {
    "localhost",
    "example.com",
    "www.example.com",
    "example.org",
    "www.example.org",
    "example.net",
    "www.example.net",
    "example.edu",
    "www.example.edu",
}

RESERVED_SUFFIXES = (".local", ".localhost", ".test", ".invalid", ".example")
TOKEN_MARKERS = (
    "replace_with",
    "replace_after",
    "changeme",
    "your-domain",
    "paste",
    "todo",
    "placeholder",
    "<",
    ">",
)

LABEL_RE = re.compile(r"[A-Za-z0-9][A-Za-z0-9 .'-]*\Z")


class UrlError(ValueError):
    pass


def _host_is_public(host: str) -> None:
    lowered = host.lower().rstrip(".")
    if lowered in BANNED_HOSTS or any(lowered.endswith(suffix) for suffix in RESERVED_SUFFIXES):
        raise UrlError("host is a placeholder or a local name")
    if "." not in lowered:
        raise UrlError("host needs a public domain")
    try:
        ipaddress.ip_address(lowered)
    except ValueError:
        return
    raise UrlError("raw IP addresses are not install links")


def validate_https(value: str, field: str) -> str:
    if any(character.isspace() for character in value) or value != value.strip():
        raise UrlError(f"{field} contains whitespace")
    if len(value) > 2000:
        raise UrlError(f"{field} is longer than 2000 characters")
    lowered = value.lower()
    if any(marker in lowered for marker in TOKEN_MARKERS):
        raise UrlError(f"{field} still contains a placeholder. Paste the URL a command printed")
    parts = urlsplit(value)
    if parts.scheme != "https":
        raise UrlError(f"{field} must start with https://")
    if parts.username or parts.password:
        raise UrlError(f"{field} must not include a username or password")
    if not parts.hostname:
        raise UrlError(f"{field} is missing a host")
    _host_is_public(parts.hostname)
    return value


def _path(value: str) -> str:
    return urlsplit(value).path.lower()


def validate_ios(value: str) -> str:
    prefix = "itms-services://?action=download-manifest&url="
    if value.startswith(prefix):
        inner = value[len(prefix) :]
        checked = validate_https(inner, "iosInstallUrl manifest")
        if _path(checked).endswith((".ipa", ".apk", ".aab")):
            raise UrlError(
                "the itms-services url parameter must be the https manifest plist. The plist, not the itms-services link, points at the IPA"
            )
        return value
    checked = validate_https(value, "iosInstallUrl")
    if _path(checked).endswith(".ipa"):
        raise UrlError(
            "iosInstallUrl points at a raw IPA. iPhones install from the https install page URL that eas prints, or from an itms-services manifest URL"
        )
    if _path(checked).endswith((".apk", ".aab")):
        raise UrlError("iosInstallUrl points at an Android archive")
    return checked


def validate_android(value: str) -> str:
    checked = validate_https(value, "androidInstallUrl")
    if _path(checked).endswith(".aab"):
        raise UrlError("androidInstallUrl points at an AAB. Play Store bundles are not sideloadable. Use the APK URL")
    if _path(checked).endswith(".ipa"):
        raise UrlError("androidInstallUrl points at an iOS archive")
    return checked


def validate_page(value: str, field: str) -> str:
    checked = validate_https(value, field)
    if _path(checked).endswith((".apk", ".aab", ".ipa")):
        raise UrlError(f"{field} points at an app archive. Use the https page URL")
    return checked


def optional(field: str, raw: str, checker) -> str:
    value = raw.strip()
    if not value:
        return ""
    try:
        return checker(value)
    except UrlError as error:
        raise SystemExit(f"Error: {field}: {error}") from error


def event_label() -> str:
    label = os.environ.get("HUNT_EVENT_LABEL", "").strip() or "HUNT"
    if len(label) > 40 or not LABEL_RE.fullmatch(label):
        raise SystemExit(
            "Error: HUNT_EVENT_LABEL must be 40 characters or fewer and use letters, numbers, spaces, periods, apostrophes, or hyphens."
        )
    return label


def build_payload() -> dict:
    return {
        "iosInstallUrl": optional("HUNT_IOS_INSTALL_URL", os.environ.get("HUNT_IOS_INSTALL_URL", ""), validate_ios),
        "androidInstallUrl": optional(
            "HUNT_ANDROID_INSTALL_URL",
            os.environ.get("HUNT_ANDROID_INSTALL_URL", ""),
            validate_android,
        ),
        "webPlayUrl": optional(
            "HUNT_WEB_PLAY_URL",
            os.environ.get("HUNT_WEB_PLAY_URL", ""),
            lambda value: validate_page(value, "webPlayUrl"),
        ),
        "deviceRegistrationUrl": optional(
            "HUNT_DEVICE_REGISTRATION_URL",
            os.environ.get("HUNT_DEVICE_REGISTRATION_URL", ""),
            lambda value: validate_page(value, "deviceRegistrationUrl"),
        ),
        "eventLabel": event_label(),
    }


def render(payload: dict) -> str:
    body = json.dumps(payload, indent=2)
    return (
        "// Generated by scripts/deployment/render-landing-config.sh.\n"
        "// This file is gitignored. Deploy the landing page after regenerating it.\n"
        f"window.HUNT_INSTALL = {body};\n"
    )


def write_payload(destination: Path, payload: dict) -> None:
    destination.parent.mkdir(parents=True, exist_ok=True)
    temporary = destination.with_suffix(".js.tmp")
    temporary.write_text(render(payload), encoding="utf-8")
    os.replace(temporary, destination)


def main() -> None:
    if len(sys.argv) != 2:
        raise SystemExit("Usage: write_landing_config.py OUTPUT.js")
    destination = Path(sys.argv[1])
    payload = build_payload()
    write_payload(destination, payload)
    print(f"Wrote {destination}")
    for key in ("iosInstallUrl", "androidInstallUrl", "webPlayUrl", "deviceRegistrationUrl"):
        state = "set" if payload[key] else "blank"
        print(f"{key}: {state}")


if __name__ == "__main__":
    main()
