'use strict';

const {spawnSync}=require('node:child_process');
const path=require('node:path');
const MAX_BODY_STATE_BYTES=65_536;
const REPOSITORY_ROOT=path.resolve(__dirname,'..','..','..');
const CLI_PATH=path.join(REPOSITORY_ROOT,'src','azazel','body_state_cli.py');

function validateBodyStatePayload(payload) {
  if(!Buffer.isBuffer(payload))return{ok:false,statusCode:500,error:'validator_payload_must_be_buffer'};
  if(payload.length>MAX_BODY_STATE_BYTES)return{ok:false,statusCode:413,error:'body_state_payload_too_large'};
  const python=process.env.HEAVENZFIRE_PYTHON|| (process.platform==='win32'?'python':'python3');
  const env={...process.env,PYTHONPATH:[path.join(REPOSITORY_ROOT,'src'),process.env.PYTHONPATH].filter(Boolean).join(path.delimiter)};
  const result=spawnSync(python,[CLI_PATH],{input:payload,encoding:'utf8',env,cwd:REPOSITORY_ROOT,timeout:5000,maxBuffer:131072,windowsHide:true});
  if(result.error)return{ok:false,statusCode:503,error:'body_state_validator_unavailable'};
  if(result.signal||result.status===null)return{ok:false,statusCode:503,error:'body_state_validator_failed'};
  let response;
  try{response=JSON.parse(result.stdout||'');}catch{return{ok:false,statusCode:503,error:'body_state_validator_invalid_response'};}
  if(result.status!==0||response.ok!==true)return{ok:false,statusCode:400,error:response.error||'body_state_invalid'};
  return{ok:true,state:response.state};
}

module.exports={validateBodyStatePayload,MAX_BODY_STATE_BYTES};
