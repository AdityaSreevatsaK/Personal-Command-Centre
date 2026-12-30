// Learning corner: one encrypted record for each question.
import {LEARNING_PATH,LEARNING_LIMITS,learningContent} from '../../../../../packages/shared-core/learning';
import {isWithin,pageRecordRoute} from './page-record-route';
export const isLearningPath=(path:string)=>isWithin(LEARNING_PATH,path);
export const createLearningRoute=pageRecordRoute({path:LEARNING_PATH,kind:'learning',limits:LEARNING_LIMITS,decode:learningContent});
