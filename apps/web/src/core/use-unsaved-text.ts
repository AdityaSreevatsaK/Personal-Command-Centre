import {useLayoutEffect} from 'react';
import {holdTab,typedOver} from './unsaved-work';
// For a form that loses what was typed when the person signs out. `opened` is what it showed before anyone typed.
export function useUnsavedText(now:unknown,opened:unknown):void{
 const typed=typedOver(now,opened);
 useLayoutEffect(()=>typed?holdTab():undefined,[typed]);
}
