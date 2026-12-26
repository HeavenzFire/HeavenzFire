from time import perf_counter

def timed_call(fn,*args,**kwargs):
    start=perf_counter(); value=fn(*args,**kwargs); return value,perf_counter()-start
