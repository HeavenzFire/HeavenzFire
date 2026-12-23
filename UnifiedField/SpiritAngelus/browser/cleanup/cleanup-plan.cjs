'use strict';
const TARGETS=Object.freeze({storage:['precise_location_identity','oai-did','mapbox.eventData'],cookies:['_fbp','_rdt_uuid']});
function planCleanup(snapshot){
 const rows=[];
 for(const area of ['localStorage','sessionStorage'])for(const name of TARGETS.storage)if((snapshot[area]||[]).includes(name))rows.push({area,name});
 for(const name of TARGETS.cookies)if((snapshot.cookies||[]).includes(name))rows.push({area:'cookies',name});
 for(const db of snapshot.indexedDB||[])for(const store of db.stores||[])for(const name of TARGETS.storage)if((store.keys||[]).includes(name))rows.push({area:'indexedDB',database:db.name,store:store.name,name});
 const unique=new Map();for(const row of rows)unique.set([row.area,row.database||'',row.store||'',row.name].join('|'),row);
 return{targets:TARGETS,before:[...unique.values()],deleteActions:[...unique.values()].map(x=>({...x,operation:'delete-exact-name-only'}))};
}
function summarizePresence(snapshot){return planCleanup(snapshot).before.map(x=>({area:x.area,name:x.name,present:true}));}
module.exports={TARGETS,planCleanup,summarizePresence};
