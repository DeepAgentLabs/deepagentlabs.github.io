# DeepAgentLabs badges

The static website lives in `badges/`. The backend is the `badges` Edge Function in the dedicated **DeepAgentLabs Badges** Supabase project (`tubtvdoatbonqaiyahjj`, us-east-1).

## Pages and behavior

- `/badges/admin/`: unlinked admin page, excluded from indexing through a robots meta tag. The shared password is checked by the backend. A signed admin session lasts one hour and is stored in the browser tab's session storage.
- `/badges/?id=<uuid>`: public verification page, including recipient name, issue date, issuer, status, LinkedIn sharing and profile links, image download, and Instagram sharing instructions. A public verification response never includes the recipient email.
- The supplied 1M Downloads badge is used without modification. It represents community recognition.
- LinkedIn receives a generic badge image/title preview from static Open Graph metadata. The recipient name and status are verified when someone opens the link.
- Issuing uses a unique recipient email and badge type. Repeating a successful issue returns the same credential without sending another email. For email failure, submit the same name and email again. Resend also receives a stable idempotency key (Resend retains these for 24 hours).
- Email uses `DeepAgentLabs Badge <no-reply@deepagentlabs.io>`. “Sent” means Resend accepted the message, rather than confirmed inbox delivery.
- Setting a credential's `revoked_at` in the database invalidates it on the verification page and prevents reissuing. There is no public directory of recipients.

## Secrets

The supplied admin password and Resend key are stored in encrypted Supabase Vault entries named `badge_admin_password` and `badge_resend_api_key`. Update these through the project's Vault dashboard. Never add their values to repository files.

The backend's `badge_runtime_config` RPC is executable only by `service_role` and uses security-invoker permissions. The browser has neither table access nor permission to call this RPC. Supabase supplies the Edge Function's service-role key at runtime. Edge Function secrets `BADGE_ADMIN_PASSWORD` and `RESEND_API_KEY` can override Vault entries; optional `BADGE_SESSION_SECRET` overrides the server-side session signing key.

RLS is enabled with no end-user policies intentionally: all database access goes through the backend. Supabase's informational “RLS Enabled No Policy” notice is expected for these server-only tables. Anonymous and authenticated database roles have no direct table privileges.

## Deploy and maintain

The project schema and function have already been deployed. `schema/badges.sql` and `schema/badge-vault.sql` record the applied schema; do not rerun these files against the initialized project. Use new reviewed migrations for subsequent schema changes.

After changing the function, deploy `functions/badges/index.js` to the existing Supabase project using MCP `deploy_edge_function` or the Supabase CLI. Keep gateway JWT verification disabled because the function provides public credential lookup and authenticates its admin operations itself. Database credentials and Vault access must stay server-side.

The frontend points to the deployed function in `badges/config.js`. Publish the website through the repository's existing GitHub Pages workflow. Its staging step excludes backend sources, tests, and `.env` files. No header, footer, sitemap, or navigation link is added for the admin page.

## Verification

Run `node --test tests/badges.test.mjs` from the repository root (Node 22). This runs in GitHub Actions too. Coverage includes password authentication, session tampering, throttling, email input validation, HTML escaping, sender identity, failed-email retry, duplicate prevention, revocation, public data privacy, and Vault configuration.

For a local browser preview, run `python3 -m http.server 8000` from the repository root, then open `http://localhost:8000/badges/admin/`. This uses the live backend. Local origins are accepted only on port 8000. Production accepts `https://deepagentlabs.io`.

An integration test sent one message to Resend's synthetic `delivered@resend.dev` address. The temporary credential was removed afterwards; no real recipient has been issued a badge by these tests.
