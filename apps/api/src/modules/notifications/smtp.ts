// One message to one recipient through Gmail over implicit TLS. The runtime
// verifies the server certificate. Replies are never logged or returned: a
// failure carries only a fixed stage name.
export type SmtpSocket=Readonly<{readable:ReadableStream<Uint8Array>;writable:WritableStream<Uint8Array>;close():Promise<void>}>;
export type SmtpConnect=(address:{hostname:string;port:number},options:{secureTransport:'on'})=>Promise<SmtpSocket>;
// EMAIL_UNCONFIRMED: the message left, so it may have been accepted. Every other stage means it was not.
export type SmtpStage='EMAIL_CONNECT'|'EMAIL_AUTH'|'EMAIL_REJECTED'|'EMAIL_UNCONFIRMED';
export class SmtpError extends Error{
 readonly stage:SmtpStage;
 constructor(stage:SmtpStage){super(stage);this.stage=stage;}
}
// The caller validates the addresses and password, and builds a message with
// CRLF line ends and no line that starts with a dot.
export type SmtpMail=Readonly<{sender:string;password:string;recipient:string;helo:string;message:string}>;

export async function sendMail(connect:SmtpConnect,mail:SmtpMail,timeoutMs=20000):Promise<void>{
 let stage:SmtpStage='EMAIL_CONNECT',finished=false,timer:ReturnType<typeof setTimeout>|undefined;
 // Held in an object, because the compiler does not follow an assignment made inside the session.
 const held:{socket?:SmtpSocket}={};
 const timeout=new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),timeoutMs);});
 const session=async()=>{
  const opened=await connect({hostname:'smtp.gmail.com',port:465},{secureTransport:'on'});
  if(finished){await opened.close();throw Error('late');}
  held.socket=opened;
  const reader=opened.readable.getReader(),writer=opened.writable.getWriter(),decoder=new TextDecoder(),encoder=new TextEncoder();
  let pending='';
  // The last line of a reply has a space after its code; earlier lines have a hyphen.
  async function reply():Promise<number>{
   for(;;){
    const last=/^(\d{3})(?: [^\r\n]*)?\r\n/m.exec(pending);
    if(last){pending=pending.slice(last.index+last[0].length);return Number(last[1]);}
    const {value,done}=await reader.read();
    if(done||pending.length+value.length>8192)throw Error('reply');
    pending+=decoder.decode(value,{stream:true});
   }
  }
  // Nothing is written after a timeout, so an abandoned session cannot still send.
  async function write(text:string){if(finished)throw Error('late');await writer.write(encoder.encode(text));}
  async function step(line:string|null,...accepted:number[]){
   if(line!==null)await write(line+'\r\n');
   if(!accepted.includes(await reply()))throw Error('refused');
  }
  await step(null,220);
  await step('EHLO '+mail.helo,250);
  stage='EMAIL_AUTH';
  await step('AUTH PLAIN '+btoa('\0'+mail.sender+'\0'+mail.password),235);
  stage='EMAIL_REJECTED';
  await step('MAIL FROM:<'+mail.sender+'>',250);
  await step('RCPT TO:<'+mail.recipient+'>',250,251);
  await step('DATA',354);
  stage='EMAIL_UNCONFIRMED';
  await write(mail.message+'\r\n.\r\n');
  const code=await reply();
  if(code!==250){if(code>=400)stage='EMAIL_REJECTED';throw Error('refused');}
  // Already accepted: a failure to say goodbye changes nothing.
  void write('QUIT\r\n').catch(()=>{});
 };
 try{await Promise.race([session(),timeout]);}
 catch{throw new SmtpError(stage);}
 finally{finished=true;clearTimeout(timer);void held.socket?.close().catch(()=>{});}
}
