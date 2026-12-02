(() => {
  const $ = id => document.getElementById(id);
  let token = sessionStorage.getItem('dal-badge-session') || '';
  const showDashboard = () => { $('dashboard').hidden = !token; $('login-panel').hidden = !!token; };
  const status = (id, message, error = false) => { const el = $(id); el.textContent = message; el.className = `status ${error ? 'error' : 'success'}`; };
  async function api(body) {
    const response = await fetch(window.BADGE_API_URL, {method:'POST',headers:{'Content-Type':'application/json',...(token ? {Authorization:`Bearer ${token}`} : {})},body:JSON.stringify(body)});
    const result = await response.json();
    if (!response.ok) {
      if (response.status === 401 && body.action !== 'login') { token = ''; sessionStorage.removeItem('dal-badge-session'); showDashboard(); }
      const error = new Error(result.error || 'Request failed. Please retry.'); error.result = result; throw error;
    }
    return result;
  }
  function credentialLink(url, label) { const a = document.createElement('a'); a.href = url; a.textContent = label; a.target = '_blank'; a.rel = 'noopener noreferrer'; return a; }
  async function list() {
    try {
      const result = await api({action:'list'}); $('credentials').replaceChildren();
      for (const badge of result.credentials) {
        const tr = document.createElement('tr');
        const person = document.createElement('td'); const name = document.createElement('strong'); name.textContent = badge.recipient_name; const email = document.createElement('div'); email.textContent = badge.recipient_email; person.append(name, email);
        const date = document.createElement('td'); date.textContent = new Date(badge.issued_at).toLocaleDateString();
        const mail = document.createElement('td'); mail.textContent = badge.email_sent_at ? 'Sent' : 'Needs retry';
        const link = document.createElement('td'); link.append(credentialLink(`https://deepagentlabs.io/badges/?id=${badge.id}`, badge.revoked_at ? 'Revoked' : 'View ↗'));
        tr.append(person,date,mail,link); $('credentials').append(tr);
      }
      status('list-status', result.credentials.length ? '' : 'No badges issued yet.');
    } catch(e) { status('list-status', e.message, true); }
  }
  $('login-form').onsubmit = async e => {
    e.preventDefault(); const button = e.target.querySelector('button'); button.disabled = true;
    try { const result = await api({action:'login',password:$('password').value}); token = result.token; sessionStorage.setItem('dal-badge-session',token); $('password').value = ''; status('login-status',''); showDashboard(); await list(); }
    catch(e) { status('login-status',e.message,true); } finally { button.disabled = false; }
  };
  $('issue-form').onsubmit = async e => {
    e.preventDefault(); const button = e.target.querySelector('button'); button.disabled = true; status('issue-status','Creating credential and sending email…');
    try { const result = await api({action:'issue',name:$('name').value,email:$('email').value}); status('issue-status', result.existing ? 'This badge was already issued and emailed. ' : 'Badge issued. Email accepted by Resend. '); $('issue-status').append(credentialLink(result.verification_url,'View credential ↗')); $('issue-form').reset(); await list(); }
    catch(e) { status('issue-status',e.message,true); if(e.result?.verification_url) { $('issue-status').append(' ',credentialLink(e.result.verification_url,'View created credential ↗')); await list(); } }
    finally { button.disabled = false; }
  };
  $('logout').onclick = () => { token = ''; sessionStorage.removeItem('dal-badge-session'); $('credentials').replaceChildren(); $('issue-form').reset(); status('issue-status',''); showDashboard(); };
  $('refresh').onclick = list;
  showDashboard(); if(token) list();
})();
