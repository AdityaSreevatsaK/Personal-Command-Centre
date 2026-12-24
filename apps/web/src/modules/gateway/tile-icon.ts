// Tile icons are drawn from the application's own name: no logos and no requests.
export function tileInitials(name:string):string{
 const words=name.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
 return words.slice(0,2).map(word=>Array.from(word)[0]).join('').toLocaleUpperCase()||'?';
}
export function tileHue(name:string):number{
 let hash=0;
 for(const character of name.trim().toLowerCase())hash=(hash*31+character.codePointAt(0)!)%360;
 return hash;
}
