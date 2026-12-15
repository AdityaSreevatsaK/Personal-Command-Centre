// Bounded independent target proof and exact primary reread. No write admission.
export type Target=Readonly<{sourceKey:string;revision:number}>;
export type Proof=Readonly<{bindingKey:string;targets:readonly Target[];allowed:true;observedAtMs:number;validUntilMs:number}>;
const time=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0;
export async function fenceRead<T>(options:Readonly<{
 initial:T;targets:readonly Target[];bindingKey:string;deadline:number;signal:AbortSignal;
 verify:(targets:readonly Target[],signal:AbortSignal)=>Promise<Proof|null>;
 reread:()=>Promise<T|null>;current:()=>Promise<boolean>;clock:()=>number;
}>):Promise<T|null>{
 try{
  const {initial,targets,bindingKey,deadline,clock}=options;
  const captured=JSON.stringify(initial),ordered=JSON.stringify(targets);
  if(!time(deadline)||targets.length>100||new Set(targets.map(t=>t.sourceKey)).size!==targets.length||targets.some(t=>typeof t.sourceKey!=='string'||t.sourceKey.length>2048||!time(t.revision)||t.revision<1)||options.signal.aborted||!await options.current())return null;
  const start=clock();if(!time(start)||start>=deadline)return null;
  const signal=AbortSignal.any([options.signal,AbortSignal.timeout(Math.min(5000,deadline-start))]);
  const proof=await options.verify(structuredClone(targets),signal),observed=clock();
  if(signal.aborted||!proof||Object.keys(proof).length!==5||proof.bindingKey!==bindingKey||proof.allowed!==true||!time(observed)||observed<start||!time(proof.observedAtMs)||proof.observedAtMs<start||proof.observedAtMs>observed||!time(proof.validUntilMs)||proof.validUntilMs<=observed||proof.validUntilMs>deadline||JSON.stringify(proof.targets)!==ordered)return null;
  const until=proof.validUntilMs;
  const after=await options.reread();if(after===null||JSON.stringify(after)!==captured||!await options.current())return null;
  const end=clock();return !signal.aborted&&time(end)&&end>=observed&&end<until?after:null;
 }catch{return null;}
}
