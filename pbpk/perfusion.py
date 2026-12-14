"""Dynamic tumor perfusion coupling for the shared PBPK research scaffold."""
from dataclasses import dataclass, replace
import numpy as np
from scipy.integrate import solve_ivp
from .models import (PBPKParameters, TumorParameters, HCVParameters,
                     TelomereParameters, pk_rhs, tumor_rhs, hcv_rhs,
                     telomere_rhs)

@dataclass(frozen=True)
class PerfusionParameters:
    baseline_fraction: float = 0.5
    recovery_rate: float = 0.1       # 1/day
    loss_rate: float = 0.02          # 1/day
    hypoxic_fraction: float = 0.2    # measured covariate, dimensionless
    ps_exponent: float = 1.0         # dimensionless

    def validate(self):
        if not 0 < self.baseline_fraction <= 1:
            raise ValueError("baseline perfused fraction must be in (0,1]")
        if not 0 <= self.hypoxic_fraction <= 1:
            raise ValueError("hypoxic fraction must be in [0,1]")
        if min(self.recovery_rate,self.loss_rate,self.ps_exponent) < 0:
            raise ValueError("perfusion rates/exponent must be nonnegative")

def solve_hybrid_perfusion(y0_pk, y0_tumor=(1.0,0.0,0.05),
                           y0_hcv=(1.0e9,1.0e6,1.0e5),
                           y0_telomere=(8.0,0.0,0.2,1.0e6,0.0),
                           y0_perfusion=None, t_span=(0.0,30.0), *,
                           pk=PBPKParameters(), tumor=TumorParameters(),
                           hcv=HCVParameters(), telomere=TelomereParameters(),
                           perfusion=PerfusionParameters(), input_rate=0.0,
                           method="BDF", rtol=1e-8, atol=1e-9, t_eval=None):
    """Integrate 19 states: 7 PK, 3 tumor, 1 perfusion, 3 HCV, 5 telomere.

    Perfusion fraction dynamically scales tumor flow and vascular-to-ISF PS.
    Tumor intracellular concentration drives tumor PD; liver intracellular
    concentration drives HCV PD. Telomere module remains explicitly uncoupled.
    """
    pk.validate(); tumor.validate(); hcv.validate(); telomere.validate(); perfusion.validate()
    if method not in ("BDF","Radau"):
        raise ValueError("method must be BDF or Radau")
    fv0=perfusion.baseline_fraction if y0_perfusion is None else float(y0_perfusion)
    if not 0 < fv0 <= 1:
        raise ValueError("initial perfusion fraction must be in (0,1]")
    y0=np.concatenate([np.asarray(y0_pk,float),np.asarray(y0_tumor,float),
                       [fv0],np.asarray(y0_hcv,float),np.asarray(y0_telomere,float)])
    if y0.shape!=(19,) or np.any(y0<0):
        raise ValueError("hybrid-perfusion initial state must contain 19 nonnegative values")
    if y0[7] <= 0 or not 0 <= y0[9] <= 1 or not 0 <= y0[16] <= 1:
        raise ValueError("invalid tumor/telomere initial state")
    def rhs(t,y):
        dy=np.zeros(19)
        fv=y[10]
        ratio=max(fv/perfusion.baseline_fraction,1e-12)
        dyn_tumor=replace(pk.tumor,flow=pk.tumor.flow*ratio,
                          ps=pk.tumor.ps*ratio**perfusion.ps_exponent)
        dyn_pk=replace(pk,tumor=dyn_tumor)
        dy[:7]=pk_rhs(dyn_pk,input_rate)(t,y[:7])
        tumor_exposure=y[6]/dyn_tumor.volume_cell
        liver_exposure=y[3]/pk.liver.volume_cell
        dy[7:10]=tumor_rhs(t,y[7:10],tumor,lambda _t:tumor_exposure)
        dy[10]=perfusion.recovery_rate*(perfusion.baseline_fraction-fv)-perfusion.loss_rate*perfusion.hypoxic_fraction*fv
        dy[11:14]=hcv_rhs(t,y[11:14],hcv,lambda _t:liver_exposure)
        dy[14:19]=telomere_rhs(t,y[14:19],telomere)
        return dy
    return solve_ivp(rhs,t_span,y0,method=method,rtol=rtol,atol=atol,t_eval=t_eval)
