// STAGING ONLY: do not merge to main.
const fetch = require('node-fetch');

module.exports = async (req, res) => {
  if (process.env.VERCEL_ENV !== 'preview' || process.env.VERCEL_GIT_COMMIT_REF !== 'kajabi-contractor-staging') return res.status(403).json({ ok: false, error: 'Staging only' });
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Method not allowed' });
  const { email, tag, turnstileToken } = req.body || {};
  if (typeof email !== 'string' || !email.trim() || !['contractor', 'diy', 'waitlist'].includes(tag) || !turnstileToken) return res.status(400).json({ ok: false, error: 'Invalid input' });
  if (!process.env.TURNSTILE_SECRET_KEY || !process.env.ZAPIER_TEST_HOOK_URL) return res.status(503).json({ ok: false, error: 'Staging not configured' });
  try {
    const verification = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: new URLSearchParams({ secret: process.env.TURNSTILE_SECRET_KEY, response: turnstileToken }) });
    const result = await verification.json();
    if (!verification.ok || !result.success || result.hostname !== 'solar-calculator-proxy-git-kajabi-c8fe59-peter-biondos-projects.vercel.app') return res.status(403).json({ ok: false, error: 'Verification failed' });
    const hookUrl = new URL(process.env.ZAPIER_TEST_HOOK_URL);
    if (hookUrl.protocol !== 'https:' || hookUrl.hostname !== 'hooks.zapier.com') return res.status(503).json({ ok: false, error: 'Invalid test hook' });
    const hook = await fetch(hookUrl.toString(), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: email.trim(), tag }), redirect: 'error' });
    if (!hook.ok) return res.status(502).json({ ok: false, error: 'Test hook failed' });
    return res.status(200).json({ ok: true });
  } catch (err) {
    return res.status(500).json({ ok: false, error: 'Staging error' });
  }
};
