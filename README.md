# Sky-to-Street: A Multi-Epoch UAV Photogrammetry and Ground-Robot Dataset for Localization and Map Updating

[![Project Page](https://img.shields.io/badge/Project_Page-Live-a63d22)](https://harborc.github.io/sky-to-street/)
[![Paper](https://img.shields.io/badge/Paper-Under_Review-1c7ed6)](https://harborc.github.io/sky-to-street/#citation)
[![Data License](https://img.shields.io/badge/Data-CC_BY_4.0-2f9e44)](https://creativecommons.org/licenses/by/4.0/)
[![Code License](https://img.shields.io/badge/Code-MIT-555555)](LICENSE)

*Under peer review · Author and affiliation details will be updated upon acceptance.*

**Interactive Project Page:** https://harborc.github.io/sky-to-street/

## Overview

**Sky-to-Street** is a campus-scale multi-epoch aerial-ground dataset unifying **five same-platform UAV photogrammetric epochs** (DJI M300 RTK + Zenmuse P1, 2021-2024, 12,131 oriented images) with **8.7 km of multi-session raw ground-robot sensor streams** (Livox Horizon solid-state LiDAR, 200 Hz BMI088 IMU, PPS-synchronized Hikvision rolling-shutter RGB camera, and Bynav X1-6H dual-antenna network-RTK GNSS/INS) across two ground epochs (March 2024 and Nov-Dec 2024).

All aerial models and ground trajectories share one local Cartesian metric frame independently verified without optimization feedback against **surveyed check points** (in height) and an **8.7M-point, 93-station campus terrestrial laser scan (TLS)** (local 3D geometry), achieving **0.1-0.2 m** ground reference accuracy near RTK fixes or aerial constraints.

### Key Findings

- **GNSS-denied LiDAR tracking:** Map-aided fixed-lag tracking in UAV photogrammetric maps keeps **68.3-78.7%** of keyframes within 1 m along 7.5 km (M0 / M0+, 0.30-0.44 m median error), far exceeding open-loop FAST-LIO2 odometry (25.4%) and single-session map-free SLAM (26.6%).
- **Map aging diagnosis:** A three-year archival map (M1) reduces single-shot GICP recall by **22-25 percentage points**, driven predominantly (**68-76%** via exact Shapley attribution) by missing street-level geometry within **8 m of the road** beneath the canopy rather than outdated clutter.
- **Two complementary remedies:** Doubling MVS resolution from 1280 px to 2560 px (M1+) offsets the three-year gap globally (lifting M1+ to **51.7%**, matching default-resolution M0 at **51.5%**), while merging an independent March 2024 ground LiDAR pass restores local GICP recall along driven corridors from **36.6% to 83.9%** (surpassing fresh M0 at 65.6%).
- **Cross-view camera localization:** Single-frame PnP remains open; prior-regularized multi-frame visual submaps on 2560 px textured meshes raise recall within 1 m/10° from 21.4% for the pose prior to **29.3%** (causal 3-frame) and **28.8%** (centered 5-frame) over all 379 queries. Both gains remain significant after Holm-Bonferroni correction over 37 comparisons on the 339 held-out queries (adjusted *p* = 0.011 and 0.028).

## Repository Contents

| Path | Contents |
| :--- | :--- |
| [`docs/dataset.md`](docs/dataset.md) | Dataset documentation: layout, file formats, conventions, calibration and benchmark files |
| [`docs/implementation.md`](docs/implementation.md) | Parameters and acceptance gates of the reference poses and the baselines |
| [`docs/sequences.csv`](docs/sequences.csv), [`docs/epochs.csv`](docs/epochs.csv) | Overview of the ground sequences and the aerial epochs |
| [`calibration/calibration.yaml`](calibration/calibration.yaml) | Ground platform calibration: camera intrinsics, LiDAR, camera and INS extrinsics, time offset |
| [`benchmark/tools/`](benchmark/tools) | Evaluation tools of the four tasks and the aerial crops used by the baselines |
| [`tools/files_to_rosbag.py`](tools/files_to_rosbag.py) | Writes a ground sequence as a ROS 1 or ROS 2 bag |
| `index.html`, `assets/` | Project page |

## Data Access and Release Tiers

Upon acceptance, all four tiers, including both reference trajectory variants (`REF-full` and `REF-indep`), will be openly released through the companion project website indexed from this repository. Until then, editors and reviewers can request access via the manuscript submission system or [GitHub Issues](https://github.com/HarborC/sky-to-street/issues).

| Tier | Size | Contents |
| :--- | :---: | :--- |
| **Tier 1 · Core benchmark** | **7.1 GB** | Primary 10 cm dense clouds (`M0`, `M1`, `M2`, `M2g`), all queries and local/coarse priors, `REF-full` and `REF-indep` trajectories, sensor calibration files, M3C2 / DSM scene-change grids, and evaluation scripts. |
| **Tier 2 · Processed archive** | **+120 GB** | Raw 10 Hz LiDAR scans, 200 Hz IMU and GNSS/INS logs, calibrated FAST-LIO2 odometry, oriented COLMAP models, MVS depth maps, Apr/Aug 2021 clouds, and 2560 px high-resolution `M0+` / `M1+` clouds and textured Poisson meshes. |
| **Tier 3 · Raw ground imagery** | **+90 GB** | All 78,754 anonymized 10 Hz ground camera frames (2592 × 1944 px, JPEG). |
| **Tier 4 · Raw UAV imagery** | **+187 GB** | All 12,131 metadata-stripped 45-MP Zenmuse P1 UAV images (8192 × 5460 px) across all five epochs. |

## Data Layout

The full description of every file is in [`docs/dataset.md`](docs/dataset.md).

```text
Sky-to-Street/
├── README.md, LICENSE, CITATION.bib, sequences.csv, epochs.csv
├── calibration/calibration.yaml
├── ground/SeqNN/                      # NN = 00 ... 07
│   ├── lidar/<t_ns>.pcd               # LiDAR scans, 10 Hz
│   ├── imu.csv                        # IMU of the LiDAR, about 200 Hz
│   ├── camera/<t_ns>.jpg, camera.csv  # camera images, 10 Hz (Seq00-05)
│   ├── gnss_ins/                      # INS solution (Seq01-05) and GNSS fixes
│   ├── reference_full.txt             # reference trajectory REF-full (TUM format)
│   ├── reference_indep.txt            # reference trajectory REF-indep, without aerial data (TUM format)
│   ├── reference_valid.csv            # valid reference intervals (Seq06-07)
│   ├── odometry_fastlio.txt           # FAST-LIO2 odometry
│   ├── odometry_graph.txt             # odometry used by the reference graph (Seq00-05)
│   └── scene_classes.csv              # scene class along the route
├── aerial/<epoch>/                    # 2021-04, 2021-06_M2, 2021-08, 2021-11_M1, 2024-12_M0
│   ├── images/<flight>/<file>.JPG     # original images, 8192 x 5460
│   ├── geotags.csv, poses.csv, registration.json
│   ├── colmap/                        # oriented model (COLMAP binary)
│   ├── depth/                         # MVS depth maps (M0, M1, M2; M2g: depth_gsd16/)
│   └── dense/, dense_full/            # dense clouds in 100 m tiles (M0, M1, M2; M2g: dense_gsd16/)
├── benchmark/
│   ├── task1/                         # LiDAR queries (379 of Seq00-05, 69 of Seq06-07), priors, 1890 tracking keyframes
│   ├── task2/                         # 379 camera queries, priors, aerial candidates
│   ├── task3/                         # query-aerial image pairs (M0 1137, M1 1137, M2 920)
│   ├── task4/                         # Seq03 reference points, ground LiDAR of the other runs
│   ├── change/                        # scene-change grids M1 and M2 against M0
│   └── tools/                         # evaluation tools (as in this repository)
└── tools/files_to_rosbag.py           # ROS bag writer (as in this repository)
```

## Evaluation Tools

The tools need Python 3 with numpy and scipy; Tasks 2 and 3 and the aerial crops also need OpenCV, and the ROS bag writer needs `rosbags` (and Pillow for raw images). They read the data release: set `SKY2STREET_ROOT` to its root or pass `--root`.

```bash
export SKY2STREET_ROOT=/path/to/Sky-to-Street
python benchmark/tools/eval_task1.py --map M0 --estimates est.csv     # query,x,y,z,qx,qy,qz,qw (body pose)
python benchmark/tools/eval_tracking.py --map M0 --estimates kf.csv   # sequence,keyframe,x,y,z,qx,qy,qz,qw
python benchmark/tools/eval_task2.py --map M0 --estimates est.csv     # query,x,y,z,qx,qy,qz,qw (camera pose)
python benchmark/tools/eval_task3.py --map M0 --matches matches.npz   # pair, query_xy, aerial_xy (pixels)
python benchmark/tools/eval_task4.py --maps $SKY2STREET_ROOT/aerial/2024-12_M0/dense/tiles $SKY2STREET_ROOT/benchmark/task4/ground_other_runs.ply
python benchmark/tools/aerial_crops.py --task 3 --map M0 --out crops_M0 --max_side 1600
python tools/files_to_rosbag.py --seq Seq03 --out Seq03.bag             # ROS 1; --format ros2 for ROS 2
```

| Tool | Reports |
| :--- | :--- |
| `eval_task1.py` | Task 1 recall at 0.5 m/2° and 1 m/5°, per scene class, with 95% bootstrap intervals |
| `eval_tracking.py` | Tracking: median position error at the keyframes and share of keyframes more than 5 m off |
| `eval_task2.py` | Task 2 recall at 0.5 m/5°, 1 m/10° and 5 m/10°, per scene class |
| `eval_task3.py` | Task 3 correct matches (within 1° of the reference ray), precision and relative-pose AUC at 5/10/20° |
| `eval_task4.py` | Task 4 completeness within 0.3, 0.5 and 1 m, along buildings, under canopy and per height band |
| `aerial_crops.py` | Upright aerial crops of Tasks 2 and 3 with their pixel transforms |

Estimates in M0 are evaluated against `REF-indep`, estimates in the older maps against `REF-full`, and missing estimates count as failures. Applied to the priors and maps of the release, the tools reproduce the corresponding entries of the paper: the prior-only rows of Tasks 1 and 2, the open-loop odometry row of the tracking table, and the M0, M1, M2, ground and merged maps of Task 4. The parameters and acceptance gates of the reference poses and the baselines are listed in [`docs/implementation.md`](docs/implementation.md).

## Coordinate Frame, Calibration & Privacy Summary

- **Local metric frame:** All point clouds, reference trajectories, GNSS/INS logs, and camera poses are rigidly transformed into one shared local Cartesian metric frame (preserving all Euclidean distances and relative angles), with geographic coordinates and EXIF/XMP/MakerNote geolocation tags stripped prior to export. Latitudes and longitudes in the GNSS/INS files and geotags are frame coordinates converted around 0° N, 0° E, not real positions ([`docs/dataset.md`](docs/dataset.md#conventions)).
- **Body & sensor calibration:** Body axes coincide with the Livox Horizon internal BMI088 IMU (`x` forward, `y` left, `z` up; mounted 0.81 m above road in Nov-Dec 2024 and 1.05 m in Mar 2024). Camera intrinsics are calibrated via Kalibr, LiDAR-camera extrinsics via target-less direct registration, IMU-LiDAR tilt via hand-eye calibration (`roll = -0.73°`, `pitch = -0.85°`), camera yaw refined by `+0.6°` from M1/M2 matches, and INS timestamps lag LiDAR by `0.04 s`. All values are in [`calibration/calibration.yaml`](calibration/calibration.yaml).
- **Privacy anonymization:** Faces and license plates in all 78,754 ground camera frames, plus identifiable ground objects in sub-200 m UAV imagery, are irreversibly blurred via a deterministic four-detector ensemble with post-blur verification and manual patching (altering Task 3 match precision by at most 0.05 percentage points). Campus capture and anonymized release follow institutional authorization. For privacy remediation requests, please open an issue at [GitHub Issues](https://github.com/HarborC/sky-to-street/issues).

## Benchmark Tasks

| Task | Direction | Scope | Primary Metrics |
| :--- | :--- | :--- | :--- |
| **Task 1: LiDAR Localization & Tracking** | Sky to Street | 379 primary + 60 Mar 2024 queries; 1890 tracking keyframes (7.5 km) | Recall @ 0.5 m/2° & 1 m/5°; tracking <1 m, median error, resets/km |
| **Task 2: Camera Localization** | Sky to Street | 379 synchronized narrow-FOV ground images (339 held-out) | Recall @ 1 m/10° & 5 m/10°; Holm-Bonferroni cluster tests |
| **Task 3: Aerial-Ground Image Matching** | Sky to Street | 1137 (M0/M1), 920 (M2), 584 (Apr 2021) image pairs | Correct matches (<1° ray), precision, 5-pt pose AUC @ 10° / 20° |
| **Task 4: Map Completion & Updating** | Street to Sky | 17 windows (150 × 150 m), primary Seq03 window, cross-season Mar 2024 | Completeness, precision, ray contradiction, static aerial false removal |

## Citation

```bibtex
@misc{skytostreet2026,
  title  = {Sky-to-Street: A Multi-Epoch UAV Photogrammetry and Ground-Robot
            Dataset for Localization and Map Updating},
  author = {Sky-to-Street Authors},
  year   = {2026},
  url    = {https://github.com/HarborC/sky-to-street},
  note   = {Under review}
}
```

## License

- **Dataset and documentation (`docs/`):** [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- **Evaluation tools, ROS bag writer and project page:** [MIT License](LICENSE)
