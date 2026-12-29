'use strict';
const {SpiritRegistry}=require('./capabilities.cjs');
function createDefaultRegistry(){
 const r=new SpiritRegistry();
 const capabilities=[
  {id:'browser-read',description:'Navigate and inspect pages without submitting transactions',permissionTier:'read',actions:['browser.navigate','browser.extract','browser.capture']},
  {id:'browser-prepare',description:'Prepare browser forms and checkout drafts without committing',permissionTier:'prepare',actions:['browser.fill-form','browser.prepare-checkout']},
  {id:'browser-commit',description:'Submit login or checkout only with an explicit approval receipt',permissionTier:'commit-with-approval',actions:['browser.login.submit','browser.checkout.submit']},
  {id:'file-read',description:'Read files inside an explicitly authorized workspace',permissionTier:'read',actions:['file.list','file.read']},
  {id:'file-prepare',description:'Stage file changes for review; no destructive write by default',permissionTier:'prepare',actions:['file.stage-write']},
  {id:'memory-context-read',description:'Retrieve authorized memory and context',permissionTier:'read',actions:['memory.retrieve','context.load']},
  {id:'memory-context-prepare',description:'Prepare memory/context updates for approval',permissionTier:'prepare',actions:['memory.propose-update']},
  {id:'planning-reporting',description:'Create plans, summaries and evidence reports',permissionTier:'prepare',actions:['plan.create','report.generate']},
  {id:'specialist-delegation',description:'Delegate bounded work through typed specialist contracts',permissionTier:'prepare',actions:['specialist.delegate']},
  {id:'approval-commit',description:'Commit an explicitly approved action',permissionTier:'commit-with-approval',actions:['approval.commit']},
  {id:'forbidden-operations',description:'Actions that the runtime never authorizes',permissionTier:'forbidden',actions:['browser.challenge-bypass','filesystem.delete','git.force-push','external.spend','external.contact','public.post']}
 ];
 for(const c of capabilities)r.registerCapability(c);
 const contracts=[
  {id:'login-contract',specialist:'identity-specialist',kind:'login',inputs:['credential-reference'],outputs:['session-reference'],permissionTier:'commit-with-approval'},
  {id:'checkout-contract',specialist:'commerce-specialist',kind:'checkout',inputs:['cart-reference'],outputs:['transaction-reference'],permissionTier:'commit-with-approval'},
  {id:'bot-challenge-contract',specialist:'human-approval-specialist',kind:'bot-challenge',inputs:['challenge-reference'],outputs:['human-approval-reference'],permissionTier:'forbidden'},
  {id:'file-operation-contract',specialist:'workspace-specialist',kind:'file-operation',inputs:['workspace-reference','operation-spec'],outputs:['file-change-receipt'],permissionTier:'prepare'},
  {id:'research-contract',specialist:'research-specialist',kind:'research',inputs:['query','source-scope'],outputs:['evidence-set'],permissionTier:'prepare'}
 ];
 for(const c of contracts)r.registerContract(c);
 const integrations=[
  {id:'native-ledger',provider:'HeavenzFire',adapter:'NativeCore.ledger',permissionTier:'prepare',enabled:true},
  {id:'permanent-instance-store',provider:'HeavenzFire',adapter:'SpiritRuntime.permanent-instances',permissionTier:'prepare',enabled:true},
  {id:'native-browser-engine',provider:'HeavenzFire',adapter:'SpiritRuntime.browser',permissionTier:'read',enabled:false},
  {id:'cloudflare-edge',provider:'Cloudflare',adapter:'edge-transport',permissionTier:'read',enabled:false},
  {id:'supabase-ledger-bridge',provider:'Supabase',adapter:'ledger-bridge',permissionTier:'prepare',enabled:false}
 ];
 for(const i of integrations)r.registerIntegration(i);
 return r;
}
module.exports={createDefaultRegistry};
