# SPDX-License-Identifier: MIT
"""Task 1 (map-aided tracking without GNSS): position errors of the estimated poses at the tracking keyframes.

Estimates: either a CSV with columns sequence, keyframe, x, y, z, qx, qy, qz, qw (the estimate of each keyframe of
benchmark/task1/tracking_keyframes.csv, e.g. the causal estimate of a filter or fixed-lag smoother), or one TUM
trajectory per sequence (--tum_dir with SeqNN.txt), interpolated at the keyframe times. Missing keyframes count as lost.
The reference is REF-indep for M0 and REF-full otherwise (ground/SeqNN/reference_*.txt). A run starts at the reference
pose of its first keyframe. Reported: median position error over the keyframes and share of keyframes more than 5 m
off, overall and per sequence.
Usage: eval_tracking.py --map M0 (--estimates est.csv | --tum_dir dir) [--root <release root>] [--json out.json]"""
import argparse
import json
import os

import numpy as np

from s2s_common import MAPS, Trajectory, default_root, pose_matrix, read_table, ref_variant

LOST_M = 5.0


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--map", choices=MAPS, required=True)
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--estimates")
    g.add_argument("--tum_dir")
    ap.add_argument("--root", default=default_root())
    ap.add_argument("--json")
    a = ap.parse_args()
    kf = read_table(os.path.join(a.root, "benchmark", "task1", "tracking_keyframes.csv"))
    est = {}
    if a.estimates:
        for r in read_table(a.estimates):
            try:
                est[(r["sequence"], int(r["keyframe"]))] = pose_matrix([float(r[c]) for c in ("x", "y", "z", "qx", "qy", "qz", "qw")])
            except (KeyError, ValueError):
                continue
    refs, tums, err = {}, {}, {}
    for r in kf:
        s, k, t = r["sequence"], int(r["keyframe"]), float(r["t_unix"])
        if s not in refs:
            refs[s] = Trajectory(os.path.join(a.root, "ground", s, f"reference_{ref_variant(a.map)}.txt"))
            if a.tum_dir:
                p = os.path.join(a.tum_dir, f"{s}.txt")
                tums[s] = Trajectory(p) if os.path.exists(p) else None
        if a.tum_dir:
            tr = tums[s]
            T = tr(t) if tr is not None and tr.t[0] <= t <= tr.t[-1] else None
        else:
            T = est.get((s, k))
        e = np.linalg.norm(T[:3, 3] - refs[s](t)[:3, 3]) if T is not None else np.inf
        err.setdefault(s, []).append(e)
    allerr = np.concatenate([np.array(v) for v in err.values()])
    res = {"map": a.map, "keyframes": len(allerr), "median_error_m": float(np.median(allerr)), "lost_percent": 100 * float(np.mean(allerr > LOST_M)),
           "per_sequence": {s: {"keyframes": len(v), "median_error_m": float(np.median(v)), "lost_percent": 100 * float(np.mean(np.array(v) > LOST_M))}
                            for s, v in err.items()}}
    print(f"Tracking, {a.map}: {res['keyframes']} keyframes, median error {res['median_error_m']:.2f} m, lost (> {LOST_M:g} m) {res['lost_percent']:.0f}%")
    for s, v in res["per_sequence"].items():
        print(f"  {s}: {v['keyframes']} keyframes, median {v['median_error_m']:.2f} m, lost {v['lost_percent']:.0f}%")
    if a.json:
        json.dump(res, open(a.json, "w"), indent=1)


if __name__ == "__main__":
    main()
