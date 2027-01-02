import React from 'react';
import type {Colour} from '../../../../../packages/shared-core/expenses';
const MARKS={
 money:'M7 5h10M7 9.5h10M7 5h3a4.5 4.5 0 0 1 0 9H7l7 6',
 types:'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16M12 4v16M12 9h7M12 15h7',
 parts:'M4 6h16M4 12h11M4 18h6',
 days:'M4 5h16v14H4zM4 10h16M10 10v9'
};
export type MarkName=keyof typeof MARKS;
// The small tinted mark before a title. Decorative: the title says what it is.
export const Mark=({name,colour}:{name:MarkName;colour:Colour})=><span className="ex-tile" data-colour={colour} aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d={MARKS[name]}/></svg></span>;
// Before the name of a day. It turns when the day opens.
export const Chevron=()=><svg className="ex-chevron" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="m9 5 7 7-7 7"/></svg>;
// A change that waits on this device to be sent.
export const Clock=()=><svg className="ex-clock" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>;
