const offers = [
  { id:'sovereign-ai-pilot', family:'Pilot', name:'Sovereign AI Pilot', summary:'A scoped, evidence-led pilot to assess and validate a locally governed AI workflow.', deliverables:['Discovery and current-state inventory','Threat, privacy, and data-flow review','Bounded pilot plan with acceptance criteria','Measured validation report and handoff'] },
  { id:'great-work-reliability-audit', family:'Great Work', name:'Great Work Reliability Audit', summary:'A bounded review of reliability risks, failure modes, and reproducible validation evidence.', deliverables:['Scope and dependency map','Failure-mode and recovery review','Prioritized remediation register','Reproducible test evidence'] },
  { id:'unified-mesh-offline-bridge', family:'Great Work', name:'Unified Mesh Offline Bridge', summary:'A scoped design and integration engagement for user-controlled, offline-capable connectivity.', deliverables:['Environment and threat-boundary assessment','Local-first architecture proposal','Connectivity and recovery test plan','Operator handoff documentation'] },
  { id:'system-resilience-testing', family:'Great Work', name:'System Resilience Testing', summary:'A permissioned test engagement for recovery behavior, bottlenecks, and operational resilience.', deliverables:['Written test scope and safety limits','Controlled fault and load scenarios','Observed latency, error, and recovery measurements','Findings with reproduction steps'] }
];
const selections = new Map();
const offersNode = document.querySelector('#offers');
const linesNode = document.querySelector('#quote-lines');
const totalNode = document.querySelector('#quote-total');
const exportButton = document.querySelector('#export-draft');

function renderOffers(){
  offersNode.replaceChildren(...offers.map((offer)=>{
    const article=document.createElement('article');article.className='offer';
    const family=document.createElement('div');family.className='family';family.textContent=offer.family;
    const title=document.createElement('h3');title.textContent=offer.name;
    const summary=document.createElement('p');summary.textContent=offer.summary;
    const list=document.createElement('ul');for(const item of offer.deliverables){const li=document.createElement('li');li.textContent=item;list.append(li)}
    const price=document.createElement('div');price.className='price';price.textContent='Quote required · Price not approved';
    const button=document.createElement('button');button.type='button';button.className='button';button.textContent='Add to scope';button.addEventListener('click',()=>{const current=selections.get(offer.id)||0;if(current>=99)return;selections.set(offer.id,current+1);renderQuote()});
    article.append(family,title,summary,list,price,button);return article;
  }));
}
function renderQuote(){
  if(!selections.size){linesNode.replaceChildren(Object.assign(document.createElement('p'),{className:'muted',textContent:'Add an offer to prepare a local scope draft.'}));totalNode.textContent='Quote required';exportButton.disabled=true;return}
  linesNode.replaceChildren(...[...selections].map(([id,quantity])=>{
    const offer=offers.find(x=>x.id===id);const row=document.createElement('div');row.className='line';
    const label=document.createElement('span');label.textContent=`${offer.name} × ${quantity}`;
    const remove=document.createElement('button');remove.type='button';remove.textContent='Remove';remove.setAttribute('aria-label',`Remove ${offer.name}`);remove.addEventListener('click',()=>{selections.delete(id);renderQuote()});
    row.append(label,remove);return row;
  }));
  totalNode.textContent='Quote required';exportButton.disabled=false;
}
exportButton.addEventListener('click',()=>{
  if(!selections.size)return;
  const draft={schemaVersion:'hf.quote-draft.v1',createdAt:new Date().toISOString(),status:'DRAFT_NOT_SENT',currency:'USD',items:[...selections].map(([offerId,quantity])=>({offerId,quantity})),pricingStatus:'UNPRICED_REQUIRES_APPROVAL',subtotalCents:null,amountDueCents:null,customerDataCollected:false,transmitted:false,paymentSessionCreated:false,chargeAttempted:false};
  const blob=new Blob([JSON.stringify(draft,null,2)+'\n'],{type:'application/json'});const url=URL.createObjectURL(blob);const anchor=document.createElement('a');anchor.href=url;anchor.download='heavenzfire-quote-draft.json';anchor.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
});
renderOffers();renderQuote();
