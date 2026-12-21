"""Preregistered many-body benchmark primitives."""

from .spin_chain import SpinChain, lanczos_ground_state, make_instance, matvec, z_basis_samples

__all__ = ["SpinChain", "lanczos_ground_state", "make_instance", "matvec", "z_basis_samples"]
