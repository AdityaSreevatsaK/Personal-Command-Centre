type Group<T>=Readonly<{total:number;items:readonly T[]}>;
// One plain sentence for the banner. Null data stays null: totals are never assumed.
export function prioritySentence(data:Readonly<{overdue:Readonly<{total:number}>;today:Readonly<{total:number}>}>|null):string|null{
 if(data===null)return null;
 const today=data.today.total,overdue=data.overdue.total;
 if(today===0)return overdue===0?'Nothing due today.':overdue+' overdue, nothing else due today.';
 return today+' due today'+(overdue===0?'.':' and '+overdue+' overdue.');
}
// Input is the already verified bounded overview response, not a new read.
export function todayPrioritySummary<T>(data:Readonly<{overdue:Group<T>;today:Group<T>}>|null,shown=5){
 if(data===null)return null;
 const items=[...data.overdue.items,...data.today.items].slice(0,shown);
 return {overdue:data.overdue.total,today:data.today.total,items,hidden:data.overdue.total+data.today.total-items.length};
}
