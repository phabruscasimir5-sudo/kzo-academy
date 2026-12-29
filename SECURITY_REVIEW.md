# KZO Academy security review

Review target: branch `security-preview`
Production status: unchanged during this review.

## Confirmed findings

1. The public assistant is a client-side keyword matcher with fixed responses and artificial delay. It does not call an AI model.
2. The Supabase publishable key is present in browser code. This is expected for Supabase browser clients; it is not a secret. Security depends on correct RLS policies and database privileges.
3. The browser Supabase client persists sessions in browser storage. This is not equivalent to an HttpOnly cookie. A static browser-only app cannot set HttpOnly cookies. Moving to an HttpOnly cookie session requires a server-side/BFF or SSR architecture.
4. Both public and admin pages allow inline scripts in their CSP. This weakens XSS protection. Removing unsafe-inline safely requires extracting inline scripts and styles and testing the whole app.
5. Admin UI uses dynamic HTML rendering. Escaping exists in helper functions, but every untrusted database value inserted into innerHTML needs a case-by-case audit.
6. Existing app links point to privacy.html and terms.html, but those pages are not in the repository tree. Their existence in the deployed output needs verification.
7. The admin page uses Supabase Auth and checks the profile role. Database RLS remains the actual authorization boundary; hiding the admin UI is not sufficient.
8. The existing assistant claims to be "IA 24/7" despite using fixed local responses. This wording should be corrected until the server AI endpoint is configured.

## Free preview hardening completed

- Chat messages are now inserted with `textContent`, not `innerHTML`. This prevents message text from being interpreted as HTML.
- The assistant input has a 1,200-character browser limit, matching the server-side validation.
- The chat log now exposes an accessible live region for new messages.
- The assistant label now says beta instead of claiming guaranteed 24/7 AI availability.

These changes are committed only to `security-preview`. They do not deploy the Edge Function, configure an AI provider key, change Supabase, or affect production.

## AI endpoint prepared

The Edge Function source is in `supabase/functions/kzo-assistant/index.ts`.
It keeps the provider key server-side, validates input size, restricts browser origins, limits output length, and avoids returning upstream error details.

Before deployment:
- Set `OPENAI_API_KEY` as a Supabase Edge Function secret. Never put it in HTML, GitHub, or a public Vercel variable.
- Add durable rate limiting and abuse monitoring before opening the endpoint to anonymous traffic. An in-memory counter is not sufficient in an autoscaling edge environment.
- Decide whether the assistant is available to visitors or only signed-in users.
- Test the function in a non-production Supabase environment before wiring it into the live site.

## Items that must not be changed blindly

- SECURITY DEFINER functions, especially `is_admin()`, because existing RLS policies may depend on them.
- Public certificate verification, which may be intentionally public but must return only minimal certificate fields.
- Payment approval and storage policies.
- Session storage architecture, because a cookie migration requires server-side support and CSRF design.

## Recommended next verification

- Inspect all RLS policies and function bodies against actual queries in both HTML files.
- Test cross-user reads and writes for profiles, enrollments, payments, progress, certificates, assignments, submissions, and payment proofs.
- Add durable AI rate limits.
- Review cookie/privacy disclosures against actual analytics and auth storage.
- Run a complete Preview build and browser test before merging.
