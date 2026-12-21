// No arbitrary prompts, endpoints, browsing or tool invocation. Only fixed
// non-personal technical vocabulary, derived locally from admitted public metadata.
export const TOPICS=['language-models','retrieval','reasoning','evaluation','vision','robotics','efficiency','security','learning','other'] as const;
export type Topic=typeof TOPICS[number];
export type TopicRow=Readonly<{i:number;topics:readonly Topic[]}>;
export const MODELS=Object.freeze({
 'groq-oss20':{provider:'groq',model:'openai/gpt-oss-20b'},
 'cf-oss20':{provider:'cloudflare',model:'@cf/openai/gpt-oss-20b'}
} as const);
export type Model=keyof typeof MODELS;
export type ProviderKeys=Readonly<Partial<Record<'groq'|'cloudflare',string>>&{cloudflareAccount?:string}>;
export type ProviderResult={state:'rejected'|'unknown'}|{state:'complete';order:number[];tokens:number};
const enc=new TextEncoder();
const obj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const integer=(x:unknown,min:number,max:number):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=min&&x<=max;
const exact=(v:unknown,ks:readonly string[]):v is Record<string,unknown>=>obj(v)&&Object.keys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k));
export function technicalTopics(title:string):readonly Topic[]{
 const t=title.toLowerCase();const tests:readonly [Topic,RegExp][]=[
 ['language-models',/\b(?:language models?|llms?|transformers?|tokenization|tokenisation)\b/],
 ['retrieval',/\b(?:retrieval|rag|embedding|embeddings|search)\b/],
 ['reasoning',/\b(?:reasoning|planning|agents?|agentic)\b/],
 ['evaluation',/\b(?:evaluation|benchmark|benchmarks|assessment|metrics)\b/],
 ['vision',/\b(?:vision|image|images|multimodal|segmentation)\b/],
 ['robotics',/\b(?:robot|robots|robotics|navigation|control)\b/],
 ['efficiency',/\b(?:efficiency|efficient|compression|quantization|quantisation|latency|inference)\b/],
 ['security',/\b(?:security|privacy|robustness|adversarial|safety)\b/],
 ['learning',/\b(?:learning|training|optimization|optimisation|fine-tuning)\b/]];
 const found=tests.filter(([,rx])=>rx.test(t)).map(([label])=>label).slice(0,4);
 return found.length?found:['other'];
}
export function validatePublicOrder(value:unknown,n:number):number[]|null{
 if(!exact(value,['order'])||!Array.isArray(value.order)||value.order.length!==n||!value.order.every(x=>integer(x,0,n-1))||new Set(value.order).size!==n)return null;
 return [...value.order];
}
export function providerEndpoint(model:Model,keys:ProviderKeys):{url:string;key:string}|null{
 if(!Object.hasOwn(MODELS,model))return null;
 const m=MODELS[model],key=keys[m.provider];
 if(typeof key!=='string'||key.length<1||key.length>512||/[^\x21-\x7e]/.test(key))return null;
 if(m.provider==='groq')return {url:'https://api.groq.com/openai/v1/chat/completions',key};
 const account=keys.cloudflareAccount;
 if(typeof account!=='string'||!/^[a-f0-9]{32}$/i.test(account))return null;
 return {url:'https://api.cloudflare.com/client/v4/accounts/'+account+'/ai/v1/chat/completions',key};
}
function validTopics(v:unknown):v is readonly TopicRow[]{
 return Array.isArray(v)&&v.length>=2&&v.length<=4&&v.every((x,i)=>exact(x,['i','topics'])&&x.i===i&&Array.isArray(x.topics)&&x.topics.length>=1&&x.topics.length<=4&&new Set(x.topics).size===x.topics.length&&x.topics.every(t=>typeof t==='string'&&(TOPICS as readonly string[]).includes(t))&&(!x.topics.includes('other')||x.topics.length===1));
}
// Called only after positive durable reservation, current scope and explicit
// free-only policy. A credential is not proof of billing state.
export async function invokePublicProvider(model:Model,input:readonly TopicRow[],keys:ProviderKeys,signal:AbortSignal,fetcher:typeof fetch):Promise<ProviderResult>{
 try{
  if(!validTopics(input)||signal.aborted)return {state:'unknown'};
  const endpoint=providerEndpoint(model,keys);if(!endpoint)return {state:'unknown'};
  const m=MODELS[model],schema={type:'object',properties:{order:{type:'array',items:{type:'integer'}}},required:['order'],additionalProperties:false};
  const body=JSON.stringify({model:m.model,messages:[{role:'system',content:'Order these public research topic labels by broad technical relevance. Return only JSON object {"order":[indices]} containing each index exactly once. Do not infer facts or people.'},{role:'user',content:JSON.stringify(input)}],temperature:0,reasoning_effort:'low',...(m.provider==='groq'?{max_completion_tokens:256,response_format:{type:'json_schema',json_schema:{name:'rank',strict:true,schema}},service_tier:'on_demand'}:{max_tokens:256,response_format:{type:'json_object'},options:{rejectIfBusy:true}})});
  if(enc.encode(body).length>3072)return {state:'unknown'};
  const r=await fetcher(endpoint.url,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+endpoint.key},body,cache:'no-store',credentials:'omit',redirect:'error',signal});
  if(r.redirected||r.url!==endpoint.url||signal.aborted)return {state:'unknown'};
  if(r.status===429){await r.body?.cancel();return {state:'rejected'};}
  if(r.status!==200||!r.body||r.headers.get('Content-Type')?.split(';')[0]?.trim()!=='application/json'){await r.body?.cancel();return {state:'unknown'};}
  const reader=r.body.getReader(),chunks:Uint8Array[]=[];let size=0;
  try{for(;;){const part=await reader.read();if(part.done)break;size+=part.value.length;if(size>16384||signal.aborted){await reader.cancel();return {state:'unknown'};}chunks.push(part.value);}}finally{reader.releaseLock();}
  const bytes=new Uint8Array(size);let off=0;for(const chunk of chunks){bytes.set(chunk,off);off+=chunk.length;}
  const x:unknown=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
  if(!obj(x)||x.model!==m.model||!Array.isArray(x.choices)||x.choices.length!==1||!obj(x.choices[0])||x.choices[0].finish_reason!=='stop'||!obj(x.choices[0].message)||typeof x.choices[0].message.content!=='string'||x.choices[0].message.content.length>256||!obj(x.usage)||!integer(x.usage.total_tokens,1,4096))return {state:'unknown'};
  const order=validatePublicOrder(JSON.parse(x.choices[0].message.content),input.length);return order?{state:'complete',order,tokens:x.usage.total_tokens}:{state:'unknown'};
 }catch{return {state:'unknown'};}
}
