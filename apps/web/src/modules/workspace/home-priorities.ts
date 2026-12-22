type Group<T>=Readonly<{total:number;items:readonly T[]}>;
// Input is the already verified bounded overview response, not a new read.
export function todayPrioritySummary<T>(data:Readonly<{overdue:Group<T>;today:Group<T>}>|null){
 if(data===null)return null;
 const items=[...data.overdue.items,...data.today.items].slice(0,5);
 return {overdue:data.overdue.total,today:data.today.total,items,hidden:data.overdue.total+data.today.total-items.length};
}
