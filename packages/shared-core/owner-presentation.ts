// Presentation only. A display name never establishes identity, consent or a grant.
export function ownerDisplayName(value:unknown):string|null{
 if(typeof value!=='string'||value.length<1||value.length>40||value!==value.trim()||!/^\p{L}[\p{L}\p{M} .'\u2019-]*$/u.test(value))return null;
 return value;
}
