#!/usr/bin/env python3
"""
Cross-tenant sweep of the read API (GET only).

Signs in as the owner of organization A and the owner of organization B, harvests every id organization A's owner can
see, and checks that organization B's owner never reads them:

  1. every GET endpoint without a path parameter, called as B, must not return an id that only A can see;
  2. every GET endpoint with one path parameter: A tries every id private to A, then B asks for exactly the pairs A
     could read. B must not get 200 on any of them.

Ids that both owners see (roles, permissions, catalog) are shared, not private, and are left out.
The report says how many (endpoint, id) pairs A could really read: that is the coverage. An endpoint with no pair is
listed as not covered, so a green run never hides a blind spot.

Only for a local or disposable stack: it signs in with demo-style accounts and refuses any other host.

  python scripts/verify-tenant-isolation.py [--json report.json]
  env: API_BASE (default http://localhost:5000), TENANT_PASSWORD, OWNER_A_EMAIL, OWNER_B_EMAIL
"""
import json
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

BASE = os.environ.get("API_BASE", "http://localhost:5000").rstrip("/")
PASSWORD = os.environ.get("TENANT_PASSWORD", "Admin@1234")
OWNER_A = os.environ.get("OWNER_A_EMAIL", "owner@digitalent.ai")
OWNER_B = os.environ.get("OWNER_B_EMAIL", "owner-b@digitalent.ai")
GUID = re.compile(r"[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}")
WORKERS = 12
PAGING = "pageIndex=1&pageSize=100"


def request(method, path, token=None, body=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(BASE + path, data=data, method=method)
    req.add_header("Content-Type", "application/json")
    if token:
        req.add_header("Authorization", f"Bearer {token}")
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            return resp.status, resp.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as err:
        return err.code, err.read().decode("utf-8", "replace")
    except (urllib.error.URLError, TimeoutError) as err:
        return 0, str(err)


def sign_in(email):
    status, text = request("POST", "/api/v1/auth/login", body={"email": email, "password": PASSWORD})
    if status != 200:
        sys.exit(f"Sign-in failed for {email}: HTTP {status}")
    return json.loads(text)["data"]["accessToken"]


def with_paging(path):
    return path + ("&" if "?" in path else "?") + PAGING


def read_lists(token, paths):
    """GET each parameterless endpoint once: [(path, status, text)]."""
    with ThreadPoolExecutor(WORKERS) as pool:
        results = list(pool.map(lambda p: (p, *request("GET", with_paging(p), token)), paths))
    return results


def ids_in(results):
    found = set()
    for _, status, text in results:
        if status == 200:
            found.update(g.lower() for g in GUID.findall(text))
    return found


def fill(path, item):
    return re.sub(r"\{[^}]+\}", item, path)


def main():
    host = urllib.parse.urlparse(BASE).hostname
    if host not in ("localhost", "127.0.0.1", "::1"):
        sys.exit(f"Refusing to run against {host}: local or disposable stacks only.")

    status, text = request("GET", "/swagger/v1/swagger.json")
    if status != 200:
        sys.exit("Swagger is not available: run the API in Development.")
    paths = [p for p, v in json.loads(text)["paths"].items() if "get" in v]
    plain = [p for p in paths if "{" not in p]
    one_param = [p for p in paths if p.count("{") == 1]
    several = [p for p in paths if p.count("{") > 1]

    token_a, token_b = sign_in(OWNER_A), sign_in(OWNER_B)
    lists_a, lists_b = read_lists(token_a, plain), read_lists(token_b, plain)
    ids_a, ids_b = ids_in(lists_a), ids_in(lists_b)
    private_a = sorted(ids_a - ids_b)
    private_set = set(private_a)
    print(f"GET endpoints: {len(paths)} (no param {len(plain)}, one param {len(one_param)}, several params {len(several)} not swept)")
    print(f"Ids seen by A: {len(ids_a)}, by B: {len(ids_b)}, private to A: {len(private_a)}")

    leaks = []

    # 1. lists answered to B must not contain an id private to A
    for path, status, text in lists_b:
        if status == 200:
            hit = private_set.intersection(g.lower() for g in GUID.findall(text))
            if hit:
                leaks.append({"kind": "list", "path": path, "ids": sorted(hit)[:5], "count": len(hit)})

    # 2. detail endpoints: which pairs can A read, and can B read them too?
    jobs = [(path, item) for path in one_param for item in private_a]
    with ThreadPoolExecutor(WORKERS) as pool:
        statuses_a = list(pool.map(lambda j: request("GET", fill(*j), token_a)[0], jobs))
    valid = [j for j, st in zip(jobs, statuses_a) if st == 200]
    with ThreadPoolExecutor(WORKERS) as pool:
        statuses_b = list(pool.map(lambda j: request("GET", fill(*j), token_b)[0], valid))
    for (path, item), st in zip(valid, statuses_b):
        if st == 200:
            leaks.append({"kind": "detail", "path": path, "id": item})

    covered = {}
    for path, _ in valid:
        covered[path] = covered.get(path, 0) + 1
    uncovered = [p for p in one_param if p not in covered]
    a_status = {}
    for st in statuses_a:
        a_status[st] = a_status.get(st, 0) + 1
    b_status = {}
    for st in statuses_b:
        b_status[st] = b_status.get(st, 0) + 1

    print(f"Detail calls as A: {len(jobs)}, status {dict(sorted(a_status.items()))}")
    print(f"Pairs A can read (coverage): {len(valid)} over {len(covered)} of {len(one_param)} endpoints")
    print(f"B asked for the same {len(valid)} pairs, status {dict(sorted(b_status.items()))}")
    print(f"Endpoints with no readable pair (not covered): {len(uncovered)}")
    for path in uncovered:
        print("   -", path)
    print(f"Leaks: {len(leaks)}")
    for leak in leaks:
        print("  LEAK", leak)

    report = {
        "endpoints": {"get": len(paths), "plain": len(plain), "oneParam": len(one_param), "severalParams": len(several)},
        "idsA": len(ids_a), "idsB": len(ids_b), "privateToA": len(private_a),
        "detailCallsA": len(jobs), "statusA": a_status, "pairsReadableByA": len(valid), "statusBOnThosePairs": b_status,
        "endpointsCovered": len(covered), "endpointsNotCovered": uncovered, "pairsPerEndpoint": covered, "leaks": leaks,
    }
    if "--json" in sys.argv:
        with open(sys.argv[sys.argv.index("--json") + 1], "w", encoding="utf-8") as fh:
            json.dump(report, fh, ensure_ascii=False, indent=2)
    sys.exit(1 if leaks else 0)


if __name__ == "__main__":
    main()
