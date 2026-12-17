"""Gyroid level-set routing and recursive fail-closed cell topology reference model."""
from __future__ import annotations
from dataclasses import dataclass
from collections import deque
from math import sin,cos,isfinite
from typing import Callable
from .signed_mode import Decision
def _load_ratio(cell:Cell):
 try:
  if type(cell.load) not in (int,float) or type(cell.capacity) not in (int,float):return None
  if not isfinite(cell.load) or not isfinite(cell.capacity) or cell.load<0 or cell.capacity<=0:return None
  return cell.load/cell.capacity
 except Exception:return None
def gyroid_level(x:float,y:float,z:float)->float:
 return sin(x)*cos(y)+sin(y)*cos(z)+sin(z)*cos(x)
def channel_at(point:tuple[float,float,float],delta:float=0.15)->str:
 if len(point)!=3 or delta<0:raise ValueError("invalid_gyroid_point_or_band")
 value=gyroid_level(*point)
 if value>delta:return "authority"
 if value< -delta:return "evidence"
 return "execution"
@dataclass(frozen=True)
class Cell:
 cell_id:str
 point:tuple[float,float,float]
 scale:int
 parent_id:str|None=None
 state:str="healthy"
 gate_version:str="1"
 coordinator_version:str="1"
 verifier_version:str="1"
 load:float=0.0
 capacity:float=1.0
 role:str="component"
 @property
 def channel(self):return channel_at(self.point)
class GyroidTopology:
 def __init__(self,cells:list[Cell],edges:list[tuple[str,str]],delta:float=0.15):
  self.cells={c.cell_id:c for c in cells};self.edges={k:set() for k in self.cells};self.delta=delta
  if len(self.cells)!=len(cells):raise ValueError("duplicate_cell_id")
  for a,b in edges:
   if a not in self.cells or b not in self.cells:raise ValueError("edge_unknown_cell")
   self.edges[a].add(b);self.edges[b].add(a)
 def route(self,start:str,target:str,gate:Callable[[Cell,Cell],int])->tuple[Decision,tuple[str,...],str]:
  try:return self._route(start,target,gate)
  except Exception:return Decision.ABSTAIN,(),"topology_error_fail_closed"
 def _route(self,start:str,target:str,gate:Callable[[Cell,Cell],int])->tuple[Decision,tuple[str,...],str]:
  if start not in self.cells or target not in self.cells:return Decision.ABSTAIN,(),"unknown_cell"
  queue=deque([(start,(start,))]);seen={start};saw_abstain=False;saw_deny=False
  while queue:
   current,path=queue.popleft();cell=self.cells[current]
   if cell.state=="byzantine":return Decision.DENY,(),"byzantine_cell"
   if cell.state!="healthy":saw_abstain=True;continue
   current_load=_load_ratio(cell)
   if current_load is None or current_load>=1:
    saw_abstain=True;continue
   if current==target:return Decision.ALLOW,path,"route_verified"
   neighbors=sorted(self.edges[current],key=lambda n:(_load_ratio(self.cells[n]) if _load_ratio(self.cells[n]) is not None else float("inf"),n))
   for nxt in neighbors:
    if nxt in seen:continue
    other=self.cells[nxt]
    if other.state=="byzantine":saw_deny=True;continue
    if other.state!="healthy":saw_abstain=True;continue
    other_load=_load_ratio(other)
    if other_load is None or other_load>=1:
     saw_abstain=True;continue
    if channel_at(cell.point,self.delta)!=channel_at(other.point,self.delta):
     try:decision=gate(cell,other)
     except Exception:decision=Decision.ABSTAIN
     if type(decision) not in (int,Decision) or int(decision) not in (-1,0,1):decision=Decision.ABSTAIN
     if int(decision)==-1:saw_deny=True;continue
     if int(decision)==0:saw_abstain=True;continue
    seen.add(nxt);queue.append((nxt,path+(nxt,)))
  if saw_deny:return Decision.DENY,(),"verified_boundary_denial_or_byzantine_cell"
  if saw_abstain:return Decision.ABSTAIN,(),"partition_conflict_or_unavailable_cell"
  return Decision.ABSTAIN,(),"no_verified_route"
 def metrics(self,root:str)->dict:
  if root not in self.cells:return {"valid":False}
  reachable=set();q=deque([root])
  while q:
   n=q.popleft()
   if n in reachable:continue
   reachable.add(n);q.extend(self.edges[n]-reachable)
  nodes=len(self.cells);diversity=sum(1 for n in self.edges[root] if self.cells[n].state=="healthy")
  ratios=[ratio for c in self.cells.values() if (ratio:=_load_ratio(c)) is not None]
  diversity=max((self.independent_path_diversity(root,target) for target in reachable if target!=root),default=0)
  return {"valid":True,"nodes":nodes,"edges":sum(map(len,self.edges.values()))//2,"reachable_from_root":len(reachable),"connectivity_ratio":len(reachable)/nodes,"root_path_diversity":diversity,"mean_load_ratio":sum(ratios)/len(ratios) if ratios else None,"max_load_ratio":max(ratios) if ratios else None}
 def independent_path_diversity(self,source:str,target:str)->int:
  """Maximum count of internally vertex-disjoint healthy paths (small graph reference)."""
  try:
   if source not in self.cells or target not in self.cells or source==target:return 0
   healthy={k for k,c in self.cells.items() if c.state=="healthy" and _load_ratio(c) is not None and _load_ratio(c)<1}
   if source not in healthy or target not in healthy:return 0
   residual={}
   def add(u,v,capacity):
    residual.setdefault(u,{})[v]=capacity;residual.setdefault(v,{}).setdefault(u,0)
   infinity=max(1,len(healthy))
   for node in healthy:
    allowed_internal=self.cells[node].role in ("verifier","independent_verifier")
    capacity=infinity if node in (source,target) else (1 if allowed_internal else 0)
    add(node+":in",node+":out",capacity)
   for u in healthy:
    for v in self.edges[u]:
     if v in healthy and u<v and not ((u==source and v==target) or (v==source and u==target)):
      add(u+":out",v+":in",1);add(v+":out",u+":in",1)
   start=source+":in";sink=target+":out";flow=0
   while True:
    parent={start:None};queue=deque([start])
    while queue and sink not in parent:
     u=queue.popleft()
     for v,capacity in residual.get(u,{}).items():
      if capacity>0 and v not in parent:parent[v]=u;queue.append(v)
    if sink not in parent:break
    amount=infinity;v=sink
    while parent[v] is not None:amount=min(amount,residual[parent[v]][v]);v=parent[v]
    v=sink
    while parent[v] is not None:
     u=parent[v];residual[u][v]-=amount;residual[v][u]=residual[v].get(u,0)+amount;v=u
    flow+=amount
   return flow
  except Exception:return 0
 def blast_radius(self,compromised:str,radius:int=1)->set[str]:
  if compromised not in self.cells:return set()
  found={compromised};front={compromised}
  for _ in range(max(0,radius)):front={n for x in front for n in self.edges[x]}-found;found|=front
  return found
def validate_recursive_cells(cells:list[Cell])->Decision:
 try:
  by_id={c.cell_id:c for c in cells}
  if len(by_id)!=len(cells):return Decision.DENY
  if not cells:return Decision.ABSTAIN
  for c in cells:
   if c.parent_id is not None and c.parent_id not in by_id:return Decision.ABSTAIN
  roots=[c for c in cells if c.parent_id is None]
  if len(roots)!=1:return Decision.DENY
  for c in cells:
   if c.state=="byzantine":return Decision.DENY
   if c.state!="healthy":return Decision.ABSTAIN
   if not c.cell_id or not all((c.gate_version,c.coordinator_version,c.verifier_version)):return Decision.ABSTAIN
   if c.parent_id is not None:
    parent=by_id.get(c.parent_id)
    if parent is None:return Decision.ABSTAIN
    if c.scale!=parent.scale+1:return Decision.DENY
    if (c.gate_version,c.coordinator_version,c.verifier_version)!=(parent.gate_version,parent.coordinator_version,parent.verifier_version):return Decision.ABSTAIN
  for c in cells:
   seen=set();cursor=c
   while cursor.parent_id is not None:
    if cursor.cell_id in seen:return Decision.DENY
    seen.add(cursor.cell_id);cursor=by_id.get(cursor.parent_id)
    if cursor is None:return Decision.ABSTAIN
  return Decision.ALLOW
 except Exception:return Decision.ABSTAIN

def self_similar_children(parent:Cell,child_offsets:list[tuple[float,float,float]],contraction:float=0.5)->list[Cell]:
 """Instantiate child cells with geometrically contracting offsets and identical contracts."""
 if not 0.0<contraction<1.0:raise ValueError("contraction_must_be_between_zero_and_one")
 children=[]
 for index,offset in enumerate(child_offsets):
  if len(offset)!=3:raise ValueError("child_offset_must_be_3d")
  factor=contraction**(parent.scale+1)
  point=tuple(parent.point[i]+offset[i]*factor for i in range(3))
  children.append(Cell(parent.cell_id+":"+str(index),point,parent.scale+1,parent.cell_id,
   parent.state,parent.gate_version,parent.coordinator_version,parent.verifier_version,parent.load,parent.capacity,parent.role))
 return children
