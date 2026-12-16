import type { IntelligenceView } from './upstream/read-service';

// A compact count in the existing home Summary contract, not a combined news/event
// total, complete daily digest, or permission check. Use only after the actual
// request-bound reader succeeds and its final independent authority check holds.
export type BriefingHomeSummary =
  | Readonly<{freshness:Readonly<{status:'fresh'|'stale';observedAt:string}>;coverage:'partial';data:Readonly<{count:number}>}>
  | Readonly<{freshness:Readonly<{status:'unavailable';observedAt:null}>;coverage:'unknown';data:null}>;
const unavailable=():BriefingHomeSummary=>({freshness:{status:'unavailable',observedAt:null},coverage:'unknown',data:null});
export function projectBriefingHomeSummary(view:IntelligenceView|null):BriefingHomeSummary{
  const b=view?.briefing;
  if(!b||b.data===null||b.coverage!=='partial'||b.data.length<1||b.data.length>4)return unavailable();
  return {freshness:{status:b.freshness.status,observedAt:b.freshness.observedAt},coverage:'partial',data:{count:b.data.length}};
}
