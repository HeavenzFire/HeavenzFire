import unittest
from wardenclyffe_sim.meter_integrity_next import *

class SequenceRecoveryPolicy(unittest.TestCase):
 def test_contiguous(self): self.assertEqual(classify_sequence_gap(4,4)["status"],"contiguous")
 def test_small_gap_recoverable(self): self.assertTrue(classify_sequence_gap(4,6,max_reorder_window=2)["recoverable"])
 def test_large_gap_terminal(self): self.assertFalse(classify_sequence_gap(4,9,max_reorder_window=2)["recoverable"])
 def test_checkpoint_prevents_replay(self): self.assertFalse(classify_sequence_gap(4,5,checkpoint_sequence=5)["recoverable"])
 def test_stale_sample(self): self.assertEqual(classify_sequence_gap(4,3)["status"],"duplicate_or_stale")

class CertificateBinding(unittest.TestCase):
 def setUp(self):
  self.cert={"certificate_id":"CAL-7","instrument_id":"M-2","valid_from_utc":"2026-01-01T00:00:00Z","valid_to_utc":"2027-01-01T00:00:00Z","voltage_unit":"V","current_unit":"A","coverage_probability":0.95}
  self.record={"certificate_id":"CAL-7","instrument_id":"M-2","utc":"2026-12-01T00:00:00Z","voltage_unit":"V","current_unit":"A","voltage_v":12,"current_a":2}
 def test_valid_binding(self): self.assertTrue(bind_uncertainty_to_certificate(self.record,self.cert)["valid"])
 def test_wrong_instrument(self): self.assertEqual(bind_uncertainty_to_certificate(dict(self.record,instrument_id="M-3"),self.cert)["reason"],"identity_mismatch")
 def test_wrong_units(self): self.assertEqual(bind_uncertainty_to_certificate(dict(self.record,voltage_unit="mV"),self.cert)["reason"],"unit_mismatch")
 def test_expired_certificate(self): self.assertEqual(bind_uncertainty_to_certificate(dict(self.record,utc="2028-01-01T00:00:00Z"),self.cert)["reason"],"outside_certificate_validity")

class ClockDriftRegression(unittest.TestCase):
 def test_linear_drift_fit(self):
  r=fit_clock_drift([{"elapsed_s":0,"offset_ms":0},{"elapsed_s":10,"offset_ms":1},{"elapsed_s":20,"offset_ms":2}]); self.assertTrue(r["valid"]); self.assertAlmostEqual(r["drift_ppm"],100)
 def test_discontinuity_rejected(self):
  r=fit_clock_drift([{"elapsed_s":0,"offset_ms":0},{"elapsed_s":10,"offset_ms":0},{"elapsed_s":20,"offset_ms":20}]); self.assertFalse(r["valid"])
 def test_insufficient_epochs(self): self.assertFalse(fit_clock_drift([{"elapsed_s":0,"offset_ms":0}])["valid"])
 def test_duplicate_epoch_rejected(self): self.assertEqual(fit_clock_drift([{"elapsed_s":1,"offset_ms":0},{"elapsed_s":1,"offset_ms":1}])["reason"],"nonfinite_or_duplicate_epochs")

class LedgerCheckpointRotation(unittest.TestCase):
 def test_checkpoint_chain(self):
  a=build_ledger_checkpoint([] ,checkpoint_id="cp1",key_id="key-A")
  b=build_ledger_checkpoint([{"entry_sha256":"a"*64}],checkpoint_id="cp2",key_id="key-B",previous_checkpoint_sha256=a["checkpoint_sha256"])
  self.assertTrue(verify_checkpoint_chain([a,b])["valid"])
 def test_tamper_detected(self):
  a=build_ledger_checkpoint([],checkpoint_id="cp1",key_id="key-A"); a["ledger_head_sha256"]="f"*64
  self.assertFalse(verify_checkpoint_chain([a])["valid"])
 def test_broken_link_detected(self):
  a=build_ledger_checkpoint([],checkpoint_id="cp1",key_id="key-A")
  b=build_ledger_checkpoint([],checkpoint_id="cp2",key_id="key-B",previous_checkpoint_sha256="0"*64)
  self.assertFalse(verify_checkpoint_chain([a,b])["valid"])
 def test_missing_key_identity_rejected(self):
  with self.assertRaises(ValueError): build_ledger_checkpoint([],checkpoint_id="cp",key_id="")

class SensorRangeSaturation(unittest.TestCase):
 def test_in_range(self): self.assertTrue(classify_sensor_range(5,lower=0,upper=10)["accepted"])
 def test_over_range(self): self.assertEqual(classify_sensor_range(11,lower=0,upper=10)["status"],"out_of_range")
 def test_low_saturation(self): self.assertEqual(classify_sensor_range(-1,lower=0,upper=10,saturation_low=-1)["status"],"low_saturation")
 def test_high_saturation(self): self.assertEqual(classify_sensor_range(10,lower=0,upper=10,saturation_high=10)["status"],"high_saturation")
 def test_missing_not_imputed(self):
  r=classify_sensor_range(None,lower=0,upper=10); self.assertIsNone(r["value"]); self.assertFalse(r["accepted"])

class AcquisitionUncertaintyBudget(unittest.TestCase):
 def test_independent_quadrature(self):
  r=compose_uncertainty_budget([{"name":"cal","standard_uncertainty":3},{"name":"quant","standard_uncertainty":4}],[[1,0],[0,1]])
  self.assertTrue(r["valid"]); self.assertAlmostEqual(r["standard_uncertainty"],5)
 def test_positive_correlation_increases_budget(self):
  r=compose_uncertainty_budget([{"name":"a","standard_uncertainty":1},{"name":"b","standard_uncertainty":1}],[[1,.5],[.5,1]])
  self.assertAlmostEqual(r["standard_uncertainty"],(3)**.5)
 def test_non_psd_rejected(self):
  r=compose_uncertainty_budget([{"name":x,"standard_uncertainty":1} for x in "abc"],[[1,.9,.9],[.9,1,-.9],[.9,-.9,1]])
  self.assertFalse(r["valid"])
 def test_negative_uncertainty_rejected(self):
  self.assertFalse(compose_uncertainty_budget([{"name":"a","standard_uncertainty":-1}],[[1]])["valid"])
 def test_dimension_mismatch(self):
  self.assertEqual(compose_uncertainty_budget([{"name":"a","standard_uncertainty":1}],[])["reason"],"dimension_mismatch")

class WatermarkResumeIntegrity(unittest.TestCase):
 def test_restart_replay_is_suppressed(self):
  r=resume_after_watermark(10,11,[8,9,10,11,12])
  self.assertEqual(r["accepted"],[11,12]); self.assertEqual(r["suppressed_duplicates"],[8,9,10])
 def test_cursor_regression_rejected(self):
  self.assertFalse(resume_after_watermark(10,10,[11])["valid"])
 def test_fresh_sequence_must_increase(self):
  self.assertEqual(resume_after_watermark(4,5,[5,7,6])["reason"],"nonmonotonic_fresh_sequence")
 def test_restart_watermark_advances(self):
  r=resume_after_watermark(4,5,[5,6]); self.assertEqual(r["next_watermark"],6); self.assertEqual(r["next_replay_cursor"],7)
 def test_gap_reported_not_filled(self):
  r=resume_after_watermark(4,5,[5,8]); self.assertEqual(r["missing_sequences"],[6,7])

class RobustClockOutlierPolicy(unittest.TestCase):
 def test_clean_linear_series(self):
  r=compare_clock_fit_with_robust_policy([{"elapsed_s":0,"offset_ms":1},{"elapsed_s":1,"offset_ms":3},{"elapsed_s":2,"offset_ms":5},{"elapsed_s":3,"offset_ms":7}])
  self.assertTrue(r["valid"]); self.assertAlmostEqual(r["robust_slope_ms_per_s"],2); self.assertEqual(r["outlier_indices"],[])
 def test_single_outlier_detected(self):
  r=compare_clock_fit_with_robust_policy([{"elapsed_s":0,"offset_ms":0},{"elapsed_s":1,"offset_ms":1},{"elapsed_s":2,"offset_ms":2},{"elapsed_s":3,"offset_ms":30},{"elapsed_s":4,"offset_ms":4}])
  self.assertIn(3,r["outlier_indices"]); self.assertAlmostEqual(r["robust_slope_ms_per_s"],1)
 def test_ols_and_robust_reported(self):
  r=compare_clock_fit_with_robust_policy([{"elapsed_s":0,"offset_ms":0},{"elapsed_s":1,"offset_ms":1},{"elapsed_s":2,"offset_ms":2},{"elapsed_s":3,"offset_ms":20}])
  self.assertNotEqual(r["ols_slope_ms_per_s"],r["robust_slope_ms_per_s"])
 def test_duplicate_epoch_rejected(self):
  self.assertEqual(compare_clock_fit_with_robust_policy([{"elapsed_s":1,"offset_ms":0},{"elapsed_s":1,"offset_ms":1},{"elapsed_s":2,"offset_ms":2}])["reason"],"nonfinite_or_duplicate_epochs")
 def test_insufficient_epochs_rejected(self):
  self.assertFalse(compare_clock_fit_with_robust_policy([{"elapsed_s":0,"offset_ms":0},{"elapsed_s":1,"offset_ms":1}])["valid"])

class LedgerRetentionInclusionProof(unittest.TestCase):
 def test_valid_inclusion(self):
  hashes=[format(i,"064x") for i in range(5)]
  p=build_retained_inclusion_proof(hashes,3); self.assertTrue(verify_retained_inclusion_proof(p)["valid"])
 def test_tampered_path_rejected(self):
  hashes=[format(i,"064x") for i in range(4)]
  p=build_retained_inclusion_proof(hashes,1); p["proof"][0]["hash"]="f"*64
  self.assertFalse(verify_retained_inclusion_proof(p)["valid"])
 def test_invalid_index_rejected(self):
  self.assertFalse(build_retained_inclusion_proof(["0"*64],2)["valid"])
 def test_pruned_and_retained_gaps_explicit(self):
  r=describe_retention_gaps(4,[7,8,11])
  self.assertEqual(r["explicit_gaps"],[[5,6],[9,10]]); self.assertFalse(r["history_before_prune_available"])
 def test_duplicate_retained_sequence_rejected(self):
  self.assertFalse(describe_retention_gaps(2,[4,4])["valid"])

class AcquisitionEvidenceEnvelope(unittest.TestCase):
 def setUp(self):
  import hashlib
  self.payload=b"synthetic fixture"
  self.envelope={"instrument_id":"SIM-1","source_id":"fixture-A","utc":"2026-12-27T12:00:00Z","sequence":7,
   "units":{"voltage":"V"},"raw_payload_sha256":hashlib.sha256(self.payload).hexdigest()}
 def test_valid_envelope_bound_to_raw_hash(self):
  r=validate_acquisition_evidence_envelope(self.envelope,self.payload); self.assertTrue(r["valid"]); self.assertIsNone(r["physical_measurement"])
 def test_payload_tamper_rejected(self):
  self.assertEqual(validate_acquisition_evidence_envelope(self.envelope,b"changed")["reason"],"raw_payload_hash_mismatch")
 def test_naive_timestamp_rejected(self):
  e=dict(self.envelope,utc="2026-12-27T12:00:00"); self.assertEqual(validate_acquisition_evidence_envelope(e,self.payload)["reason"],"invalid_identity_time_or_sequence")
 def test_missing_source_rejected(self):
  e=dict(self.envelope); e.pop("source_id"); self.assertFalse(validate_acquisition_evidence_envelope(e,self.payload)["valid"])
 def test_empty_units_rejected(self):
  e=dict(self.envelope,units={}); self.assertEqual(validate_acquisition_evidence_envelope(e,self.payload)["reason"],"invalid_unit_map")

class CertificateExpiryRevocationWindow(unittest.TestCase):
 def setUp(self):
  self.cert={"valid_from_utc":"2026-01-01T00:00:00Z","valid_to_utc":"2027-01-01T00:00:00Z","revoked_at_utc":"2026-12-01T00:00:00Z"}
 def test_start_boundary_inclusive(self):
  self.assertTrue(validate_certificate_status(self.cert,"2026-01-01T00:00:00Z")["valid"])
 def test_expiry_boundary_inclusive(self):
  cert=dict(self.cert,revoked_at_utc=None)
  self.assertTrue(validate_certificate_status(cert,"2027-01-01T00:00:00Z")["valid"])
 def test_revocation_boundary_effective(self):
  self.assertEqual(validate_certificate_status(self.cert,"2026-12-01T00:00:00Z")["reason"],"certificate_revoked")
 def test_pre_revocation_valid(self):
  self.assertTrue(validate_certificate_status(self.cert,"2026-11-30T23:59:59Z")["valid"])
 def test_naive_utc_rejected(self):
  self.assertEqual(validate_certificate_status(self.cert,"2026-11-30T23:59:59")["reason"],"timezone_required")

class CalibrationInterpolationBoundaryPolicy(unittest.TestCase):
 def setUp(self): self.points=[{"input":0,"output":0},{"input":10,"output":20},{"input":20,"output":30}]
 def test_interior_interpolation(self):
  r=interpolate_calibration(self.points,5); self.assertTrue(r["valid"]); self.assertAlmostEqual(r["output"],10)
 def test_exact_lower_boundary(self): self.assertTrue(interpolate_calibration(self.points,0)["valid"])
 def test_exact_upper_boundary(self): self.assertTrue(interpolate_calibration(self.points,20)["valid"])
 def test_below_range_extrapolation_rejected(self):
  self.assertEqual(interpolate_calibration(self.points,-0.01)["reason"],"extrapolation_forbidden")
 def test_nonmonotonic_points_rejected(self):
  self.assertFalse(interpolate_calibration([{"input":0,"output":0},{"input":0,"output":2}],0)["valid"])

class MultichannelSynchronizationCoherence(unittest.TestCase):
 def test_coherent_channels(self):
  r=assess_multichannel_coherence([{"channel":"a","utc":"2026-12-27T12:00:00.000Z"},{"channel":"b","utc":"2026-12-27T12:00:00.010Z"}],max_skew_ms=20)
  self.assertTrue(r["coherent"]); self.assertFalse(r["timestamps_corrected"])
 def test_skew_exceeded(self):
  r=assess_multichannel_coherence([{"channel":"a","utc":"2026-12-27T12:00:00Z"},{"channel":"b","utc":"2026-12-27T12:00:00.100Z"}],max_skew_ms=20)
  self.assertEqual(r["reason"],"channel_skew_exceeded")
 def test_duplicate_channel_rejected(self):
  r=assess_multichannel_coherence([{"channel":"a","utc":"2026-12-27T12:00:00Z"},{"channel":"a","utc":"2026-12-27T12:00:00.001Z"}],max_skew_ms=5)
  self.assertEqual(r["reason"],"duplicate_channel")
 def test_naive_timestamp_rejected(self):
  r=assess_multichannel_coherence([{"channel":"a","utc":"2026-12-27T12:00:00"}],max_skew_ms=5)
  self.assertEqual(r["reason"],"timezone_or_channel_required")
 def test_empty_epoch_rejected(self): self.assertFalse(assess_multichannel_coherence([],max_skew_ms=1)["valid"])

class DimensionalUnitConversionGuard(unittest.TestCase):
 def setUp(self):
  self.units={"m":{"dimension":"length","factor_num":1,"factor_den":1},"cm":{"dimension":"length","factor_num":1,"factor_den":100},
   "mm":{"dimension":"length","factor_num":1,"factor_den":1000},"kg":{"dimension":"mass","factor_num":1,"factor_den":1},
   "g":{"dimension":"mass","factor_num":1,"factor_den":1000},"s":{"dimension":"time","factor_num":1,"factor_den":1}}
 def test_meter_to_centimeter_exact(self):
  r=convert_dimensionally(1,"m","cm",self.units); self.assertEqual((r["value_numerator"],r["value_denominator"]),(100,1))
 def test_fractional_exact_conversion(self):
  r=convert_dimensionally("0.125","m","mm",self.units); self.assertEqual((r["value_numerator"],r["value_denominator"]),(125,1))
 def test_incompatible_dimension_rejected(self):
  self.assertEqual(convert_dimensionally(1,"m","kg",self.units)["reason"],"incompatible_dimensions")
 def test_unknown_unit_rejected(self):
  self.assertEqual(convert_dimensionally(1,"parsec","m",self.units)["reason"],"unknown_unit")
 def test_invalid_factor_rejected(self):
  units=dict(self.units); units["bad"]={"dimension":"length","factor_num":1,"factor_den":0}
  self.assertEqual(convert_dimensionally(1,"bad","m",units)["reason"],"invalid_value_or_unit_factor")

class LedgerForkReconciliationPolicy(unittest.TestCase):
 def setUp(self):
  self.root={"checkpoint_sha256":"a"*64,"previous_checkpoint_sha256":None}
  self.a={"checkpoint_sha256":"b"*64,"previous_checkpoint_sha256":"a"*64}
  self.b={"checkpoint_sha256":"c"*64,"previous_checkpoint_sha256":"a"*64}
 def test_divergent_tails_detected(self):
  r=reconcile_ledger_forks([self.root,self.a],[self.root,self.b]); self.assertTrue(r["diverged"]); self.assertFalse(r["auto_merged"])
 def test_shared_identical_tail_not_divergent(self):
  r=reconcile_ledger_forks([self.root,self.a],[self.root,self.a]); self.assertFalse(r["diverged"])
 def test_no_common_ancestor_rejected(self):
  root_a={"checkpoint_sha256":"d"*64,"previous_checkpoint_sha256":None}
  root_b={"checkpoint_sha256":"e"*64,"previous_checkpoint_sha256":None}
  r=reconcile_ledger_forks([root_a],[root_b]); self.assertEqual(r["reason"],"no_common_ancestor")
 def test_broken_parent_link_rejected(self):
  bad=dict(self.a,previous_checkpoint_sha256="d"*64)
  self.assertEqual(reconcile_ledger_forks([self.root,bad],[self.root,self.b])["reason"],"invalid_or_broken_checkpoint_chain")
 def test_duplicate_checkpoint_rejected(self):
  self.assertFalse(reconcile_ledger_forks([self.root,self.root],[self.root])["valid"])

class CalibrationUncertaintyInterpolationPropagation(unittest.TestCase):
 def setUp(self):
  self.points=[{"input":0,"output":0,"standard_uncertainty":2},{"input":10,"output":20,"standard_uncertainty":4}]
 def test_independent_endpoint_propagation(self):
  r=propagate_calibration_interpolation_uncertainty(self.points,5,[[1,0],[0,1]])
  self.assertTrue(r["valid"]); self.assertAlmostEqual(r["standard_uncertainty"],(5)**0.5)
 def test_correlated_endpoint_propagation(self):
  r=propagate_calibration_interpolation_uncertainty(self.points,5,[[1,.5],[.5,1]])
  self.assertAlmostEqual(r["standard_uncertainty"],(7)**0.5)
 def test_missing_covariance_rejected(self):
  self.assertEqual(propagate_calibration_interpolation_uncertainty(self.points,5)["reason"],"covariance_assumption_required")
 def test_non_psd_covariance_rejected(self):
  pts=self.points+[{"input":20,"output":30,"standard_uncertainty":1}]
  r=propagate_calibration_interpolation_uncertainty(pts,5,[[1,.9,.9],[.9,1,-.9],[.9,-.9,1]])
  self.assertEqual(r["reason"],"correlation_matrix_not_positive_semidefinite")

class ChannelSequenceEpochAlignment(unittest.TestCase):
 def setUp(self):
  self.channels=[{"channel":"a","records":[{"sequence":1,"epoch_id":"E1","utc":"2026-12-27T12:00:00Z"},{"sequence":3,"epoch_id":"E1","utc":"2026-12-27T12:00:00.001Z"}]},
   {"channel":"b","records":[{"sequence":4,"epoch_id":"E1","utc":"2026-12-27T12:00:00.002Z"}]}]
 def test_gaps_reported_without_reordering(self):
  r=align_channel_sequence_epochs(self.channels,max_skew_ms=10)
  self.assertTrue(r["valid"]); self.assertEqual(r["sequence_gaps"]["a"],[2]); self.assertTrue(r["source_order_preserved"])
 def test_epoch_mismatch_rejected(self):
  c=[dict(self.channels[0]),dict(self.channels[1])]; c[1]={"channel":"b","records":[dict(self.channels[1]["records"][0],epoch_id="E2")]}
  self.assertEqual(align_channel_sequence_epochs(c,max_skew_ms=10)["reason"],"channel_epoch_mismatch")
 def test_nonmonotonic_sequence_rejected(self):
  c=[{"channel":"a","records":[{"sequence":2,"epoch_id":"E1","utc":"2026-12-27T12:00:00Z"},{"sequence":1,"epoch_id":"E1","utc":"2026-12-27T12:00:00Z"}]}]
  self.assertEqual(align_channel_sequence_epochs(c,max_skew_ms=10)["reason"],"nonmonotonic_channel_sequence")
 def test_skew_exceeded(self):
  c=[{"channel":"a","records":[{"sequence":1,"epoch_id":"E1","utc":"2026-12-27T12:00:00Z"}]},
     {"channel":"b","records":[{"sequence":1,"epoch_id":"E1","utc":"2026-12-27T12:00:00.1Z"}]}]
  self.assertEqual(align_channel_sequence_epochs(c,max_skew_ms=10)["reason"],"channel_skew_exceeded")

class UnitRegistryVersionAndProvenance(unittest.TestCase):
 def setUp(self):
  self.units={"m":{"dimension":"length","factor_num":1,"factor_den":1},"cm":{"dimension":"length","factor_num":1,"factor_den":100}}
  self.digest=digest_unit_registry(self.units,"si-mini-1")["registry_sha256"]
  self.envelope={"version":"si-mini-1","definitions":self.units,"sha256":self.digest}
 def test_versioned_conversion(self):
  r=convert_with_versioned_registry(1,"m","cm",self.envelope)
  self.assertTrue(r["valid"]); self.assertEqual(r["value_numerator"],100); self.assertEqual(r["registry_version"],"si-mini-1")
 def test_mutated_registry_rejected(self):
  e=dict(self.envelope); e["definitions"]={**self.units,"mm":{"dimension":"length","factor_num":1,"factor_den":1000}}
  self.assertEqual(convert_with_versioned_registry(1,"m","cm",e)["reason"],"registry_digest_mismatch")
 def test_unversioned_registry_rejected(self):
  e=dict(self.envelope); e["version"]=""
  self.assertEqual(convert_with_versioned_registry(1,"m","cm",e)["reason"],"registry_version_and_definitions_required")
 def test_unknown_unit_still_rejected(self):
  self.assertEqual(convert_with_versioned_registry(1,"parsec","m",self.envelope)["reason"],"unknown_unit")

class LedgerCheckpointCanonicalizationVersion(unittest.TestCase):
 def test_canonical_key_order_is_stable(self):
  a=canonicalize_ledger_checkpoint({"b":2,"a":1}); b=canonicalize_ledger_checkpoint({"a":1,"b":2})
  self.assertEqual(a["checkpoint_sha256"],b["checkpoint_sha256"])
 def test_verify_supported_metadata(self):
  r=canonicalize_ledger_checkpoint({"entry":"x"})
  record={"payload":{"entry":"x"},"canonicalization_version":r["canonicalization_version"],"digest_algorithm":r["digest_algorithm"],"checkpoint_sha256":r["checkpoint_sha256"]}
  self.assertTrue(verify_canonical_ledger_checkpoint(record)["valid"])
 def test_unsupported_version_rejected(self):
  self.assertEqual(canonicalize_ledger_checkpoint({},canonicalization_version="unknown")["reason"],"unsupported_canonicalization_or_digest")
 def test_nan_payload_rejected(self):
  self.assertEqual(canonicalize_ledger_checkpoint({"x":float("nan")})["reason"],"ambiguous_or_noncanonical_payload")

class CertificateChainIssuerBinding(unittest.TestCase):
 def setUp(self):
  self.chain=[{"certificate_id":"leaf-1","subject":"meter-7","issuer":"lab-ca"},
   {"certificate_id":"root-1","subject":"lab-ca","issuer":"lab-ca","trust_anchor_id":"anchor-lab"}]
 def test_valid_synthetic_chain(self):
  r=validate_synthetic_certificate_chain(self.chain,["anchor-lab"])
  self.assertTrue(r["valid"]); self.assertFalse(r["pki_trust"]); self.assertIsNone(r["external_signature_verification"])
 def test_issuer_subject_mismatch(self):
  c=[dict(self.chain[0],issuer="other-ca"),self.chain[1]]
  self.assertEqual(validate_synthetic_certificate_chain(c,["anchor-lab"])["reason"],"issuer_subject_link_mismatch")
 def test_untrusted_anchor_identifier(self):
  self.assertEqual(validate_synthetic_certificate_chain(self.chain,[])["reason"],"untrusted_anchor_identifier")
 def test_duplicate_certificate_id_rejected(self):
  c=[self.chain[0],dict(self.chain[1],certificate_id="leaf-1")]
  self.assertEqual(validate_synthetic_certificate_chain(c,["anchor-lab"])["reason"],"invalid_certificate_identity_or_duplicate")

class CalibrationCovarianceModelVersioning(unittest.TestCase):
 def setUp(self):
  self.points=[{"id":"p1","input":0,"output":0,"standard_uncertainty":2,"calibration_revision":"r7","input_unit":"V","output_unit":"mV"},
   {"id":"p2","input":10,"output":20,"standard_uncertainty":4,"calibration_revision":"r7","input_unit":"V","output_unit":"mV"}]
  self.model={"model_version":"cov-2","calibration_revision":"r7","input_unit":"V","output_unit":"mV",
   "point_ids":["p1","p2"],"correlation_matrix":[[1,0],[0,1]]}
 def test_versioned_unit_bound_model(self):
  r=propagate_with_versioned_covariance_model(self.points,5,self.model)
  self.assertTrue(r["valid"]); self.assertEqual(r["covariance_model_version"],"cov-2"); self.assertEqual(r["input_unit"],"V")
 def test_stale_revision_rejected(self):
  p=[dict(x,calibration_revision="r6") for x in self.points]
  self.assertEqual(propagate_with_versioned_covariance_model(p,5,self.model)["reason"],"stale_or_dimensionally_inconsistent_covariance_model")
 def test_unit_mismatch_rejected(self):
  p=[dict(x,input_unit="A") for x in self.points]
  self.assertEqual(propagate_with_versioned_covariance_model(p,5,self.model)["reason"],"stale_or_dimensionally_inconsistent_covariance_model")
 def test_point_order_binding_rejected(self):
  m=dict(self.model,point_ids=["p2","p1"])
  self.assertEqual(propagate_with_versioned_covariance_model(self.points,5,m)["reason"],"covariance_model_point_binding_mismatch")

class ChannelSequenceResetRolloverPolicy(unittest.TestCase):
 def test_explicit_reset_requires_new_epoch(self):
  r=validate_channel_sequence_resets_and_rollovers([{"sequence":8,"sequence_epoch":"e1"},{"sequence":0,"sequence_epoch":"e2","sequence_reset":True}])
  self.assertTrue(r["valid"]); self.assertEqual(r["events"][0]["kind"],"reset")
 def test_unmarked_decrease_rejected(self):
  r=validate_channel_sequence_resets_and_rollovers([{"sequence":8,"sequence_epoch":"e1"},{"sequence":0,"sequence_epoch":"e1"}])
  self.assertEqual(r["reason"],"unmarked_sequence_decrease")
 def test_rollover_requires_modulus_and_boundary(self):
  records=[{"sequence":99,"sequence_epoch":"e1"},{"sequence":0,"sequence_epoch":"e1","counter_rollover":True}]
  self.assertEqual(validate_channel_sequence_resets_and_rollovers(records,counter_modulus=100)["events"][0]["kind"],"rollover")
  self.assertEqual(validate_channel_sequence_resets_and_rollovers(records)["reason"],"invalid_counter_rollover_transition")
 def test_gaps_reported_and_order_preserved(self):
  r=validate_channel_sequence_resets_and_rollovers([{"sequence":1,"sequence_epoch":"e1"},{"sequence":4,"sequence_epoch":"e1"}])
  self.assertEqual(r["sequence_gaps"],[2,3]); self.assertTrue(r["source_order_preserved"])

class DerivedUnitDimensionAlgebra(unittest.TestCase):
 def setUp(self):
  self.registry={"m":{"dimension":{"L":1},"factor_num":1,"factor_den":1},
   "s":{"dimension":{"T":1},"factor_num":1,"factor_den":1},
   "m_per_s":{"dimension_vector":{"L":1,"T":-1},"factor_num":1,"factor_den":1,
    "components":[{"unit":"m","exponent":1},{"unit":"s","exponent":-1}]}}
 def test_exact_derived_unit(self):
  r=validate_derived_unit_dimension_algebra(self.registry,"u3")
  self.assertTrue(r["valid"]); self.assertEqual(r["resolved_units"]["m_per_s"]["dimension_vector"],{"L":1,"T":-1})
 def test_wrong_dimension_rejected(self):
  reg=dict(self.registry); reg["m_per_s"]={**self.registry["m_per_s"],"dimension_vector":{"L":1}}
  self.assertEqual(validate_derived_unit_dimension_algebra(reg,"u3")["reason"],"derived_dimension_vector_mismatch")
 def test_wrong_exact_factor_rejected(self):
  reg=dict(self.registry); reg["m_per_s"]={**self.registry["m_per_s"],"factor_num":2}
  self.assertEqual(validate_derived_unit_dimension_algebra(reg,"u3")["reason"],"derived_factor_mismatch")
 def test_cycle_rejected(self):
  reg={"a":{"dimension_vector":{},"factor_num":1,"factor_den":1,"components":[{"unit":"b","exponent":1}]},
   "b":{"dimension_vector":{},"factor_num":1,"factor_den":1,"components":[{"unit":"a","exponent":1}]}}
  self.assertEqual(validate_derived_unit_dimension_algebra(reg,"u3")["reason"],"derived_unit_cycle")

class LedgerCheckpointDomainSeparation(unittest.TestCase):
 def test_same_payload_different_object_domains_differ(self):
  a=build_domain_separated_checkpoint({"x":1},schema_id="meter-v1",object_type="sample")
  b=build_domain_separated_checkpoint({"x":1},schema_id="meter-v1",object_type="checkpoint")
  self.assertNotEqual(a["checkpoint_sha256"],b["checkpoint_sha256"])
 def test_verification_requires_matching_domain(self):
  a=build_domain_separated_checkpoint({"x":1},schema_id="meter-v1",object_type="sample")
  record={"payload":{"x":1},"schema_id":"meter-v1","object_type":"sample","canonicalization_version":"json-c14n-v1","checkpoint_sha256":a["checkpoint_sha256"]}
  self.assertTrue(verify_domain_separated_checkpoint(record)["valid"])
  record["object_type"]="other"
  self.assertEqual(verify_domain_separated_checkpoint(record)["reason"],"checkpoint_domain_digest_mismatch")
 def test_missing_domain_rejected(self):
  self.assertEqual(build_domain_separated_checkpoint({},schema_id="",object_type="sample")["reason"],"checkpoint_domain_metadata_required")
 def test_unsupported_canonicalization_rejected(self):
  self.assertEqual(build_domain_separated_checkpoint({},schema_id="m",object_type="s",canonicalization_version="v9")["reason"],"unsupported_canonicalization_or_digest")

class CertificateChainValidityRevocationConsistency(unittest.TestCase):
 def setUp(self):
  self.chain=[{"certificate_id":"leaf","subject":"meter","issuer":"lab-ca","not_before_utc":"2026-01-01T00:00:00Z","not_after_utc":"2027-01-01T00:00:00Z"},
   {"certificate_id":"root","subject":"lab-ca","issuer":"lab-ca","trust_anchor_id":"lab-anchor","not_before_utc":"2025-01-01T00:00:00Z","not_after_utc":"2028-01-01T00:00:00Z"}]
 def test_valid_chain_at_sample_time(self):
  r=validate_certificate_chain_validity_and_revocation(self.chain,["lab-anchor"],"2026-12-01T00:00:00Z")
  self.assertTrue(r["valid"]); self.assertFalse(r["pki_trust"])
 def test_revoked_leaf_rejected(self):
  c=[dict(self.chain[0],revoked_at_utc="2026-11-01T00:00:00Z"),self.chain[1]]
  self.assertEqual(validate_certificate_chain_validity_and_revocation(c,["lab-anchor"],"2026-12-01T00:00:00Z")["reason"],"certificate_revoked_at_sample_time")
 def test_invalid_revocation_order_rejected(self):
  c=[dict(self.chain[0],revoked_at_utc="2025-12-31T23:00:00Z"),self.chain[1]]
  self.assertEqual(validate_certificate_chain_validity_and_revocation(c,["lab-anchor"],"2026-12-01T00:00:00Z")["reason"],"revocation_outside_certificate_validity")
 def test_expired_anchor_rejected(self):
  c=[self.chain[0],dict(self.chain[1],not_after_utc="2026-01-01T00:00:00Z")]
  self.assertEqual(validate_certificate_chain_validity_and_revocation(c,["lab-anchor"],"2026-12-01T00:00:00Z")["reason"],"certificate_outside_validity_interval")


class CalibrationCovariancePsdScaling(unittest.TestCase):
 def test_scale_invariance(self):
  a=[[4.0,1.0],[1.0,2.0]]
  self.assertTrue(validate_covariance_psd_scale_aware(a)["valid"])
  self.assertTrue(validate_covariance_psd_scale_aware([[v*1e-18 for v in r] for r in a])["valid"])
  self.assertTrue(validate_covariance_psd_scale_aware([[v*1e18 for v in r] for r in a])["valid"])
 def test_indefinite_rejected(self):
  self.assertEqual(validate_covariance_psd_scale_aware([[1,2],[2,1]])["reason"],"covariance_not_positive_semidefinite")
 def test_nonfinite_and_asymmetric_rejected(self):
  self.assertEqual(validate_covariance_psd_scale_aware([[1,float("nan")],[float("nan"),1]])["reason"],"covariance_nonfinite_or_invalid")
  self.assertEqual(validate_covariance_psd_scale_aware([[1,0.2],[0.1,1]])["reason"],"covariance_not_symmetric_positive_diagonal")
 def test_ill_conditioned_rejected(self):
  self.assertEqual(validate_covariance_psd_scale_aware([[1,0],[0,1e-14]],condition_limit=1e10)["reason"],"covariance_ill_conditioned")


class ChannelResetEpochProvenance(unittest.TestCase):
 def test_authorized_reset_with_epoch_provenance(self):
  r=validate_channel_reset_epoch_provenance([{"sequence_epoch":"e1"},{"sequence_epoch":"e2","sequence_reset":True,"reset_authority_id":"ops","reset_event_id":"evt-2","reset_epoch_provenance":"e2"}],["ops"])
  self.assertTrue(r["valid"]); self.assertEqual(r["reset_events"][0]["event_id"],"evt-2")
 def test_missing_authority_rejected(self):
  r=validate_channel_reset_epoch_provenance([{"sequence_epoch":"e1"},{"sequence_epoch":"e2","sequence_reset":True,"reset_event_id":"evt","reset_epoch_provenance":"e2"}],["ops"])
  self.assertEqual(r["reason"],"unproven_reset_event")
 def test_unauthorized_or_wrong_epoch_provenance_rejected(self):
  rows=[{"sequence_epoch":"e1"},{"sequence_epoch":"e2","sequence_reset":True,"reset_authority_id":"intruder","reset_event_id":"evt","reset_epoch_provenance":"e2"}]
  self.assertEqual(validate_channel_reset_epoch_provenance(rows,["ops"])["reason"],"unproven_reset_event")
  rows[1]["reset_authority_id"]="ops"; rows[1]["reset_epoch_provenance"]="e1"
  self.assertEqual(validate_channel_reset_epoch_provenance(rows,["ops"])["reason"],"unproven_reset_event")
 def test_duplicate_reset_event_id_rejected(self):
  rows=[{"sequence_epoch":"e1"},{"sequence_epoch":"e2","sequence_reset":True,"reset_authority_id":"ops","reset_event_id":"evt","reset_epoch_provenance":"e2"},{"sequence_epoch":"e3","sequence_reset":True,"reset_authority_id":"ops","reset_event_id":"evt","reset_epoch_provenance":"e3"}]
  self.assertEqual(validate_channel_reset_epoch_provenance(rows,["ops"])["reason"],"duplicate_reset_event_id")


class DerivedUnitRegistryDependencyLock(unittest.TestCase):
 def setUp(self):
  self.registry={"m":{"dimension":{"L":1},"factor_num":1,"factor_den":1},"s":{"dimension":{"T":1},"factor_num":1,"factor_den":1},
   "m_per_s":{"dimension_vector":{"L":1,"T":-1},"factor_num":1,"factor_den":1,"components":[{"unit":"m","exponent":1},{"unit":"s","exponent":-1}]},
   "km_per_s":{"dimension_vector":{"L":1,"T":-1},"factor_num":1000,"factor_den":1,"components":[{"unit":"m_per_s","exponent":1}]}}
 def test_transitive_dependencies_locked(self):
  r=build_derived_unit_dependency_lock(self.registry,"r1")
  self.assertTrue(r["valid"]); self.assertEqual(r["unit_lock"]["km_per_s"]["dependencies"],["m","m_per_s","s"])
 def test_unchanged_lock_verifies_and_drift_rejected(self):
  lock=build_derived_unit_dependency_lock(self.registry,"r1")
  self.assertTrue(verify_derived_unit_dependency_lock(self.registry,"r1",lock)["valid"])
  changed={**self.registry,"m":{**self.registry["m"],"factor_num":2}}
  self.assertEqual(verify_derived_unit_dependency_lock(changed,"r1",lock)["reason"],"unit_registry_dependency_drift")
 def test_registry_version_drift_rejected(self):
  lock=build_derived_unit_dependency_lock(self.registry,"r1")
  self.assertEqual(verify_derived_unit_dependency_lock(self.registry,"r2",lock)["reason"],"unit_registry_lock_version_mismatch")
 def test_transitive_cycle_rejected(self):
  cycle={"a":{"components":[{"unit":"b","exponent":1}]},"b":{"components":[{"unit":"a","exponent":1}]}}
  self.assertEqual(build_derived_unit_dependency_lock(cycle,"r1")["reason"],"derived_unit_cycle")


class LedgerDomainSeparatedSchemaMigration(unittest.TestCase):
 def setUp(self):
  self.kw={"source_schema_id":"meter-v1","target_schema_id":"meter-v2","migration_id":"mig-2026-01","compatibility_policy":"strict-additive"}
  self.record=build_schema_migration_checkpoint({"reading":12},**self.kw)
 def test_explicit_migration_verifies(self):
  r=verify_schema_migration_checkpoint(self.record,expected_source_schema_id="meter-v1",expected_target_schema_id="meter-v2",expected_migration_id="mig-2026-01",allowed_compatibility_policies=["strict-additive"])
  self.assertTrue(r["valid"])
 def test_implicit_or_same_schema_migration_rejected(self):
  self.assertEqual(build_schema_migration_checkpoint({},source_schema_id="meter-v1",target_schema_id="meter-v1",migration_id="m",compatibility_policy="strict")["reason"],"explicit_schema_migration_identity_required")
  self.assertEqual(build_schema_migration_checkpoint({},source_schema_id="",target_schema_id="meter-v2",migration_id="m",compatibility_policy="strict")["reason"],"explicit_schema_migration_identity_required")
 def test_cross_version_identity_substitution_rejected(self):
  self.assertEqual(verify_schema_migration_checkpoint(self.record,expected_source_schema_id="meter-v0",expected_target_schema_id="meter-v2",expected_migration_id="mig-2026-01",allowed_compatibility_policies=["strict-additive"])["reason"],"schema_migration_identity_mismatch")
 def test_policy_and_digest_tampering_rejected(self):
  self.assertEqual(verify_schema_migration_checkpoint(self.record,expected_source_schema_id="meter-v1",expected_target_schema_id="meter-v2",expected_migration_id="mig-2026-01",allowed_compatibility_policies=["permissive"])["reason"],"schema_migration_policy_not_allowed")
  tampered=dict(self.record,checkpoint_sha256="0"*64)
  self.assertEqual(verify_schema_migration_checkpoint(tampered,expected_source_schema_id="meter-v1",expected_target_schema_id="meter-v2",expected_migration_id="mig-2026-01",allowed_compatibility_policies=["strict-additive"])["reason"],"schema_migration_digest_mismatch")


class CertificateChainRevocationEvidenceBinding(unittest.TestCase):
 def setUp(self):
  self.certs=[{"certificate_id":"leaf","not_before_utc":"2026-01-01T00:00:00Z","not_after_utc":"2027-01-01T00:00:00Z"},
   {"certificate_id":"root","not_before_utc":"2025-01-01T00:00:00Z","not_after_utc":"2028-01-01T00:00:00Z"}]
  self.evidence=[{"evidence_id":"ev-leaf","certificate_id":"leaf","status":"not_revoked","event_at_utc":"2026-11-01T00:00:00Z","observed_at_utc":"2026-11-02T00:00:00Z"},
   {"evidence_id":"ev-root","certificate_id":"root","status":"not_revoked","event_at_utc":"2026-11-01T00:00:00Z","observed_at_utc":"2026-11-02T00:00:00Z"}]
 def test_valid_evidence_bound_to_each_certificate(self):
  r=validate_certificate_revocation_evidence_binding(self.certs,self.evidence,"2026-12-01T00:00:00Z")
  self.assertTrue(r["valid"]); self.assertFalse(r["pki_trust"]); self.assertIsNone(r["external_signature_verification"])
 def test_missing_or_duplicate_evidence_identity_rejected(self):
  bad=[dict(self.evidence[0],evidence_id=""),self.evidence[1]]
  self.assertEqual(validate_certificate_revocation_evidence_binding(self.certs,bad,"2026-12-01T00:00:00Z")["reason"],"invalid_or_duplicate_revocation_evidence_identity")
  bad=[self.evidence[0],dict(self.evidence[1],evidence_id="ev-leaf")]
  self.assertEqual(validate_certificate_revocation_evidence_binding(self.certs,bad,"2026-12-01T00:00:00Z")["reason"],"invalid_or_duplicate_revocation_evidence_identity")
 def test_conflicting_status_evidence_rejected(self):
  bad=self.evidence+[dict(self.evidence[0],evidence_id="ev-conflict",status="revoked")]
  self.assertEqual(validate_certificate_revocation_evidence_binding(self.certs,bad,"2026-12-01T00:00:00Z")["reason"],"conflicting_revocation_evidence")
 def test_temporal_inconsistency_and_missing_certificate_evidence_rejected(self):
  bad=[dict(self.evidence[0],observed_at_utc="2025-12-31T00:00:00Z"),self.evidence[1]]
  self.assertEqual(validate_certificate_revocation_evidence_binding(self.certs,bad,"2026-12-01T00:00:00Z")["reason"],"revocation_evidence_temporal_inconsistency")
  self.assertEqual(validate_certificate_revocation_evidence_binding(self.certs,self.evidence[:1],"2026-12-01T00:00:00Z")["reason"],"missing_revocation_evidence")


class CalibrationDriftTimeValidityEnvelope(unittest.TestCase):
 def setUp(self):
  self.cal={"calibration_id":"CAL-21","calibration_revision":"rev-4","effective_from_utc":"2026-01-01T00:00:00Z",
   "effective_to_utc":"2026-12-31T23:59:59Z","reference_utc":"2026-01-01T00:00:00Z",
   "drift_rate_ppm_per_day":0.01,"drift_bound_ppm":5.0,"interpolation_allowed":True}
 def test_inside_effective_interval_is_eligible(self):
  r=assess_calibration_drift_envelope(self.cal,"2026-01-11T00:00:00Z")
  self.assertTrue(r["valid"]); self.assertTrue(r["interpolation_eligible"]); self.assertIsNone(r["measured_drift_ppm"])
 def test_outside_interval_rejected(self):
  self.assertEqual(assess_calibration_drift_envelope(self.cal,"2027-01-01T00:00:00Z")["reason"],"calibration_outside_effective_interval")
 def test_projected_drift_bound_enforced(self):
  c=dict(self.cal,drift_rate_ppm_per_day=1.0)
  self.assertEqual(assess_calibration_drift_envelope(c,"2026-01-11T00:00:00Z")["reason"],"projected_drift_exceeds_bound")
 def test_invalid_timezone_and_interval_rejected(self):
  self.assertEqual(assess_calibration_drift_envelope(self.cal,"2026-01-11T00:00:00")["reason"],"timezone_required")
  c=dict(self.cal,effective_from_utc="2026-12-31T00:00:00Z")
  self.assertEqual(assess_calibration_drift_envelope(c,"2026-12-30T00:00:00Z")["reason"],"invalid_calibration_effective_interval")
 def test_observed_drift_and_interpolation_policy(self):
  self.assertEqual(assess_calibration_drift_envelope(self.cal,"2026-01-11T00:00:00Z",observed_drift_ppm=6)["reason"],"observed_drift_exceeds_bound")
  r=assess_calibration_drift_envelope(dict(self.cal,interpolation_allowed=False),"2026-01-11T00:00:00Z")
  self.assertTrue(r["valid"]); self.assertFalse(r["interpolation_eligible"])


class MultichannelClockUncertaintyCovariance(unittest.TestCase):
 def setUp(self):
  self.samples=[{"channel":"A","utc":"2026-12-01T00:00:00.000Z"},{"channel":"B","utc":"2026-12-01T00:00:00.010Z"}]
 def test_pairwise_uncertainty_bound(self):
  r=assess_multichannel_clock_uncertainty(self.samples,[[4,1],[1,9]],confidence_multiplier=2,max_skew_ms=20)
  self.assertTrue(r["valid"]); self.assertAlmostEqual(r["pairs"][0]["difference_standard_uncertainty_ms"],(11**0.5))
  self.assertGreater(r["max_upper_bound_skew_ms"],10); self.assertIsNone(r["physical_measurement"])
 def test_non_psd_covariance_rejected(self):
  self.assertEqual(assess_multichannel_clock_uncertainty(self.samples,[[1,2],[2,1]])["reason"],"timestamp_covariance_not_positive_semidefinite")
 def test_dimension_and_duplicate_channel_rejected(self):
  self.assertEqual(assess_multichannel_clock_uncertainty(self.samples,[[1]])["reason"],"timestamp_covariance_dimension_mismatch")
  dup=[self.samples[0],dict(self.samples[1],channel="A")]
  self.assertEqual(assess_multichannel_clock_uncertainty(dup,[[1,0],[0,1]])["reason"],"invalid_channel_identity_or_bound")
 def test_upper_skew_limit_enforced(self):
  r=assess_multichannel_clock_uncertainty(self.samples,[[0,0],[0,0]],max_skew_ms=5)
  self.assertTrue(r["valid"]); self.assertFalse(r["coherent"])


class AcquisitionProvenanceHashChain(unittest.TestCase):
 def setUp(self):
  self.records=[{"record_id":"r1","source_id":"src","instrument_id":"meter-1","sequence_epoch":"e1","sequence":1,"calibration_revision":"c7","payload_sha256":"a"*64},
   {"record_id":"r2","source_id":"src","instrument_id":"meter-1","sequence_epoch":"e1","sequence":2,"calibration_revision":"c7","payload_sha256":"b"*64}]
 def test_build_and_verify_chain(self):
  built=build_acquisition_provenance_hash_chain(self.records)
  self.assertTrue(built["valid"]); self.assertTrue(verify_acquisition_provenance_hash_chain(built["chain"])["valid"])
 def test_payload_or_link_tampering_rejected(self):
  chain=build_acquisition_provenance_hash_chain(self.records)["chain"]
  chain[1]["payload_sha256"]="c"*64
  self.assertEqual(verify_acquisition_provenance_hash_chain(chain)["reason"],"acquisition_chain_link_or_digest_mismatch")
 def test_replay_and_sequence_regression_rejected(self):
  duplicate=[self.records[0],dict(self.records[1],record_id="r1")]
  self.assertEqual(build_acquisition_provenance_hash_chain(duplicate)["reason"],"acquisition_replay_or_sequence_regression")
  regression=[self.records[0],dict(self.records[1],sequence=1)]
  self.assertEqual(build_acquisition_provenance_hash_chain(regression)["reason"],"acquisition_replay_or_sequence_regression")
 def test_calibration_or_epoch_provenance_is_hash_bound(self):
  chain=build_acquisition_provenance_hash_chain(self.records)["chain"]
  altered=[dict(x) for x in chain]; altered[0]["calibration_revision"]="c8"
  self.assertEqual(verify_acquisition_provenance_hash_chain(altered)["reason"],"acquisition_chain_link_or_digest_mismatch")


class LedgerRetentionInclusionProofLifecycle(unittest.TestCase):
 def setUp(self):
  self.entries=[hashlib.sha256(str(i).encode()).hexdigest() for i in range(6)]
  self.kw={"checkpoint_id":"cp-9","schema_version":"meter-ledger-v3","retention_generation":4,"retained_from_index":2,"retained_to_index":5}
 def test_retained_inclusion_proof_verifies(self):
  p=build_retention_lifecycle_proof(self.entries,3,**self.kw)
  r=verify_retention_lifecycle_proof(p,expected_checkpoint_id="cp-9",expected_schema_version="meter-ledger-v3",expected_retention_generation=4)
  self.assertTrue(r["valid"]); self.assertEqual(r["absolute_leaf_index"],3)
 def test_entry_outside_retention_window_rejected(self):
  self.assertEqual(build_retention_lifecycle_proof(self.entries,1,**self.kw)["reason"],"entry_outside_retention_window")
 def test_stale_checkpoint_schema_or_generation_rejected(self):
  p=build_retention_lifecycle_proof(self.entries,3,**self.kw)
  self.assertEqual(verify_retention_lifecycle_proof(p,expected_checkpoint_id="cp-8",expected_schema_version="meter-ledger-v3",expected_retention_generation=4)["reason"],"stale_checkpoint_or_schema_identity")
  self.assertEqual(verify_retention_lifecycle_proof(p,expected_checkpoint_id="cp-9",expected_schema_version="meter-ledger-v4",expected_retention_generation=4)["reason"],"stale_checkpoint_or_schema_identity")
  self.assertEqual(verify_retention_lifecycle_proof(p,expected_checkpoint_id="cp-9",expected_schema_version="meter-ledger-v3",expected_retention_generation=5)["reason"],"stale_retention_generation")
 def test_tampered_window_metadata_rejected(self):
  p=build_retention_lifecycle_proof(self.entries,3,**self.kw); p["retained_to_index"]=4
  self.assertEqual(verify_retention_lifecycle_proof(p,expected_checkpoint_id="cp-9",expected_schema_version="meter-ledger-v3",expected_retention_generation=4)["reason"],"retention_proof_window_mismatch")


class CertificateStatusEvidenceFreshnessWindow(unittest.TestCase):
 def setUp(self):
  self.cert={"certificate_id":"CERT-44","valid_from_utc":"2026-01-01T00:00:00Z","valid_to_utc":"2027-01-01T00:00:00Z"}
  self.evidence={"evidence_id":"status-1","certificate_id":"CERT-44","status":"good","event_at_utc":"2026-12-01T00:00:00Z","observed_at_utc":"2026-12-01T00:00:10Z"}
 def test_fresh_good_status_accepted(self):
  r=validate_certificate_status_freshness(self.cert,self.evidence,"2026-12-01T00:00:20Z",max_age_seconds=60)
  self.assertTrue(r["valid"]); self.assertTrue(r["certificate_usable"]); self.assertFalse(r["pki_trust"])
 def test_stale_and_future_evidence_rejected(self):
  self.assertEqual(validate_certificate_status_freshness(self.cert,self.evidence,"2026-12-02T00:00:20Z",max_age_seconds=60)["reason"],"certificate_status_evidence_stale")
  future=dict(self.evidence,observed_at_utc="2026-12-02T00:00:00Z")
  self.assertEqual(validate_certificate_status_freshness(self.cert,future,"2026-12-01T00:00:20Z",max_age_seconds=60)["reason"],"certificate_status_evidence_future_or_reversed")
 def test_identity_and_chronology_conflicts_rejected(self):
  self.assertEqual(validate_certificate_status_freshness(self.cert,dict(self.evidence,certificate_id="CERT-X"),"2026-12-01T00:00:20Z",max_age_seconds=60)["reason"],"certificate_status_identity_or_value_mismatch")
  reversed_event=dict(self.evidence,event_at_utc="2026-12-01T00:01:00Z")
  self.assertEqual(validate_certificate_status_freshness(self.cert,reversed_event,"2026-12-01T00:00:20Z",max_age_seconds=60)["reason"],"certificate_status_evidence_future_or_reversed")
 def test_revoked_status_and_expired_good_status(self):
  revoked=validate_certificate_status_freshness(self.cert,dict(self.evidence,status="revoked"),"2026-12-01T00:00:20Z",max_age_seconds=60)
  self.assertTrue(revoked["valid"]); self.assertFalse(revoked["certificate_usable"])
  self.assertEqual(validate_certificate_status_freshness(self.cert,self.evidence,"2027-01-02T00:00:20Z",max_age_seconds=60)["reason"],"certificate_status_evidence_stale")
