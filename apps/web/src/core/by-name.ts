// The one alphabetical order for names on screen: capitals and accents make no difference, and 2 comes before 10.
export const byName=(a:string,b:string):number=>a.localeCompare(b,'en',{sensitivity:'base',numeric:true});
