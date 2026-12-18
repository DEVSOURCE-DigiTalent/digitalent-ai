#!/usr/bin/env python3
"""
Times the bulk invitation import (POST /members/invite) with N people, the way the "Mời thành viên" file import calls it.
Local or disposable stacks only. Every invitee is a new address, so the run can be repeated.

  python scripts/loadtest/import-members.py [--count 200] [--demo-addresses] [--base http://localhost:5000]
--demo-addresses : @demo.nanglucso.pro.vn addresses skip SMTP, so only the database work is timed.
Without it the addresses are example.test and the API really talks to its SMTP server (point it at fake-smtp.py).
"""
import argparse
import json
import ssl
import sys
import time
import urllib.error
import urllib.parse
import urllib.request


CONTEXT = None


def call(base, method, path, token=None, body=None, timeout=900):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(base + path, data=data, method=method)
    req.add_header("Content-Type", "application/json")
    if token:
        req.add_header("Authorization", f"Bearer {token}")
    started = time.perf_counter()
    try:
        with urllib.request.urlopen(req, timeout=timeout, context=CONTEXT) as resp:
            return resp.status, json.loads(resp.read().decode()), time.perf_counter() - started
    except urllib.error.HTTPError as err:
        raw = err.read().decode(errors="replace")
        try:
            body = json.loads(raw or "{}")
        except ValueError:  # a proxy error page (HTML), not the API's JSON
            body = {"message": f"non-JSON answer: {raw[:80]!r}"}
        return err.code, body, time.perf_counter() - started


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--count", type=int, default=200)
    parser.add_argument("--base", default="http://localhost:5000")
    parser.add_argument("--demo-addresses", action="store_true")
    parser.add_argument("--insecure", action="store_true", help="accept the self-signed certificate of the local nginx")
    parser.add_argument("--email", default="owner@digitalent.ai")
    parser.add_argument("--password", default="Admin@1234")
    args = parser.parse_args()
    global CONTEXT
    if args.insecure:
        CONTEXT = ssl._create_unverified_context()  # local nginx only: the host check below allows nothing else
    host = urllib.parse.urlparse(args.base).hostname
    if host not in ("localhost", "127.0.0.1", "::1"):
        sys.exit("Refusing: local or disposable stacks only.")

    status, login, _ = call(args.base, "POST", "/api/v1/auth/login", body={"email": args.email, "password": args.password})
    if status != 200:
        sys.exit(f"Sign-in failed: HTTP {status}")
    token = login["data"]["accessToken"]

    suffix = "demo.nanglucso.pro.vn" if args.demo_addresses else "example.test"
    stamp = int(time.time())
    rows = [
        {"email": f"import{stamp}n{n:04d}@{suffix}", "fullName": f"Nhan Vien Nhap {n:04d}", "role": "EMPLOYEE",
         "departmentName": "OPS", "jobPositionName": ["CEO", "HR", "MARKETING", "SALES_CRM", "ACCOUNTANT"][n % 5]}
        for n in range(1, args.count + 1)
    ]
    status, body, seconds = call(args.base, "POST", "/api/v1/members/invitations", token, {"rows": rows})
    data = body.get("data") or {}
    created, rejected = len(data.get("created") or []), len(data.get("rejected") or [])
    print(json.dumps({
        "count": args.count, "addresses": suffix, "http": status, "seconds": round(seconds, 2),
        "perInviteMs": round(1000 * seconds / args.count, 1), "created": created, "rejected": rejected,
        "firstRejectedReason": (data.get("rejected") or [{}])[0].get("reason"), "message": body.get("message"),
    }, ensure_ascii=False))
    sys.exit(0 if status == 200 and created == args.count else 1)


if __name__ == "__main__":
    main()
