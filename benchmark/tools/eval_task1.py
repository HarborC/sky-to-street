# SPDX-License-Identifier: MIT
"""Task 1 (LiDAR-to-aerial-map relocalization): recall of estimated body poses of the query submaps.

Estimates: CSV with columns query, x, y, z, qx, qy, qz, qw (body-to-world pose of each query in the S2S frame of the
release); queries without a (finite) estimate count as failures. The reference is REF-indep for M0 and REF-full for
M1, M2 and M2g (benchmark/task1/queries.csv). Reported: recall at 0.5 m / 2 deg and 1 m / 5 deg with 95 % bootstrap
intervals over queries, per scene class, and the median errors of the successful queries.
Query sets: main = Seq00-05 (379 queries), march = Seq06-07 (69), all.
Usage: eval_task1.py --map M0 --estimates est.csv [--set main] [--root <release root>] [--json out.json]"""
import argparse
import json
import os

import numpy as np

from s2s_common import CLASSES, MAPS, bootstrap_ci, default_root, pose_errors, read_poses, read_table, ref_variant

THRESHOLDS = ((0.5, 2.0), (1.0, 5.0))
SETS = {"main": {f"Seq{i:02d}" for i in range(6)}, "march": {"Seq06", "Seq07"}, "all": {f"Seq{i:02d}" for i in range(8)}}


def evaluate(root, map_name, est, qset="main", thresholds=THRESHOLDS):
    path = os.path.join(root, "benchmark", "task1", "queries.csv")
    rows = [r for r in read_table(path) if r["sequence"] in SETS[qset] and r.get("valid", "1") != "0"]  # rows without a valid reference are not evaluated
    ref = read_poses(path, prefix=f"ref_{ref_variant(map_name)}_")
    et, er, cls = [], [], []
    for r in rows:
        if r["query"] in est:
            e = pose_errors(est[r["query"]], ref[r["query"]])
        else:
            e = (np.inf, np.inf)
        et.append(e[0])
        er.append(e[1])
        cls.append(int(r["scene_class"]))
    et, er, cls = np.array(et), np.array(er), np.array(cls)
    out = {"map": map_name, "set": qset, "queries": len(rows), "estimated": int(np.isfinite(et).sum()), "recall": {}}
    for dt, dr in thresholds:
        ok = (et < dt) & (er < dr)
        lo, hi = bootstrap_ci(ok)
        key = f"{dt:g}m_{dr:g}deg"
        out["recall"][key] = {"all": 100 * ok.mean(), "ci95": [100 * lo, 100 * hi],
                              **{CLASSES[c]: 100 * ok[cls == c].mean() for c in CLASSES if np.any(cls == c)},
                              "median_error_m_deg": [float(np.median(et[ok])), float(np.median(er[ok]))] if ok.any() else None}
    out["class_counts"] = {CLASSES[c]: int(np.sum(cls == c)) for c in CLASSES}
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--map", choices=MAPS, required=True)
    ap.add_argument("--estimates", required=True)
    ap.add_argument("--set", choices=sorted(SETS), default="main")
    ap.add_argument("--root", default=default_root())
    ap.add_argument("--json")
    a = ap.parse_args()
    res = evaluate(a.root, a.map, read_poses(a.estimates), a.set)
    print(f"Task 1, {a.map}, {res['set']} queries: {res['queries']} ({res['estimated']} estimated); classes {res['class_counts']}")
    for key, r in res["recall"].items():
        print(f"  recall@{key}: {r['all']:.1f}% (95% CI {r['ci95'][0]:.1f}-{r['ci95'][1]:.1f}) | "
              + ", ".join(f"{c} {r[c]:.1f}%" for c in CLASSES.values() if c in r))
    if a.json:
        json.dump(res, open(a.json, "w"), indent=1)


if __name__ == "__main__":
    main()
