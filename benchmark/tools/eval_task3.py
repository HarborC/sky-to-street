# SPDX-License-Identifier: MIT
"""Task 3 (aerial-ground image matching): correct matches and relative-pose accuracy of the pairs of
benchmark/task3/pairs_<map>.csv (each query image with its three best aerial views of an epoch).

Matches: NPZ with arrays pair (N, int: pair id of the CSV), query_xy (N x 2: pixels of the full-resolution ground
image, 2592 x 1944) and aerial_xy (N x 2: pixels of the full-resolution original aerial image, 8192 x 5460), in OpenCV
pixel coordinates. Pairs without matches count with zero matches and a failed pose.
Correct match: the aerial pixel, lifted to 3D with the MVS depth map, lies within 1 deg of the reference ray of the
ground pixel (reference camera pose: REF-indep for M0, REF-full otherwise, benchmark/task2/queries.csv). Precision:
correct / matches with an MVS depth. Relative pose: five-point algorithm in RANSAC on normalized coordinates
(threshold 2.5e-4, confidence 0.9999, OpenCV RNG seeded with the pair id), error = max(rotation error, angle between
the estimated and reference translation directions); AUC of its cumulative distribution up to 5, 10 and 20 deg.
Reported overall, per scene class and per bin of the angle between the optical axes, with 95 % bootstrap intervals of
the AUC@10 over queries.
Usage: eval_task3.py --map M0 --matches matches.npz [--root <release root>] [--workers 8] [--json out.json]"""
import argparse
import json
import os
from multiprocessing import Pool

import numpy as np

from s2s_common import CLASSES, AerialEpoch, default_root, read_poses, read_query_camera, read_table, ref_variant

ANGLE_DEG = 1.0
RANSAC_TH = 2.5e-4
_W = {}
_trapz = getattr(np, "trapezoid", None) or np.trapz


def pose_auc(errors, thresholds=(5, 10, 20)):
    e = np.sort(np.asarray(errors, float))
    if len(e) == 0:
        return [np.nan] * len(thresholds)
    rec = np.arange(1, len(e) + 1) / len(e)
    e, rec = np.r_[0.0, e], np.r_[0.0, rec]
    out = []
    for t in thresholds:
        i = np.searchsorted(e, t)
        r, x = np.r_[rec[:i], rec[i - 1]], np.r_[e[:i], t]
        out.append(float(_trapz(r, x=x) / t * 100))
    return out


def angle_deg(R):
    return float(np.degrees(np.arccos(np.clip((np.trace(R) - 1) / 2, -1, 1))))


def _init(root, map_name):
    import cv2
    cv2.setNumThreads(1)
    _W["ep"] = AerialEpoch(root, map_name)
    _W["KQ"], _W["DQ"] = read_query_camera(root)


def pair_eval(job):
    import cv2
    p, aerial, G, q, a = job
    nm = len(q)
    if nm == 0:
        return 0, 0, 0, 180.0
    ep, KQ, DQ = _W["ep"], _W["KQ"], _W["DQ"]
    X, d, x1 = ep.lift(aerial, a)
    x0 = cv2.undistortPoints(np.asarray(q, np.float64).reshape(-1, 1, 2), KQ, DQ).reshape(-1, 2)
    ok = d > 0
    nc = 0
    if ok.any():
        xc = (X[ok] - G[:3, 3]) @ G[:3, :3]
        r0 = np.c_[x0[ok], np.ones(ok.sum())]
        cosang = np.einsum("ni,ni->n", r0, xc) / np.linalg.norm(r0, axis=1) / np.maximum(np.linalg.norm(xc, axis=1), 1e-9)
        nc = int(np.sum(np.degrees(np.arccos(np.clip(cosang, -1, 1))) < ANGLE_DEG))
    err = 180.0
    if nm >= 5:
        cv2.setRNGSeed(int(p))
        E, inl = cv2.findEssentialMat(x0, x1, np.eye(3), method=cv2.RANSAC, prob=0.9999, threshold=RANSAC_TH)
        if E is not None and E.shape == (3, 3):
            _, R_e, t_e, _ = cv2.recoverPose(E, x0, x1, np.eye(3), mask=inl)
            R_a, t_a = ep.pose(aerial)
            R_gt, t_gt = R_a @ G[:3, :3], R_a @ G[:3, 3] + t_a
            eR = angle_deg(R_e.T @ R_gt)
            et = float(np.degrees(np.arccos(np.clip(abs(t_e[:, 0] @ t_gt) / np.linalg.norm(t_gt), -1, 1))))
            err = max(eR, et)
    return nm, int(ok.sum()), nc, err


def auc10_ci(err, qid, n=2000, seed=0):
    """95 % bootstrap interval of the AUC@10 deg, resampling queries (with all their pairs)."""
    uq, inv = np.unique(qid, return_inverse=True)
    groups = [np.where(inv == j)[0] for j in range(len(uq))]
    rng = np.random.default_rng(seed)
    vals = [pose_auc(err[np.concatenate([groups[j] for j in rng.integers(0, len(uq), len(uq))])], (10,))[0] for _ in range(n)]
    return float(np.percentile(vals, 2.5)), float(np.percentile(vals, 97.5))


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--map", choices=("M0", "M1", "M2"), required=True)
    ap.add_argument("--matches", required=True)
    ap.add_argument("--root", default=default_root())
    ap.add_argument("--workers", type=int, default=8)
    ap.add_argument("--gaps", default="40,50,60,70", help="bin edges of the angle between the optical axes (deg)")
    ap.add_argument("--json")
    a = ap.parse_args()
    pairs = read_table(os.path.join(a.root, "benchmark", "task3", f"pairs_{a.map}.csv"))
    ref = read_poses(os.path.join(a.root, "benchmark", "task2", "queries.csv"), prefix=f"ref_{ref_variant(a.map)}_")
    z = np.load(a.matches)
    pid, qxy, axy = z["pair"].astype(np.int64), z["query_xy"], z["aerial_xy"]
    order = np.argsort(pid, kind="stable")
    pid, qxy, axy = pid[order], qxy[order], axy[order]
    b = np.searchsorted(pid, np.arange(len(pairs) + 1))
    jobs = [(p, r["aerial_image"], ref[r["query"]], qxy[b[p]:b[p + 1]], axy[b[p]:b[p + 1]]) for p, r in enumerate(pairs)]
    with Pool(a.workers, initializer=_init, initargs=(a.root, a.map)) as pool:
        res = np.array(pool.map(pair_eval, jobs, chunksize=4))
    nm, nd, nc, err = res[:, 0], res[:, 1], res[:, 2], res[:, 3]
    cls = np.array([int(r["scene_class"]) for r in pairs])
    gap = np.array([float(r["optical_axes_angle_deg"]) for r in pairs])
    qid = np.array([r["query"] for r in pairs])
    auc = pose_auc(err)
    out = {"map": a.map, "pairs": len(pairs), "matches_per_pair": float(nm.mean()), "correct_per_pair": float(nc.mean()),
           "precision_percent": float(nc.sum() / max(nd.sum(), 1) * 100), "auc_5_10_20": auc, "pose_within_10deg_percent": float(np.mean(err < 10) * 100),
           "median_optical_axes_angle_deg": float(np.median(gap)), "per_class": {}, "per_angle_bin": {}}
    print(f"Task 3, {a.map}: {len(pairs)} pairs (median angle between optical axes {np.median(gap):.0f} deg) | matches {nm.mean():.0f}, "
          f"correct {nc.mean():.1f} ({out['precision_percent']:.1f}%) | AUC@5/10/20 {auc[0]:.1f}/{auc[1]:.1f}/{auc[2]:.1f} | "
          f"pose within 10 deg {out['pose_within_10deg_percent']:.1f}%")
    for c, name in CLASSES.items():
        m = cls == c
        if m.any():
            lo, hi = auc10_ci(err[m], qid[m])
            out["per_class"][name] = {"pairs": int(m.sum()), "correct_per_pair": float(nc[m].mean()), "auc10": pose_auc(err[m], (10,))[0], "auc10_ci95": [lo, hi]}
            print(f"  {name}: {m.sum()} pairs, correct {nc[m].mean():.1f}, AUC@10 {out['per_class'][name]['auc10']:.1f} (95% CI {lo:.1f}-{hi:.1f})")
    edges = [float(x) for x in a.gaps.split(",")]
    for lo_, hi_ in zip(edges[:-1], edges[1:]):
        m = (gap >= lo_) & (gap < hi_)
        if m.any():
            lo, hi = auc10_ci(err[m], qid[m])
            key = f"{lo_:g}-{hi_:g}"
            out["per_angle_bin"][key] = {"pairs": int(m.sum()), "correct_per_pair": float(nc[m].mean()), "auc10": pose_auc(err[m], (10,))[0], "auc10_ci95": [lo, hi]}
            print(f"  optical axes {key} deg: {m.sum()} pairs, correct {nc[m].mean():.1f}, AUC@10 {out['per_angle_bin'][key]['auc10']:.1f} (95% CI {lo:.1f}-{hi:.1f})")
    if a.json:
        json.dump(out, open(a.json, "w"), indent=1)


if __name__ == "__main__":
    main()
