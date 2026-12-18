# SPDX-License-Identifier: MIT
"""Crops of the original aerial images as used by the Task 2 and Task 3 baselines: the window of the CSV (projection
of the query's view frustum, 6-60 m ahead, ground to 15 m above, with a 15 % margin) cut from the full-resolution
original and turned by the upright angle so that the world vertical points up (oblique views are taken with any roll
about the optical axis), optionally resized to --max_side.
Writes <out>/<id>.jpg and <out>/crops.csv with id, query, aerial_image and the affine transform a11 a12 a13 a21 a22 a23
that maps crop pixels (u, v) to pixels of the original image: x = a11 u + a12 v + a13, y = a21 u + a22 v + a23.
ids: the pair id for Task 3, <query>_<rank> for the Task 2 candidates.
Usage: aerial_crops.py --task 3 --map M0 --out crops_M0 [--max_side 1600] [--root <release root>] [--limit N]"""
import argparse
import os

import cv2
import numpy as np

from s2s_common import MAPS, default_root, read_table


def crop(img, x0, y0, x1, y1, angle, max_side=0):
    c = img[y0:y1, x0:x1]
    ch, cw = c.shape[:2]
    cs, sn = abs(np.cos(np.radians(angle))), abs(np.sin(np.radians(angle)))
    nw, nh = int(round(ch * sn + cw * cs)), int(round(ch * cs + cw * sn))
    M = cv2.getRotationMatrix2D((cw / 2, ch / 2), angle, 1.0)
    M[0, 2] += (nw - cw) / 2
    M[1, 2] += (nh - ch) / 2
    c = cv2.warpAffine(c, M, (nw, nh), flags=cv2.INTER_LINEAR, borderValue=(0, 0, 0))
    rs = min(1.0, max_side / max(c.shape[:2])) if max_side else 1.0
    if rs < 1.0:
        c = cv2.resize(c, None, fx=rs, fy=rs, interpolation=cv2.INTER_AREA)
    Minv = cv2.invertAffineTransform(M)
    A = np.c_[Minv[:, :2] / rs, Minv[:, 2] + np.array([x0, y0])]
    return c, A


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--task", choices=("2", "3"), required=True)
    ap.add_argument("--map", choices=MAPS, required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--max_side", type=int, default=0)
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--root", default=default_root())
    a = ap.parse_args()
    f = f"task3/pairs_{a.map}.csv" if a.task == "3" else f"task2/candidates_{a.map}.csv"
    rows = read_table(os.path.join(a.root, "benchmark", f))
    if a.limit:
        rows = rows[:a.limit]
    os.makedirs(a.out, exist_ok=True)
    cache = {}
    with open(os.path.join(a.out, "crops.csv"), "w") as fo:
        fo.write("id,query,aerial_image,a11,a12,a13,a21,a22,a23\n")
        for r in rows:
            if not r["crop_x0"]:
                continue
            cid = r["pair"] if a.task == "3" else f"{r['query']}_{r['rank']}"
            if r["aerial_image"] not in cache:
                cache.clear()
                cache[r["aerial_image"]] = cv2.imread(os.path.join(a.root, r["aerial_image"]), cv2.IMREAD_COLOR)
            img = cache[r["aerial_image"]]
            c, A = crop(img, *(int(r[k]) for k in ("crop_x0", "crop_y0", "crop_x1", "crop_y1")), float(r["upright_angle_deg"]), a.max_side)
            cv2.imwrite(os.path.join(a.out, f"{cid}.jpg"), c, [cv2.IMWRITE_JPEG_QUALITY, 95])
            fo.write(f"{cid},{r['query']},{r['aerial_image']}," + ",".join("%.6f" % v for v in A.ravel()) + "\n")
    print(f"{len(rows)} crops written to {a.out}")


if __name__ == "__main__":
    main()
