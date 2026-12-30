import React from 'react';
import {OUTING_LIMITS} from '../../../../../packages/shared-core/outings';
import type {FormErrors,OutingForm} from './outings-model';
// What every part of the outing form is given, and how it shows a problem beside its field.
export type Part=Readonly<{form:OutingForm;errors:FormErrors;set:(change:Partial<OutingForm>)=>void;focus:(id:string)=>void}>;
export const FIRST=OUTING_LIMITS.firstYear+'-01-01',LAST=OUTING_LIMITS.lastYear+'-12-31';
export const Chevron=({className}:{className?:string})=><svg className={className} aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9l6 6 6-6"/></svg>;
export const Problem=({id,errors}:{id:string;errors:FormErrors})=>errors.has(id)?<span className="bill-error" id={id+'-error'}>{errors.get(id)}</span>:null;
