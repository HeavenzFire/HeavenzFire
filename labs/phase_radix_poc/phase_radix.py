"""Analytic phase-noise-only M-PSK benchmark; standard library only."""
from __future__ import annotations
import argparse
import csv
import math
import sys

RADICES = (2, 4, 8, 16, 32)
SIGMAS = (0.02, 0.05, 0.10, 0.15, 0.20, 0.25, 0.30, 0.40, 0.50)


def normal_interval(lo: float, hi: float, sigma: float) -> float:
    """Stable Gaussian probability for [lo, hi], including tiny far-tail events."""
    scale = sigma * math.sqrt(2.0)
    if lo >= 0.0:
        return 0.5 * (math.erfc(lo / scale) - math.erfc(hi / scale))
    if hi <= 0.0:
        return 0.5 * (math.erfc(-hi / scale) - math.erfc(-lo / scale))
    return 0.5 * (math.erf(hi / scale) - math.erf(lo / scale))


def binary_entropy(p: float) -> float:
    if p <= 0.0 or p >= 1.0:
        return 0.0
    return -p * math.log2(p) - (1.0 - p) * math.log2(1.0 - p)


def phase_noise_metrics(radix: int, sigma: float) -> dict[str, float]:
    """Exact Gaussian phase-noise integrals over nearest-neighbor decision sectors.

    Transmit symbol 0 by rotational symmetry. The unwrapped phase error is
    N(0, sigma**2) radians. The decoder selects the nearest of radix equally
    spaced phases. Gray labels are used for bit-error accounting.
    """
    if radix < 2 or radix & (radix - 1):
        raise ValueError("radix must be a power of two >= 2")
    if sigma <= 0:
        raise ValueError("sigma must be positive")
    bits = int(math.log2(radix))
    ser = 0.0
    ber = 0.0
    transition = [0.0] * radix
    # Gaussian tails outside +/- 8*radix sectors are negligible at this precision.
    for sector in range(-8 * radix, 8 * radix + 1):
        lo = (sector - 0.5) * 2.0 * math.pi / radix
        hi = (sector + 0.5) * 2.0 * math.pi / radix
        probability = normal_interval(lo, hi, sigma)
        decoded = sector % radix
        transition[decoded] += probability
        if decoded != 0:
            ser += probability
        gray = decoded ^ (decoded >> 1)
        ber += probability * gray.bit_count() / bits
    gross_good_bits = bits * (1.0 - ser)
    transition_entropy = -sum(p * math.log2(p) for p in transition if p > 0.0)
    mutual_information = max(0.0, bits - transition_entropy)
    return {
        "symbol_error": ser,
        "bit_error": ber,
        "gross_good_bits_per_symbol": gross_good_bits,
        "mutual_information_bits_per_symbol": mutual_information,
        "ideal_symbol_code_rate": mutual_information / bits,
    }


def accounting(radix: int, sigma: float, detector_efficiency: float = 1.0,
               overhead_photons_per_symbol: float = 0.0) -> dict[str, float]:
    if not 0.0 < detector_efficiency <= 1.0:
        raise ValueError("detector_efficiency must be in (0, 1]")
    if overhead_photons_per_symbol < 0.0:
        raise ValueError("overhead must be nonnegative")
    m = phase_noise_metrics(radix, sigma)
    bits_per_launched_photon = (
        detector_efficiency * m["mutual_information_bits_per_symbol"]
        / (1.0 + overhead_photons_per_symbol)
    )
    return {
        **m,
        "bits_per_launched_photon_ideal_fec": bits_per_launched_photon,
        "photon_equivalents_per_good_bit": (
            (1.0 + overhead_photons_per_symbol)
            / (detector_efficiency * m["mutual_information_bits_per_symbol"])
        ),
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--sigmas", default=",".join(map(str, SIGMAS)))
    parser.add_argument("--efficiency", type=float, default=1.0)
    parser.add_argument("--overhead", type=float, default=0.0,
                        help="phase-reference/source/detector overhead in photon-equivalents per data symbol")
    args = parser.parse_args()
    writer = csv.writer(sys.stdout)
    writer.writerow(["sigma_rad", "radix", "bits_per_symbol", "symbol_error",
                     "bit_error", "gross_good_bits_per_photon",
                     "mutual_information_bits_per_symbol", "ideal_symbol_code_rate",
                     "net_good_bits_per_launched_photon",
                     "photon_equivalents_per_good_bit"])
    for sigma in (float(x) for x in args.sigmas.split(",")):
        for radix in RADICES:
            m = phase_noise_metrics(radix, sigma)
            a = accounting(radix, sigma, args.efficiency, args.overhead)
            writer.writerow([
                f"{sigma:.6g}", radix, int(math.log2(radix)),
                f"{m['symbol_error']:.12g}", f"{m['bit_error']:.12g}",
                f"{m['gross_good_bits_per_symbol']:.12g}",
                f"{m['mutual_information_bits_per_symbol']:.12g}",
                f"{m['ideal_symbol_code_rate']:.12g}",
                f"{a['bits_per_launched_photon_ideal_fec']:.12g}",
                f"{a['photon_equivalents_per_good_bit']:.12g}",
            ])


if __name__ == "__main__":
    main()
