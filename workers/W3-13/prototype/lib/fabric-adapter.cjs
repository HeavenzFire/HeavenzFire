'use strict';
class FabricAdapter {
  constructor({baseUrl='http://127.0.0.1:11820',timeoutMs=30000,fetchImpl=fetch}={}) {
    const u=new URL(baseUrl);
    if(u.protocol!=='http:'||!['127.0.0.1','localhost','[::1]'].includes(u.hostname)) throw new Error('fabric_endpoint_must_be_loopback_http');
    this.baseUrl=u.origin; this.timeoutMs=timeoutMs; this.fetch=fetchImpl;
  }
  async request(path,method='GET',body) {
    const r=await this.fetch(this.baseUrl+path,{method,headers:{accept:'application/json',...(body?{'content-type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(this.timeoutMs),redirect:'error'});
    const raw=await r.text();let data;try{data=raw?JSON.parse(raw):{};}catch{throw new Error('fabric_invalid_json_http_'+r.status);}
    if(!r.ok)throw new Error('fabric_http_'+r.status+':'+String(data.error?.message||data.error||'request_failed').slice(0,180));
    return data;
  }
  health(){return this.request('/health');}
  models(){return this.request('/v1/models');}
  async chat({model,messages,max_tokens=256,temperature=0.2}) {
    if(typeof model!=='string'||!model.trim()||!Array.isArray(messages)||!messages.length)throw new TypeError('fabric_model_and_messages_required');
    const d=await this.request('/v1/chat/completions','POST',{model,messages,max_tokens,temperature,stream:false});
    const content=d.choices?.[0]?.message?.content;if(typeof content!=='string')throw new Error('fabric_chat_response_invalid');
    return {model:d.model||model,content,usage:d.usage||null,provider:d.heavenzfire?.provider||null};
  }
}
module.exports={FabricAdapter};
