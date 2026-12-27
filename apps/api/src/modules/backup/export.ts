// The whole database as one JSON text. SQLite writes each row as JSON itself, so
// integers keep every digit and the Worker spends little CPU time on it.
import type {AdmissionDatabase} from '../../core/productivity-admission';
type SchemaRow=Readonly<{type:string;name:string;sql:string;columns:string}>;
// Sign-in state and public headlines: the tables are kept, their rows are not.
// Restored sessions would be a risk, and headlines are fetched again.
export const EMPTIED_TABLES:ReadonlySet<string>=new Set(['auth_login','auth_session','pcc_public_news_cache','pcc_public_news_cache_next','pcc_public_news_cache_4h']);
const SCHEMA="SELECT s.type,s.name,s.sql,(SELECT json_group_array(c.name) FROM pragma_table_info(s.name) c) AS columns FROM sqlite_schema s WHERE s.sql IS NOT NULL AND substr(s.name,1,7)<>'sqlite_' AND substr(s.name,1,4)<>'_cf_' ORDER BY s.name";
// The app cannot work without its row here, so an empty one means lost data, not a new site.
// Saving that as a good backup would slowly push out the real ones.
const NEVER_EMPTY='app_owner_scope';
const failed=()=>Error('BACKUP_EXPORT');
const plainName=(x:unknown):x is string=>typeof x==='string'&&/^[A-Za-z0-9_]{1,128}$/.test(x);
function columnsOf(row:SchemaRow):readonly string[]{
 const columns:unknown=JSON.parse(row.columns);
 if(!plainName(row.name)||!Array.isArray(columns)||!columns.length||!columns.every(plainName))throw failed();
 return columns;
}
// JSON cannot hold a binary value, and SQLite would turn some short ones into something
// else without an error. A row with one gives NULL here, and that stops the backup.
const rowsOf=(name:string,columns:readonly string[])=>{const list=columns.map(c=>`"${c}"`);return `SELECT CASE WHEN 'blob' IN(${list.map(c=>`typeof(${c})`).join(',')}) THEN NULL ELSE json_array(${list.join(',')}) END AS r FROM "${name}"`;};
export async function exportDatabase(db:AdmissionDatabase,createdAt:string):Promise<string>{
 const run=async(sql:readonly string[])=>{
  const results=await db.batch(sql.map(text=>db.prepare(text).bind()));
  if(results.length!==sql.length)throw failed();
  return results.map(r=>{if(r.success!==true||!Array.isArray(r.results))throw failed();return r.results;});
 };
 const [found]=await run([SCHEMA]),schema=found as SchemaRow[];
 const tables=schema.filter(row=>row.type==='table').map(row=>({name:row.name,columns:columnsOf(row)})),filled=tables.filter(table=>!EMPTIED_TABLES.has(table.name));
 if(!filled.length)throw failed();
 // One batch is one transaction, so all tables show the same moment. The schema is
 // read again inside it, because a migration could have run since the first read.
 const [again,...contents]=await run([SCHEMA,...filled.map(({name,columns})=>rowsOf(name,columns))]);
 if(JSON.stringify(again)!==JSON.stringify(schema))throw failed();
 const rows=new Map(filled.map(({name},i)=>[name,(contents[i] as Readonly<{r:unknown}>[]).map(({r})=>{if(typeof r!=='string')throw failed();return r;}).join(',')]));
 if(!rows.get(NEVER_EMPTY))throw failed();
 const parts=tables.map(({name,columns})=>`{"name":"${name}","columns":${JSON.stringify(columns)},"rows":[${rows.get(name)??''}]}`);
 return `{"format":"pcc-backup-1","createdAt":${JSON.stringify(createdAt)},"schema":${JSON.stringify(schema.map(({type,name,sql})=>({type,name,sql})))},"tables":[${parts.join(',')}]}`;
}
