# SPDX-License-Identifier: MIT
"""Task 2 (camera-to-aerial-model 6-DoF localization): recall of estimated camera poses of the query images.

Estimates: CSV with columns query, x, y, z, qx, qy, qz, qw (camera-to-world pose of each query image; camera x right,
y down, z forward); queries without a (finite) estimate count as failures. The reference camera pose is REF-indep
(M0) or REF-full (M1, M2, M2g) composed with T_body_camera (benchmark/task2/queries.csv). Reported: recall at
0.5 m / 5 deg, 1 m / 10 deg and 5 m / 10 deg with 95 % bootstrap intervals over queries, and per scene class.
Usage: eval_task2.py --map M0 --estimates est.csv [--root <release root>] [--json out.json]"""
import argparse
import json
import os

import numpy as np

from s2s_common import CLASSES, MAPS, bootstrap_ci, default_root, pose_errors, read_poses, read_table, ref_variant

THRESHOLDS = ((0.5, 5.0), (1.0, 10.0), (5.0, 10.0))


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--map", choices=MAPS, required=True)
    ap.add_argument("--estimates", required=True)
    ap.add_argument("--root", default=default_root())
    ap.add_argument("--json")
    a = ap.parse_args()
    path = os.path.join(a.root, "benchmark", "task2", "queries.csv")
    rows = read_table(path)
    ref = read_poses(path, prefix=f"ref_{ref_variant(a.map)}_")
    est = read_poses(a.estimates)
    e = np.array([pose_errors(est[r["query"]], ref[r["query"]]) if r["query"] in est else (np.inf, np.inf) for r in rows])
    cls = np.array([int(r["scene_class"]) for r in rows])
    res = {"map": a.map, "queries": len(rows), "estimated": int(np.isfinite(e[:, 0]).sum()), "recall": {},
           "class_counts": {CLASSES[c]: int(np.sum(cls == c)) for c in CLASSES}}
    print(f"Task 2, {a.map}: {res['queries']} queries ({res['estimated']} estimated)")
    for dt, dr in THRESHOLDS:
        ok = (e[:, 0] < dt) & (e[:, 1] < dr)
        lo, hi = bootstrap_ci(ok)
        r = {"all": 100 * ok.mean(), "ci95": [100 * lo, 100 * hi], **{CLASSES[c]: 100 * ok[cls == c].mean() for c in CLASSES if np.any(cls == c)}}
        res["recall"][f"{dt:g}m_{dr:g}deg"] = r
        print(f"  recall@{dt:g}m/{dr:g}deg: {r['all']:.1f}% (95% CI {lo * 100:.1f}-{hi * 100:.1f}) | "
              + ", ".join(f"{c} {r[c]:.1f}%" for c in CLASSES.values() if c in r))
    if a.json:
        json.dump(res, open(a.json, "w"), indent=1)


if __name__ == "__main__":
    main()
