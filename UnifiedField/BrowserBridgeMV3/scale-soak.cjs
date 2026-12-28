'use strict';
const{WorkerFleet}=require('./fleet.cjs');
const n=Math.min(10000,Math.max(1,Number(process.argv[2]||10000)));
let now=Date.now();const f=new WorkerFleet({clock:()=>now,leaseMs:30000});
const start=process.hrtime.bigint();for(let i=0;i<n;i++)f.registerOnline('soak-'+i,['cpu','io']);
const registrationMs=Number(process.hrtime.bigint()-start)/1e6;
const hbStart=process.hrtime.bigint();for(let i=0;i<n;i++)f.heartbeatOnline('soak-'+i);
const heartbeatMs=Number(process.hrtime.bigint()-hbStart)/1e6;
const memory=process.memoryUsage();process.stdout.write(JSON.stringify({schema:'heavenzfire.online-fleet-soak.v1',population:'logical remote registrations; not local processes or resident Chrome workers',requested:n,metrics:f.metrics(),registrationMs,heartbeatMs,memory:{rss:memory.rss,heapUsed:memory.heapUsed}},null,2)+'\n');
