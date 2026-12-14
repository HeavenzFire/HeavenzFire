'use strict';
const crypto=require('node:crypto');
class PeerLinkAdapter {
  constructor({baseUrl='http://127.0.0.1:18990',token=process.env.HF_PEERLINK_TOKEN,timeoutMs=30000,pollMs=250,fetchImpl=fetch}={}) {
    const u=new URL(baseUrl),loop=['127.0.0.1','localhost','[::1]'].includes(u.hostname);
    if((!loop&&u.protocol!=='https:')||(loop&&!['http:','https:'].includes(u.protocol))||u.username||u.password||u.search||u.hash||u.pathname!=='/')throw new Error('peerlink_url_must_be_https_or_loopback');
    if(typeof token!=='string'||token.length<32)throw new Error('peerlink_controller_token_required');
    this.baseUrl=u.origin;this.token=token;this.timeoutMs=timeoutMs;this.pollMs=pollMs;this.fetch=fetchImpl;
  }
  async request(route,method='GET',body) {
    const r=await this.fetch(this.baseUrl+route,{method,headers:{authorization:'Bearer '+this.token,accept:'application/json',...(body?{'content-type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(this.timeoutMs),redirect:'error'});
    const d=await r.json().catch(()=>({}));if(!r.ok||d.ok!==true)throw new Error(r.status===401?'peerlink_unauthorized':'peerlink_http_'+r.status);return d;
  }
  async handshake(){const r=await this.fetch(this.baseUrl+'/health',{headers:{accept:'application/json'},signal:AbortSignal.timeout(this.timeoutMs),redirect:'error'});const d=await r.json().catch(()=>({}));if(!r.ok||d.ok!==true||d.service!=='heavenzfire-peerlink-hub')throw new Error('peerlink_health_handshake_failed');return {ok:true,protocol_version:d.protocol_version,peers_online:d.peers_online,queued_tasks:d.queued_tasks};}
  async invoke({agentId='w3-13.1',goal,prompt,model='heavenzfire-unified',maxTokens=256,timeoutMs=120000,taskId='w313-'+crypto.randomUUID()}={}) {
    if(typeof goal!=='string'||!goal.trim())throw new TypeError('peerlink_goal_required');
    const idempotency='w313:'+crypto.randomUUID();
    const messages=[{role:'user',content:typeof prompt==='string'&&prompt.trim()?prompt:goal}];
    await this.request('/v1/tasks','POST',{task:{task_id:taskId,idempotency_key:idempotency,type:'inference.chat',payload:{model,messages,max_tokens:Math.max(1,Math.min(2048,Math.floor(maxTokens))),temperature:0.2}}});
    const end=Date.now()+Math.max(1000,Math.min(timeoutMs,300000));
    while(Date.now()<end){const d=await this.request('/v1/tasks/'+encodeURIComponent(taskId));const t=d.task;if(t.status==='COMPLETED')return {ok:true,agentId,taskId,peerId:t.peer_id||null,result:t.result};if(t.status==='FAILED')throw new Error('peerlink_worker_failed:'+String(t.error||'failed').slice(0,120));if(!['QUEUED','LEASED'].includes(t.status))throw new Error('peerlink_unknown_task_state');await new Promise(r=>setTimeout(r,Math.min(this.pollMs,end-Date.now())));}
    throw new Error('peerlink_task_timeout');
  }
}
module.exports={PeerLinkAdapter};
