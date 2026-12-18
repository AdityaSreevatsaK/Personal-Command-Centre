// Fixed shared event predicate for held V2 effects and historical receipts.
// No caller-provided SQL or identifiers. S01 owns the common expression index.
const revision="(CASE WHEN json_valid(e.payload) THEN json_extract(e.payload,'$.revision') ELSE 0 END)";
const source="json_array(t.owner,'intelligence-v2','inventory')";
const historicalRevision="json_extract(v.payload,'$.data.revision')";
const historicalEpoch="json_extract(v.payload,'$.data.epoch')";
const historicalPayload=`json_object('kind','intelligence-v2','operation','REFRESH:intelligence:v2','revision',${historicalRevision})`;
function match(mode:'current'|'historical'):string {
 const current=mode==='current';
 return `(SELECT count(*)=1 AND count(o.epoch)=1 AND min(e.epoch)=${current?'?':historicalEpoch} AND min(e.payload)=${current?'?':historicalPayload} FROM tx_event e LEFT JOIN tx_outbox o ON o.owner=e.owner AND o.epoch=e.epoch AND o.source_key=e.source_key WHERE e.owner=${current?'?':'t.owner'} AND e.source_key=${current?'?':source} AND ${revision}=${current?'?':historicalRevision})`;
}
// Bind order: receipt epoch, canonical event payload, owner, source key, revision.
export const intelligenceV2CurrentEventEvidence=match('current');
export const intelligenceV2HistoricalEventEvidence=match('historical');
// Bind order: owner, source key, next revision, owner, next epoch, owner, next epoch.
// Reject a pre-existing event for the next revision even without its outbox.
export const intelligenceV2NextEventAbsent=`(NOT EXISTS(SELECT 1 FROM tx_event e WHERE e.owner=? AND e.source_key=? AND ${revision}=?) AND NOT EXISTS(SELECT 1 FROM tx_event WHERE owner=? AND epoch=?) AND NOT EXISTS(SELECT 1 FROM tx_outbox WHERE owner=? AND epoch=?))`;
