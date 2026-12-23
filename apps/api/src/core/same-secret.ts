// Digests have equal length, so comparing them takes the same time for any guess.
export async function sameSecret(given:string,expected:string):Promise<boolean>{
 const [x,y]=await Promise.all([given,expected].map(async v=>new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(v)))));
 let difference=0;for(let i=0;i<x!.length;i++)difference|=x![i]!^y![i]!;
 return difference===0;
}
