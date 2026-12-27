// Runs the short pauses between checks at once, and moves the steady clock on by the same time.
// Longer timers, such as the end of a session, stay real. Returns the pauses that were asked for.
// The clock starts on a whole millisecond, so that adding pauses gives exact sums.
exports.quickWaits=t=>{
 const real=setTimeout,waits=[];let at=Math.ceil(performance.now());
 t.mock.method(performance,'now',()=>at);
 t.mock.method(globalThis,'setTimeout',(run,ms,...rest)=>{if(ms>20000)return real(run,ms,...rest);waits.push(ms);return setImmediate(()=>{at+=ms;run(...rest);});});
 return waits;
};
