# Hearth-Shield

A local computational-physics experiment for coupled resource-network resilience and thermal diffusion.

See [the model specification](../docs/HEARTH_SHIELD_COMPUTATIONAL_PHYSICS.md).

Quick start:

```powershell
python -m unittest tests.test_hearth_shield -v
python -m hearth_shield.run --scenario .\examples\hearth-shield-baseline.json --trials 64 --seed 369
```

Standard-library only. Dimensionless synthetic research model; not calibrated or validated for physical infrastructure.
