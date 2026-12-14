export class LuciferRuntime{
 constructor({router,persona,model=''}){this.router=router;this.persona=persona;this.model=model;}
 async review({question,evidence=[],model=this.model}){
  if(!model||typeof model!=='string')return{status:'UNAVAILABLE',reason:'LUCIFER_MODEL_NOT_CONFIGURED'};
  const bounded=evidence.slice(0,8).map(x=>String(x).slice(0,3000));
  const prompt=['You are Lucifer, a separate local critical-review role. Challenge assumptions; do not impersonate Sophia.','Use only supplied evidence. Separate supported facts, uncertainties, counterarguments, and tests needed.','Do not claim independent verification or external access. If evidence is insufficient, abstain.','Return headings: SUPPORTED, GAPS, COUNTERCHECKS, VERDICT.','Question: '+String(question||'').slice(0,3000),'Evidence:\n'+bounded.map((x,i)=>'['+(i+1)+'] '+x).join('\n')].join('\n\n');
  const lease=this.persona.acquire({persona:'lucifer',taskHash:'review:'+prompt.length});if(!lease.granted)return{status:'BUSY',reason:lease.code};
  let output='';try{for await(const c of this.router.chat({messages:[{role:'user',content:prompt}],local:{model}})){if(c.type==='delta')output+=c.text;if(c.type==='offline')return{status:'OFFLINE',reason:c.text};}
   return{status:output.trim()?'REVIEWED':'ABSTAIN',reviewer:'lucifer-local-model',model,text:output.trim(),independent:false};
  }finally{this.persona.release({persona:'lucifer',sequence:lease.lease.sequence});}
 }
}
