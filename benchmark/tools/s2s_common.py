# SPDX-License-Identifier: MIT
"""Helpers shared by the Sky-to-Street benchmark tools: readers for the release formats (CSV poses, binary PCD and PLY,
TUM trajectories, COLMAP models and depth maps), pose errors, bootstrap intervals, and the lifting of pixels of the
original aerial images to 3D with the MVS depth maps. Requires numpy and scipy; lifting also needs OpenCV (cv2).

Conventions: poses are sensor-to-world transforms in the S2S frame of the release, given as x y z qx qy qz qw;
body frame x forward, y left, z up; camera frames x right, y down, z forward. Pixel coordinates follow OpenCV (the
centre of the top-left pixel is (0, 0)) and refer to the full-resolution images (ground 2592 x 1944, aerial
8192 x 5460)."""
import csv
import os
import re
import struct

import numpy as np
from scipy.spatial.transform import Rotation, Slerp

POSE = ("x", "y", "z", "qx", "qy", "qz", "qw")
MAPS = ("M0", "M1", "M2", "M2g")
MAP_DIRS = {"M0": "2024-12_M0", "M1": "2021-11_M1", "M2": "2021-06_M2", "M2g": "2021-06_M2"}
DEPTH_DIRS = {"M0": "depth", "M1": "depth", "M2": "depth", "M2g": "depth_gsd16"}
CLASSES = {0: "open", 1: "building", 2: "canopy"}


def ref_variant(map_name):
    """Results in M0 are evaluated against REF-indep (no aerial data), results in the older epochs against REF-full."""
    return "indep" if map_name == "M0" else "full"


def default_root():
    """Release root: $SKY2STREET_ROOT, else two levels above this file (benchmark/tools/)."""
    return os.environ.get("SKY2STREET_ROOT", os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..")))


def pose_matrix(v):
    T = np.eye(4)
    T[:3, :3] = Rotation.from_quat(np.asarray(v[3:7], float)).as_matrix()
    T[:3, 3] = np.asarray(v[:3], float)
    return T


def read_table(path):
    with open(path, newline="") as f:
        return list(csv.DictReader(f))


def read_poses(path, key="query", prefix=""):
    """CSV with a key column and x, y, z, qx, qy, qz, qw (optionally with a prefix) -> {key: 4 x 4}; rows with missing
    or non-finite values are skipped (they count as failures in the evaluations)."""
    out = {}
    for r in read_table(path):
        try:
            v = [float(r[prefix + c]) for c in POSE]
        except (KeyError, ValueError, TypeError):
            continue
        if np.all(np.isfinite(v)) and np.linalg.norm(v[3:]) > 0:
            out[r[key]] = pose_matrix(v)
    return out


def pose_errors(T, G):
    """Position error (m) and rotation angle error (deg) of the estimate T against the reference G."""
    dt = float(np.linalg.norm(T[:3, 3] - G[:3, 3]))
    dr = float(np.degrees(np.linalg.norm(Rotation.from_matrix(G[:3, :3].T @ T[:3, :3]).as_rotvec())))
    return dt, dr


def bootstrap_ci(x, n=10000, seed=0):
    """95 % bootstrap interval of the mean of x over queries (in the units of x)."""
    x = np.asarray(x, float)
    if len(x) == 0:
        return np.nan, np.nan
    rng = np.random.default_rng(seed)
    m = np.array([x[rng.integers(0, len(x), len(x))].mean() for _ in range(n)])
    return float(np.percentile(m, 2.5)), float(np.percentile(m, 97.5))


def read_pcd(path):
    """Binary PCD -> structured array with the fields of the file (x, y, z, ...)."""
    with open(path, "rb") as f:
        fields, sizes, types, n = [], [], [], 0
        while True:
            line = f.readline().decode("ascii").strip()
            if line.startswith("FIELDS"):
                fields = line.split()[1:]
            elif line.startswith("SIZE"):
                sizes = [int(x) for x in line.split()[1:]]
            elif line.startswith("TYPE"):
                types = line.split()[1:]
            elif line.startswith("POINTS"):
                n = int(line.split()[1])
            elif line.startswith("DATA"):
                if line.split()[1] != "binary":
                    raise ValueError(f"{path}: only binary PCD files are supported")
                break
        dt = np.dtype([(nm, {"F": "<f", "U": "<u", "I": "<i"}[t] + str(s)) for nm, s, t in zip(fields, sizes, types)])
        return np.fromfile(f, dtype=dt, count=n)


PLY_TYPES = {"float": "<f4", "float32": "<f4", "double": "<f8", "float64": "<f8", "uchar": "u1", "uint8": "u1", "char": "i1",
             "int8": "i1", "ushort": "<u2", "uint16": "<u2", "short": "<i2", "int16": "<i2", "uint": "<u4", "uint32": "<u4",
             "int": "<i4", "int32": "<i4"}


def read_ply(path):
    """Binary little-endian PLY whose first element is 'vertex' (as in the release) -> structured array."""
    with open(path, "rb") as f:
        if f.readline().strip() != b"ply":
            raise ValueError(f"{path}: not a PLY file")
        names, types, n, fmt, first, in_vertex = [], [], 0, None, True, False
        while True:
            line = f.readline().decode("ascii").strip()
            if line.startswith("format"):
                fmt = line.split()[1]
            elif line.startswith("element"):
                in_vertex = line.split()[1] == "vertex" and first
                first = False
                if in_vertex:
                    n = int(line.split()[2])
            elif line.startswith("property") and in_vertex:
                _, t, name = line.split()
                names.append(name)
                types.append(PLY_TYPES[t])
            elif line == "end_header":
                break
        if fmt != "binary_little_endian":
            raise ValueError(f"{path}: only binary little-endian PLY files are supported")
        return np.fromfile(f, dtype=np.dtype(list(zip(names, types))), count=n)


def read_xyz(path):
    """Points (N x 3, float64) of a PLY, PCD, NPY (N x 3) or text (x y z per line) file."""
    ext = os.path.splitext(path)[1].lower()
    if ext == ".ply":
        d = read_ply(path)
    elif ext == ".pcd":
        d = read_pcd(path)
    elif ext == ".npy":
        return np.load(path)[:, :3].astype(np.float64)
    else:
        return np.loadtxt(path, usecols=(0, 1, 2), comments="#").astype(np.float64)
    return np.stack([d["x"], d["y"], d["z"]], 1).astype(np.float64)


class Trajectory:
    """TUM trajectory (t x y z qx qy qz qw) with linear / spherical interpolation."""

    def __init__(self, path_or_array):
        a = np.loadtxt(path_or_array, comments="#") if isinstance(path_or_array, str) else np.asarray(path_or_array)
        self.t, self.p = a[:, 0], a[:, 1:4]
        self.slerp = Slerp(self.t, Rotation.from_quat(a[:, 4:8]))

    def __call__(self, t):
        T = np.eye(4)
        T[:3, :3] = self.slerp([t]).as_matrix()[0]
        T[:3, 3] = [np.interp(t, self.t, self.p[:, k]) for k in range(3)]
        return T


# ------------------------------------------------------------------ COLMAP models and depth maps
CAMERA_MODELS = {0: ("SIMPLE_PINHOLE", 3), 1: ("PINHOLE", 4), 2: ("SIMPLE_RADIAL", 4), 3: ("RADIAL", 5), 4: ("OPENCV", 8),
                 5: ("OPENCV_FISHEYE", 8), 6: ("FULL_OPENCV", 12), 7: ("FOV", 5), 8: ("SIMPLE_RADIAL_FISHEYE", 4),
                 9: ("RADIAL_FISHEYE", 5), 10: ("THIN_PRISM_FISHEYE", 12)}


def read_colmap_cameras(path):
    """cameras.bin -> {camera_id: (model, width, height, params)}."""
    cams = {}
    with open(path, "rb") as f:
        n, = struct.unpack("<Q", f.read(8))
        for _ in range(n):
            cid, mid, w, h = struct.unpack("<iiQQ", f.read(24))
            model, npar = CAMERA_MODELS[mid]
            cams[cid] = (model, int(w), int(h), np.array(struct.unpack("<" + "d" * npar, f.read(8 * npar))))
    return cams


def read_colmap_images(path):
    """images.bin -> {name: (R, t, camera_id)} with the world-to-camera pose x_cam = R x_world + t."""
    out = {}
    with open(path, "rb") as f:
        n, = struct.unpack("<Q", f.read(8))
        for _ in range(n):
            _, qw, qx, qy, qz, tx, ty, tz, cid = struct.unpack("<idddddddi", f.read(64))
            name = bytearray()
            while True:
                c = f.read(1)
                if c == b"\x00":
                    break
                name += c
            npts, = struct.unpack("<Q", f.read(8))
            f.seek(24 * npts, 1)
            out[name.decode()] = (Rotation.from_quat([qx, qy, qz, qw]).as_matrix(), np.array([tx, ty, tz]), cid)
    return out


def camera_cv(model, params):
    """COLMAP camera -> (K, OpenCV distortion coefficients)."""
    p = params
    if model in ("SIMPLE_PINHOLE", "SIMPLE_RADIAL", "RADIAL"):
        K = np.array([[p[0], 0, p[1]], [0, p[0], p[2]], [0, 0, 1.0]])
        d = {"SIMPLE_PINHOLE": [0, 0, 0, 0], "SIMPLE_RADIAL": [p[3], 0, 0, 0], "RADIAL": [p[3], p[4], 0, 0]}[model]
        return K, np.array(d, float)
    K = np.array([[p[0], 0, p[2]], [0, p[1], p[3]], [0, 0, 1.0]])
    if model == "PINHOLE":
        return K, np.zeros(4)
    if model == "OPENCV":
        return K, np.array(p[4:8])
    if model == "FULL_OPENCV":
        return K, np.array(p[4:12])
    raise ValueError(f"camera model {model} not supported")


def read_colmap_depth(path):
    """COLMAP depth map (.geometric.bin / .photometric.bin) -> H x W float32 (0 = no depth)."""
    with open(path, "rb") as f:
        head = b""
        while head.count(b"&") < 3:
            head += f.read(1)
        w, h, c = (int(x) for x in head.split(b"&")[:3])
        arr = np.fromfile(f, np.float32)
    return arr.reshape((w, h, c), order="F").transpose(1, 0, 2)[:, :, 0]


def read_query_camera(root):
    """Ground camera intrinsics (K, OpenCV distortion) from calibration/calibration.yaml."""
    txt = open(os.path.join(root, "calibration", "calibration.yaml")).read()
    cam = txt[txt.index("\ncamera:"):]
    m = re.search(r"intrinsics:\s*\{([^}]*)\}", cam)
    v = {k.strip(): x.strip() for k, x in (kv.split(":") for kv in m.group(1).split(","))}
    K = np.array([[float(v["fx"]), 0, float(v["cx"])], [0, float(v["fy"]), float(v["cy"])], [0, 0, 1.0]])
    return K, np.array([float(v[k]) for k in ("k1", "k2", "p1", "p2")])


class AerialEpoch:
    """Lifting pixels of the original aerial images of an epoch to 3D. The oriented model (aerial/<epoch>/colmap/) holds
    the cameras of the original 8192 x 5460 images with their distortion; the dense workspace (depth/sparse/ and
    depth/maps/, depth_gsd16/ for M2g) holds the undistorted images and their geometric MVS depth maps. A pixel is
    undistorted with the camera of the original image, looked up in the depth map of the undistorted image and placed
    in the world frame with the pose of that image (identical in both models)."""

    def __init__(self, root, map_name, max_cache=32):
        import cv2  # noqa: F401  (needed by lift)
        d = os.path.join(root, "aerial", MAP_DIRS[map_name])
        self.depth_dir = os.path.join(d, DEPTH_DIRS[map_name])
        cams = read_colmap_cameras(os.path.join(d, "colmap", "cameras.bin"))
        self.orig = {n: cams[c] for n, (_, _, c) in read_colmap_images(os.path.join(d, "colmap", "images.bin")).items()}
        ucams = read_colmap_cameras(os.path.join(self.depth_dir, "sparse", "cameras.bin"))
        self.und = {n: (ucams[c], R, t) for n, (R, t, c) in read_colmap_images(os.path.join(self.depth_dir, "sparse", "images.bin")).items()}
        self._cache, self.max_cache = {}, max_cache

    @staticmethod
    def key(name):
        """'aerial/<epoch>/images/<flight>/<file>' or '<flight>/<file>' -> '<flight>/<file>'."""
        return name.split("/images/", 1)[1] if "/images/" in name else name

    def depth(self, name):
        if name not in self._cache:
            if len(self._cache) >= self.max_cache:
                self._cache.pop(next(iter(self._cache)))
            self._cache[name] = read_colmap_depth(os.path.join(self.depth_dir, "maps", name + ".geometric.bin"))
        return self._cache[name]

    def pose(self, name):
        """World-to-camera rotation and translation of the image."""
        _, R, t = self.und[self.key(name)]
        return R, t

    def normalized(self, name, uv):
        """Original pixels -> normalized camera coordinates (N x 2)."""
        import cv2
        model, _, _, p = self.orig[self.key(name)]
        K, dist = camera_cv(model, p)
        return cv2.undistortPoints(np.asarray(uv, np.float64).reshape(-1, 1, 2), K, dist).reshape(-1, 2)

    def lift(self, name, uv):
        """Original pixels (N x 2) -> world points (N x 3), MVS depth (N; 0 where the depth map has no value) and
        normalized camera coordinates (N x 2)."""
        name = self.key(name)
        xn = self.normalized(name, uv)
        (model, w, h, p), R, t = self.und[name]
        Ku, _ = camera_cv(model, p)
        u = Ku[0, 0] * xn[:, 0] + Ku[0, 2]
        v = Ku[1, 1] * xn[:, 1] + Ku[1, 2]
        D = self.depth(name)
        du = np.clip((u * D.shape[1] / w).astype(int), 0, D.shape[1] - 1)
        dv = np.clip((v * D.shape[0] / h).astype(int), 0, D.shape[0] - 1)
        d = D[dv, du]
        X = (np.c_[xn, np.ones(len(xn))] * d[:, None] - t) @ R
        return X, d, xn
