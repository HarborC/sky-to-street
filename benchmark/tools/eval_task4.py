# SPDX-License-Identifier: MIT
"""Task 4 (aerial-ground map completion): how much of what the robot sees in the test sequence is contained in a map.

Reference: benchmark/task4/reference_points.ply, the LiDAR points of Seq03 within 40 m of the robot at 140 frames
(+-0.5 s each) in a 150 x 150 m window, placed with REF-indep (no aerial data) and thinned to 10 cm voxels, with the
scene class of the frame and the height above the road. Map: one or more point clouds (PLY, PCD, NPY or text files, or
directories of them such as aerial/<epoch>/dense/tiles; only points within 5 m of the reference's bounding box are
used), e.g. the dense cloud of an epoch, the ground LiDAR of the other runs (benchmark/task4/ground_other_runs.ply), or
both; several clouds are merged. Reported: share of reference points within 0.3, 0.5 and 1 m of the map, and within
0.5 m along buildings, under canopy and per height band above the road (road surface below 0.3 m, 0.3-3 m, 3-8 m,
above 8 m, and 0.3-8 m as in the paper).
Usage: eval_task4.py --maps <file or dir> [...] [--root <release root>] [--json out.json]
  e.g. from benchmark/tools: --maps ../../aerial/2024-12_M0/dense/tiles (M0), --maps ../task4/ground_other_runs.ply
  (ground of the other runs), --maps ../../aerial/2024-12_M0/dense/tiles ../task4/ground_other_runs.ply (M0 + ground)"""
import argparse
import csv
import json
import os

import numpy as np
from scipy.spatial import cKDTree

from s2s_common import CLASSES, default_root, read_ply, read_xyz

TOLERANCES = (0.3, 0.5, 1.0)
BANDS = (("road surface", -99.0, 0.3), ("0.3-3 m", 0.3, 3.0), ("3-8 m", 3.0, 8.0), ("above 8 m", 8.0, 999.0), ("0.3-8 m", 0.3, 8.0))


def map_files(paths, lo, hi):
    out = []
    for p in paths:
        if os.path.isdir(p):
            idx = os.path.join(os.path.dirname(os.path.normpath(p)), "tiles.csv")
            names = sorted(f for f in os.listdir(p) if os.path.splitext(f)[1].lower() in (".ply", ".pcd", ".npy", ".txt", ".xyz"))
            if os.path.exists(idx):  # tiles: only those that overlap the reference
                keep = {r["tile"] for r in csv.DictReader(open(idx)) if float(r["xmax"]) >= lo[0] and float(r["xmin"]) <= hi[0]
                        and float(r["ymax"]) >= lo[1] and float(r["ymin"]) <= hi[1]}
                names = [f for f in names if os.path.splitext(f)[0] in keep]
            out += [os.path.join(p, f) for f in names]
        else:
            out.append(p)
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--maps", nargs="+", required=True)
    ap.add_argument("--root", default=default_root())
    ap.add_argument("--json")
    a = ap.parse_args()
    ref = read_ply(os.path.join(a.root, "benchmark", "task4", "reference_points.ply"))
    P = np.stack([ref["x"], ref["y"], ref["z"]], 1).astype(np.float64)
    cls, hgt = ref["scene_class"].astype(int), ref["height_above_road"].astype(np.float64)
    lo, hi = P.min(0) - 5, P.max(0) + 5
    parts = []
    for f in map_files(a.maps, lo, hi):
        X = read_xyz(f)
        parts.append(X[np.all((X >= lo) & (X <= hi), axis=1)])
    M = np.vstack(parts) if parts else np.zeros((0, 3))
    d = cKDTree(M).query(P, distance_upper_bound=max(TOLERANCES) + 0.01, workers=-1)[0] if len(M) else np.full(len(P), np.inf)
    res = {"reference_points": len(P), "map_points_used": len(M), "complete_percent": {f"{t:g}m": 100 * float(np.mean(d < t)) for t in TOLERANCES},
           "complete_0.5m_per_class": {CLASSES[c]: 100 * float(np.mean(d[cls == c] < 0.5)) for c in CLASSES if np.any(cls == c)},
           "complete_0.5m_per_height": {n: 100 * float(np.mean(d[(hgt >= b0) & (hgt < b1)] < 0.5)) for n, b0, b1 in BANDS},
           "height_share_percent": {n: 100 * float(np.mean((hgt >= b0) & (hgt < b1))) for n, b0, b1 in BANDS}}
    print(f"Task 4: {len(P)} reference points, {len(M)} map points within reach | complete within "
          + ", ".join(f"{k} {v:.0f}%" for k, v in res["complete_percent"].items()))
    print("  within 0.5 m: " + ", ".join(f"{k} {v:.0f}%" for k, v in res["complete_0.5m_per_class"].items()) + " | "
          + ", ".join(f"{k} {v:.0f}% (of {res['height_share_percent'][k]:.0f}%)" for k, v in res["complete_0.5m_per_height"].items()))
    if a.json:
        json.dump(res, open(a.json, "w"), indent=1)


if __name__ == "__main__":
    main()
