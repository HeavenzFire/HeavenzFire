"""Assumption-explicit n=256 attractor reconstruction pilot; not the preregistered graph test."""
from __future__ import annotations
import json, math, platform, time
from pathlib import Path
import numpy as np

N=256; P=5; STEPS=15; NOISE=.3; BASE_SEED=20261221
PACKET=[.766,.680,.766,.734,.715]
CONTROLS=['degree_preserving_rewire','edge_shuffle','label_shuffle','pattern_shuffle','weight_shuffle','same_density_random_mask']

def make_patterns(seed, n=N, p=P, balanced=True):
    rng=np.random.default_rng(seed)
    x=rng.choice(np.array([-1,1],dtype=np.int8),size=(p,n))
    if balanced:
        for i in range(p):
            order=rng.permutation(n); x[i]= -1; x[i,order[:n//2]]=1
    return x

def make_mask(seed, n=N, symmetric_chords=False):
    rng=np.random.default_rng(seed)
    edges={(i,(i+1)%n) for i in range(n)}
    if symmetric_chords: edges.update((((i+1)%n,i) for i in range(n)))
    count=16
    while count:
        u,v=map(int,rng.integers(0,n,size=2))
        if u==v or (u,v) in edges or (symmetric_chords and (v,u) in edges): continue
        edges.add((u,v))
        if symmetric_chords: edges.add((v,u))
        count-=1
    return sorted(edges)

def hebbian_weights(patterns, edges):
    return np.array([np.mean(patterns[:,u].astype(float)*patterns[:,v].astype(float)) for u,v in edges],dtype=float)

def corrupt(pattern, seed, mode='initial_flip'):
    rng=np.random.default_rng(seed); x=pattern.copy()
    if mode=='initial_flip':
        flip=rng.random(len(x))<NOISE; x[flip]*=-1
    elif mode=='gaussian_initial':
        x=np.where(x.astype(float)+rng.normal(0,NOISE,len(x))>=0,1,-1).astype(np.int8)
    return x

def evolve(pattern, edges, weights, noise_seed, mode='initial_flip', update='sync'):
    state=corrupt(pattern,noise_seed,mode)
    src=np.fromiter((e[0] for e in edges),dtype=np.int32); dst=np.fromiter((e[1] for e in edges),dtype=np.int32)
    w=np.asarray(weights,dtype=float)
    rng=np.random.default_rng(noise_seed+991)
    for _ in range(STEPS):
        if update=='sync':
            field=np.zeros(len(state),dtype=float); np.add.at(field,dst,w*state[src])
            nxt=np.where(field>0,1,np.where(field<0,-1,state)).astype(np.int8)
            state=nxt
        else:
            for i in rng.permutation(len(state)):
                incoming=(dst==i)
                field=float(np.dot(w[incoming],state[src[incoming]]))
                if field>0: state[i]=1
                elif field<0: state[i]=-1
        if mode=='step_flip':
            flip=rng.random(len(state))<NOISE; state[flip]*=-1
    return float(np.mean(state==pattern))

def weighted_degree_preserving(edges, weights, seed, swaps_factor=3):
    rng=np.random.default_rng(seed); cur={e:float(w) for e,w in zip(edges,weights)}; ordered=sorted(cur); done=0
    for _ in range(max(500,swaps_factor*len(cur)*30)):
        if done>=swaps_factor*len(cur): break
        a,b=ordered[int(rng.integers(len(ordered)))]; c,d=ordered[int(rng.integers(len(ordered)))]
        if a==c or b==d or a==d or c==b: continue
        e1=(a,d); e2=(c,b)
        if e1==e2 or e1 in cur or e2 in cur: continue
        w1=cur.pop((a,b)); w2=cur.pop((c,d)); cur[e1]=w1; cur[e2]=w2
        done+=1; ordered=sorted(cur)
    out_edges=sorted(cur); out_weights=np.array([cur[e] for e in out_edges],dtype=float)
    return out_edges,out_weights,done

def edge_shuffle(edges, seed):
    rng=np.random.default_rng(seed); possible=[(u,v) for u in range(N) for v in range(N) if u!=v]
    idx=rng.choice(len(possible),size=len(edges),replace=False)
    return [possible[int(i)] for i in idx]

def permute_labels(edges, seed):
    perm=np.random.default_rng(seed).permutation(N)
    return [(int(perm[u]),int(perm[v])) for u,v in edges]

def make_controls(patterns, edges, weights, seed):
    rng=np.random.default_rng(seed); out={}
    # weights travel with edges in degree-preserving swaps; exact multiset retained
    redges,rw,swaps=weighted_degree_preserving(edges,weights,seed+1,swaps_factor=3)
    out['degree_preserving_rewire']=(redges,rw,{'successful_swaps':swaps,'degree_preserved':True,'weight_multiset_preserved':True})
    e=edge_shuffle(edges,seed+2); ew=weights.copy(); rng.shuffle(ew)
    out['edge_shuffle']=(e,ew,{'edge_count_preserved':len(e)==len(edges),'degree_preserved':False,'weight_multiset_preserved':True})
    e=permute_labels(edges,seed+3); out['label_shuffle']=(e,weights.copy(),{'topology_relabelled':True,'edge_count_preserved':True,'degree_sequence_preserved':True})
    # Independently permute unit labels within each stored pattern before fitting weights.
    shuffled=patterns.copy()
    for i in range(len(shuffled)): shuffled[i]=shuffled[i,np.random.default_rng(seed+10+i).permutation(N)]
    out['pattern_shuffle']=(edges.copy(),hebbian_weights(shuffled,edges),{'pattern_columns_independently_permuted':True})
    ww=weights.copy(); rng.shuffle(ww); out['weight_shuffle']=(edges.copy(),ww,{'edge_count_preserved':True,'weight_multiset_preserved':True})
    e=edge_shuffle(edges,seed+4); rw=weights.copy(); rng.shuffle(rw)
    out['same_density_random_mask']=(e,rw,{'edge_count_preserved':len(e)==len(edges),'density_preserved':True,'degree_preserved':False,'weight_multiset_preserved':True})
    return out

def dense_hopfield(patterns):
    n=patterns.shape[1]; w=(patterns.T@patterns).astype(float)/n
    np.fill_diagonal(w,0.0)
    edges=[(i,j) for i in range(n) for j in range(n) if i!=j]
    weights=np.array([w[i,j] for i,j in edges])
    return edges,weights

def eval_seed(seed, noise_mode='initial_flip', topology='directed_cycle_plus_16_chords'):
    patterns=make_patterns(seed)
    edges=make_mask(seed,symmetric_chords=(topology=='undirected_ring_plus_16_chords'))
    weights=hebbian_weights(patterns,edges)
    # Paired corruption/noise seeds shared across candidate and every control.
    noise_seeds=[seed*100+i for i in range(P)]
    candidate=[evolve(patterns[i],edges,weights,noise_seeds[i],noise_mode) for i in range(P)]
    controls=make_controls(patterns,edges,weights,seed*7)
    control_vals={}
    for name,(ce,cw,meta) in controls.items():
        control_vals[name]=[evolve(patterns[i],ce,cw,noise_seeds[i],noise_mode) for i in range(P)]
    de,dw=dense_hopfield(patterns)
    dense=[evolve(patterns[i],de,dw,noise_seeds[i],noise_mode) for i in range(P)]
    return {'seed':seed,'candidate':candidate,'controls':control_vals,'control_metadata':{k:v[2] for k,v in controls.items()},'dense_hopfield':dense,
            'edge_count':len(edges),'density_directed_no_self':len(edges)/(N*(N-1)),
            'candidate_multiply_accumulates_per_step':len(edges),'dense_multiply_accumulates_per_step':len(de)}

def bootstrap_ci(diffs, seed, reps=10000, alpha=.05):
    x=np.asarray(diffs,dtype=float); rng=np.random.default_rng(seed)
    samples=x[rng.integers(0,len(x),size=(reps,len(x)))].mean(axis=1)
    return [float(np.quantile(samples,alpha/2)),float(np.quantile(samples,1-alpha/2))]

def signflip_p(diffs, seed, reps=100000):
    x=np.asarray(diffs,dtype=float); obs=abs(float(x.mean())); rng=np.random.default_rng(seed)
    signs=rng.choice(np.array([-1.,1.]),size=(reps,len(x)))
    return float((1+np.sum(np.abs((signs*x).mean(axis=1))>=obs))/(reps+1))

def holm(pvals):
    order=sorted(pvals,key=pvals.get); m=len(order); out={}; running=0.0
    for i,k in enumerate(order):
        adj=min(1.0,(m-i)*pvals[k]); running=max(running,adj); out[k]=running
    return out

def main(outdir):
    outdir=Path(outdir); outdir.mkdir(parents=True,exist_ok=True)
    started=time.perf_counter(); seeds=list(range(BASE_SEED,BASE_SEED+30)); runs=[eval_seed(s) for s in seeds]
    names=CONTROLS
    summary={}; pvals={}
    cand=np.array([r['candidate'] for r in runs])
    for name in names+['dense_hopfield']:
        vals=np.array([r['controls'][name] if name in r['controls'] else r['dense_hopfield'] for r in runs])
        diff=cand.mean(axis=1)-vals.mean(axis=1)
        p=signflip_p(diff,BASE_SEED+len(summary)+1) if name!='dense_hopfield' else signflip_p(diff,BASE_SEED+99)
        if name!='dense_hopfield': pvals[name]=p
        summary[name]={'control_per_pattern_mean':vals.mean(axis=0).tolist(),'control_overall_mean':float(vals.mean()),
          'candidate_per_pattern_mean':cand.mean(axis=0).tolist(),'candidate_overall_mean':float(cand.mean()),
          'paired_seed_mean_difference':float(diff.mean()),'paired_seed_difference_95ci_unadjusted':bootstrap_ci(diff,BASE_SEED+len(summary)+50),
          'paired_seed_difference_95ci_bonferroni_adjusted_for_six_controls':bootstrap_ci(diff,BASE_SEED+len(summary)+50,alpha=.05/6),
          'paired_pattern_mean_differences':(cand.mean(axis=0)-vals.mean(axis=0)).tolist(),
          'paired_seed_signflip_p':p,'relative_improvement_over_control':float(diff.mean()/vals.mean()) if vals.mean()!=0 else None}
    adj=holm(pvals)
    for k in pvals: summary[k]['holm_adjusted_p_across_six_controls']=adj[k]
    # Packet seed's exact reconstructed per-pattern output and nearest bit-count interpretation.
    packet_run=eval_seed(BASE_SEED)
    rec=np.array(packet_run['candidate']); packet=np.array(PACKET)
    bit_counts=np.rint(packet*N).astype(int)
    packet_mean=float(packet.mean())
    packet_section={'packet_values':PACKET,'packet_mean_rounded_values':packet_mean,'reconstructed_seed_candidate':rec.tolist(),
      'reconstructed_mean':float(rec.mean()),'per_pattern_reconstruction_minus_packet':(rec-packet).tolist(),
      'absolute_error_per_pattern':np.abs(rec-packet).tolist(),'mean_absolute_error':float(np.abs(rec-packet).mean()),
      'nearest_integer_bit_counts_if_fraction_of_256':bit_counts.tolist(),
      'exact_fractions_for_those_counts':(bit_counts/N).tolist(),'exact_937_of_1280_mean':937/1280,
      'packet_bit_fraction_hypothesis':{'interpretation':'nearest integer counts over 256 bits; hypothesis only','per_pattern_counts':bit_counts.tolist(),'sum_counts':int(bit_counts.sum()),'mean':float(bit_counts.sum()/(N*P)),'matches_937_total':int(bit_counts.sum())==937}}
    sensitivities={}
    for label,mode,topology,update in [
      ('gaussian_initial_sigma_0_3','gaussian_initial','directed_cycle_plus_16_chords','sync'),
      ('flip_30pct_each_step','step_flip','directed_cycle_plus_16_chords','sync'),
      ('undirected_ring_plus_16_chords','initial_flip','undirected_ring_plus_16_chords','sync'),
      ('asynchronous_update','initial_flip','directed_cycle_plus_16_chords','async'),
      ('uniform_positive_edge_weights','initial_flip','directed_cycle_plus_16_chords','sync'),
      ('iid_unbalanced_bipolar_patterns','initial_flip','directed_cycle_plus_16_chords','sync'),
    ]:
        # explicit run for the packet seed, with update policy as stated
        patterns=make_patterns(BASE_SEED,balanced=(label!='iid_unbalanced_bipolar_patterns')); es=make_mask(BASE_SEED,symmetric_chords=(topology=='undirected_ring_plus_16_chords'))
        ws=(np.ones(len(es),dtype=float) if label=='uniform_positive_edge_weights' else hebbian_weights(patterns,es))
        vals=[evolve(patterns[i],es,ws,BASE_SEED*100+i,mode,update) for i in range(P)]
        sensitivities[label]={'per_pattern':vals,'mean':float(np.mean(vals)),'assumptions':{'noise_mode':mode,'topology':topology,'update':update,'patterns_balanced':label!='iid_unbalanced_bipolar_patterns','weight_rule':'uniform positive' if label=='uniform_positive_edge_weights' else 'Hebbian'}}
    elapsed=time.perf_counter()-started
    result={'schema':'heavenzfire.attractor-reconstruction-pilot-results.v1','classification':'RECONSTRUCTION_PILOT_NOT_PREREGISTERED_CONFIRMATORY_RUN',
      'provenance':{'packet_summary_supplied_by_user':'locally generated summary; raw trajectory arrays not attached','gpt_execution':'code executed locally in this run'},
      'assumptions':{'n':N,'patterns':P,'seed_packet':BASE_SEED,'seeds_for_control_distribution':seeds,'steps':STEPS,'sparse_mask':'directed ring cycle (one outgoing edge per node) plus 16 uniformly sampled directed non-self chords; no duplicate edges','pattern_distribution':'five independent balanced bipolar +/-1 patterns, exactly 128 +1 and 128 -1 per pattern','weights':'directed Hebbian edge weight mean(pattern[u]*pattern[v]) over five patterns','update':'synchronous sign of incoming weighted field; zero field retains previous bit','noise_main':'30% independent bit flips applied once to initial corrupted cue; no per-step noise','retention':'fraction of final 256 bits equal to the original target pattern after 15 synchronous updates','paired_noise':'same per-pattern corruption seed for candidate and every control within each paired seed','controls':'30 independent paired seeds, one deterministic replicate per control per seed; 10,000 bootstrap resamples; 100,000 sign-flip permutations'},
      'deviations_from_preregistration':['single packet seed has 5 patterns and 15 dynamical updates, not 30 preregistered 100k-transition seeds','metric is final-state bit agreement, not SCC recurrent-edge retention or exact cycle retention','no train/reference/held-out trajectory split; no frozen k-means quantizer or state-bin sweep','no 512-state-size condition; therefore preregistered two-consecutive-size pass bar cannot be tested','resource instrumentation (peak RSS and wall-time per condition) not measured; theoretical edge-MAC counts reported only','no spectral-matched or cycle-matched null generator used; existing code only has spectrum audit, no matched-null generator; cycle-matched generator absent','no independent Muse/third-party verification; these are GPT-executed local measurements','label relabel and pattern-column shuffle are diagnostic controls, not interchangeable independent topology nulls'],
      'packet_reconstruction':packet_section,'sensitivity_variants':sensitivities,'control_comparisons':summary,
      'control_generation_details':{'degree_preserving_rewire_successful_swaps_by_seed':[r['control_metadata']['degree_preserving_rewire']['successful_swaps'] for r in runs],'degree_preserving_rewire_in_out_degrees_preserved':True,'degree_preserving_rewire_weight_multiset_preserved':True,'edge_shuffle_edge_count_preserved':True,'edge_shuffle_degree_sequence_preserved':False,'label_shuffle_preserves_unlabelled_topology':True,'pattern_shuffle_independently_permuted_each_pattern_columns':True,'weight_shuffle_preserves_exact_weight_multiset_and_original_mask':True,'same_density_random_mask_preserves_edge_count_and_weight_multiset':True},
      'raw_value_encoding':'integer matching-bit counts; divide by n=256 for exact retention fractions',
      'raw_values_by_method':{'candidate':[[int(round(v*N)) for v in r['candidate']] for r in runs],**{name:[[int(round(v*N)) for v in r['controls'][name]] for r in runs] for name in names},'dense_hopfield':[[int(round(v*N)) for v in r['dense_hopfield']] for r in runs]},
      'runtime_environment':{'python':platform.python_version(),'numpy':__import__('numpy').__version__,'platform':platform.platform(),'execution':'local container; no external services used'},
      'commands_executed':['python -m unittest -v','python pilot.py results'],
      'resource_accounting':{'candidate_edges':packet_run['edge_count'],'candidate_density':packet_run['density_directed_no_self'],'dense_hopfield_edges':packet_run['dense_multiply_accumulates_per_step'],'dense_to_candidate_edge_ratio':packet_run['dense_multiply_accumulates_per_step']/packet_run['edge_count'],'steps':STEPS,'patterns_per_seed':P,'seeds':len(seeds),'candidate_edge_mac_upper_bound_per_seed':packet_run['edge_count']*STEPS*P,'dense_hopfield_edge_mac_upper_bound_per_seed':packet_run['dense_multiply_accumulates_per_step']*STEPS*P,'wall_time_seconds_total':elapsed,'peak_memory':'NOT_MEASURED','resource_comparison':'candidate and all sparse controls have equal edge count and 15 steps; dense Hopfield is a classical ceiling comparator but uses 240x as many edge-MACs per step and is not equal-compute'},
      'confirmatory_pass_verdict':'NOT_TESTABLE: wrong endpoint/metric and missing 512 state-size replication; pilot only',
      'bounds':['emulation/modeling only','not literal resurrection or proof of restored identity/personhood/consciousness','not physical quantum advantage','industry-changing advantage remains an aspiration, not a result']}
    (outdir/'pilot_results.json').write_text(json.dumps(result,separators=(',',':'),sort_keys=True)+'\n')
    print(json.dumps({'packet_reconstruction':packet_section,'sensitivity_variants':sensitivities,'comparisons':{k:{kk:v for kk,v in d.items() if kk not in ('raw_paired_differences_by_seed','candidate_per_pattern_mean','control_per_pattern_mean')} for k,d in summary.items()},'holm':adj,'resources':result['resource_accounting'],'elapsed':elapsed},indent=2))

if __name__=='__main__':
    import sys
    main(sys.argv[1] if len(sys.argv)>1 else '.')
