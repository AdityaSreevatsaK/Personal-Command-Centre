// Candidate format for S02's reviewed envelope design. No key custody or server decryption.
export type SealedNote=Readonly<{version:1;keyRef:string;payload:string}>;
export type NoteScope=Readonly<{ownerScope:string;id:string;revision:number}>;
export const MAX_NOTE_BYTES=8192;
export const opaque=(v:unknown):v is string=>typeof v==='string'&&v.length>=1&&v.length<=128&&!/[^A-Za-z0-9_-]/.test(v);
export const positive=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=1;
export const exact=(v:unknown,keys:readonly string[]):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
export function encode(bytes:Uint8Array):string{return btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');}
export function decode(payload:unknown):Uint8Array|null{try{if(typeof payload!=='string'||payload.length<38||payload.length>Math.ceil((MAX_NOTE_BYTES+28)*4/3)||!/^[A-Za-z0-9_-]+$/.test(payload))return null;const raw=atob(payload.replace(/-/g,'+').replace(/_/g,'/')),bytes=Uint8Array.from(raw,c=>c.charCodeAt(0));return bytes.length>28&&bytes.length<=MAX_NOTE_BYTES+28&&encode(bytes)===payload?bytes:null;}catch{return null;}}
export function envelopeBytes(value:unknown):Uint8Array|null{return exact(value,['version','keyRef','payload'])&&value.version===1&&opaque(value.keyRef)?decode(value.payload):null;}
export function aad(scope:NoteScope,keyRef:string):Uint8Array{if(!opaque(scope.ownerScope)||!opaque(scope.id)||!positive(scope.revision)||!opaque(keyRef))throw Error('NOTE_UNAVAILABLE');return new TextEncoder().encode(JSON.stringify(['pcc-note-envelope-v1','note-content',scope.ownerScope,scope.id,scope.revision,keyRef]));}
