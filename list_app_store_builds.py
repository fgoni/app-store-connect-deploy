#!/usr/bin/env python3
"""
List recent App Store Connect builds for a bundle ID (iOS or macOS).

Env vars:
  APP_STORE_API_KEY_ID
  APP_STORE_ISSUER_ID
  APP_STORE_P8_KEY_PATH (optional, default ~/.appstoreconnect/private_keys/AuthKey_<KEYID>.p8)
"""

import argparse
import os
import sys
import time
from datetime import datetime, timedelta
from pathlib import Path

import jwt
import requests

BASE_URL = "https://api.appstoreconnect.apple.com/v1"
PLATFORM_MAP = {"ios": "IOS", "macos": "MAC_OS"}


def fatal(msg):
    print(f"[ERROR] {msg}", file=sys.stderr)
    sys.exit(1)


def log(msg):
    print(msg)


def env_config():
    key_id = os.environ.get("APP_STORE_API_KEY_ID")
    issuer_id = os.environ.get("APP_STORE_ISSUER_ID")
    p8_path = os.environ.get(
        "APP_STORE_P8_KEY_PATH",
        os.path.expanduser(f"~/.appstoreconnect/private_keys/AuthKey_{key_id}.p8") if key_id else None,
    )
    if not key_id or not issuer_id:
        fatal("APP_STORE_API_KEY_ID and APP_STORE_ISSUER_ID must be set")
    if not p8_path or not Path(p8_path).exists():
        fatal(f"P8 key file not found at {p8_path}")
    return key_id, issuer_id, p8_path


def jwt_token(key_id, issuer_id, p8_path):
    with open(p8_path, "rb") as f:
        signing_key = f.read()
    dt = datetime.utcnow() + timedelta(minutes=19)
    headers = {"alg": "ES256", "kid": key_id, "typ": "JWT"}
    payload = {
        "iss": issuer_id,
        "iat": int(time.time()),
        "exp": int(dt.timestamp()),
        "aud": "appstoreconnect-v1",
    }
    return jwt.encode(payload, signing_key, algorithm="ES256", headers=headers)


def api_get(token, endpoint, params=None):
    headers = {"Authorization": f"Bearer {token}"}
    url = f"{BASE_URL}{endpoint}"
    resp = requests.get(url, headers=headers, params=params or {}, timeout=30)
    if resp.status_code >= 400:
        fatal(f"API error {resp.status_code}: {resp.text}")
    return resp.json()


def find_app_id(token, bundle_id):
    data = api_get(token, "/apps", params={"filter[bundleId]": bundle_id})
    items = data.get("data") or []
    if not items:
        fatal(f"App not found for bundle ID: {bundle_id}")
    return items[0]["id"], items[0]["attributes"].get("name", "")


def list_builds(token, app_id, platform, limit):
    params = {
        "filter[app]": app_id,
        "filter[platform]": platform,
        "sort": "-uploadedDate",
        "limit": limit,
    }
    data = api_get(token, "/builds", params=params)
    return data.get("data", [])


def main():
    parser = argparse.ArgumentParser(description="List recent App Store Connect builds")
    parser.add_argument("--bundle-id", required=True, help="Bundle ID (e.g., com.example.app)")
    parser.add_argument("--platform", choices=["ios", "macos"], default="macos", help="Platform to list")
    parser.add_argument("--limit", type=int, default=5, help="Number of builds to show")
    args = parser.parse_args()

    key_id, issuer_id, p8_path = env_config()
    token = jwt_token(key_id, issuer_id, p8_path)

    app_id, app_name = find_app_id(token, args.bundle_id)
    log(f"App: {app_name} ({app_id}) | Platform: {args.platform} | Showing {args.limit} build(s)")

    builds = list_builds(token, app_id, PLATFORM_MAP[args.platform], args.limit)
    if not builds:
        log("No builds found.")
        return

    for b in builds:
        attrs = b.get("attributes", {})
        version = attrs.get("version")
        build_num = attrs.get("buildVersion") or attrs.get("version")
        state = attrs.get("processingState")
        uploaded = attrs.get("uploadedDate")
        log(f"- Build {build_num} (version: {version}), state: {state}, uploaded: {uploaded}")


if __name__ == "__main__":
    main()
