# Public form guard (2026-12-16)

Adds one table, `public_form_submissions`, that the portal uses to stop abuse of its public forms that send email:

- **Book a demo**: one request per email every 30 days.
- **Careers**: one application per email every 90 days, covering every role.
- **Password reset** (the portal page and the driver app's `POST /api/v1/drivers/password-reset`): at most 5 codes per email per hour.
- **Every form, per visitor IP**: hourly and daily caps that hold across all Vercel server instances.

It stores only keyed HMAC-SHA256 hashes of the email and IP. It has no RLS policies, so `anon` and `authenticated` users get nothing. Only the portal's service-role client reads and writes it, and the portal deletes rows older than 120 days.

**Before this runs:** the portal works without the table. Its limits fall back to a per-browser cookie and per-instance memory, which is weaker, so apply this before or soon after the portal release.

## Apply (needs explicit approval for production)

| Order | Migration | Notes |
|---|---|---|
| 1 | `20261216000100_public_form_submissions` | new table and indexes; idempotent; no data changes |

```bash
supabase db query --remote --read-only -f database/deploy/20261216_public_form_guard/verify_readonly.sql   # before: table check fails
supabase db query --remote --yes -f supabase/migrations/20261216000100_public_form_submissions.sql
supabase db query --remote --read-only -f database/deploy/20261216_public_form_guard/verify_readonly.sql   # after: 7/7 pass
supabase migration repair --status applied 20261216000100
```

**Rollback:** `database/rollbacks/20261216000100_public_form_submissions.down.sql`. The portal then falls back as described above.
