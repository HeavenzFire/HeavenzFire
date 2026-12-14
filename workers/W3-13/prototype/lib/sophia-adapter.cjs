'use strict';
const crypto=require('node:crypto');
class SophiaAdapter {
  constructor({room}={}){if(!room||typeof room.snapshot!=='function'||typeof room.verify!=='function')throw new Error('sophia_room_runtime_required');this.room=room;}
  handshake(){
    const challenge=crypto.randomBytes(24).toString('base64url');
    const snapshot=this.room.snapshot(),ledger=this.room.verify();
    if(snapshot.schema!=='heavenzfire.sophia-room.v1'||snapshot.physicalActuationEnabled!==false||!ledger||ledger.ok===false)throw new Error('sophia_room_handshake_rejected');
    return {ok:true,protocol:'heavenzfire.sophia-room.v1',challenge,challenge_echo:challenge,ledger_events:ledger.count??ledger.events??null,ledger_head:ledger.headHash??ledger.head??null,physical_actuation_enabled:false,transport:'in_process'};
  }
  snapshot(){const s=this.room.snapshot();if(s.physicalActuationEnabled!==false)throw new Error('sophia_physical_actuation_must_remain_disabled');return s;}
}
module.exports={SophiaAdapter};
