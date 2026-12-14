'use strict';
const {createRouter}=require('./lib/router.cjs');
const app=createRouter();
app.listen().then(a=>process.stdout.write('W3-13.1 listening on http://'+a.address+':'+a.port+'\n')).catch(e=>{process.stderr.write('W3-13.1 startup failed: '+e.message+'\n');process.exitCode=1;});
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,async()=>{await app.close();process.exit(0);});
