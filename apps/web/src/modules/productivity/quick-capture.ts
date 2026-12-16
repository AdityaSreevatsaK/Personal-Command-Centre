// Reuse existing guarded client.create; this is form validation, not admission.
export function quickCaptureCommand(title:unknown):{title:string;due:null;priority:'normal';category:null}|null{
 if(typeof title!=='string'||title.length>200||/[\x00-\x1f\x7f]/.test(title)||title.trim().length===0)return null;
 return {title:title.trim(),due:null,priority:'normal',category:null};
}
