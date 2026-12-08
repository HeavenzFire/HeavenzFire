'use strict';
const {run}=require('./benchmark-parallel.cjs');
if(require.main===module){run().then(result=>{console.log(JSON.stringify(result,null,2));if(!result.allPass)process.exitCode=1;}).catch(error=>{console.error(error.stack||error);process.exitCode=1;});}
module.exports={run};
