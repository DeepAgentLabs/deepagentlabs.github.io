const TITLE = 'DeepAgentLabs 1M Downloads Community Badge';
const SITE = 'https://deepagentlabs.io';
const IMAGE = `${SITE}/assets/img/DeepAgentLabs%201M%20Downloads%20Badge.png`;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const encoder = new TextEncoder();
const escapeHtml = (s) => s.replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const hex = bytes => [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, '0')).join('');
async function digest(s) { return hex(await crypto.subtle.digest('SHA-256', encoder.encode(s))); }
async function equal(a, b) { return (await digest(a)) === (await digest(b)); }
export function createHandler(env, request = fetch, now = Date.now) {
  async function db(path, options = {}) {
    const response = await request(`${env('SUPABASE_URL')}/rest/v1/${path}`, {
      ...options, headers: {apikey: env('SUPABASE_SERVICE_ROLE_KEY'), Authorization: `Bearer ${env('SUPABASE_SERVICE_ROLE_KEY')}`, 'Content-Type':'application/json', ...options.headers}
    });
    if (!response.ok) throw new Error('Database request failed');
    return response.status === 204 ? null : response.json();
  }
  async function allowed(bucket, max, seconds) {
    return db('rpc/badge_take_rate_limit', {method:'POST', body:JSON.stringify({bucket_key:bucket, max_hits:max, window_seconds:seconds})});
  }
  async function sign(payload) {
    const key = await crypto.subtle.importKey('raw', encoder.encode(env('BADGE_SESSION_SECRET') || env('SUPABASE_SERVICE_ROLE_KEY')), {name:'HMAC', hash:'SHA-256'}, false, ['sign']);
    return hex(await crypto.subtle.sign('HMAC', key, encoder.encode(payload)));
  }
  async function admin(req) {
    const token = (req.headers.get('Authorization') || '').replace(/^Bearer /, '');
    const [expires, signature, extra] = token.split('.');
    return !extra && /^\d+$/.test(expires || '') && Number(expires) > now() && Number(expires) <= now() + 3600000 && await equal(signature || '', await sign(expires));
  }
  return async req => {
    const origin = req.headers.get('Origin');
    const permitted = [SITE, 'http://localhost:8000', 'http://127.0.0.1:8000'];
    const headers = {'Content-Type':'application/json', 'Cache-Control':'no-store', 'Vary':'Origin', 'X-Content-Type-Options':'nosniff'};
    if (permitted.includes(origin)) headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Allow-Headers'] = 'authorization, content-type';
    headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS';
    const json = (body, status = 200) => new Response(JSON.stringify(body), {status, headers});
    if (origin && !permitted.includes(origin)) return json({error:'Origin not allowed.'}, 403);
    if (req.method === 'OPTIONS') return new Response(null, {status:204, headers});
    try {
      const url = new URL(req.url);
      if (req.method === 'GET') {
        const id = url.searchParams.get('id');
        if (!UUID.test(id || '')) return json({error:'Credential not found.'}, 404);
        const rows = await db(`badge_credentials?id=eq.${id}&select=id,recipient_name,badge_type,issued_at,revoked_at`);
        if (!rows.length) return json({error:'Credential not found.'}, 404);
        return json({...rows[0], title:TITLE, image:IMAGE, issuer:'DeepAgentLabs', verification_url:`${SITE}/badges/?id=${id}`});
      }
      if (req.method !== 'POST') return json({error:'Method not allowed.'}, 405);
      const raw = await req.text();
      if (raw.length > 4096) return json({error:'Request too large.'}, 413);
      let body;
      try { body = JSON.parse(raw); } catch { return json({error:'Invalid JSON.'}, 400); }
      if (!body || typeof body !== 'object') return json({error:'Invalid request.'}, 400);
      // Vault is encrypted at rest; its RPC is executable only by service_role.
      const config = (!env('BADGE_ADMIN_PASSWORD') || !env('RESEND_API_KEY'))
        ? await db('rpc/badge_runtime_config', {method:'POST', body:'{}'}) : {};
      const adminPassword = env('BADGE_ADMIN_PASSWORD') || config.badge_admin_password;
      const resendKey = env('RESEND_API_KEY') || config.badge_resend_api_key;
      if (!adminPassword) return json({error:'Admin access has not been configured.'}, 503);
      if (body.action === 'login') {
        const ip = req.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'unknown';
        const bucket = `login:${await digest(ip)}`;
        if (!await allowed(bucket, 10, 900)) return json({error:'Too many attempts. Try again in 15 minutes.'}, 429);
        if (typeof body.password !== 'string' || !await equal(body.password, adminPassword)) return json({error:'Incorrect password.'}, 401);
        const expires = String(now() + 3600000);
        return json({token:`${expires}.${await sign(expires)}`});
      }
      if (!await admin(req)) return json({error:'Please sign in again.'}, 401);
      if (body.action === 'list') {
        return json({credentials:await db('badge_credentials?select=id,recipient_name,recipient_email,issued_at,email_sent_at,revoked_at&order=issued_at.desc&limit=100')});
      }
      if (body.action !== 'issue') return json({error:'Unknown action.'}, 400);
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
      if (!name || name.length > 120 || /[\x00-\x1f]/.test(name) || email.length > 254 || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)) return json({error:'Enter a valid name and email address.'}, 400);
      if (!resendKey) return json({error:'Email delivery is not configured. Set the Resend key in Supabase Vault or Edge Function secrets.'}, 503);
      if (!await allowed('issue', 60, 3600)) return json({error:'Issuing limit reached. Try again later.'}, 429);
      // The unique email/type key prevents duplicate credentials on retries or concurrent requests.
      let rows = await db('badge_credentials?on_conflict=recipient_email,badge_type', {method:'POST', headers:{Prefer:'resolution=ignore-duplicates,return=representation'}, body:JSON.stringify({recipient_name:name, recipient_email:email})});
      if (!rows.length) rows = await db(`badge_credentials?recipient_email=eq.${encodeURIComponent(email)}&badge_type=eq.1m-downloads&select=*`);
      const badge = rows[0];
      const verification = `${SITE}/badges/?id=${badge.id}`;
      if (badge.revoked_at) return json({error:'This credential has been revoked.'}, 409);
      if (badge.recipient_name !== name) return json({error:'A badge already exists for this email under a different name.'}, 409);
      if (badge.email_sent_at) return json({id:badge.id, verification_url:verification, email_status:'sent', existing:true});
      const safeName = escapeHtml(badge.recipient_name);
      let mail;
      try {
        mail = await request('https://api.resend.com/emails', {method:'POST', headers:{Authorization:`Bearer ${resendKey}`, 'Content-Type':'application/json', 'Idempotency-Key':`badge-issued/${badge.id}`}, body:JSON.stringify({
          from:'DeepAgentLabs Badge <no-reply@deepagentlabs.io>', to:[email], subject:`Your ${TITLE}`,
          text:`Hi ${badge.recipient_name},\n\nDeepAgentLabs has issued you the 1M Downloads Community Badge, celebrating our community and 1,000,000+ downloads.\n\nView, verify, and share your badge: ${verification}\n\nYou can share it on LinkedIn or download the image for Instagram. This community recognition is not a professional certification.\n\nDeepAgentLabs\n${SITE}`,
          html:`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Your DeepAgentLabs badge</title></head><body style="margin:0;background:#f4f6f3;font-family:Arial,sans-serif;color:#18251e"><table role="presentation" width="100%"><tr><td align="center" style="padding:32px 16px"><table role="presentation" width="100%" style="max-width:560px;background:white;border-radius:20px"><tr><td style="padding:32px"><p style="font-weight:bold">DeepAgentLabs</p><img src="${IMAGE}" width="240" alt="DeepAgentLabs 1M Downloads community badge" style="display:block;margin:24px auto;max-width:100%"><h1 style="font-size:26px">A milestone worth sharing.</h1><p>Hi ${safeName},</p><p>You’ve been issued the <strong>${TITLE}</strong>, celebrating our community and 1,000,000+ downloads.</p><p style="margin:32px 0"><a href="${verification}" style="background:#c1fa40;color:#152316;padding:16px 22px;border-radius:8px;text-decoration:none;font-weight:bold">View and share your badge</a></p><p>Your unique credential page includes verification, LinkedIn sharing, and a download for Instagram.</p><p style="font-size:13px;color:#526259">Community recognition · Issued by DeepAgentLabs<br>This badge is not a professional certification.</p><hr><p style="font-size:12px">Verification link: <a href="${verification}">${verification}</a></p></td></tr></table></td></tr></table></body></html>`
        })});
      } catch { return json({id:badge.id, verification_url:verification, email_status:'failed', error:'Badge created, but email could not be sent. Submit the same name and email to retry.'}, 502); }
      if (!mail.ok) return json({id:badge.id, verification_url:verification, email_status:'failed', error:'Badge created, but Resend rejected the email. Check domain verification and retry with the same details.'}, 502);
      const sent = await mail.json();
      await db(`badge_credentials?id=eq.${badge.id}`, {method:'PATCH', body:JSON.stringify({email_id:sent.id,email_sent_at:new Date(now()).toISOString()})});
      return json({id:badge.id, verification_url:verification, email_status:'sent'});
    } catch {
      return json({error:'The badge service is temporarily unavailable. Please retry.'}, 503);
    }
  };
}
if (typeof Deno !== 'undefined') Deno.serve(createHandler(key => Deno.env.get(key)));
