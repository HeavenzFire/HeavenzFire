import {redactObject} from './redaction.mjs';
const NAME=/^[a-z][a-z0-9._-]{1,63}$/;
function validateSchema(schema,args){
 if(!schema)return;
 if(schema.type==='object'){
  if(!args||typeof args!=='object'||Array.isArray(args))throw new TypeError('TOOL_ARGS_MUST_BE_OBJECT');
  for(const k of schema.required||[])if(!(k in args))throw new TypeError('TOOL_REQUIRED_ARGUMENT_MISSING:'+k);
  for(const[k,r]of Object.entries(schema.properties||{})){if(!(k in args))continue;const v=args[k];
   if(r.type==='string'&&typeof v!=='string'||r.type==='number'&&typeof v!=='number'||r.type==='boolean'&&typeof v!=='boolean')throw new TypeError('TOOL_ARGUMENT_TYPE:'+k);
   if(r.maxLength&&typeof v==='string'&&v.length>r.maxLength)throw new RangeError('TOOL_ARGUMENT_TOO_LONG:'+k);
  }
  if(schema.additionalProperties===false)for(const k of Object.keys(args))if(!(k in (schema.properties||{})))throw new TypeError('TOOL_UNKNOWN_ARGUMENT:'+k);
 }
}
export class ToolRegistry{
 #tools=new Map();constructor({cryptoImpl=crypto}={}){this.crypto=cryptoImpl;}
 register({name,description,inputSchema,execute,requiresApproval=true}){if(!NAME.test(name)||typeof execute!=='function')throw new TypeError('INVALID_TOOL_REGISTRATION');if(this.#tools.has(name))throw new Error('DUPLICATE_TOOL');this.#tools.set(name,{name,description:String(description||'').slice(0,500),inputSchema,execute,requiresApproval});}
 list(){return[...this.#tools.values()].map(({name,description,inputSchema,requiresApproval})=>({name,description,inputSchema,requiresApproval}));}
 async propose(name,args){const tool=this.#tools.get(name);if(!tool)throw new Error('TOOL_NOT_FOUND');validateSchema(tool.inputSchema,args);const safeArgs=redactObject(args),canonical=JSON.stringify({name,args:safeArgs});const digest=await this.crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonical));const proposalHash=[...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,'0')).join('');return{proposalId:this.crypto.randomUUID(),name,args:safeArgs,proposalHash,requiresApproval:tool.requiresApproval,state:'PROPOSED'};}
 async execute(proposal,approval){const tool=this.#tools.get(proposal?.name);if(!tool)throw new Error('TOOL_NOT_FOUND');validateSchema(tool.inputSchema,proposal.args);if(tool.requiresApproval&&(approval?.source!=='sidepanel'||approval?.userInitiated!==true||approval?.proposalHash!==proposal.proposalHash))throw new Error('EXPLICIT_APPROVAL_REQUIRED');const current=await this.propose(proposal.name,proposal.args);if(current.proposalHash!==proposal.proposalHash)throw new Error('PROPOSAL_HASH_MISMATCH');return tool.execute(proposal.args);}
}
