// Expenses: one encrypted record for each month, and one for the categories. A deleted record's id can never be
// used again, and the id is the month, so a month is emptied and never deleted.
import {EXPENSE_LIMITS,EXPENSES_PATH,expenseContent,fitsId,holdsCardNumber,type ExpenseContent} from '../../../../../packages/shared-core/expenses';
import {isWithin,pageRecordRoute} from './page-record-route';
export const isExpensesPath=(path:string)=>isWithin(EXPENSES_PATH,path);
const accepts=(id:string,value:unknown)=>{const content=value as ExpenseContent;return fitsId(id,content)&&!holdsCardNumber(content);};
export const createExpensesRoute=pageRecordRoute({path:EXPENSES_PATH,kind:'expense',limits:EXPENSE_LIMITS,decode:expenseContent,accepts,keeps:true});
