import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHandler } from '../supabase/functions/badges/index.js';
const ID = '7d2c57f9-a21d-4f88-afc2-b41d16c557a2';
const fixedTime = 1800000000000;
function setup(overrides = {}) {
  const env = {SUPABASE_URL:'https://db.example', SUPABASE_SERVICE_ROLE_KEY:'service-secret', BADGE_ADMIN_PASSWORD:'test-password', RESEND_API_KEY:'resend-test', ...overrides};
  const state = {rows:[],sent:[],rate:true,failSend:false,vault:{}};
  const handler = createHandler(key => env[key], async (url, options = {}) => {
    if (url === 'https://api.resend.com/emails') { state.sent.push(options); return Response.json(state.failSend ? {error:'domain not verified'} : {id:'mail-1'}, {status:state.failSend ? 403 : 200}); }
    const u = new URL(url);
    assert.equal(options.headers.apikey,'service-secret');
    if (u.pathname.endsWith('/rpc/badge_take_rate_limit')) return Response.json(state.rate);
    if (u.pathname.endsWith('/rpc/badge_runtime_config')) return Response.json(state.vault);
    if (options.method === 'POST') {
      const row = JSON.parse(options.body);
      if (state.rows.some(b => b.recipient_email === row.recipient_email)) return Response.json([]);
      const saved = {id:ID,issued_at:new Date(fixedTime).toISOString(),revoked_at:null,email_sent_at:null,...row}; state.rows.push(saved); return Response.json([saved]);
    }
    if (options.method === 'PATCH') { Object.assign(state.rows[0],JSON.parse(options.body)); return new Response(null,{status:204}); }
    let rows = state.rows.filter(b => !u.searchParams.has('id') || u.searchParams.get('id') === `eq.${b.id}`);
    const select = u.searchParams.get('select');
    if (select && select !== '*') rows = rows.map(b => Object.fromEntries(select.split(',').map(key=>[key,b[key]])));
    return Response.json(rows);
  }, () => fixedTime);
  async function post(body, token) { return handler(new Request('https://api.example/badges', {method:'POST',headers:{'Content-Type':'application/json',...(token ? {Authorization:`Bearer ${token}`} : {})},body:JSON.stringify(body)})); }
  async function login() { const r = await post({action:'login',password:'test-password'}); assert.equal(r.status,200); return (await r.json()).token; }
  return {handler,post,login,state};
}
test('admin rejects incorrect password and applies login throttling',async()=>{const s=setup();assert.equal((await s.post({action:'login',password:'wrong'})).status,401);s.state.rate=false;assert.equal((await s.post({action:'login',password:'test-password'})).status,429);});
test('admin endpoints reject missing and forged sessions',async()=>{const s=setup();assert.equal((await s.post({action:'list'})).status,401);assert.equal((await s.post({action:'issue'},`${fixedTime+1000}.forged`)).status,401);});
test('authenticated issuing sends correct sender and stable verification link',async()=>{const s=setup();const token=await s.login();const r=await s.post({action:'issue',name:'Ada <Lovelace>',email:'ADA@example.com'},token);assert.equal(r.status,200);const mail=JSON.parse(s.state.sent[0].body);assert.equal(mail.from,'DeepAgentLabs Badge <no-reply@deepagentlabs.io>');assert.deepEqual(mail.to,['ada@example.com']);assert.ok(mail.html.includes('Ada &lt;Lovelace&gt;'));assert.ok(mail.text.includes(`/badges/?id=${ID}`));assert.equal(s.state.sent[0].headers['Idempotency-Key'],`badge-issued/${ID}`);});
test('repeated issuing returns existing credential without another email',async()=>{const s=setup();const token=await s.login();const body={action:'issue',name:'Ada',email:'ada@example.com'};await s.post(body,token);const r=await s.post(body,token);assert.equal((await r.json()).existing,true);assert.equal(s.state.sent.length,1);assert.equal(s.state.rows.length,1);});
test('failed email can be retried using same credential and idempotency key',async()=>{const s=setup();const token=await s.login();const body={action:'issue',name:'Ada',email:'ada@example.com'};s.state.failSend=true;const first=await s.post(body,token);assert.equal(first.status,502);assert.equal((await first.json()).id,ID);s.state.failSend=false;assert.equal((await s.post(body,token)).status,200);assert.equal(s.state.rows.length,1);assert.equal(s.state.sent[0].headers['Idempotency-Key'],s.state.sent[1].headers['Idempotency-Key']);});
test('public verification exposes no email or delivery metadata',async()=>{const s=setup();await s.post({action:'issue',name:'Ada',email:'ada@example.com'},await s.login());const r=await s.handler(new Request(`https://api.example/badges?id=${ID}`));assert.equal(r.status,200);const badge=await r.json();assert.equal(badge.recipient_name,'Ada');assert.equal(badge.recipient_email,undefined);assert.equal(badge.email_id,undefined);assert.equal(badge.email_sent_at,undefined);});
test('unissued and invalid IDs fail verification',async()=>{const s=setup();assert.equal((await s.handler(new Request(`https://api.example/badges?id=${ID}`))).status,404);assert.equal((await s.handler(new Request('https://api.example/badges?id=bad'))).status,404);});
test('revoked badge cannot be reissued or emailed',async()=>{const s=setup();const token=await s.login();const body={action:'issue',name:'Ada',email:'ada@example.com'};await s.post(body,token);s.state.rows[0].revoked_at=new Date(fixedTime).toISOString();assert.equal((await s.post(body,token)).status,409);assert.equal(s.state.sent.length,1);});
test('invalid input cannot create records or send email',async()=>{const s=setup();const token=await s.login();for(const data of [{name:'',email:'a@b.co'},{name:'Ada',email:'bad'},{name:'Ada\nInjected',email:'a@b.co'}])assert.equal((await s.post({action:'issue',...data},token)).status,400);assert.equal(s.state.rows.length,0);assert.equal(s.state.sent.length,0);});
test('missing Resend configuration does not create a credential',async()=>{const s=setup({RESEND_API_KEY:''});assert.equal((await s.post({action:'issue',name:'Ada',email:'ada@example.com'},await s.login())).status,503);assert.equal(s.state.rows.length,0);});
test('cross-origin admin requests are blocked',async()=>{const s=setup();const r=await s.handler(new Request('https://api.example/badges',{method:'POST',headers:{Origin:'https://evil.example'},body:'{}'}));assert.equal(r.status,403);});
test('Vault supplies password and sending key when environment overrides are absent',async()=>{const s=setup({BADGE_ADMIN_PASSWORD:'',RESEND_API_KEY:''});s.state.vault={badge_admin_password:'test-password',badge_resend_api_key:'vault-resend-key'};const token=await s.login();const r=await s.post({action:'issue',name:'Ada',email:'ada@example.com'},token);assert.equal(r.status,200);assert.equal(s.state.sent[0].headers.Authorization,'Bearer vault-resend-key');});
