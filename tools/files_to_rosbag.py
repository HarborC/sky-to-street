#!/usr/bin/env python3
# SPDX-License-Identifier: MIT
"""Write one ground sequence of the Sky-to-Street release as a ROS 1 bag (or a ROS 2 bag) with the topics and message
formats of the original recordings, e.g. to run LiDAR-inertial odometry in ROS. The release itself contains no bags.

Topics (frame_id 'base_link' as in the original recordings; the sensor frames and extrinsics are in
calibration/calibration.yaml):
  /horizon_lidar/data          sensor_msgs/PointCloud2: x y z intensity (float32, LiDAR frame), time (float32, fraction
                               of the 0.1 s scan, 0..1), ring (uint16, always 1); point_step 32 as in the original messages
  /imu/horizon_data            sensor_msgs/Imu: angular velocity (rad/s) and linear acceleration (m/s^2); no orientation
                               (orientation_covariance[0] = -1)
  /hkvison_camera/image_raw/compressed   sensor_msgs/CompressedImage: the released JPEG files (--images compressed, default)
  /hkvison_camera/image_raw    sensor_msgs/Image, bgr8: 1296 x 972 as in the original recordings (--images raw_half) or
                               2592 x 1944 (--images raw; about 150 MB per second of recording)
  /gps/rtk                     sensor_msgs/NavSatFix: 1-Hz GNSS positions (S2S-geodetic, see README); the
                               covariance diagonal holds PDOP, HDOP and VDOP (type unknown) as in the original recordings;
                               status NO_FIX where no satellites were used
  /ins/fix (--ins)             sensor_msgs/NavSatFix of the INS solution (Seq01-05; not in the original recordings):
                               S2S-geodetic, covariance from the reported standard deviations, status from the
                               position type. The INS time stamps lag the other sensors by 0.04-0.06 s (calibration.yaml).
Message and bag times are the sensor time stamps of the release (Unix time).
Differences to the original recordings: the invalid (0, 0, 0) LiDAR returns are omitted; the point time is the uniform
approximation of the release (the original messages carried times derived from the sensor, which differ from it by at
most 0.1 ms); the images are the released JPEG files or decoded from them; the IMU orientation is marked as unavailable
instead of being all zero; by default the whole recording is written (--reference_range: only the time span of the
reference trajectories, as in the original bags).
Requires: python3 -m pip install rosbags numpy (rosbags >= 0.9.20), and Pillow for --images raw_half / raw.
Usage: files_to_rosbag.py --seq Seq03 --out Seq03.bag [--format ros1|ros2] [--images compressed|raw_half|raw|none]
       [--reference_range | --start T --end T] [--ins] [--split_gb G] [--compression none|bz2] [--root <release root>]"""
import argparse
import csv
import heapq
import os
import sys

import numpy as np

LIDAR, IMU, CAM, CAM_C, GNSS, INS = ("/horizon_lidar/data", "/imu/horizon_data", "/hkvison_camera/image_raw",
                                     "/hkvison_camera/image_raw/compressed", "/gps/rtk", "/ins/fix")
POINTS = np.dtype({"names": ["x", "y", "z", "intensity", "time", "ring"], "formats": ["<f4", "<f4", "<f4", "<f4", "<f4", "<u2"],
                   "offsets": [0, 4, 8, 16, 20, 24], "itemsize": 32})
FIELDS = (("x", 0, 7), ("y", 4, 7), ("z", 8, 7), ("intensity", 16, 7), ("time", 20, 7), ("ring", 24, 4))  # 7 FLOAT32, 4 UINT16


def read_pcd(path):
    """Binary PCD of the release (x y z intensity t, float32) -> structured array."""
    with open(path, "rb") as f:
        fields, n = [], 0
        while True:
            line = f.readline().decode("ascii").strip()
            if line.startswith("FIELDS"):
                fields = line.split()[1:]
            elif line.startswith("POINTS"):
                n = int(line.split()[1])
            elif line.startswith("DATA"):
                break
        return np.fromfile(f, dtype=np.dtype([(k, "<f4") for k in fields]), count=n)


class Messages:
    """Message construction and serialization with the rosbags type store of ROS 1 Noetic or ROS 2 Humble."""

    def __init__(self, fmt):
        from rosbags.typesys import Stores, get_typestore
        self.ros1 = fmt == "ros1"
        self.ts = get_typestore(Stores.ROS1_NOETIC if self.ros1 else Stores.ROS2_HUMBLE)
        self.T = self.ts.types
        self.seq = {}

    def header(self, topic, t_ns):
        stamp = self.T["builtin_interfaces/msg/Time"](sec=int(t_ns // 1_000_000_000), nanosec=int(t_ns % 1_000_000_000))
        if self.ros1:
            s = self.seq.get(topic, 0)
            self.seq[topic] = s + 1
            return self.T["std_msgs/msg/Header"](seq=s, stamp=stamp, frame_id="base_link")
        return self.T["std_msgs/msg/Header"](stamp=stamp, frame_id="base_link")

    def serialize(self, msg):
        return self.ts.serialize_ros1(msg, msg.__msgtype__) if self.ros1 else self.ts.serialize_cdr(msg, msg.__msgtype__)

    def vec3(self, x, y, z):
        return self.T["geometry_msgs/msg/Vector3"](x=float(x), y=float(y), z=float(z))

    def cloud(self, t_ns, path):
        p = read_pcd(path)
        a = np.zeros(len(p), POINTS)
        for k in ("x", "y", "z", "intensity"):
            a[k] = p[k]
        a["time"] = (p["t"].astype(np.float64) / 0.1).astype(np.float32)
        a["ring"] = 1
        PF = self.T["sensor_msgs/msg/PointField"]
        return self.T["sensor_msgs/msg/PointCloud2"](
            header=self.header(LIDAR, t_ns), height=1, width=len(a), fields=[PF(name=n, offset=o, datatype=d, count=1) for n, o, d in FIELDS],
            is_bigendian=False, point_step=32, row_step=32 * len(a), data=np.frombuffer(a.tobytes(), np.uint8), is_dense=True)

    def imu(self, t_ns, gyro, acc):
        cov = np.zeros(9)
        ocov = np.zeros(9)
        ocov[0] = -1.0
        return self.T["sensor_msgs/msg/Imu"](
            header=self.header(IMU, t_ns), orientation=self.T["geometry_msgs/msg/Quaternion"](x=0.0, y=0.0, z=0.0, w=1.0),
            orientation_covariance=ocov, angular_velocity=self.vec3(*gyro), angular_velocity_covariance=cov,
            linear_acceleration=self.vec3(*acc), linear_acceleration_covariance=cov.copy())

    def jpeg(self, t_ns, path):
        data = np.fromfile(path, np.uint8)
        return self.T["sensor_msgs/msg/CompressedImage"](header=self.header(CAM_C, t_ns), format="jpeg", data=data)

    def image(self, t_ns, path, half):
        from PIL import Image
        im = Image.open(path)
        if half:
            size = (im.size[0] // 2, im.size[1] // 2)
            im.draft("RGB", size)  # JPEG decoded at half size
            im = im.convert("RGB")
            if im.size != size:
                im = im.resize(size, Image.BILINEAR)
        else:
            im = im.convert("RGB")
        bgr = np.ascontiguousarray(np.asarray(im)[:, :, ::-1])
        h, w = bgr.shape[:2]
        return self.T["sensor_msgs/msg/Image"](header=self.header(CAM, t_ns), height=h, width=w, encoding="bgr8", is_bigendian=0, step=3 * w,
                                               data=bgr.reshape(-1))

    def navsat(self, topic, t_ns, lat, lon, alt, status, cov, cov_type):
        st = self.T["sensor_msgs/msg/NavSatStatus"](status=int(status), service=0)
        return self.T["sensor_msgs/msg/NavSatFix"](header=self.header(topic, t_ns), status=st, latitude=float(lat), longitude=float(lon),
                                                   altitude=float(alt), position_covariance=np.asarray(cov, float), position_covariance_type=int(cov_type))


def in_range(t_ns, rng):
    return rng[0] <= t_ns <= rng[1]


def lidar_stream(seq_dir, rng, m):
    for f in sorted(f for f in os.listdir(os.path.join(seq_dir, "lidar")) if f.endswith(".pcd")):
        t = int(f[:-4])
        if in_range(t, rng):
            yield t, LIDAR, (lambda t=t, f=f: m.cloud(t, os.path.join(seq_dir, "lidar", f)))


def imu_stream(seq_dir, rng, m):
    with open(os.path.join(seq_dir, "imu.csv")) as fi:
        next(fi)
        for line in fi:
            p = line.split(",")
            t = int(p[0])
            if in_range(t, rng):
                v = [float(x) for x in p[1:7]]
                yield t, IMU, (lambda t=t, v=v: m.imu(t, v[:3], v[3:]))


def camera_stream(seq_dir, rng, m, mode):
    if mode == "none" or not os.path.isdir(os.path.join(seq_dir, "camera")):
        return
    with open(os.path.join(seq_dir, "camera.csv")) as fi:
        for r in csv.DictReader(fi):
            t = int(r["t_ns"])
            if not in_range(t, rng):
                continue
            path = os.path.join(seq_dir, "camera", f"{r['t_ns']}.jpg")
            if mode == "compressed":
                yield t, CAM_C, (lambda t=t, path=path: m.jpeg(t, path))
            else:
                yield t, CAM, (lambda t=t, path=path: m.image(t, path, mode == "raw_half"))


def gnss_stream(seq_dir, rng, m):
    p = os.path.join(seq_dir, "gnss_ins", "gnss.csv")
    if not os.path.exists(p):
        return
    with open(p) as fi:
        for r in csv.DictReader(fi):
            t = int(round(float(r["t_unix"]) * 1000)) * 1_000_000
            if not in_range(t, rng):
                continue
            cov = np.zeros(9)
            status = 0
            if "satellites" in r:
                cov[0], cov[4], cov[8] = float(r["pdop"]), float(r["hdop"]), float(r["vdop"])
                status = -1 if int(r["satellites"]) == 0 else 0
            args = (float(r["lat_deg"]), float(r["lon_deg"]), float(r["altitude_m"]), status, cov)
            yield t, GNSS, (lambda t=t, a=args: m.navsat(GNSS, t, *a, 0))


def ins_status(position_type):
    p = position_type.upper()
    if p in ("NONE", "") or "INACTIVE" in p or "ALIGN" in p:
        return -1
    if "SBAS" in p or "WAAS" in p:
        return 1
    if "RTK" in p or "INT" in p or "FLOAT" in p or "PSRDIFF" in p:
        return 2
    return 0


def ins_stream(seq_dir, rng, m):
    p = os.path.join(seq_dir, "gnss_ins", "ins.csv")
    if not os.path.exists(p):
        return
    with open(p) as fi:
        for r in csv.DictReader(fi):
            t = int(round(float(r["t_unix"]) * 1000)) * 1_000_000
            if not in_range(t, rng):
                continue
            cov = np.zeros(9)  # east, north, up
            cov[0], cov[4], cov[8] = float(r["std_lon_m"]) ** 2, float(r["std_lat_m"]) ** 2, float(r["std_height_m"]) ** 2
            args = (float(r["lat_deg"]), float(r["lon_deg"]), float(r["height_ellipsoid_m"]), ins_status(r["position_type"]), cov)
            yield t, INS, (lambda t=t, a=args: m.navsat(INS, t, *a, 2))


class BagWriter:
    """ROS 1 bags, uncompressed or with BZ2 chunk compression (rosbags' LZ4 chunks cannot be read by ROS Noetic), optionally
    split by size (<out>_0.bag, <out>_1.bag, ...), or a ROS 2 bag."""

    def __init__(self, out, fmt, msgs, split_bytes, compression="none"):
        self.out, self.fmt, self.m, self.split, self.compression = out, fmt, msgs, split_bytes, compression
        self.part, self.w, self.paths = 0, None, []

    def _open(self):
        if self.fmt == "ros1":
            from rosbags.rosbag1 import Writer
            path = self.out if not self.split else f"{os.path.splitext(self.out)[0]}_{self.part}.bag"
            self.w = Writer(path)
            if self.compression == "bz2":
                self.w.set_compression(Writer.CompressionFormat.BZ2)
        else:
            import inspect
            from rosbags.rosbag2 import Writer
            path = self.out
            # rosbags >= 0.10 requires the rosbag2 format version (8: ROS 2 Iron and later; written by default by 0.9.x)
            kw = {"version": 8} if "version" in inspect.signature(Writer.__init__).parameters else {}
            self.w = Writer(path, **kw)
        self.w.open()
        self.paths.append(path)
        self.conns, self.size = {}, 0

    def write(self, topic, t_ns, msg):
        if self.w is None:
            self._open()
        if topic not in self.conns:
            self.conns[topic] = self.w.add_connection(topic, msg.__msgtype__, typestore=self.m.ts)
        data = self.m.serialize(msg)
        self.w.write(self.conns[topic], t_ns, data)
        self.size += len(data)
        if self.split and self.size >= self.split:
            self.w.close()
            self.w, self.part = None, self.part + 1

    def close(self):
        if self.w is not None:
            self.w.close()


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--seq", required=True, help="sequence, e.g. Seq03")
    ap.add_argument("--out", required=True, help="output bag (ROS 1: file; ROS 2: new directory)")
    ap.add_argument("--format", choices=("ros1", "ros2"), default="ros1")
    ap.add_argument("--images", choices=("compressed", "raw_half", "raw", "none"), default="compressed")
    ap.add_argument("--reference_range", action="store_true", help="only the time span of the reference trajectories")
    ap.add_argument("--start", type=float, help="start time (Unix s)")
    ap.add_argument("--end", type=float, help="end time (Unix s)")
    ap.add_argument("--ins", action="store_true", help="also write the INS solution as /ins/fix")
    ap.add_argument("--split_gb", type=float, default=0.0, help="ROS 1: start a new bag after this many GB (0: one bag)")
    ap.add_argument("--compression", choices=("none", "bz2"), default="none", help="ROS 1 chunk compression (bz2: smaller, slower)")
    ap.add_argument("--root", default=os.environ.get("SKY2STREET_ROOT", os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))))
    a = ap.parse_args()
    seq_dir = os.path.join(a.root, "ground", a.seq)
    if not os.path.isdir(seq_dir):
        sys.exit(f"no sequence folder {seq_dir}")
    if os.path.exists(a.out):
        sys.exit(f"{a.out} exists")
    rng = [0, 2 ** 63 - 1]
    if a.reference_range:
        ref = np.loadtxt(os.path.join(seq_dir, "reference_full.txt"), comments="#", usecols=0)
        rng = [int(ref[0] * 1e9), int(ref[-1] * 1e9)]
    if a.start is not None:
        rng[0] = max(rng[0], int(a.start * 1e9))
    if a.end is not None:
        rng[1] = min(rng[1], int(a.end * 1e9))
    m = Messages(a.format)
    streams = [lidar_stream(seq_dir, rng, m), imu_stream(seq_dir, rng, m), camera_stream(seq_dir, rng, m, a.images), gnss_stream(seq_dir, rng, m)]
    if a.ins:
        streams.append(ins_stream(seq_dir, rng, m))
    # merge the sensor streams in time order (ties: in the order of the streams)
    keyed = [((t, i, topic, build) for t, topic, build in s) for i, s in enumerate(streams)]
    w = BagWriter(a.out, a.format, m, int(a.split_gb * 1e9), a.compression)
    counts = {}
    try:
        for t, _, topic, build in heapq.merge(*keyed, key=lambda x: (x[0], x[1])):
            w.write(topic, t, build())
            counts[topic] = counts.get(topic, 0) + 1
            if topic == LIDAR and counts[topic] % 1000 == 0:
                print(f"{counts[topic]} scans written", flush=True)
    finally:
        w.close()
    print(f"{a.seq}: " + ", ".join(f"{k} {v}" for k, v in counts.items()) + f" -> {', '.join(w.paths)}")


if __name__ == "__main__":
    main()
