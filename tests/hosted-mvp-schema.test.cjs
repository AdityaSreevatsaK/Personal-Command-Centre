const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const root=path.resolve(__dirname,'../migrations/hosted-pilot');
test('existing hosted schema plus empty MVP storage preserves auth and never installs authority or records',t=>{
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());db.exec('PRAGMA foreign_keys=ON');
 const load=n=>db.exec(fs.readFileSync(path.join(root,n),'utf8'));
 load('0001_auth.sql');load('0002_scope_preferences.sql');
 const before=db.prepare("SELECT name,sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' ORDER BY name").all();
 load('0003_mvp_read_storage.sql');
 for(const row of before)a.deepEqual(db.prepare('SELECT name,sql FROM sqlite_schema WHERE name=?').get(row.name),row);
 for(const table of ['tx_retention','tx_source','gateway_directory_rows','intelligence_v2_snapshot'])a.equal(db.prepare('SELECT count(*) n FROM '+table).get().n,0);
 a.equal(db.prepare("SELECT count(*) n FROM sqlite_schema WHERE name IN ('tx_authority','tx_attempt','tx_receipt')").get().n,0);
 a.equal(db.prepare('SELECT count(*) n FROM auth_owner_authority').get().n,0);
 a.equal(db.prepare('SELECT count(*) n FROM app_owner_scope').get().n,0);
 a.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
 a.throws(()=>db.prepare("INSERT INTO gateway_directory_rows VALUES('o','l','link','approved','Link',0,1,'missing','https://example.invalid/')").run());
 a.throws(()=>db.prepare("INSERT INTO intelligence_v2_snapshot VALUES('o','r',1,'unknown',?,1,1,1,'{}')").run('a'.repeat(64)));
 a.throws(()=>db.prepare("INSERT INTO tx_source VALUES('bad','o','intelligence-v2','inventory',1,NULL,'{}')").run());
});
