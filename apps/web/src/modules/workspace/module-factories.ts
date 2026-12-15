// Select only verified capabilities before calling any module factory.
export type ModuleFactories<I extends string,T>=Readonly<Partial<Record<I,(instanceKey:string)=>T>>>;
export function instantiateModules<I extends string,T extends {id:string}>(instanceKey:string,capabilities:readonly I[],factories:ModuleFactories<I,T>,current:()=>boolean):readonly T[]{
 const output:T[]=[];
 try{
  if(!current()||new Set(capabilities).size!==capabilities.length)return [];
  for(const id of capabilities){
   if(!current())return [];
   if(!Object.hasOwn(factories,id))continue;
   const factory=factories[id];if(typeof factory!=='function')return [];
   const module=factory(instanceKey);if(!module||module.id!==id||!current())return [];
   output.push(module);
  }
  return current()?Object.freeze(output):[];
 }catch{return [];}
}
