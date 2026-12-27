"""Wardenclyffe idealized simulation components."""
from .model import (
    C_M_S, SCHUMANN_FUNDAMENTAL_HZ, PHASE_LOCK_CARRIER_HZ,
    coherent_array_gain, schumann_harmonics, phase_lock_reference,
    friis_received_power, friis_ratio, band_summary, linear_array_factor,
    linear_array_pattern, steering_angle_response, grating_lobe_check,
    sidelobe_metrics, array_taper_weights, amplitude_phase_error_sensitivity,
)
from .heavy_pixel import packed_pixel_spectrum, packed_pixel_energy_accounting
from .quadrupling import digital_root, digital_root_cycle, series_stage_chain
from .hieratic_space import SUPPORTED_BASES, radix_capacity, radix_noise_model, radix_noise_sweep
from .integrated_budget import integrated_budget, integration_sweep
from .geometry_cavities import SUPPORTED_GEOMETRIES, cavity_geometry_model, geometry_comparison
from .uncertainty import geometry_sensitivity, integrated_budget_monte_carlo
from .waveforms import SUPPORTED_WAVEFORMS, waveform_metrics, compare_waveforms
from .brainwave_lock import BRAINWAVE_BANDS, phase_locking_value, brainwave_reference_comparison
from .fractal_topology import TOPOLOGIES, DIMENSIONS, topology_scaling, compare_topologies
from .fractal_maps import FRACTAL_FAMILIES, escape_map, compare_fractals

__all__ = [
    "C_M_S", "SCHUMANN_FUNDAMENTAL_HZ", "PHASE_LOCK_CARRIER_HZ",
    "coherent_array_gain", "schumann_harmonics", "phase_lock_reference",
    "friis_received_power", "friis_ratio", "band_summary",
    "linear_array_factor", "linear_array_pattern", "steering_angle_response",
    "grating_lobe_check", "sidelobe_metrics", "array_taper_weights",
    "amplitude_phase_error_sensitivity", "packed_pixel_spectrum",
    "packed_pixel_energy_accounting", "digital_root", "digital_root_cycle",
    "series_stage_chain", "SUPPORTED_BASES", "radix_capacity",
    "radix_noise_model", "radix_noise_sweep", "integrated_budget",
    "integration_sweep", "SUPPORTED_GEOMETRIES", "cavity_geometry_model",
    "geometry_comparison", "geometry_sensitivity", "integrated_budget_monte_carlo",
    "SUPPORTED_WAVEFORMS", "waveform_metrics", "compare_waveforms",
    "BRAINWAVE_BANDS", "phase_locking_value", "brainwave_reference_comparison",
    "TOPOLOGIES", "DIMENSIONS", "topology_scaling", "compare_topologies",
    "FRACTAL_FAMILIES", "escape_map", "compare_fractals",
]
