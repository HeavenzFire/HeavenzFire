# Multiphase Dimension-Folding — Ten-Seed Robustness Benchmark

Runs ten independently initialized copies of the same 23→16→1 model using
seeds 1001–1010. The gyroid graph, synthetic targets, phase initialization,
54/18 train-validation split, 240 epochs and learning rate 0.08 are fixed.
Compares held-out MSE/MAE across seeds against a constant-mean baseline.

Run:
```powershell
node --check .\multiphase-dimension-folding-robustness.cjs
node --test .\multiphase-dimension-folding-robustness.test.cjs
node .\launch-multiphase-dimension-folding-robustness.cjs
```

Interpretation is limited to weight-initialization sensitivity on one fixed
synthetic dataset. It is not an independent-data generalization study.
