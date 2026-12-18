# Sky-to-Street dataset documentation

Ground-robot runs and UAV photogrammetry of a university campus (about 0.8 km²), co-located in one
common metric frame, for studying how ground robots localize in drone-built maps that are weeks to years old.
This document describes the data release: its layout, file formats, conventions, calibration and benchmark files.

* **Ground:** six sequences of November–December 2024 (Seq00–05, 7.5 km) with LiDAR, camera, IMU and GNSS/INS, and
  two LiDAR-only sequences of March 2024 (Seq06–07, 1.2 km). Reference poses for every frame.
* **Aerial:** five UAV photogrammetric epochs (April, June, August, November 2021; December 2024), each with its
  original images oriented in the common frame. M0 (December 2024), M1 (November 2021) and M2 (June 2021) also
  include MVS depth maps and dense point clouds.
* **Benchmark:** the queries, priors, pair lists and evaluation tools of the four tasks of the paper:
  1. LiDAR-to-aerial-map localization;
  2. camera-to-aerial-model 6-DoF localization;
  3. aerial–ground image matching;
  4. aerial–ground map completion.

Project page: https://harborc.github.io/sky-to-street/. Data access: see the
[repository README](../README.md#data-access-and-release-tiers).

License: data [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), code MIT (see the repository [`LICENSE`](../LICENSE)).

## Contents

```
Sky-to-Street/
  README.md               this file
  LICENSE                 data CC BY 4.0, code MIT
  CITATION.bib            how to cite the dataset
  sequences.csv           overview of the ground sequences
  epochs.csv              overview of the aerial epochs
  calibration/calibration.yaml
  ground/SeqNN/           NN = 00 ... 07
    lidar/<t_ns>.pcd      LiDAR scans
    imu.csv               IMU of the LiDAR
    camera/<t_ns>.jpg     camera images (Seq00-05)
    camera.csv            image time stamps
    gnss_ins/             INS solution (Seq01-05) and GNSS fixes (CSV)
    reference_full.txt    reference trajectory REF-full (TUM)
    reference_indep.txt   reference trajectory REF-indep (TUM)
    reference_valid.csv   time intervals with a valid reference (Seq06-07)
    odometry_fastlio.txt  LiDAR-inertial odometry of FAST-LIO2 (Seq00-07)
    odometry_graph.txt    earlier FAST-LIO2 run used by the reference graph (Seq00-05)
    scene_classes.csv     scene class along the route
  aerial/<epoch>/         2021-04, 2021-06_M2, 2021-08, 2021-11_M1, 2024-12_M0
    images/<flight>/<file>.JPG   original images, 8192 x 5460
    geotags.csv           RTK geotags and gimbal attitude of every image
    colmap/               oriented model (COLMAP binary) in the common frame
    poses.csv             camera poses of the model
    registration.json     transform to the frame of M0 and its accuracy
    depth/                MVS depth maps (M0, M1, M2)
    dense/                dense point cloud on 10 cm voxels in 100 m tiles (M0, M1, M2)
    dense_full/           the same cloud before the voxel filter (M0, M1, M2)
    depth_gsd16/, dense_gsd16/, dense_gsd16_full/   2021-06 reconstructed at the GSD of M0/M1 (M2g)
  benchmark/
    task1/ task2/ task3/ task4/ change/ tools/
  tools/files_to_rosbag.py  writes a sequence as a ROS 1 or ROS 2 bag (no bags are released)
```

Total size about 360 GB (aerial 237 GB, ground 124 GB, benchmark 0.8 GB).

## Conventions

* **World frame:** the S2S frame of the release, a local metric frame with z up along gravity. Its origin and its horizontal axes are arbitrary and it is not tied to a geodetic position; heights are relative. All poses, models and point clouds are in this frame, in metres.
* **S2S-geodetic coordinates:** latitudes, longitudes and heights in the GNSS/INS files, `geotags.csv` and the bags written by `tools/files_to_rosbag.py` are S2S coordinates read as east-north-up coordinates around a fixed point (0° N, 0° E, 0 m, WGS84) and converted to geodetic coordinates. They are consistent with the S2S frame but are not real positions. Headings and horizontal velocities refer to the S2S y axis as north.
* **Body frame:** the IMU built into the Livox Horizon LiDAR: x forward, y left, z up. Reference poses are poses of the
  body frame.
* **Camera frames:** x right, y down, z forward (OpenCV and COLMAP).
* **Poses:** trajectories and pose columns give the sensor-to-world transform as x y z qx qy qz qw (Hamilton
  quaternion, scalar last; TUM format for trajectories). `poses.csv` and the COLMAP models use the COLMAP convention:
  world-to-camera, qw qx qy qz tx ty tz.
* **Time:** Unix time (UTC). File names and `t_ns` columns are integer nanoseconds; trajectories are in seconds.
* **Pixels:** OpenCV convention (the centre of the top-left pixel is (0, 0)), in the full-resolution images.
* **T_a_b** maps coordinates from frame b to frame a.

## Ground sequences

Robot with a Livox Horizon LiDAR, a Hikvision MV-CE050-30UC camera and a Bynav X1-6H dual-antenna GNSS/INS.
See [`sequences.csv`](sequences.csv) for dates, durations, lengths and file counts. The sensor files extend beyond the time range of
the reference trajectories by up to about 20 s.

| File | Content |
|---|---|
| `lidar/<t_ns>.pcd` | One scan per file (10 Hz), named by its time stamp. Binary PCD with float32 fields `x y z` (LiDAR frame, m), `intensity` and `t`. Invalid returns (0, 0, 0) are removed and points are in acquisition order. `t` is the time of the point after the scan time stamp, derived from the point order as 0.1 s · i / N for point i of the N recorded points, because the extracted scans carry no point times. In the original ROS messages the points carried sensor times normalized to the scan; these agree with `t` to 0.25 ms (median 8 µs), except in a few scans in which the sensor clock jumped (`lidar_irregular_time.csv`). |
| `lidar_irregular_time.csv` | Scans whose point times in the original ROS messages show jumps of the sensor clock (values beyond the scan, backward steps or jumps of several scan periods): scan time stamp and maximum deviation from uniform spacing (ms). Only scans within the time span of the original recordings' bags could be checked. Treat the point times of these scans with caution. |
| `imu.csv` | `t_ns, gyro_x, gyro_y, gyro_z` (rad/s), `acc_x, acc_y, acc_z` (m/s²; recorded in g, multiplied by 9.81). About 200 Hz, body frame. |
| `camera/<t_ns>.jpg` | Images of 2592 × 1944 px at 10 Hz (rolling shutter), named by their time stamp (Seq00–05). Images and scans of the same trigger pulse carry the same time stamp. Faces and licence plates are blurred; they were detected automatically with low thresholds, so that some other regions are blurred as well (on average about 1.3 % of an image). |
| `camera.csv` | `t_ns`, `exposure_as_logged` (exposure time as logged by the driver; values of 1–3 × 10⁶, presumably ns). |
| `gnss_ins/ins.csv` | The INS solution (Bynav INSPVAXA records, Seq01–05): `t_unix` (GPS week and seconds − 18 s), INS status, position type, S2S-geodetic `lat_deg, lon_deg, height_ellipsoid_m` and S2S `x, y, z` of the INS output point, velocities (north, east, up), roll, pitch, azimuth (deg, clockwise from the S2S y axis), and their standard deviations. The INS time stamps are offset from the LiDAR time stamps by 0.04–0.06 s (`calibration.yaml`). |
| `gnss_ins/gnss.csv` | 1-Hz GNSS positions: `t_unix`, S2S-geodetic `lat_deg, lon_deg, altitude_m`, S2S `x, y, z` and, for Seq00–05, `satellites, pdop, hdop, vdop`. Rows with 0 satellites have no fix and repeat an earlier position (more than a third of the rows of Seq02 and Seq04). There is no RTK status, and Seq06–07 have positions only. |
| `reference_full.txt`, `reference_indep.txt` | Reference trajectories at 10 Hz, TUM format (`t x y z qx qy qz qw`), body frame in the world frame. |
| `reference_valid.csv` | Seq06–07 only: the time intervals `t_start_unix, t_end_unix` (inclusive) in which both reference trajectories are valid, and the number of poses in each. Outside them the poses are kept for continuity but must not be used. |
| `odometry_fastlio.txt` | LiDAR–inertial odometry of FAST-LIO2 in its own frame (Seq00–07), run on the released scans (with their per-point times) and the IMU of the LiDAR: the calibrated IMU–LiDAR rotation of `calibration.yaml` with the specified translation, online extrinsic estimation off, otherwise the default settings for the Livox Horizon. Poses at the scan end times, within the time span of the reference trajectories. |
| `odometry_graph.txt` | The earlier FAST-LIO2 run (Seq00–05), in its own frame, whose steps are the odometry factors of the reference graph; the Task 1 queries and the tracking keyframes were derived from it. |
| `scene_classes.csv` | One row per metre of route: `t_unix, x, y, z`, `class` (0 open, 1 along buildings, 2 under canopy), canopy cover, facade cells, excess green. |

**Reference trajectories.** Both are pose-graph solutions over all sequences. They combine LiDAR–inertial odometry (`odometry_graph.txt`),
the INS solution (RTK-fixed epochs with their reported uncertainty, the others as weak constraints) and loop closures
between and within the runs. Odometry steps that disagree with the INS solution (two short outages of the odometry,
in Seq02 and Seq05) are down-weighted, so that the other constraints bridge them.
* **REF-full** also uses registrations of the LiDAR scans to the December 2024 aerial model M0.
* **REF-indep** uses no aerial data. Use it whenever results in M0 are evaluated, and REF-full otherwise. Task 4 is
  the exception: its points are placed with REF-indep for every map.

Their accuracy is assessed in Sec. 4 of the paper: about 0.1 m and 0.3° where RTK or aerial registrations
constrain them, a few decimetres elsewhere.

**Seq06–07 (March 2024).** These are LiDAR-only runs. Their references come from localizing the scans in the LiDAR
map of Seq00–05 (REF-full or REF-indep map), so they are less accurate than those of Seq00–05. In a few fast turns
the localization failed, and in a few places REF-indep jumps sideways; `reference_valid.csv` gives the valid
intervals (94.0 % of the time in Seq06, 95.3 % in Seq07), and the nine Task 1 queries outside them are not evaluated.

**Known issues.**
* The last LiDAR scan of the Seq03 recording was corrupt and is omitted.
* Seq05 has 31 fewer camera images than LiDAR scans.
* In Seq06–07 the LiDAR was mounted 0.24 m higher on the robot; this does not change `T_body_lidar`.

### ROS bags

The release contains no ROS bags. The bags of the original recordings hold nothing that the files lack (their images
are at half resolution and they have no INS data), and they would add about 280 GB. Instead,
`tools/files_to_rosbag.py` writes a sequence as a ROS 1 bag, or a ROS 2 bag, with the topics and message formats of the
original recordings. It needs only Python, not a ROS installation:

```
python3 -m pip install rosbags numpy pillow
python3 tools/files_to_rosbag.py --seq Seq03 --out Seq03.bag                          # ROS 1, JPEG images
python3 tools/files_to_rosbag.py --seq Seq03 --out Seq03_ros2 --format ros2 --ins     # ROS 2, with the INS solution
```

| Topic | Type | Content |
|---|---|---|
| `/horizon_lidar/data` | `sensor_msgs/PointCloud2` | `x y z intensity` (LiDAR frame), `time` (fraction of the 0.1 s scan, 0–1), `ring` (always 1); `point_step` 32 |
| `/imu/horizon_data` | `sensor_msgs/Imu` | angular velocity (rad/s), linear acceleration (m/s²); no orientation (`orientation_covariance[0] = -1`) |
| `/hkvison_camera/image_raw/compressed` | `sensor_msgs/CompressedImage` | the released JPEG files (default, `--images compressed`) |
| `/hkvison_camera/image_raw` | `sensor_msgs/Image` | bgr8, 1296 × 972 as in the original recordings (`--images raw_half`) or 2592 × 1944 (`--images raw`) |
| `/gps/rtk` | `sensor_msgs/NavSatFix` | 1-Hz GNSS, S2S-geodetic. As in the original recordings, the covariance diagonal holds PDOP, HDOP and VDOP (type unknown). Status is NO_FIX where no satellites were used. |
| `/ins/fix` (`--ins`) | `sensor_msgs/NavSatFix` | INS solution of Seq01–05 (not in the original recordings), S2S-geodetic, covariance from the reported standard deviations, status from the position type |

Message and bag times are the sensor time stamps. All frame_ids are `base_link` as in the original recordings; the
sensor extrinsics are in `calibration.yaml`.

Options:
* `--reference_range`: only the time span of the reference trajectories, as in the original bags;
* `--start`, `--end`;
* `--split_gb`;
* `--compression bz2`: smaller, slower ROS 1 bags (ROS Noetic cannot read the LZ4 chunks that `rosbags` writes).

ROS 2 bags use rosbag2 format version 8 (ROS 2 Iron and later). A 16-minute recording (Seq03) gives a bag of
18 GB with the JPEG images (written in about 5 minutes), 7 GB without images (`--images none`) and 43 GB with
half-resolution raw images.

Compared with the original bags (Seq03 and Seq06, all messages):
* the LiDAR coordinates and intensities and the IMU data are identical (the GNSS positions are S2S-geodetic);
* the time stamps agree to 0.25 µs and the point times to 0.25 ms (except in the scans of `lidar_irregular_time.csv`);
* the half-resolution images reach 50 dB PSNR against the original images.

Unlike the original recordings, the bags contain no invalid (0, 0, 0) LiDAR returns. The IMU orientation, which was
all zero there, is marked as unavailable.

## Aerial epochs

DJI M300 RTK with a Zenmuse P1 camera (8192 × 5460 px, 35 mm, mechanical shutter), nadir and oblique (45°–60°
gimbal pitch) views. See [`epochs.csv`](epochs.csv) for flights, heights, GSD, image counts and registration accuracy.

| File | Content |
|---|---|
| `images/<flight>/<file>.JPG` | Original images as recorded, with the DJI EXIF/XMP metadata except the GPS position, altitude, heading and horizontal speed tags and the DJI maker note, which are blanked. The flight folders are named by date. The folder `2024_12_23` of M0 also holds 11 test images taken on 20 December 2024. |
| `geotags.csv` | Per image: `name, flight`; S2S-geodetic position (`lat, lon, h`) and S2S position (`x, y, z`); RTK standard deviations (`sigma_h, sigma_v`); `alt_type` (`RtkAlt`, or `PressureAlt` for the barometric heights of the 2021-04/06/08 flights); `rtk_flag`; height above take-off (`rel_alt`); gimbal `pitch, yaw, roll` (yaw clockwise from the S2S y axis); capture time `utc`; `sortie`. |
| `colmap/` | Oriented model (COLMAP binary: `cameras.bin`, `images.bin`, `points3D.bin`, `rigs.bin`, `frames.bin`; read with COLMAP ≥ 3.12 or pycolmap). It is in the world frame; the 2021 epochs were aligned to M0 with tie points. Each epoch has one self-calibrated FULL_OPENCV camera, scaled to the original 8192 × 5460 images. Image names are `<flight>/<file>`. |
| `poses.csv` | `image, camera_id, qw, qx, qy, qz, tx, ty, tz` (world-to-camera) and the projection centre `center_x, center_y, center_z`. |
| `registration.json` | Rigid transform from the epoch's own RTK-georeferenced model to the frame of M0 (the released model is already in that frame). Also gives the RTK hold-out check of the georeferencing and the tie-point residuals. |
| `depth/sparse/` | Dense workspace: the undistorted images (PINHOLE, 2048 px wide) with the same poses (COLMAP binary). |
| `depth/maps/<flight>/<file>.JPG.geometric.bin` | Geometric MVS depth maps (COLMAP PatchMatch, 1280 × 848). Depth along the optical axis in metres; 0 = no depth. They cover the images over the ground route (M0 1925, M1 2376, M2 4634 maps). |
| `dense/tiles/X±xxxxx_Y±xxxxx.ply` | Fused dense point cloud on 10 cm voxels, cut into 100 m × 100 m tiles of the world frame. The file name gives the corner with the smallest x and y. Binary PLY with float32 `x y z nx ny nz` and uchar `red green blue`; `dense/tiles.csv` lists the tiles and point counts. These clouds are the maps of Task 1. |
| `dense_full/tiles/`, `dense_full/tiles.csv` | The fused cloud before the 10 cm voxel filter, in the same tiles and format: M0 62 M, M1 72 M, M2 123 M points; the 10 cm clouds keep 95 %, 95 % and 70 % of them. The MVS ran on images of at most 1280 px (a GSD of about 16 cm for M0 and M1, 8 cm for M2), so these clouds are not finer than that. |
| `depth_gsd16/`, `dense_gsd16/`, `dense_gsd16_full/` | 2021-06 reconstructed from images at half resolution, at the ground sampling distance of the M0 and M1 reconstructions (M2g; 31 M points fused, 29 M on 10 cm voxels). |

To lift a pixel of an original image to 3D:
1. Undistort it with the camera in `colmap/`.
2. Map it into the undistorted image of `depth/sparse/`.
3. Read the depth map, scaling the pixel by 1280 / 2048.
4. Transform the point with the image pose.

[`benchmark/tools/s2s_common.py`](../benchmark/tools/s2s_common.py) (`AerialEpoch.lift`) implements this chain.

## Calibration

[`calibration/calibration.yaml`](../calibration/calibration.yaml) gives:
* the world frame;
* the time conventions;
* `T_body_lidar`: specified translation, and a rotation from hand-eye calibration against the gyroscope (roll −0.73°, pitch −0.85°);
* the camera intrinsics (OpenCV model, 2592 × 1944) and `T_body_camera`;
* the INS lever arm and the rotation between the INS vehicle frame and the body frame.

## Benchmark

The protocol is in Sec. 5 of the paper. Query identifiers are `SeqNN_kkk`. Scene classes are 0 open, 1 along
buildings, 2 under canopy. The fold is the side of a straight spatial split, A where x > 96 m and B otherwise (REF-full position of the query), used for learned
methods: train on one side, with training data at least 30 m from the line and nothing beyond it, and test on the
other.

| Files | Content |
|---|---|
| `task1/queries/<query>.pcd` | 379 LiDAR submaps of Seq00–05 and 69 of Seq06–07, one every 20 m. Each accumulates the scans within ±1 s, motion-compensated with the LiDAR–inertial odometry of the reference graph (`odometry_graph.txt`; Seq06–07: the reference), on 10 cm voxels. Float32 `x y z` in the body frame at the query time. |
| `task1/queries.csv` | Query, sequence, index, time, number of points, scene class, fold, the REF-indep and REF-full body poses, and the support of the reference pose: `support_rtk_m`, the distance along the trajectory to the nearest RTK-fixed INS epoch (after the first minute of the INS log), and `support_any_m`, to the nearest RTK-fixed epoch or accepted registration to M0 (`inf`: no such constraint in the sequence, i.e. Seq00 without INS log; `nan`: Seq06–07, whose reference poses come from the LiDAR map). Where no RTK-fixed epoch lies within 10 m, the reference is less certain (Sec. 4.4 of the paper). The last column, `valid`, is 0 for the nine queries of Seq06–07 without a valid reference (`nan` poses and priors); the tools skip them. |
| `task1/priors/local_<map>.csv` | Local prior: the reference pose (REF-indep for M0, REF-full for M1, M2, M2g) perturbed by up to 2 m horizontally (uniform in a disk), ±0.5 m vertically, ±10° yaw and ±1° roll and pitch. |
| `task1/priors/coarse_<map>.csv` | Coarse prior: a position within 20 m horizontally and ±2 m vertically, no orientation. |
| `task1/priors/perturbations.csv` | The draws behind the priors. Local prior scaled by s (sensitivity analysis): translation `T[:3,3] = G[:3,3] + (s·dx, s·dy, dz)`, rotation `R_xyz(droll, dpitch, s·dyaw) · G[:3,:3]`. |
| `task1/tracking_keyframes.csv` | Keyframes of the tracking evaluation, every 5 m or 15° of odometry (`odometry_graph.txt`). Runs start at the reference pose of the first keyframe. |
| `task2/queries.csv` | 379 camera queries: the images at the Task 1 query times of Seq00–05. Gives the image file, the REF-indep and REF-full camera poses (body pose · `T_body_camera`) and the support columns `support_rtk_m` and `support_any_m` of `task1/queries.csv`. |
| `task2/priors_<map>.csv` | Prior camera poses: the Task 1 local prior composed with the camera extrinsic (`T_body_camera`). |
| `task2/candidates_<map>.csv` | Up to six oblique aerial images per query whose views contain the prior camera position and a point 15 m ahead, ranked by the angle between the horizontal viewing directions (< 60°). Also gives the crop window in the original image and the upright angle used by the baselines. |
| `task3/pairs_<map>.csv` | Each query image with the three best aerial views of M0, M1 or M2, selected around the reference pose. Gives the crop window, the upright angle, the angle between the optical axes and the scene class. |
| `task4/reference_points.ply` | Points of the test sequence Seq03 seen by the robot: LiDAR within 40 m at 140 frames (±0.5 s each) in a 150 m × 150 m window, placed with REF-indep, on 10 cm voxels. Attributes: scene class, height above the road and frame. |
| `task4/ground_other_runs.ply` | Ground LiDAR of the other runs, the map "Ground (other runs)" of the paper: submaps every 3 m built like the Task 1 queries (±1 s, 10 cm voxels) whose positions lie within ±115 m of the window centre in x and y (117, 239 and 259 from Seq00, Seq01 and Seq02; Seq04 and Seq05 have none), placed with REF-indep, cropped to that square and merged on 10 cm voxels. Points within 1.5 m (horizontally) of any trajectory of Seq00–05 and more than 0.25 m above the road, mostly the operator walking next to the robot, are removed. Float32 `x y z`. Merged with the dense cloud of an epoch, it gives the merged maps of the paper. |
| `task4/frames.csv`, `task4.json` | The test frames with their scene class and REF-indep body poses, and the parameters (window, other runs, ground map). |
| `change/M1_vs_M0.npz`, `M2_vs_M0.npz` | Scene change on 0.5 m cells within 40 m of the routes (Sec. 3 of the paper), from grid origin `x0, y0` (cell `[i, j]` covers x0 + i·cell … x0 + (i+1)·cell). Layers: DSMs, `ddsm` (older epoch minus M0, tolerant to half-cell misregistration), `changed` (\|ddsm\| > 1 m, regions ≥ 2 m²), `observed_both`, class of the higher surface `cls` (−1 unobserved, 0 ground, 1 low, 2 building, 3 vegetation), `ground` height, `corridor`. The PNG shows `changed`. |
| `change/query_change.csv` | Share of changed cells within 30 m of every query, overall and per class, and of changed points in the robot's height band. |

**Evaluation tools** (`benchmark/tools`, Python 3 with numpy and scipy; Tasks 2 and 3 also need OpenCV). Each tool
prints its results and optionally writes them as JSON (`--json`). Run from the data release, the tools find its root
automatically; run from a clone of this repository, give the data root with `--root` or the environment variable
`SKY2STREET_ROOT`.

```
python eval_task1.py --map M0 --estimates est.csv [--set main|march|all]   # query,x,y,z,qx,qy,qz,qw (body)
python eval_tracking.py --map M0 --estimates kf.csv                       # sequence,keyframe,x,...,qw
python eval_task2.py --map M0 --estimates est.csv                         # query,x,y,z,qx,qy,qz,qw (camera)
python eval_task3.py --map M0 --matches matches.npz                       # pair, query_xy, aerial_xy (pixels)
python eval_task4.py --maps ../../aerial/2024-12_M0/dense/tiles [other clouds ...]
python eval_task4.py --maps ../../aerial/2024-12_M0/dense/tiles ../task4/ground_other_runs.ply   # M0 + ground
python aerial_crops.py --task 3 --map M0 --out crops_M0 --max_side 1600   # crops and their pixel transforms
```

Metrics:
* **Task 1:** recall at 0.5 m / 2° and 1 m / 5°.
* **Tracking:** median position error at the keyframes, and the share of keyframes more than 5 m off.
* **Task 2:** recall at 0.5 m / 5°, 1 m / 10° and 5 m / 10°.
* **Task 3:**
  * correct matches: the aerial pixel, lifted with the MVS depth, lies within 1° of the reference ray;
  * AUC at 5/10/20° of the relative-pose error, with the pose from five-point RANSAC at 2.5 × 10⁻⁴ in normalized coordinates.
* **Task 4:** share of the reference points within 0.3, 0.5 and 1 m of the map (the union of the given clouds), and
  within 0.5 m along buildings, under canopy and per height band above the road (including 0.3–8 m).

Missing estimates count as failures. Intervals are 95 % bootstrap intervals over queries. Applied to the results
of the paper, the tools reproduce the published overall numbers.

## Citation

If you use Sky-to-Street, please cite the paper (see the [repository README](../README.md#citation)).

## License

The data and documentation of Sky-to-Street are licensed under the
[Creative Commons Attribution 4.0 International License (CC BY 4.0)](https://creativecommons.org/licenses/by/4.0/).
You may share and adapt it for any purpose, including commercial use, provided that you:
* give appropriate credit (cite the paper);
* link to the license;
* indicate if changes were made.

The code in `tools/` and `benchmark/tools/` is licensed under the MIT License (repository [`LICENSE`](../LICENSE)).
