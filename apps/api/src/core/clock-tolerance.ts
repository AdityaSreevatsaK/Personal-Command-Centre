// The database and the Worker keep separate clocks. A statement that requires the
// database clock to have reached a Worker time would otherwise be refused whenever
// the database runs a millisecond behind. Only that lower bound is widened: every
// session, scope and expiry check still applies unchanged.
export const CLOCK_TOLERANCE_MS=1000;
export const earliestDbTime=(workerMs:number)=>Math.max(0,workerMs-CLOCK_TOLERANCE_MS);
