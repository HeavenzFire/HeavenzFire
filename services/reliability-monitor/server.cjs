'use strict';
const path=require('node:path'),{createMonitorService}=require('./monitor.cjs');
const host=process.env.HF_MONITOR_HOST||'127.0.0.1',port=Number(process.env.HF_MONITOR_PORT||18795);
if(host!=='127.0.0.1'&&process.env.HF_MONITOR_ALLOW_REMOTE_BIND!=='true'){console.error('Refusing non-loopback bind; remote deployment requires authenticated TLS termination.');process.exit(1);}
const svc=createMonitorService({stateDir:process.env.HF_MONITOR_STATE_DIR||path.join(__dirname,'state')});
const server=svc.createServer();server.listen(port,host,()=>{console.log('HeavenzFire Reliability Monitor listening on '+host+':'+port);svc.startScheduler();});for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>{svc.stopScheduler();server.close(()=>process.exit(0));});
