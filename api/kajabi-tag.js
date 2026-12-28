// Environment-configured Kajabi relay. Preview is restricted to the staging branch.
const fetch = require('node-fetch');

async function timedFetch(url, options) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

module.exports = async (req, res) => {
  const env = process.env.VERCEL_ENV;
  const preview = env === 'preview' && process.env.VERCEL_GIT_COMMIT_REF === 'kajabi-contractor-staging';
  if (!preview && env !== 'production') return res.status(403).json({ ok: false, error: 'Unavailable' });
  const origins = (process.env.KAJABI_ALLOWED_ORIGINS || '').split(',').map(value => value.trim()).filter(Boolean);
  const origin = req.headers.origin;
  if (!origins.length) return res.status(503).json({ ok: false, error: 'Not configured' });
  if (!origin || !origins.includes(origin)) return res.status(403).json({ ok: false, error: 'Origin not allowed' });
  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Method not allowed' });
  const { email, tag, turnstileToken } = req.body || {};
  const tags = ['contractor', 'diy', 'waitlist-contractor', 'waitlist-diy'];
  if (typeof email !== 'string' || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ||
      !tags.includes(tag) || typeof turnstileToken !== 'string' || !turnstileToken) {
    return res.status(400).json({ ok: false, error: 'Invalid request' });
  }
  const hook = preview ? process.env.ZAPIER_TEST_HOOK_URL : process.env.ZAPIER_PRODUCTION_HOOK_URL;
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!hook || !secret) return res.status(503).json({ ok: false, error: 'Not configured' });
  try {
    const hookUrl = new URL(hook);
    if (hookUrl.protocol !== 'https:' || hookUrl.hostname !== 'hooks.zapier.com') {
      return res.status(503).json({ ok: false, error: 'Not configured' });
    }
    const verification = await timedFetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ secret, response: turnstileToken }).toString()
    });
    const result = await verification.json();
    if (!verification.ok || !result.success || result.hostname !== new URL(origin).hostname) {
      return res.status(403).json({ ok: false, error: 'Verification failed' });
    }
    const response = await timedFetch(hookUrl.toString(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email.trim(), tag })
    });
    if (!response.ok) return res.status(502).json({ ok: false, error: 'Submission unavailable' });
    // This acknowledges hook acceptance, not completed Kajabi delivery.
    return res.status(200).json({ ok: true, accepted: true });
  } catch (error) {
    return res.status(502).json({ ok: false, error: 'Submission unavailable' });
  }
};
