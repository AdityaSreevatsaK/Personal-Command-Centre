// Outings: one encrypted record each.
import {OUTINGS_PATH,OUTING_LIMITS,savedOuting} from '../../../../../packages/shared-core/outings';
import {isWithin,pageRecordRoute} from './page-record-route';
export const isOutingsPath=(path:string)=>isWithin(OUTINGS_PATH,path);
export const createOutingsRoute=pageRecordRoute({path:OUTINGS_PATH,kind:'outing',limits:OUTING_LIMITS,decode:savedOuting});
