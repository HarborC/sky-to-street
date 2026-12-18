# Implementation details

Parameters and acceptance gates of the reference poses (Sec. 4.3 of the paper) and of the baselines (Sec. 5).
Unless noted, the baselines use their published checkpoints and default settings.

## Reference poses

The reference trajectories are the solution of one 1 Hz factor graph (GTSAM) over all sequences.

| Factor | Setting |
|---|---|
| LiDAR–inertial odometry (`odometry_graph.txt`) | σ = 2 cm + 1 %/m in translation and 1 mrad + 1 mrad/m in rotation; inflated 3× during odometry outages (RTK jump > 0.5 m or INS-velocity displacement > 1 m) |
| RTK-fixed INS positions | covariance reported by the INS |
| Other INS positions | 3× the reported covariance, at least 0.5 m horizontally and 1.0 m vertically; every 5 s |
| INS attitudes | σ = 0.3° in roll and pitch, 0.5° in yaw; every 5 s |
| Outliers | a second pass rejects RTK positions off by more than 0.3 m and INS factors beyond 4σ |
| Loop closures | submaps of ±4 s, 10 m |
| Aerial registrations to M0 (REF-full only) | submaps of ±1 s, 5 m |

Loop and aerial submaps are registered by point-to-plane ICP with a Tukey loss. A registration enters the graph only if
it passes all four gates:

| Registration | Fitness | Inlier RMSE | λ<sub>min</sub> | Correction |
|---|---|---|---|---|
| Loop closure | ≥ 0.5 | ≤ 0.10 m | ≥ 0.03 | ≤ 4 m and 6° |
| Aerial (to M0) | ≥ 0.3 | ≤ 0.22 m | ≥ 0.03 | ≤ 1.5 m and 3° |

λ<sub>min</sub> is the smallest eigenvalue of the normalized translation Hessian of the registration (conditioning).
REF-indep omits the aerial factors and keeps the INS lever arm and mounting rotation fixed.

## Task 1: LiDAR localization and tracking

| Method | Setting |
|---|---|
| Local prior, all methods | map crop of 60 m around the prior, 10 cm voxels |
| Point-to-plane ICP, GICP | five stages with correspondence distances from 3.0 to 0.3 m; Tukey loss from 1.5 to 0.2 m; Huber loss with k = 2 (MAD scale) |
| NDT (PCL) | resolution from 2.0 to 1.0 m |
| Gravity-constrained GICP | 4-DoF: roll and pitch projected every 10 iterations to the gravity of the causal 200 Hz BMI088 filter (τ = 4 s, median tilt error 0.58°) or of the INS (0.3°) |
| Multi-hypothesis GICP | H ∈ {1, 5, 11} hypotheses, selected by two-fold spatial cross-validation |
| Coarse prior, all methods | map crop of 80 m, 0.4 m voxels |
| FPFH + RANSAC, FGR | default settings |
| GeoTransformer | KITTI weights, or fine-tuned for 12 epochs per fold |
| CrossLoc3D | trained for 200 epochs with a triplet loss |
| Exhaustive 4-DoF search + GICP | ±25 m horizontally, ±3 m vertically, 1° yaw steps; gravity from the BMI088 filter |

Tracking runs along Seq00–05 from the reference pose of the first keyframe; keyframes are taken every 5 m or 15°
(`benchmark/task1/tracking_keyframes.csv`).

| Tracker | Setting |
|---|---|
| Open-loop odometry | FAST-LIO2 with the calibrated IMU–LiDAR rotation (`odometry_fastlio.txt`) |
| Map-free SLAM | pose graph with loop closures by local ICP, without global place recognition |
| Map-aided | 15-keyframe fixed-lag smoother; single-stage keyframe GICP to the aerial map, accepted if the correction is at most 3 m and 10° |
| Resets | re-initialization at the reference pose once the error exceeds 5 m, simulated on the open-loop odometry |

## Task 2: camera localization

| Component | Setting |
|---|---|
| Matchers | published weights of SuperPoint+LightGlue, LoFTR, RoMa, MASt3R (original and fine-tuned on AerialMegaDepth) and VGGT-1B (518 px, at most 4096 ALIKED tracks) |
| Aerial images | crops of `benchmark/task2/candidates_<map>.csv`, cut and turned upright by `benchmark/tools/aerial_crops.py` |
| Rendered views | street view at the prior pose from a depth-9 Poisson mesh textured by at most 8 oblique aerial images, or from 3DGS (gsplat, 2.5 M Gaussians, 14k steps) |
| Pose | AP3P in RANSAC, 48 px threshold, at least 12 inliers |
| Refinement with the prior | one shared 6-DoF correction over 1, 3 (causal) or 5 (centered) frames spaced about 20 m apart, the neighbor views rendered at the prior composed with the LiDAR–inertial odometry; matches that reproject within 96–144 px at the initial pose; the prior is returned if fewer than 6 matches remain; prior standard deviations 1 m horizontally, 0.25 m vertically, 5° in yaw, 0.5° in roll and pitch; σ<sub>px</sub> = 48 px and w<sub>p</sub> = 0.05, selected by two-fold spatial cross-validation on the 339 held-out queries (the 40 queries used to develop the renderers are excluded from tuning; both sets are listed in `benchmark/task2/split.csv`) |

## Task 3: aerial–ground image matching

Each ground query is matched with the matchers of Task 2 to up to three upright crops of full-resolution aerial images
(`benchmark/task3/pairs_<map>.csv`, `benchmark/tools/aerial_crops.py --task 3`). The relative pose comes from the
five-point algorithm in RANSAC (OpenCV) with a threshold of 2.5 × 10<sup>−4</sup> in normalized coordinates and a
confidence of 0.9999, as in `eval_task3.py`.

## Task 4: map completion

| Component | Setting |
|---|---|
| Grid | deduplicated 0.25 m voxels within 35 m of the route, −1 ≤ z<sub>rel</sub> ≤ 12 m (height above the road); aerial provenance first |
| Ground rays | up to 35 m from 1 Hz keyframes, each voxel counted once per keyframe |
| Carving | keeps an aerial voxel if f < k or h > 0 (h hits, f free rays); k ∈ {1, 3, 4, 5, 10} |
| Log-odds | keeps an aerial voxel if L<sub>0</sub> + 0.85 h − 0.35 f ≥ 0; L<sub>0</sub> ∈ {0.6, 1.2, 1.8} |
| Dynamic-ground filter (+Dyn) | keeps a ground voxel if it is seen in at least 2 passes or f < 3 |
| Contradiction | map voxels crossed by two or more free rays of the test sequence |
| False removal | removed static aerial voxels: M1 voxels that are also in M0, or confirmed by the TLS (TLS ∩ M1 ∩ M0 within 0.25 m) |

## Statistics and compute

The 95 % intervals of the paper come from a cluster bootstrap over 39 cells of 100 m (B = 10 000, seed 42); tracking
uses 20 disjoint blocks of 400 m. The evaluation tools report a bootstrap over queries. LiDAR processing and fusion ran
on an AMD EPYC 9654 CPU, the vision baselines on NVIDIA H100 and RTX 4090 GPUs.
