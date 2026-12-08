# Sky-to-Street: A Multi-Epoch UAV Photogrammetry and Ground-Robot Dataset for Localization and Map Updating

[![Project Page](https://img.shields.io/badge/Project_Page-Live-a63d22)](https://harborc.github.io/sky-to-street/)
[![Paper](https://img.shields.io/badge/Paper-Under_Review-1c7ed6)](https://harborc.github.io/sky-to-street/#citation)
[![Data License](https://img.shields.io/badge/Data-CC_BY_4.0-2f9e44)](https://creativecommons.org/licenses/by/4.0/)
[![Code License](https://img.shields.io/badge/Code-MIT-555555)](LICENSE)

*Under peer review · Author and affiliation details will be updated upon acceptance.*

**Interactive Project Page:** https://harborc.github.io/sky-to-street/

## Overview

**Sky-to-Street** is a campus-scale multi-epoch aerial-ground dataset unifying **five same-platform UAV photogrammetric epochs** (DJI M300 RTK + Zenmuse P1, 2021-2024, 12,131 oriented images) with **8.7 km of multi-session raw ground-robot sensor streams** (Livox Horizon solid-state LiDAR, 200 Hz BMI088 IMU, PPS-synchronized Hikvision rolling-shutter RGB camera, and Bynav X1-6H dual-antenna network-RTK GNSS/INS) across two ground epochs (March 2024 and Nov-Dec 2024).

All aerial models and ground trajectories share one local Cartesian metric frame independently verified without optimization feedback against **86 surveyed campus GCPs** (vertically, up to 75 inside UAV footprints) and an **8.7M-point, 93-station campus terrestrial laser scan (TLS)** (local 3D geometry), achieving **0.1-0.2 m** ground reference accuracy near RTK fixes or aerial constraints.

### Key Findings

- **GNSS-denied LiDAR tracking:** Map-aided fixed-lag tracking in UAV photogrammetric maps keeps **68.3-78.7%** of keyframes within 1 m along 7.5 km (M0 / M0+, 0.30-0.44 m median error), far exceeding open-loop FAST-LIO2 odometry (25.4%) and single-session map-free SLAM (26.6%).
- **Map aging diagnosis:** A three-year archival map (M1) reduces single-shot GICP recall by **22-25 percentage points**, driven predominantly (**68-76%** via exact Shapley attribution) by missing street-level geometry within **8 m of the road** beneath the canopy rather than outdated clutter.
- **Two complementary remedies:** Doubling MVS resolution from 1280 px to 2560 px (M1+) offsets the three-year gap globally (lifting M1+ to **51.7%**, matching default-resolution M0 at **51.5%**), while merging an independent March 2024 ground LiDAR pass restores local GICP recall along driven corridors from **36.6% to 83.9%** (surpassing fresh M0 at 65.6%).
- **Cross-view camera localization:** Single-frame PnP remains open; prior-regularized multi-frame visual submaps on 2560 px textured meshes deliver the first statistically significant gains over the pose prior (**29.2%** causal 3-frame, Holm *p* = 0.011; **28.9%** centered 5-frame, Holm *p* = 0.028 across 37 comparisons).

## Dataset Organization & Modular Release Tiers

Upon acceptance, all four incremental tiers, dual reference trajectories (`REF-full` and `REF-indep`), calibration files, evaluation scripts, and baseline wrappers will be publicly released through the companion project website indexed from this repository. An anonymized preview of the core benchmark and scripts is available to editors and reviewers upon request via the manuscript submission system or [GitHub Issues](https://github.com/HarborC/sky-to-street/issues).

| Tier | Size | Contents |
| :--- | :---: | :--- |
| **Tier 1 · Core benchmark** | **7.1 GB** | Primary 10 cm dense clouds (`M0`, `M1`, `M2`, `M2g`), all queries and local/coarse priors, `REF-full` and `REF-indep` trajectories, sensor calibration files, M3C2 / DSM scene-change grids, and evaluation scripts. |
| **Tier 2 · Processed archive** | **+120 GB** | Raw 10 Hz LiDAR scans, 200 Hz IMU and GNSS/INS logs, calibrated FAST-LIO2 odometry, oriented COLMAP models, MVS depth maps, Apr/Aug 2021 clouds, and 2560 px high-resolution `M0+` / `M1+` clouds and textured Poisson meshes. |
| **Tier 3 · Raw ground imagery** | **+90 GB** | All 78,754 anonymized 10 Hz ground camera frames (2592 × 1944 px, JPEG). |
| **Tier 4 · Raw UAV imagery** | **+187 GB** | All 12,131 metadata-stripped 45-MP Zenmuse P1 UAV images (8192 × 5460 px) across all five epochs. |

## Directory & File Format Schema

```text
sky-to-street/
├── calibration/
│   ├── calibration.yaml          # Camera intrinsics, LiDAR-camera extrinsics, IMU-LiDAR tilt (-0.73°, -0.85°),
│   │                             # camera yaw refinement (+0.6°), INS lever arm & mounting rotation, INS lag (0.04 s)
│   └── frame_notes.md            # Local Cartesian metric frame definition (arbitrary horizontal origin, yaw, height datum)
├── aerial/
│   ├── 2021-04/                  # 649 oriented images (120 m / 40 m), COLMAP sparse model, 1280 px cloud
│   ├── 2021-06_M2/               # 5060 oriented images (100 m), COLMAP model, depth maps, M2 (1280 px) & M2g (640 px)
│   ├── 2021-08/                  # 1488 oriented images (100 m), COLMAP sparse model, 1280 px cloud
│   ├── 2021-11_M1/               # 2727 oriented images (200 m oblique + nadir), M1 (1280 px) & M1+ (2560 px cloud + mesh)
│   └── 2024-12_M0/               # 2207 oriented images (200 m oblique + 100 m nadir), M0 (1280 px) & M0+ (2560 px cloud + mesh)
├── ground/
│   ├── Seq00/ ... Seq05/         # Nov-Dec 2024 (7.5 km): lidar/*.pcd, camera/*.jpg, imu.csv, gnss_ins.csv,
│   │                             # odometry_fastlio.txt, reference_full.txt, reference_indep.txt, scene_classes.csv
│   └── Seq06/ ... Seq07/         # Mar 2024 (1.2 km, LiDAR-only): lidar/*.pcd, imu.csv, gnss_1hz.csv,
│                                 # odometry_fastlio.txt, reference_full.txt, reference_indep.txt, reference_valid.csv
├── benchmark/
│   ├── splits/                   # Two-fold spatial cross-validation split (30 m buffer) & 100 m cluster cell IDs
│   ├── task1_lidar/              # 379 Seq00-05 + 60 Seq06-07 queries, local & coarse priors, 1890 tracking keyframes
│   ├── task2_camera/             # 379 ground image queries, camera priors, 339 held-out / 40 dev indices
│   ├── task3_matching/           # Query-aerial image pair manifests (M0: 1137, M1: 1137, M2: 920, Apr 2021: 584)
│   ├── task4_completion/         # 17 evaluation windows (150 m × 150 m), primary Seq03 window, evaluation scripts
│   └── tools/                    # Standalone evaluation scripts (eval_task1..4.py) & files_to_rosbag.py
└── privacy/
    └── privacy_manifest.json     # Per-sequence anonymization verification summary & metadata-stripping log
```

## Coordinate Frame, Calibration & Privacy Summary

- **Local metric frame:** All point clouds, reference trajectories, GNSS/INS logs, and camera poses are rigidly transformed into one shared local Cartesian metric frame (preserving all Euclidean distances and relative angles), with geographic coordinates and EXIF/XMP/MakerNote geolocation tags stripped prior to export.
- **Body & sensor calibration:** Body axes coincide with the Livox Horizon internal BMI088 IMU (`x` forward, `y` left, `z` up; mounted 0.81 m above road in Nov-Dec 2024 and 1.05 m in Mar 2024). Camera intrinsics are calibrated via Kalibr, LiDAR-camera extrinsics via target-less direct registration, IMU-LiDAR tilt via hand-eye calibration (`roll = -0.73°`, `pitch = -0.85°`), camera yaw refined by `+0.6°` from M1/M2 matches, and INS timestamps lag LiDAR by `0.04 s`.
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

- **Dataset:** [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- **Standalone repository, webpage & evaluation code:** [MIT License](LICENSE)
- **Upstream baseline repositories:** Retain their original licenses.
