
"""Research-only PBPK + tumor/HCV/telomere ODE models.

Units: time day; amount umol; volume L; concentration umol/L;
flows/clearances L/day; tumor volume cm3; cell counts arbitrary cells;
HCV RNA copies/mL; telomere length kb.
"""
from __future__ import annotations
from dataclasses import dataclass
from typing import Sequence
import numpy as np
from scipy.integrate import solve_ivp, trapezoid

@dataclass(frozen=True)
class Organ:
    name: str
    volume_v: float
    volume_isf: float
    volume_cell: float
    flow: float
    ps: float
    uptake: float
    return_: float
    metabolism: float = 0.0

    def validate(self):
        vals = (self.volume_v,self.volume_isf,self.volume_cell,self.flow,
                self.ps,self.uptake,self.return_,self.metabolism)
        if any(not np.isfinite(x) or x <= 0 for x in vals[:3]) or any(
            not np.isfinite(x) or x < 0 for x in vals[3:]):
            raise ValueError(f"invalid organ parameters: {self.name}")

@dataclass(frozen=True)
class PBPKParameters:
    central_volume: float = 3.0
    renal_clearance: float = 0.2
    liver: Organ = Organ("liver", 0.15, 0.4, 1.2, 90.0, 8.0, 2.0, 1.0, 0.5)
    tumor: Organ = Organ("tumor", 0.03, 0.08, 0.12, 1.5, 0.8, 0.25, 0.1, 0.0)

    def validate(self):
        if self.central_volume <= 0 or self.renal_clearance < 0:
            raise ValueError("invalid central volume or renal clearance")
        self.liver.validate(); self.tumor.validate()

# State order: central amount; for each organ (vascular, ISF, intracellular) amounts.
PK_NAMES = ("central","liver_v","liver_isf","liver_cell",
            "tumor_v","tumor_isf","tumor_cell")

# RHS factory avoids global state and keeps each flux auditable.
def pk_rhs(params: PBPKParameters, input_rate: float = 0.0):
    params.validate()
    vc = params.central_volume
    organs = ((1,params.liver),(4,params.tumor))
    def rhs(t, y):
        dy = np.zeros(7, dtype=float)
        dy[0] = input_rate - params.renal_clearance*(y[0]/vc)
        for base, organ in organs:
            av, ai, ac = y[base:base+3]
            cv, ci, cc = av/organ.volume_v, ai/organ.volume_isf, ac/organ.volume_cell
            perf = organ.flow*(y[0]/vc-cv)
            ps = organ.ps*(cv-ci)
            up = organ.uptake*ci
            back = organ.return_*cc
            met = organ.metabolism*cc
            dy[0] -= perf
            dy[base] = perf-ps
            dy[base+1] = ps-up+back
            dy[base+2] = up-back-met
        return dy
    return rhs

def solve_pk(y0: Sequence[float], t_span=(0.0, 10.0), *, params=PBPKParameters(),
             input_rate=0.0, method="BDF", rtol=1e-8, atol=1e-11,
             t_eval=None):
    if method not in ("BDF","Radau"):
        raise ValueError("method must be BDF or Radau")
    y0=np.asarray(y0,dtype=float)
    if y0.shape != (7,) or np.any(y0 < 0):
        raise ValueError("PK initial state must be seven nonnegative amounts")
    return solve_ivp(pk_rhs(params,input_rate),t_span,y0,method=method,
                     rtol=rtol,atol=atol,t_eval=t_eval)

def pk_mass_balance(sol, params=PBPKParameters(), input_rate=0.0):
    # All modeled parent-drug amounts; sinks are renal + intracellular metabolism.
    y=sol.y
    renal=trapezoid(params.renal_clearance*y[0]/params.central_volume,sol.t)
    hepatic=trapezoid(params.liver.metabolism*y[3]/params.liver.volume_cell,sol.t)
    tumor=trapezoid(params.tumor.metabolism*y[6]/params.tumor.volume_cell,sol.t)
    supplied=input_rate*(sol.t[-1]-sol.t[0])
    residual=supplied-(np.sum(y[:,-1])-np.sum(y[:,0]))-renal-hepatic-tumor
    return {"input_umol":float(supplied),"renal_umol":float(renal),
            "liver_metabolism_umol":float(hepatic),"tumor_metabolism_umol":float(tumor),
            "delta_body_umol":float(np.sum(y[:,-1])-np.sum(y[:,0])),
            "residual_umol":float(residual),
            "normalized_residual":float(abs(residual)/max(abs(supplied),abs(np.sum(y[:,0])),1e-14))}

@dataclass(frozen=True)
class TumorParameters:
    growth_rate: float = 0.025       # 1/day
    carrying_capacity: float = 100.0 # cm3
    kill_max: float = 0.08           # 1/day
    ec50: float = 2.0                # umol/L
    hill: float = 1.2
    resistant_fraction0: float = 0.05
    resistance_induction: float = 0.002 # 1/day
    resistance_reversal: float = 0.0005 # 1/day
    necrosis_rate: float = 0.002     # 1/day
    necrosis_clearance: float = 0.01 # 1/day
    def validate(self):
        if self.growth_rate < 0 or self.carrying_capacity <= 0 or self.kill_max < 0 or self.ec50 <= 0 or self.hill <= 0:
            raise ValueError("invalid tumor parameters")
        if not 0 <= self.resistant_fraction0 <= 1: raise ValueError("resistance fraction outside [0,1]")

def tumor_rhs(t,y,p:TumorParameters, exposure):
    # y = viable cm3, necrotic cm3, resistant fraction
    v,n,r=y
    c=max(float(exposure(t)),0.0)
    effect=c**p.hill/(p.ec50**p.hill+c**p.hill) if c else 0.0
    kill=p.kill_max*effect
    dv=p.growth_rate*v*np.log(p.carrying_capacity/max(v,1e-15))-kill*(1-r)*v-0.25*kill*r*v
    dn=p.necrosis_rate*v-p.necrosis_clearance*n
    dr=p.resistance_induction*(1-r)*effect-p.resistance_reversal*r
    return [dv,dn,dr]

def solve_tumor(y0=(1.0,0.0,0.05),t_span=(0,100),*,p=TumorParameters(),
                exposure=lambda t:0.0,method="BDF",rtol=1e-8,atol=1e-10,t_eval=None):
    p.validate()
    if method not in ("BDF","Radau"): raise ValueError("method must be BDF or Radau")
    if y0[0] <= 0 or y0[1] < 0 or not 0 <= y0[2] <= 1: raise ValueError("invalid tumor initial state")
    return solve_ivp(lambda t,y:tumor_rhs(t,y,p,exposure),t_span,np.asarray(y0,float),
                     method=method,rtol=rtol,atol=atol,t_eval=t_eval)

@dataclass(frozen=True)
class HCVParameters:
    target_supply: float = 1.0e7       # cells/day
    target_death: float = 0.01         # 1/day
    infection_beta: float = 2.0e-8     # mL/(copy day)
    infected_loss: float = 0.15        # 1/day
    production: float = 100.0          # copies/(mL cell day)
    viral_clearance: float = 6.0      # 1/day
    ec50_production: float = 1.0      # umol/L
    ec50_infection: float = 1.0       # umol/L
    hill: float = 1.0
    max_efficacy_production: float = 0.99
    max_efficacy_infection: float = 0.99

    def validate(self):
        if min(self.target_supply,self.target_death,self.infection_beta,
               self.infected_loss,self.production,self.viral_clearance,
               self.ec50_production,self.ec50_infection,self.hill) <= 0:
            raise ValueError("HCV rate/scale parameters must be positive")
        if not 0 <= self.max_efficacy_production <= 1 or not 0 <= self.max_efficacy_infection <= 1:
            raise ValueError("HCV maximum efficacy must be in [0,1]")

def hcv_rhs(t,y,p:HCVParameters,exposure):
    # T [cells], I [cells], V [copies/mL]
    T,I,V=y
    concentration=max(float(exposure(t)),0.0)
    efficacy_production=(p.max_efficacy_production*concentration**p.hill/
        (p.ec50_production**p.hill+concentration**p.hill)) if concentration else 0.0
    efficacy_infection=(p.max_efficacy_infection*concentration**p.hill/
        (p.ec50_infection**p.hill+concentration**p.hill)) if concentration else 0.0
    infection=p.infection_beta*(1-efficacy_infection)*V*T
    return [p.target_supply-p.target_death*T-infection,
            infection-p.infected_loss*I,
            p.production*(1-efficacy_production)*I-p.viral_clearance*V]

def solve_hcv(y0,t_span=(0,30),*,p=None,exposure=lambda t:0.0,
              method="BDF",rtol=1e-8,atol=1e-8,t_eval=None):
    if p is None: p=HCVParameters()
    p.validate()
    if method not in ("BDF","Radau"): raise ValueError("method must be BDF or Radau")
    if len(y0)!=3 or any(x<0 for x in y0): raise ValueError("HCV state must be three nonnegative values")
    return solve_ivp(lambda t,y:hcv_rhs(t,y,p,exposure),t_span,np.asarray(y0,float),
                     method=method,rtol=rtol,atol=atol,t_eval=t_eval)

@dataclass(frozen=True)
class TelomereParameters:
    shortening_per_division: float = 0.05 # kb/division
    division_rate: float = 0.02           # divisions/(cell day)
    telomerase_extension: float = 0.001   # kb/day at normalized activity 1
    telomerase_km: float = 2.0            # kb
    oxidative_shortening: float = 0.0    # kb/day
    critical_length: float = 4.0         # kb
    threshold_width: float = 0.2         # kb
    senescence_max: float = 0.03         # 1/day
    senescent_clearance: float = 0.001   # 1/day
    telomerase_induction: float = 0.0    # 1/day
    telomerase_decay: float = 0.01       # 1/day
    def validate(self):
        if min(self.shortening_per_division,self.telomerase_km,self.threshold_width) <= 0:
            raise ValueError("telomere length scales must be positive")
        if min(self.division_rate,self.telomerase_extension,self.oxidative_shortening,
               self.senescence_max,self.senescent_clearance,self.telomerase_induction,self.telomerase_decay)<0:
            raise ValueError("telomere rates must be nonnegative")

def telomere_rhs(t,y,p:TelomereParameters,regulatory_input=lambda t:0.0):
    # L [kb], cumulative divisions [divisions/cell], telomerase activity [0,1],
    # proliferating cells [cells], senescent cells [cells].
    L,n,tau,P,S=y
    g=L/(p.telomerase_km+max(L,0.0))
    dL=-p.shortening_per_division*p.division_rate+p.telomerase_extension*tau*g-p.oxidative_shortening
    h=1/(1+np.exp(np.clip((L-p.critical_length)/p.threshold_width,-700,700)))
    sen=p.senescence_max*h
    u=float(np.clip(regulatory_input(t),0,1))
    dtau=p.telomerase_induction*u*(1-tau)-p.telomerase_decay*tau
    return [dL,p.division_rate,dtau,(p.division_rate-sen)*P,-p.senescent_clearance*S+sen*P]

def solve_telomere(y0=(8.0,0.0,0.2,1.0e6,0.0),t_span=(0,365),*,p=TelomereParameters(),
                   regulatory_input=lambda t:0.0,method="BDF",rtol=1e-8,atol=1e-8,t_eval=None):
    p.validate()
    if method not in ("BDF","Radau"): raise ValueError("method must be BDF or Radau")
    if len(y0)!=5 or y0[0]<=0 or y0[1]<0 or not 0<=y0[2]<=1 or min(y0[3:])<0:
        raise ValueError("invalid telomere initial state")
    return solve_ivp(lambda t,y:telomere_rhs(t,y,p,regulatory_input),t_span,np.asarray(y0,float),
                     method=method,rtol=rtol,atol=atol,t_eval=t_eval)


def solve_hybrid(y0_pk, y0_tumor=(1.0,0.0,0.05),
                 y0_hcv=(1.0e9,1.0e6,1.0e5),
                 y0_telomere=(8.0,0.0,0.2,1.0e6,0.0),
                 t_span=(0.0,30.0), *, pk=PBPKParameters(),
                 tumor=TumorParameters(), hcv=HCVParameters(),
                 telomere=TelomereParameters(), input_rate=0.0,
                 method="BDF", rtol=1e-8, atol=1e-9, t_eval=None):
    """Integrate PK + tumor + HCV + telomere states in one ODE system.

    Couplings: tumor-cell unbound proxy concentration drives tumor PD;
    liver-cell concentration drives HCV PD. Telomere module remains
    uncoupled unless a future, separately validated coupling is declared.
    This is a research scaffold; no clinical use.
    """
    pk.validate(); tumor.validate(); hcv.validate(); telomere.validate()
    if method not in ("BDF","Radau"): raise ValueError("method must be BDF or Radau")
    y0=np.concatenate([np.asarray(y0_pk,float),np.asarray(y0_tumor,float),
                       np.asarray(y0_hcv,float),np.asarray(y0_telomere,float)])
    if y0.shape!=(18,) or np.any(y0<0):
        raise ValueError("hybrid initial state must contain 18 nonnegative states")
    if y0[7] <= 0 or not 0 <= y0[9] <= 1 or not 0 <= y0[15] <= 1:
        raise ValueError("invalid hybrid tumor/telomere initial state")
    pkfun=pk_rhs(pk,input_rate)
    def rhs(t,y):
        dy=np.zeros(18)
        dy[:7]=pkfun(t,y[:7])
        tumor_c=y[6]/pk.tumor.volume_cell
        liver_c=y[3]/pk.liver.volume_cell
        dy[7:10]=tumor_rhs(t,y[7:10],tumor,lambda _t: tumor_c)
        dy[10:13]=hcv_rhs(t,y[10:13],hcv,lambda _t: liver_c)
        dy[13:18]=telomere_rhs(t,y[13:18],telomere)
        return dy
    return solve_ivp(rhs,t_span,y0,method=method,rtol=rtol,atol=atol,t_eval=t_eval)
