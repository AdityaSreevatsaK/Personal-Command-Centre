// What would be lost by signing out. The browser asks by itself when the tab is closed.
export const unsavedWork=new Set<string>();
export const mayLeave=(ask:(question:string)=>boolean=question=>window.confirm(question))=>unsavedWork.size===0||ask([...unsavedWork].join(' ')+' Sign out and lose it?');
