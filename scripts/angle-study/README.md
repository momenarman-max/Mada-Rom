# Local angle study 10

These are research tools, excluded from the app runtime. Run from the project root. Use a Python environment with NumPy and Pillow. Fitted weights, image sets, detector inputs and per-frame outputs remain in the local ignored .tools directory. No camera is required. Use existing frozen inputs to reproduce the assessment. Never refit in place if preserving the original model hashes matters.

## Inputs

- .tools/study10 holds real separate-hand UmeTrack data at commit 950bda2ab602d0ca5591476e04c993ec6f3cac4f. See its batch.py, extract.py and detect.mjs. Recording 00 for user 39 is an extra untouched test. The native second camera is used as stored at 636 by 480. Each video was read via a named MP4 path and CAP_FFMPEG after matching SHA-256 to its Git LFS pointer. Reference angles 2, 3 and 5–7, 9–11, 13–15, 17–19 are flexion in radians, converted to degrees. Sample frames 3, 9, 15, ... for every reference-bearing side. No crop is involved in the detector benchmark. regions.py needs each user’s raw panel. Only the auxiliary Ume image experiment gets an instrumented wrist crop. The last 39 is not a training subject.
- .tools/finger10 holds time-aligned BrainCo crops. See README.md and README-extra.md there for arm-specific sign conventions, licensing and timestamp pairing. Glove images are centered with the external tracker and are not representative of the mobile app. Two training crops exceed the defined pairing tolerance and have no target.
- .tools/forearm10 contains VIDIMU and EHWGesture. See README.md and confirmation.md there. Pose-based crops are a separate coverage experiment. Use one signed estimate for each observation rather than summing opposite direction options. Raw full image hand detection is audited separately. The EHWGesture wrist axis is a secondary instrument proxy in a lab frame.
- .tools/holdout10 contains the locked secondary FreiHAND data. Its README.md and verify.py track image and source hashes. The v9 source is independently hashed before browser inference. All releases must pass a paired regression review before deployment. No weights were integrated.

## Evaluation from frozen research fixtures

Run these commands in sequence. The scripts do not fetch data. Evaluation writes local numerical results. The final step creates the aggregate report under docs. For a fresh offline replay of v9 on older photos use node scripts/angle-study/prior.mjs first, using a separate result path if the existing replay is present. This collector refuses to overwrite raw evidence.

```text
python scripts/angle-study/glove.py test
python scripts/angle-study/glove.py confirmation
python scripts/angle-study/images.py gloveNN test confirmation extra1 extra2
python scripts/angle-study/images.py umeNN test confirmation
python scripts/angle-study/rotation.py holdout
python scripts/angle-study/hand.py test confirmation
python scripts/angle-study/blind.py
python scripts/angle-study/margin.py known
python scripts/angle-study/last.py arm hand extra projection
python scripts/angle-study/prior.py
python scripts/angle-study/publish_metrics.py
node scripts/angle-study/check-report.cjs
```

To independently train a replica in a clean local research copy, use glove.py train, images.py gloveNN train, images.py umeNN train, rotation.py train, hand.py train, axis.py, then margin.py fit before evaluation. The wrist experiment axis.py trains and saves before evaluating its test person. The issued v9 angles remain immutable inputs. The 2D secondary check is not a loss for clinical training.

The five seeds are 17, 37, 59, 107, 211. Each neural fit runs 100 epochs. Input features exclude identity, filenames, sampling times and ground truth. Hyperparameters are fixed for the neural replicas. The additional kernel comparison uses the same training subjects as the hand and pose fits. A movement estimate is only moved halfway towards the nearest margin boundary if outside both estimates expanded by the calibration percentile. This is empirical and has no guarantee for another subject. The fresh projection panel disqualifies the models for deployment. See the study report for sources and use restrictions.
