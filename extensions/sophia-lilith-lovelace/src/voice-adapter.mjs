export function voiceStatus(){return{available:false,configured:false,mode:'offline-backend-required',microphone:false};}
export function speakLocally(text){if(typeof text!=='string'||!text.trim())throw new TypeError('EMPTY_SPEECH_TEXT');return{spoken:false,code:'VOICE_BACKEND_NOT_CONFIGURED',chars:Math.min(text.length,8000),microphone:false};}
