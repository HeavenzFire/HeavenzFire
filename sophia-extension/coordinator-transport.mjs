/* Local MessagePort protocol. No fetch, sockets, telemetry, or remote endpoint. */
export const ALLOW=1,ABSTAIN=0,DENY=-1;
export async function requestCoordinatorDecision(port,request,verifyResponse,timeoutMs=3000){
 try{
  if(!port||typeof port.postMessage!=="function"||typeof port.addEventListener!=="function"||
     !request||typeof request.request_id!=="string"||!request.request_id||
     typeof request.nonce!=="string"||!request.nonce||!Number.isSafeInteger(request.sequence)||request.sequence<1)
   return {decision:ABSTAIN,reason:"invalid_local_transport_request"};
  return await new Promise(resolve=>{
   let settled=false;
   const finish=value=>{if(settled)return;settled=true;clearTimeout(timer);port.removeEventListener?.("message",onMessage);resolve(value);};
   const timer=setTimeout(()=>finish({decision:ABSTAIN,reason:"coordinator_transport_timeout"}),Math.max(1,timeoutMs));
   const onMessage=async event=>{
    const response=event?.data;
    if(!response||response.request_id!==request.request_id)return;
    try{
     if(await verifyResponse(response,request)!==true){finish({decision:ABSTAIN,reason:"coordinator_response_unverified"});return;}
     if(!Number.isSafeInteger(response.decision)||![-1,0,1].includes(response.decision)){
      finish({decision:ABSTAIN,reason:"coordinator_ternary_value_malformed"});return;
     }
     finish({decision:response.decision,reason:"verified_local_coordinator_response",evidence_sha256:response.evidence_sha256});
    }catch{finish({decision:ABSTAIN,reason:"coordinator_verification_error"});}
   };
   port.addEventListener("message",onMessage);port.start?.();
   try{port.postMessage({type:"HF_COORDINATOR_REQUEST",...request});}
   catch{finish({decision:ABSTAIN,reason:"coordinator_transport_error"});}
  });
 }catch{return {decision:ABSTAIN,reason:"coordinator_transport_fail_closed"};}
}
