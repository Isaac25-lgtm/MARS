"""Independent reference calculation for the MARS engine (written separately from the TypeScript code).

It implements the agreed rules (2 Dec 2026) directly from their wording:
  - positivity = positive / (positive + negative); blanks are not negatives;
  - tests under the same clinic visit (Parent Event) are one positive encounter;
  - "positive again" = consecutive positive encounters of one person 7-28 days apart, counted where and when the second
    positive happened;
  - separate visits with malaria tests by one person on one day are a data issue (never a repeat);
  - treated = an antimalarial recorded on the same visit as the positive encounter.

Usage:
    python validation/mars_reference.py make-fixture test/fixtures-synthetic/dataset.json   # synthetic data, fixed seed
    python validation/mars_reference.py golden test/fixtures-synthetic/dataset.json test/fixtures-synthetic/golden.json
The TypeScript golden test (test/engine.golden.test.ts) must reproduce golden.json exactly. No real data are used.
"""
from __future__ import annotations

import json
import random
import sys
from collections import defaultdict
from datetime import date, timedelta

MIN_GAP, MAX_GAP = 7, 28


def days(a: str, b: str) -> int:
    return (date.fromisoformat(b) - date.fromisoformat(a)).days


def month(d: str) -> str:
    return d[:4] + d[5:7]


def make_fixture(path: str) -> None:
    rnd = random.Random(20261202)
    units = {"D1": {"name": "Synthetic District", "level": 3, "parent": None}}
    for s in range(3):
        sid = f"S{s}"
        units[sid] = {"name": f"Sub-county {s}", "level": 5, "parent": "D1"}
        for f in range(3):
            units[f"F{s}{f}"] = {"name": f"Facility {s}{f}", "level": 6, "parent": sid}
    facs = [k for k, v in units.items() if v["level"] == 6]
    tests, meds = [], []
    start = date(2026, 7, 1)
    n = 0
    for person in range(400):
        p = f"P{person:04d}"
        home = rnd.choice(facs)
        d = start + timedelta(days=rnd.randrange(0, 150))
        for _ in range(rnd.choice([1, 1, 1, 2, 2, 3, 4])):
            ou = home if rnd.random() > 0.05 else rnd.choice(facs)
            visit = f"V{n:05d}"
            r = rnd.choices(["pos", "neg", "nr", "ind", "unm"], [40, 50, 6, 2, 2])[0]
            m = rnd.choices(["rdt", "bs", "pcr"], [92, 7, 1])[0]
            tests.append({"id": f"T{n:05d}", "p": p, "ou": ou, "d": d.isoformat(), "m": m, "r": r, "v": visit if rnd.random() > 0.02 else None})
            n += 1
            if r == "pos" and rnd.random() < 0.15:  # a slide as well as an RDT on the same visit
                tests.append({"id": f"T{n:05d}", "p": p, "ou": ou, "d": d.isoformat(), "m": "bs", "r": "pos", "v": visit})
                n += 1
            if rnd.random() < 0.03:  # a second, separate visit on the same day (double entry)
                tests.append({"id": f"T{n:05d}", "p": p, "ou": ou, "d": d.isoformat(), "m": "rdt", "r": r, "v": f"V{n:05d}x"})
                n += 1
            if r == "pos" and rnd.random() < 0.7:
                code = rnd.choice(["M04A03501A730E", "M04A03501A731E", "M04A03507A745E"])
                meds.append({"id": f"M{n:05d}", "p": p, "ou": ou, "d": d.isoformat(), "v": visit, "code": code, "qty": 24, "qtyRx": rnd.choice([24, 24, 18, None])})
            d = d + timedelta(days=rnd.choice([0, 3, 9, 14, 21, 27, 28, 29, 40, 60]))
            if d > date(2026, 11, 30):
                break
    json.dump({"units": units, "tests": tests, "meds": meds, "today": "2026-12-02"}, open(path, "w"), indent=0)
    print(f"wrote {len(tests)} tests, {len(meds)} medicines for 400 synthetic people -> {path}")


def golden(src: str, out: str) -> None:
    D = json.load(open(src))
    units, tests, meds = D["units"], D["tests"], D["meds"]
    def facs_under(u):
        kids = [k for k, v in units.items() if v["parent"] == u]
        return [u] if units[u]["level"] == 6 else [f for k in kids for f in facs_under(k)]
    med_visits = defaultdict(list)
    for m in meds:
        if m["v"]:
            med_visits[m["v"]].append(m)
    # positive encounters
    enc = {}
    for t in tests:
        if t["r"] != "pos":
            continue
        key = (t["p"], t["v"] or "test:" + t["id"])
        e = enc.setdefault(key, {"p": t["p"], "ou": t["ou"], "d": t["d"], "v": t["v"]})
        if t["d"] < e["d"]:
            e["d"], e["ou"] = t["d"], t["ou"]
    for e in enc.values():
        ms = med_visits.get(e["v"], []) if e["v"] else []
        e["treated"] = bool(ms)
        e["al"] = any(m["code"] in ("M04A03501A730E", "M04A03501A731E") for m in ms)
    by_p = defaultdict(list)
    for (p, k), e in enc.items():
        by_p[p].append((e["d"], f"{p}|{k}", e))
    pairs = []
    for p, es in by_p.items():
        es.sort()
        for (_, _, a), (_, _, b) in zip(es, es[1:]):
            g = days(a["d"], b["d"])
            if MIN_GAP <= g <= MAX_GAP:
                pairs.append({"p": p, "first": a["d"], "second": b["d"], "ou": b["ou"], "gap": g})
    visits_day = defaultdict(set)
    for t in tests:
        visits_day[(t["p"], t["d"])].add(t["v"] or "test:" + t["id"])
    same_day = sorted(f"{p}|{d}" for (p, d), v in visits_day.items() if len(v) > 1)

    months = ["202607", "202608", "202609", "202610", "202611"]
    result = {}
    for u in ["D1", "S0", "S1", "S2", "F00", "F11"]:
        fs = set(facs_under(u))
        for per in [("all", months)] + [(m, [m]) for m in months]:
            pid, ms = per
            ts = [t for t in tests if t["ou"] in fs and month(t["d"]) in ms]
            pos = sum(t["r"] == "pos" for t in ts)
            neg = sum(t["r"] == "neg" for t in ts)
            blank_old = sum(1 for t in ts if t["r"] == "nr" and days(t["d"], D["today"]) > 7)
            es = [e for e in enc.values() if e["ou"] in fs and month(e["d"]) in ms]
            people = {e["p"] for e in es}
            ps = [x for x in pairs if x["ou"] in fs and month(x["second"]) in ms]
            result[f"{u}|{pid}"] = {
                "tests": len(ts), "rdt": sum(t["m"] == "rdt" for t in ts), "bs": sum(t["m"] == "bs" for t in ts),
                "pos": pos, "neg": neg, "blankOld": blank_old,
                "positivity": round(100 * pos / (pos + neg), 1) if pos + neg else None,
                "encounters": len(es), "positivePatients": len(people),
                "suspectedPatients": len({x["p"] for x in ps}), "suspectedPairs": len(ps),
                "treated": sum(e["treated"] for e in es), "al": sum(e["al"] for e in es),
            }
    json.dump({"results": result, "sameDay": same_day, "pairs": len(pairs)}, open(out, "w"), indent=1, sort_keys=True)
    print(f"golden: {len(result)} place-period results, {len(pairs)} repeat pairs, {len(same_day)} same-day issues -> {out}")


if __name__ == "__main__":
    if sys.argv[1] == "make-fixture":
        make_fixture(sys.argv[2])
    else:
        golden(sys.argv[2], sys.argv[3])
