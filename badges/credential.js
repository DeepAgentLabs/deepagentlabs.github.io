(async () => {
  const $ = id => document.getElementById(id);
  const id = new URLSearchParams(location.search).get('id');
  const empty = (title, message) => { $('loading').hidden = true; $('empty').hidden = false; $('empty-title').textContent = title; $('empty-message').textContent = message; };
  if (!id) return empty('Verify a community badge.', 'Open the unique link in your badge email to view and share your credential.');
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return empty('Credential not found.', 'This link is invalid. Please check the original badge email.');
  try {
    const response = await fetch(`${window.BADGE_API_URL}?id=${encodeURIComponent(id)}`);
    const badge = await response.json();
    if (!response.ok) return empty(response.status === 404 ? 'Credential not found.' : 'Verification unavailable.', response.status === 404 ? 'We could not find an issued badge at this link. Please check the original email.' : 'Please try again shortly.');
    $('recipient').textContent = badge.recipient_name;
    $('issued-date').textContent = new Date(badge.issued_at).toLocaleDateString(undefined, {year:'numeric',month:'long',day:'numeric',timeZone:'UTC'});
    $('credential-id').textContent = badge.id;
    document.title = `${badge.recipient_name} · DeepAgentLabs Community Badge`;
    if (badge.revoked_at) {
      $('verification-status').textContent = 'Credential revoked';
      $('verification-status').classList.add('invalid');
      $('description').textContent = 'This credential has been revoked by DeepAgentLabs and is no longer valid.';
      $('share-actions').hidden = true;
    }
    const link = badge.verification_url;
    $('linkedin-share').href = `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(link)}`;
    const issued = new Date(badge.issued_at);
    $('linkedin-profile').href = `https://www.linkedin.com/profile/add?${new URLSearchParams({startTask:'CERTIFICATION_NAME',name:'DeepAgentLabs 1M Downloads Milestone Community Badge',organizationName:'DeepAgentLabs',issueYear:String(issued.getUTCFullYear()),issueMonth:String(issued.getUTCMonth()+1),certUrl:link,certId:badge.id})}`;
    $('copy-link').onclick = async () => { try { await navigator.clipboard.writeText(link); $('share-status').textContent = 'Verification link copied.'; } catch { $('share-status').textContent = `Copy this link: ${link}`; } };
    if (navigator.share) { $('native-share').hidden = false; $('native-share').onclick = async () => { try { await navigator.share({title:badge.title,text:`My DeepAgentLabs community badge`,url:link}); } catch (e) { if (e.name !== 'AbortError') $('share-status').textContent = 'Use the copy link or download buttons to share.'; } }; }
    $('loading').hidden = true;
    $('credential').hidden = false;
  } catch { empty('Verification unavailable.', 'We could not reach the badge service. Please try again shortly.'); }
})();
