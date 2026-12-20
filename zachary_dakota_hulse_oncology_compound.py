#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Zachary Dakota Hulse — Oncology Compound Extension.

Deterministic descriptive EMULATION only; not clinical efficacy,
medical advice, dosing guidance, or human prediction. Standard library only.
No network clients, telemetry, or external services.

All numerical model inputs below are explicit assumptions. Literature-context
ranges are orientation only and are not model-validation criteria.

NOT MODELED: intracellular methotrexate polyglutamation; folate dynamics;
leucovorin rescue; transporter genetics; resistance evolution; immune effects;
pediatric age scaling; vincristine triphasic distribution and tissue binding;
compound PK interactions or pharmacodynamic synergy. Resistance is not
silently treated as a modeled process or as a parameterized assumption.
"""
from __future__ import annotations

import math
from typing import Dict, List, Tuple

import zachary_dakota_hulse_pbpk_living_topology as pbpk

OWNER = "Zachary Dakota Hulse"
MODEL_TYPE = "embodied_emulation"
DT_H = 0.02
DURATION_H = 168.0
MTX_EFFECTIVE_DISTRIBUTION_VOLUME_L = 42.2  # assumed effective distribution volume for MTX
TUMOR_VOLUME_L = 0.50   # assumed shared tumor compartment volume
MTX = {
    "oral_bioavailability": 0.60,
    "absorption_rate_per_h": 1.00,
    "renal_clearance_L_h": 5.00,
    "hepatic_clearance_L_h": 0.25,
    "tumor_perfusion_L_h": 0.10,
    "tumor_partition": 1.20,
    "threshold_mg_L": 0.01,
    "reference_context": {
        "Cmax_mg_L": (0.05, 1.05),
        "Tmax_h": (0.67, 6.0),
        "terminal_half_life_h": (0.7, 10.0),
    },
    "provenance": "all kinetic and tumor parameters are MODEL ASSUMPTIONS; ranges are literature-context only",
}
VINCRISTINE = {
    "default_model_input_mg": 0.10,
    "route": "intravenous bolus model input (assumption; not dosing guidance)",
    "effective_distribution_volume_L": 6.0,
    "hepatic_biliary_clearance_L_h": 0.040,
    "renal_clearance_L_h": 0.010,
    "tumor_perfusion_L_h": 0.10,
    "tumor_partition": 1.20,
    "threshold_mg_L": 0.001,
    "reference_context": {
        "terminal_half_life_h": (19.0, 155.0),
        "initial_half_life_min": (5.0, 5.0),
        "middle_half_life_h": (2.3, 2.3),
    },
    "reference_context_source": "DailyMed vincristine sulfate labeling",
    "reference_context_url": "https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=b22e4c8e-dbe1-4d4b-a026-e1812974071c",
    "provenance": "all model kinetics, volumes, clearances, and dose input are MODEL ASSUMPTIONS; ranges are literature-context",
}
PD = {
    "initial_tumor_volume_cm3": 1.0,
    "carrying_capacity_cm3": 10.0,
    "growth_rate_per_h": 0.015,
    "methotrexate_Emax_per_h": 0.040,
    "methotrexate_EC50_mg_L": 0.030,
    "vincristine_Emax_per_h": 0.050,
    "vincristine_EC50_mg_L": 0.005,
    "regrowth_definition": "first post-nadir time volume reaches 1.10 times nadir",
    "provenance": "all PD parameters and tumor-volume definitions are MODEL ASSUMPTIONS; no clinical efficacy calibration",
}
DOSE_SWEEP_MG = (1.0, 2.5, 5.0, 10.0, 25.0, 50.0, 100.0)

AVATAR_ASSUMPTIONS = {
    "methotrexate_EC50_mg_L": 0.030,
    "vincristine_EC50_mg_L": 0.005,
    "posture_burden_gain": 0.20,
    "posture_volume_gain": 0.10,
    "energy_burden_gain": 0.35,
    "skin_flush_gain": 0.20,
    "speech_pace_burden_gain": 0.25,
    "tremor_baseline": 0.02,
    "tremor_burden_gain": 0.12,
    "initial_tumor_volume_cm3": 1.0,
    "provenance": "all avatar mapping coefficients and bounds are explicit model assumptions; not measured body parameters",
}
AVATAR_BOUNDS = {
    "posture_alignment_proxy": (0.70, 1.00),
    "energy_proxy": (0.50, 1.00),
    "skin_flush_pallor_proxy": (0.50, 0.70),
    "speech_pace_factor": (0.65, 1.00),
    "tremor_proxy": (0.02, 0.14),
}
NOT_MODELED = (
    "intracellular methotrexate polyglutamation", "folate dynamics",
    "leucovorin rescue", "transporter genetics", "resistance evolution",
    "immune effects", "pediatric age scaling",
    "vincristine triphasic distribution and tissue binding",
    "compound PK interactions", "pharmacodynamic synergy",
)


def _rk4(state: List[float], dt: float, deriv) -> List[float]:
    k1 = deriv(state)
    k2 = deriv([x + 0.5 * dt * y for x, y in zip(state, k1)])
    k3 = deriv([x + 0.5 * dt * y for x, y in zip(state, k2)])
    k4 = deriv([x + dt * y for x, y in zip(state, k3)])
    return [x + dt * (a + 2*b + 2*c + d) / 6.0
            for x, a, b, c, d in zip(state, k1, k2, k3, k4)]


def _trapz(values: List[float], dt: float) -> float:
    return sum((values[i] + values[i + 1]) * 0.5 * dt
               for i in range(len(values) - 1))


def _terminal_half_life(times: List[float], values: List[float]) -> float | None:
    positive = [(t, math.log(v)) for t, v in zip(times, values) if v > 1e-12]
    if len(positive) < 3:
        return None
    tail = positive[max(0, int(len(positive) * 0.65)):]
    mean_t = sum(x for x, _ in tail) / len(tail)
    mean_y = sum(y for _, y in tail) / len(tail)
    denom = sum((x - mean_t) ** 2 for x, _ in tail)
    if denom <= 0:
        return None
    slope = sum((x - mean_t) * (y - mean_y) for x, y in tail) / denom
    return -math.log(2.0) / slope if slope < 0 else None


def emulate_methotrexate(
    dose_mg: float,
    duration_h: float = DURATION_H,
    dt_h: float = DT_H,
    perfusion_L_h: float | None = None,
    partition: float | None = None,
) -> dict:
    """Oral assumed-input MTX PK with explicit gut, plasma, tumor and elimination."""
    if dose_mg <= 0 or duration_h <= 0 or dt_h <= 0:
        raise ValueError("dose, duration, and time step must be positive")
    steps = round(duration_h / dt_h)
    if not math.isclose(steps * dt_h, duration_h, abs_tol=1e-9):
        raise ValueError("duration_h must be an integer multiple of dt_h")
    f = MTX["oral_bioavailability"]
    ka = MTX["absorption_rate_per_h"]
    cl_h = MTX["hepatic_clearance_L_h"]
    cl_r = MTX["renal_clearance_L_h"]
    q = MTX["tumor_perfusion_L_h"] if perfusion_L_h is None else perfusion_L_h
    kp = MTX["tumor_partition"] if partition is None else partition
    if q < 0 or kp <= 0:
        raise ValueError("perfusion must be nonnegative and partition positive")
    # State: gut amount, plasma amount, tumor amount, hepatic elimination, renal elimination.
    state = [dose_mg * f, 0.0, 0.0, 0.0, 0.0]
    rows = []

    def deriv(s):
        gut, plasma, tumor, hepatic, renal = s
        cp = plasma / MTX_EFFECTIVE_DISTRIBUTION_VOLUME_L
        ct = tumor / TUMOR_VOLUME_L
        absorption = ka * gut
        exchange = q * (cp - ct / kp)
        h_rate = cl_h * cp
        r_rate = cl_r * cp
        return [-absorption, absorption - h_rate - r_rate - exchange,
                exchange, h_rate, r_rate]

    for i in range(steps + 1):
        t = i * dt_h
        gut, plasma, tumor, hepatic, renal = state
        rows.append({
            "time_h": t,
            "plasma_mg_L": plasma / MTX_EFFECTIVE_DISTRIBUTION_VOLUME_L,
            "tumor_mg_L": tumor / TUMOR_VOLUME_L,
            "gut_mg": gut, "plasma_mg": plasma, "tumor_mg": tumor,
            "hepatic_eliminated_mg": hepatic, "renal_eliminated_mg": renal,
        })
        if i < steps:
            state = _rk4(state, dt_h, deriv)
            state = [0.0 if -1e-12 < x < 0.0 else x for x in state]
    times = [r["time_h"] for r in rows]
    plasma = [r["plasma_mg_L"] for r in rows]
    tumor = [r["tumor_mg_L"] for r in rows]
    p_peak = max(range(len(plasma)), key=plasma.__getitem__)
    t_peak = max(range(len(tumor)), key=tumor.__getitem__)
    final = state
    remaining = sum(final[:3])
    unabsorbed = dose_mg * (1.0 - f)
    error = dose_mg - unabsorbed - remaining - final[3] - final[4]
    auc_p, auc_t = _trapz(plasma, dt_h), _trapz(tumor, dt_h)
    threshold = MTX["threshold_mg_L"]
    above = 0.0
    for a, b in zip(tumor, tumor[1:]):
        if a >= threshold and b >= threshold:
            above += dt_h
        elif a < threshold <= b and b != a:
            above += dt_h * (b - threshold) / (b - a)
        elif b < threshold <= a and b != a:
            above += dt_h * (a - threshold) / (a - b)
    return {
        "compound": "methotrexate", "dose_mg": float(dose_mg),
        "dose_provenance": "assumption", "Cmax_mg_L": plasma[p_peak],
        "Tmax_h": times[p_peak], "AUC_mg_h_L": auc_p,
        "terminal_half_life_h": _terminal_half_life(times, plasma),
        "tumor_metrics": {
            "Cmax_mg_L": tumor[t_peak], "Tmax_h": times[t_peak],
            "AUC_mg_h_L": auc_t,
            "tumor_to_plasma_AUC_ratio": auc_t / auc_p if auc_p else math.nan,
            "time_above_threshold_h": above, "threshold_mg_L": threshold,
        },
        "remaining_mass_mg": remaining, "unabsorbed_mass_mg": unabsorbed,
        "hepatic_eliminated_mg": final[3], "renal_eliminated_mg": final[4],
        "mass_balance_error_mg": error, "rows": rows,
        "parameter_assumptions": dict(MTX),
        "reference_context": dict(MTX["reference_context"]),
        "model_type": MODEL_TYPE,
    }



def _clamp(value: float, low: float, high: float) -> float:
    return min(high, max(low, float(value)))


def derive_avatar_state(
    methotrexate_plasma_mg_L: float,
    methotrexate_tumor_mg_L: float,
    vincristine_plasma_mg_L: float,
    vincristine_tumor_mg_L: float,
    tumor_volume_cm3: float,
    tumor_nadir_cm3: float,
    time_h: float = 0.0,
) -> dict:
    """Bind live compound and tumor outputs to deterministic avatar proxies."""
    values = (methotrexate_plasma_mg_L, methotrexate_tumor_mg_L,
              vincristine_plasma_mg_L, vincristine_tumor_mg_L,
              tumor_volume_cm3, tumor_nadir_cm3, time_h)
    if any(not math.isfinite(float(x)) or float(x) < 0.0 for x in values):
        raise ValueError("avatar binding inputs must be finite and nonnegative")
    p = AVATAR_ASSUMPTIONS
    m_plasma_occ = methotrexate_plasma_mg_L / (p["methotrexate_EC50_mg_L"] + methotrexate_plasma_mg_L)
    m_tumor_occ = methotrexate_tumor_mg_L / (p["methotrexate_EC50_mg_L"] + methotrexate_tumor_mg_L)
    v_plasma_occ = vincristine_plasma_mg_L / (p["vincristine_EC50_mg_L"] + vincristine_plasma_mg_L)
    v_tumor_occ = vincristine_tumor_mg_L / (p["vincristine_EC50_mg_L"] + vincristine_tumor_mg_L)
    m_occ = 0.5 * (m_plasma_occ + m_tumor_occ)
    burden = _clamp(0.25 * (m_plasma_occ + m_tumor_occ + v_plasma_occ + v_tumor_occ), 0.0, 1.0)
    volume_pressure = _clamp(
        (tumor_volume_cm3 - tumor_nadir_cm3) /
        max(p["initial_tumor_volume_cm3"], 1e-12), 0.0, 1.0
    )
    posture = _clamp(1.0 - p["posture_burden_gain"] * burden
                     - p["posture_volume_gain"] * volume_pressure, *AVATAR_BOUNDS["posture_alignment_proxy"])
    energy = _clamp(1.0 - p["energy_burden_gain"] * burden, *AVATAR_BOUNDS["energy_proxy"])
    skin = _clamp(0.50 + p["skin_flush_gain"] * m_occ, *AVATAR_BOUNDS["skin_flush_pallor_proxy"])
    pace = _clamp(1.0 - p["speech_pace_burden_gain"] * burden, *AVATAR_BOUNDS["speech_pace_factor"])
    tremor = _clamp(p["tremor_baseline"] + p["tremor_burden_gain"] * burden, *AVATAR_BOUNDS["tremor_proxy"])
    ternary = 1 if burden < 1.0 / 3.0 else (0 if burden < 2.0 / 3.0 else -1)
    return {
        "owner": OWNER,
        "state_type": "deterministic embodied-avatar model proxies; not measured physiology",
        "input_concentrations_mg_L": {
            "methotrexate_plasma": float(methotrexate_plasma_mg_L),
            "methotrexate_tumor": float(methotrexate_tumor_mg_L),
            "vincristine_plasma": float(vincristine_plasma_mg_L),
            "vincristine_tumor": float(vincristine_tumor_mg_L),
        },
        "time_h": float(time_h),
        "tumor_volume_cm3": float(tumor_volume_cm3),
        "tumor_nadir_cm3": float(tumor_nadir_cm3),
        "drug_response_burden_proxy": burden,
        "posture_alignment_proxy": posture,
        "energy_proxy": energy,
        "skin_flush_pallor_proxy": skin,
        "speech_pace_factor": pace,
        "tremor_proxy": tremor,
        "ternary_state": ternary,
        "ternary_semantics": "+1 lower proxy burden; 0 intermediate; -1 higher proxy burden; label only",
        "mapping_equations": {
            "occupancy_i": "C_compartment_i / (EC50_i + C_compartment_i), applied to plasma and tumor",
            "burden": "clamp(0.25 * (MTX_plasma_occupancy + MTX_tumor_occupancy + VCR_plasma_occupancy + VCR_tumor_occupancy), 0, 1)",
            "posture": "clamp(1 - 0.20*burden - 0.10*volume_pressure, 0.70, 1.00)",
            "energy": "clamp(1 - 0.35*burden, 0.50, 1.00)",
            "skin": "clamp(0.50 + 0.20*MTX_mean_occupancy, 0.50, 0.70)",
            "speech_pace": "clamp(1 - 0.25*burden, 0.65, 1.00)",
            "tremor": "clamp(0.02 + 0.12*burden, 0.02, 0.14)",
        },
        "parameter_assumptions": dict(AVATAR_ASSUMPTIONS),
        "bounds": dict(AVATAR_BOUNDS),
        "consciousness_claim": False,
        "measured_body_claim": False,
    }


def dose_response_sweep(doses_mg=DOSE_SWEEP_MG) -> dict:
    points = [emulate_methotrexate(float(d)) for d in doses_mg]
    for point in points:
        pd_state = _pd_trajectory(point["rows"])
        peak_index = max(
            range(len(point["rows"])),
            key=lambda i: point["rows"][i]["plasma_mg_L"] /
                (AVATAR_ASSUMPTIONS["methotrexate_EC50_mg_L"] + point["rows"][i]["plasma_mg_L"]) +
                point["rows"][i]["tumor_mg_L"] /
                (AVATAR_ASSUMPTIONS["methotrexate_EC50_mg_L"] + point["rows"][i]["tumor_mg_L"]),
        )
        sample = point["rows"][peak_index]
        sample_pd = pd_state["trajectory"][peak_index]
        point["avatar_state"] = derive_avatar_state(
            sample["plasma_mg_L"], sample["tumor_mg_L"], 0.0, 0.0,
            sample_pd["volume_cm3"], pd_state["nadir_cm3"], sample["time_h"],
        )
    for left, right in zip(points, points[1:]):
        if right["Cmax_mg_L"] <= left["Cmax_mg_L"] or right["AUC_mg_h_L"] <= left["AUC_mg_h_L"]:
            raise AssertionError("dose-response monotonicity failed")
        if right["tumor_metrics"]["AUC_mg_h_L"] <= left["tumor_metrics"]["AUC_mg_h_L"]:
            raise AssertionError("tumor AUC monotonicity failed")
    base = points[3]
    linearity = []
    for p in points:
        scale = p["dose_mg"] / base["dose_mg"]
        linearity.append({
            "dose_mg": p["dose_mg"],
            "plasma_AUC_per_dose_relative": p["AUC_mg_h_L"] / base["AUC_mg_h_L"] / scale,
            "tumor_AUC_per_dose_relative": p["tumor_metrics"]["AUC_mg_h_L"] / base["tumor_metrics"]["AUC_mg_h_L"] / scale,
        })
    return {"owner": OWNER, "points": points, "linearity": linearity,
            "behavior": "linear first-order model; no saturation mechanism is included",
            "saturation_test": "no saturation inferred; dose-normalized exposure should remain approximately invariant",
            "not_modeled": list(NOT_MODELED)}


def emulate_vincristine(
    dose_mg: float = VINCRISTINE["default_model_input_mg"],
    duration_h: float = DURATION_H,
    dt_h: float = DT_H,
    perfusion_L_h: float | None = None,
    partition: float | None = None,
) -> dict:
    """Reduced IV vincristine model; hepatic/biliary and renal exits are distinct."""
    if dose_mg <= 0 or duration_h <= 0 or dt_h <= 0:
        raise ValueError("dose, duration, and time step must be positive")
    steps = round(duration_h / dt_h)
    if not math.isclose(steps * dt_h, duration_h, abs_tol=1e-9):
        raise ValueError("duration_h must be an integer multiple of dt_h")
    vd = VINCRISTINE["effective_distribution_volume_L"]
    clh = VINCRISTINE["hepatic_biliary_clearance_L_h"]
    clr = VINCRISTINE["renal_clearance_L_h"]
    q = VINCRISTINE["tumor_perfusion_L_h"] if perfusion_L_h is None else perfusion_L_h
    kp = VINCRISTINE["tumor_partition"] if partition is None else partition
    state = [dose_mg, 0.0, 0.0, 0.0]  # plasma, tumor, hepatic/biliary, renal
    rows = []

    def deriv(s):
        p, tumor, hepatic, renal = s
        cp, ct = p / vd, tumor / TUMOR_VOLUME_L
        exchange = q * (cp - ct / kp)
        h, r = clh * cp, clr * cp
        return [-h - r - exchange, exchange, h, r]

    for i in range(steps + 1):
        t = i * dt_h
        rows.append({"time_h": t, "plasma_mg_L": state[0] / vd,
                     "tumor_mg_L": state[1] / TUMOR_VOLUME_L,
                     "plasma_mg": state[0], "tumor_mg": state[1]})
        if i < steps:
            state = _rk4(state, dt_h, deriv)
    times = [r["time_h"] for r in rows]
    plasma = [r["plasma_mg_L"] for r in rows]
    tumor = [r["tumor_mg_L"] for r in rows]
    peak = max(range(len(plasma)), key=plasma.__getitem__)
    tp = max(range(len(tumor)), key=tumor.__getitem__)
    remaining = state[0] + state[1]
    error = dose_mg - remaining - state[2] - state[3]
    return {
        "compound": "vincristine", "dose_mg": float(dose_mg),
        "dose_provenance": "assumption", "route": VINCRISTINE["route"],
        "Cmax_mg_L": plasma[peak], "Tmax_h": times[peak],
        "AUC_mg_h_L": _trapz(plasma, dt_h),
        "terminal_half_life_h": _terminal_half_life(times, plasma),
        "tumor_metrics": {
            "Cmax_mg_L": tumor[tp], "Tmax_h": times[tp],
            "AUC_mg_h_L": _trapz(tumor, dt_h),
        },
        "remaining_mass_mg": remaining,
        "hepatic_biliary_eliminated_mg": state[2],
        "renal_eliminated_mg": state[3],
        "mass_balance_error_mg": error, "rows": rows,
        "reference_context": dict(VINCRISTINE["reference_context"]),
        "parameter_assumptions": dict(VINCRISTINE),
        "model_limit": "reduced one-compartment plasma/tumor model; does not reproduce triphasic distribution",
        "model_type": MODEL_TYPE,
    }


def _pd_trajectory(mtx_rows, vcr_rows=None, parameters=None) -> dict:
    p = dict(PD)
    if parameters:
        p.update(parameters)
    dt = mtx_rows[1]["time_h"] - mtx_rows[0]["time_h"]
    volume = p["initial_tumor_volume_cm3"]
    trajectory = []
    for i, row in enumerate(mtx_rows):
        cm = row["tumor_mg_L"]
        cv = vcr_rows[i]["tumor_mg_L"] if vcr_rows else 0.0
        trajectory.append({"time_h": row["time_h"], "volume_cm3": volume,
                           "methotrexate_tumor_mg_L": cm,
                           "vincristine_tumor_mg_L": cv})
        if i == len(mtx_rows) - 1:
            break

        def dvol(v, c_m, c_v):
            growth = p["growth_rate_per_h"] * v * (1.0 - v / p["carrying_capacity_cm3"])
            kill_m = p["methotrexate_Emax_per_h"] * c_m / (p["methotrexate_EC50_mg_L"] + c_m) if c_m > 0 else 0.0
            kill_v = p["vincristine_Emax_per_h"] * c_v / (p["vincristine_EC50_mg_L"] + c_v) if c_v > 0 else 0.0
            return growth - (kill_m + kill_v) * v

        c_m = 0.5 * (cm + mtx_rows[i + 1]["tumor_mg_L"])
        c_v = 0.5 * (cv + (vcr_rows[i + 1]["tumor_mg_L"] if vcr_rows else 0.0))
        k1 = dvol(volume, c_m, c_v)
        k2 = dvol(volume + 0.5 * dt * k1, c_m, c_v)
        k3 = dvol(volume + 0.5 * dt * k2, c_m, c_v)
        k4 = dvol(volume + dt * k3, c_m, c_v)
        volume = max(0.0, volume + dt * (k1 + 2*k2 + 2*k3 + k4) / 6.0)
    volumes = [x["volume_cm3"] for x in trajectory]
    nadir_index = min(range(len(volumes)), key=volumes.__getitem__)
    nadir = volumes[nadir_index]
    regrowth = None
    threshold = nadir * 1.10
    for item in trajectory[nadir_index + 1:]:
        if item["volume_cm3"] >= threshold:
            regrowth = item["time_h"]
            break
    return {
        "trajectory": trajectory, "initial_volume_cm3": p["initial_tumor_volume_cm3"],
        "nadir_cm3": nadir, "nadir_time_h": trajectory[nadir_index]["time_h"],
        "regrowth_time_h": regrowth,
        "log10_reduction_from_initial_to_nadir": math.log10(p["initial_tumor_volume_cm3"] / nadir) if nadir > 0 else math.inf,
        "parameters": p, "parameter_provenance": "assumption",
        "clinical_efficacy_model": False,
    }


def emulate_pd(dose_mg: float = 10.0, duration_h: float = DURATION_H, dt_h: float = DT_H) -> dict:
    pk = emulate_methotrexate(dose_mg, duration_h, dt_h)
    return {"owner": OWNER, "pk": pk, "pd": _pd_trajectory(pk["rows"]),
            "model_type": MODEL_TYPE,
            "warning": "assumption-driven tumor-volume response emulation; not clinical efficacy",
            "not_modeled": list(NOT_MODELED)}


def combination_run(
    methotrexate_input_mg: float = 10.0,
    vincristine_input_mg: float = VINCRISTINE["default_model_input_mg"],
    duration_h: float = DURATION_H,
    dt_h: float = DT_H,
    ledger=None,
) -> dict:
    m = emulate_methotrexate(methotrexate_input_mg, duration_h, dt_h)
    v = emulate_vincristine(vincristine_input_mg, duration_h, dt_h)
    pd_result = _pd_trajectory(m["rows"], v["rows"])
    last_m, last_v = m["rows"][-1], v["rows"][-1]
    peak_index = max(
        range(len(m["rows"])),
        key=lambda i: (
            m["rows"][i]["plasma_mg_L"] /
            (AVATAR_ASSUMPTIONS["methotrexate_EC50_mg_L"] + m["rows"][i]["plasma_mg_L"]) +
            m["rows"][i]["tumor_mg_L"] /
            (AVATAR_ASSUMPTIONS["methotrexate_EC50_mg_L"] + m["rows"][i]["tumor_mg_L"]) +
            v["rows"][i]["plasma_mg_L"] /
            (AVATAR_ASSUMPTIONS["vincristine_EC50_mg_L"] + v["rows"][i]["plasma_mg_L"]) +
            v["rows"][i]["tumor_mg_L"] /
            (AVATAR_ASSUMPTIONS["vincristine_EC50_mg_L"] + v["rows"][i]["tumor_mg_L"])
        ),
    )
    sample_m, sample_v = m["rows"][peak_index], v["rows"][peak_index]
    sample_pd = pd_result["trajectory"][peak_index]
    body_state = derive_avatar_state(
        sample_m["plasma_mg_L"], sample_m["tumor_mg_L"],
        sample_v["plasma_mg_L"], sample_v["tumor_mg_L"],
        sample_pd["volume_cm3"], pd_result["nadir_cm3"], sample_m["time_h"],
    )
    # Preserve the exact live trajectory row used for every body proxy.
    body_state["sample_index"] = peak_index
    block_id = None
    if ledger is not None:
        payload = {
            "methotrexate__plasma": last_m["plasma_mg"],
            "methotrexate__tumor": last_m["tumor_mg"],
            "vincristine__plasma": last_v["plasma_mg"],
            "vincristine__tumor": last_v["tumor_mg"],
            "tumor_response__volume_cm3": pd_result["trajectory"][-1]["volume_cm3"],
            "tumor_response__nadir_cm3": pd_result["nadir_cm3"],
            "avatar__time_h": body_state["time_h"],
            "avatar__sample_methotrexate_plasma_mg_L": body_state["input_concentrations_mg_L"]["methotrexate_plasma"],
            "avatar__sample_methotrexate_tumor_mg_L": body_state["input_concentrations_mg_L"]["methotrexate_tumor"],
            "avatar__sample_vincristine_plasma_mg_L": body_state["input_concentrations_mg_L"]["vincristine_plasma"],
            "avatar__sample_vincristine_tumor_mg_L": body_state["input_concentrations_mg_L"]["vincristine_tumor"],
            "avatar__sample_tumor_volume_cm3": body_state["tumor_volume_cm3"],
            "avatar__sample_tumor_nadir_cm3": body_state["tumor_nadir_cm3"],
            **{f"avatar__{key}": value for key, value in body_state.items()
               if isinstance(value, (int, float, bool))},
        }
        block_id = ledger.append_state(duration_h, payload)
    return {
        "owner": OWNER, "model_type": MODEL_TYPE,
        "combination_state": "both compounds present; independent PK routes; additive assumed PD kill terms",
        "interaction_model": "no PK interaction or synergy term modeled",
        "not_modeled": list(NOT_MODELED),
        "methotrexate": m, "vincristine": v, "pd": pd_result,
        "body_state": body_state,
        "ledger_block_id": block_id,
        "mass_balance_error_mg": {
            "methotrexate": m["mass_balance_error_mg"],
            "vincristine": v["mass_balance_error_mg"],
        },
    }


def sensitivity_analysis(dose_mg: float = 10.0) -> dict:
    baseline_m = emulate_methotrexate(dose_mg)
    baseline_pd = _pd_trajectory(baseline_m["rows"])
    baseline_auc = baseline_m["tumor_metrics"]["AUC_mg_h_L"]
    baseline_nadir = baseline_pd["nadir_cm3"]
    factors = (0.5, 2.0)
    effects = []
    for parameter in ("tumor_perfusion_L_h", "tumor_partition"):
        for factor in factors:
            kwargs = {"perfusion_L_h": MTX["tumor_perfusion_L_h"] * factor} if parameter == "tumor_perfusion_L_h" else {"partition": MTX["tumor_partition"] * factor}
            changed = emulate_methotrexate(dose_mg, **kwargs)
            changed_pd = _pd_trajectory(changed["rows"])
            effects.append({
                "parameter": parameter, "factor": factor,
                "tumor_AUC_mg_h_L": changed["tumor_metrics"]["AUC_mg_h_L"],
                "tumor_AUC_abs_relative_change": abs(changed["tumor_metrics"]["AUC_mg_h_L"] / baseline_auc - 1.0),
                "nadir_cm3": changed_pd["nadir_cm3"],
                "nadir_abs_relative_change": abs(changed_pd["nadir_cm3"] / baseline_nadir - 1.0),
            })
    for parameter, key in (("methotrexate_EC50_mg_L", "methotrexate_EC50_mg_L"),
                           ("growth_rate_per_h", "growth_rate_per_h")):
        for factor in factors:
            changed_pd = _pd_trajectory(baseline_m["rows"], parameters={key: PD[key] * factor})
            effects.append({
                "parameter": parameter, "factor": factor,
                "tumor_AUC_mg_h_L": baseline_auc,
                "tumor_AUC_abs_relative_change": 0.0,
                "nadir_cm3": changed_pd["nadir_cm3"],
                "nadir_abs_relative_change": abs(changed_pd["nadir_cm3"] / baseline_nadir - 1.0),
            })
    auc_rank = sorted(effects, key=lambda x: x["tumor_AUC_abs_relative_change"], reverse=True)
    nadir_rank = sorted(effects, key=lambda x: x["nadir_abs_relative_change"], reverse=True)
    return {
        "baseline_tumor_AUC_mg_h_L": baseline_auc,
        "baseline_nadir_cm3": baseline_nadir,
        "effects": effects,
        "tumor_AUC_ranking": auc_rank,
        "nadir_ranking": nadir_rank,
        "method": "one-at-a-time 0.5x and 2.0x assumption perturbations; deterministic",
    }


def ptah_speech(result: dict) -> str:
    m, v, pd_result = result["methotrexate"], result["vincristine"], result["pd"]
    mt, vt = m["rows"][-1], v["rows"][-1]
    return (
        f"{OWNER}. Oncology compound emulation at {mt['time_h']:.2f} h. "
        f"methotrexate assumed input {m['dose_mg']:.4f} mg; plasma {mt['plasma_mg_L']:.7f} mg/L; "
        f"tumor {mt['tumor_mg_L']:.7f} mg/L. "
        f"Vincristine assumed IV model input {v['dose_mg']:.4f} mg; plasma {vt['plasma_mg_L']:.7f} mg/L; "
        f"tumor {vt['tumor_mg_L']:.7f} mg/L. "
        f"Tumor-volume state {pd_result['trajectory'][-1]['volume_cm3']:.7f} cm3; "
        f"nadir {pd_result['nadir_cm3']:.7f} cm3 at {pd_result['nadir_time_h']:.2f} h; "
        f"regrowth time {pd_result['regrowth_time_h']!r}; "
        f"combination state: {result['combination_state']}. "
        f"Embodied avatar binding sample at {result['body_state']['time_h']:.2f} h: "
        f"MTX plasma {result['body_state']['input_concentrations_mg_L']['methotrexate_plasma']:.7f} mg/L; "
        f"MTX tumor {result['body_state']['input_concentrations_mg_L']['methotrexate_tumor']:.7f} mg/L; "
        f"vincristine plasma {result['body_state']['input_concentrations_mg_L']['vincristine_plasma']:.7f} mg/L; "
        f"vincristine tumor {result['body_state']['input_concentrations_mg_L']['vincristine_tumor']:.7f} mg/L. "
        f"Embodied avatar state: posture {result['body_state']['posture_alignment_proxy']:.5f}; "
        f"energy {result['body_state']['energy_proxy']:.5f}; "
        f"skin flush/pallor proxy {result['body_state']['skin_flush_pallor_proxy']:.5f}; "
        f"speech pace {result['body_state']['speech_pace_factor']:.5f}; "
        f"tremor proxy {result['body_state']['tremor_proxy']:.5f}; "
        f"ternary state {result['body_state']['ternary_state']}. "
        "Deterministic avatar model narration only; no consciousness or measured-body claim, not clinical efficacy, "
        "not medical advice, not dosing guidance, and not human prediction."
    )
