import {useEffect,useRef} from 'react';
import {watchDismiss,type DismissReason,type Surface} from './dismiss';
export function useDismiss(isOpen:()=>boolean,surfaces:()=>readonly Surface[],close:(reason:DismissReason)=>void):void{
 const latest=useRef({isOpen,surfaces,close});
 latest.current={isOpen,surfaces,close};
 useEffect(()=>watchDismiss(document,()=>latest.current.isOpen(),()=>latest.current.surfaces(),reason=>latest.current.close(reason)),[]);
}
