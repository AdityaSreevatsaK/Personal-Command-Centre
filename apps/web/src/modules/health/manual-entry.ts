import {validValue,type Metric,type Summary} from '../../../../api/src/modules/health/domain';
export type NumericMetric=Exclude<Metric,'supplement'>;
// Display units and integer wire values are deliberately separate. These are
// technical storage bounds, not health recommendations.
export const measurementSpec:Readonly<Record<NumericMetric,Readonly<{unit:string;precision:number;min:string;max:string;step:string}>>> = Object.freeze({
 steps:Object.freeze({unit:'steps',precision:0,min:'0',max:'1000000',step:'1'}),
 distanceMm:Object.freeze({unit:'km',precision:6,min:'0',max:'1000',step:'0.000001'}),
 weightG:Object.freeze({unit:'kg',precision:3,min:'0.001',max:'1000',step:'0.001'}),
 waterMl:Object.freeze({unit:'mL',precision:0,min:'0',max:'100000',step:'1'})
});
// Parse decimal input exactly without float rounding, exponent, signs, or silent
// truncation. Invalid drafts never reach the owner-wide write admission port.
export function parseMeasurement(metric:NumericMetric,draft:string):number|null {
 const spec=measurementSpec[metric];if(!spec||typeof draft!=='string'||draft.length>32)return null;
 const match=/^([0-9]+)(?:\.([0-9]+))?$/.exec(draft.trim());if(!match)return null;
 const fraction=match[2]??'';if(fraction.length>spec.precision)return null;
 const value=Number(match[1]+fraction.padEnd(spec.precision,'0'));
 return validValue(metric,value)?value:null;
}
export function hydrationAndSupplement(summary:Summary){
 return summary.days.map(day=>({date:day.date,
  waterMl:typeof day.metrics.waterMl?.value==='number'?day.metrics.waterMl.value:null,
  supplement:typeof day.metrics.supplement?.value==='boolean'?day.metrics.supplement.value:null
 }));
}
