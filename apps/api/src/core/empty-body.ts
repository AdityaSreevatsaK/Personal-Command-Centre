// Workerd represents a zero-byte HTTP body (Content-Length: 0) as a non-null
// stream, so `body===null` alone refuses genuine browser requests. Accept only
// EOF without bytes, in a bounded read; refuse real bytes, deceptive lengths and
// stalled streams. Body data is never parsed or returned.
// A browser DELETE carries no Content-Length. When its length is unknown, workerd
// itself adds `Transfer-Encoding: chunked`, so that header does not prove a body.
const READ_LIMIT_MS=1000;
export async function emptyBody(request:Request,signal:AbortSignal=AbortSignal.any([request.signal,AbortSignal.timeout(READ_LIMIT_MS)])):Promise<boolean>{
 const length=request.headers.get('Content-Length'),encoding=request.headers.get('Transfer-Encoding');
 if(signal.aborted||(length!==null&&length!=='0')||(encoding!==null&&encoding.toLowerCase()!=='chunked'))return false;
 if(request.body===null)return true;
 const reader=request.body.getReader(),cancel=()=>{void reader.cancel().catch(()=>{});};
 signal.addEventListener('abort',cancel,{once:true});
 try{
  for(let i=0;i<4;i++){
   if(signal.aborted)return false;
   const n=await reader.read();if(signal.aborted)return false;
   if(n.done)return true;
   if(n.value.byteLength!==0)return false;
  }
  return false;
 }catch{return false;}finally{signal.removeEventListener('abort',cancel);cancel();reader.releaseLock();}
}
