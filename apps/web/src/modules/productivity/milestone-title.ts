type Milestone=Readonly<{id:string;title:string;done:boolean}>;
type MilestoneAction={op:'milestone';id:string;title:string;done:boolean};
// Keep an existing milestone's identity and completion state. Allocate only on creation.
export function milestoneTitleCommand(title:string,existing:Milestone|null,allocate:()=>string):MilestoneAction|null{
 if(typeof title!=='string'||title.length>200||/[\x00-\x1f\x7f]/.test(title)||!title.trim()||existing?.title===title.trim())return null;
 return {op:'milestone',id:existing?existing.id:allocate(),title:title.trim(),done:existing?existing.done:false};
}
