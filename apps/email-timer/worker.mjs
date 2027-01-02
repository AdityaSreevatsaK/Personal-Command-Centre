// A small separate Cloudflare Worker that asks the site on time to send the task email.
// Setup: docs/operations/EMAIL-TIMER.md. This one file is pasted into the Cloudflare dashboard.
// It has no fetch handler, so nobody can call it. The site decides what is due and sends each email once.
const ADDRESS = 'https://taiyou-home.pages.dev/api/v1/scheduler/task-digest';

export default {
  async scheduled(_controller, env) {
    const token = env.PCC_TASK_EMAIL_SCHEDULER_TOKEN;
    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) throw new Error('PCC_TASK_EMAIL_TOKEN_INVALID');
    let status = '000';
    try {
      const reply = await fetch(ADDRESS, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'User-Agent': 'taiyou-home-email-timer' },
        // A redirect is a failure: the token must never go to another address.
        redirect: 'manual',
        signal: AbortSignal.timeout(45_000),
      });
      status = reply.status;
    } catch {
      // No answer in time. The original error stays out of the log.
    }
    // Throwing marks the run as failed in Cloudflare. Only the status is logged, never the reply.
    if (status !== 204) throw new Error(`PCC_TASK_EMAIL_HTTP_${status}`);
    console.log('PCC_TASK_EMAIL_OK');
  },
};
