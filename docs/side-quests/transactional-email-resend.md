---
title: "Side-Quest: Transactional Email (Resend) & DNS Lockdown"
description: "Send app email (contact forms, password resets, magic links) through Resend on a dedicated subdomain, then lock down the rest of your domain with null SPF and a root DMARC reject policy."
---

# Side-Quest: Transactional Email (Resend) & DNS Lockdown

You do not need transactional email to run a VPS—tackle this side-quest once an app needs to send contact form notifications, password resets, or magic links. Resend's automatic Cloudflare integration gets sending working in a few minutes; the real value of this guide is locking down the rest of your domain so attackers cannot spoof `@jayinspace.com` or its subdomains without breaking Resend's own mail delivery.

This assumes your domain's DNS is already on Cloudflare, as set up in [Phase 1](../self-hosting/vps-setup/phase-one.md).

---

## 1. Connect Resend on a Dedicated Subdomain

Isolate transactional mail on a subdomain (`mail.jayinspace.com`) so automated sending never touches your root domain reputation and leaves `@` free for inbound email forwarding later.

1. Sign up for a free [Resend](https://resend.com/) account.
2. Open **Domains**, add `mail.jayinspace.com`, and click **Connect to Cloudflare** (Cloudflare provisions the required DNS records automatically).
3. Open the **Records** tab in Resend and confirm **DKIM**, **MX**, and **SPF** all show **Verified**.
4. **Skip Resend's DMARC record:** We enforce DMARC manually at the root domain below. If Resend or an earlier setup created a `_dmarc.mail` or `v=DMARC1; p=none;` record in Cloudflare DNS, delete it during Section 2 so it does not override root enforcement.

---

## 2. Lock Down Root & Non-Sending Subdomains in Cloudflare

Keep Resend's sending records untouched, explicitly declare that the root domain sends no mail, and enforce a root DMARC reject policy that inherits across every current and nonexistent subdomain.

### Target Cloudflare DNS Layout

| Record | Type | Name | Content | Purpose |
|---|---|---|---|---|
| **Resend DKIM** *(keep)* | `TXT` | `resend._domainkey.mail` | *(Resend public key)* | Signs outbound mail from `mail.jayinspace.com` |
| **Resend SPF** *(keep)* | `TXT` | `send.mail` | `v=spf1 include:amazonses.com ~all` | Authorizes Resend's envelope/bounce domain |
| **Resend Bounce** *(keep)* | `MX` | `send.mail` | `feedback-smtp.<region>.amazonses.com` | Handles Resend bounces (`Priority: 10`) |
| **Root Null SPF** *(add)* | `TXT` | `@` | `v=spf1 -all` | Declares `jayinspace.com` sends zero mail |
| **Subdomain Null SPF** *(optional)* | `TXT` | `<A-record subdomain>` | `v=spf1 -all` | Extra defense-in-depth on active `A`-record subdomains |
| **Root DMARC** *(add/edit)* | `TXT` | `_dmarc` | `v=DMARC1; p=reject; sp=reject; rua=mailto:<cf-rua>;` | Rejects spoofed mail on root and all unauthenticated subdomains |
| **Root Null MX** *(optional)* | `MX` | `@` | `.` *(Priority: `0`)* | Signals no inbound mail until Email Routing is enabled |

### A. Add Null SPF (`v=spf1 -all`) on the Root Domain

1. In Cloudflare, open `jayinspace.com` → **DNS → Records**.
2. Add a `TXT` record with Name `@`, Content `v=spf1 -all`, TTL `Auto`. *(If an older root SPF record exists, edit it instead of creating a second one—duplicate SPF records invalidate SPF.)*
3. *(Optional)* Repeat `v=spf1 -all` for explicit `A`/`AAAA`-record subdomains that never send mail. Skip `CNAME` or wildcard subdomains—DNS forbids placing a `TXT` record on the same hostname as a `CNAME`, and root DMARC `sp=reject` still blocks spoofing on them.

!!! note "Future Cloudflare Email Routing"
    Leaving `@` at `v=spf1 -all` (and optionally setting a Null MX `.`) will not get in your way later. If you enable Cloudflare Email Routing for inbound aliases, its setup wizard updates the root MX and SPF records automatically.

### B. Enforce Root DMARC (`p=reject; sp=reject`)

Use Cloudflare's free built-in DMARC aggregator so aggregate reports stay in your dashboard rather than exposing a personal email address in public DNS.

1. Open **Email → DMARC Management** in Cloudflare and click **Enable DMARC Management** (this creates a `_dmarc` record containing a Cloudflare `rua=mailto:...` address).
2. Return to **DNS → Records** and **edit** that single `_dmarc` `TXT` record so it enforces rejection across both root and subdomains while keeping Cloudflare's `rua=` address intact:
   ```text
   v=DMARC1; p=reject; sp=reject; rua=mailto:<keep-your-cloudflare-address>;
   ```
3. **Remove any duplicate or monitor-only DMARC records:**
    - Ensure there is **only one** `_dmarc` record on the root domain (remove any leftover `v=DMARC1; p=none;` entry).
    - Delete any subdomain `_dmarc.mail` record so `mail.jayinspace.com` inherits `sp=reject` cleanly from the root instead of staying stuck on `p=none`.

!!! warning "Do Not Add `aspf=s` (Strict SPF Alignment)"
    Resend sends with envelope domain `send.mail.jayinspace.com` and header `From:` domain `mail.jayinspace.com`. That requires the default **relaxed** alignment (`aspf=r`, implied when omitted). Adding `aspf=s` will break Resend SPF alignment.

---

## 3. Verify DNS Propagation (`dig`)

Query Cloudflare's resolver (`1.1.1.1`) directly from your local machine:

```bash
dig @1.1.1.1 +short TXT jayinspace.com
dig @1.1.1.1 +short TXT _dmarc.jayinspace.com
dig @1.1.1.1 +short TXT _dmarc.mail.jayinspace.com
dig @1.1.1.1 +short TXT send.mail.jayinspace.com
dig @1.1.1.1 +short TXT resend._domainkey.mail.jayinspace.com
```

Expected results:

- `jayinspace.com` returns a single `"v=spf1 -all"` line.
- `_dmarc.jayinspace.com` returns **one single line** starting with `"v=DMARC1; p=reject; sp=reject;`.
- `_dmarc.mail.jayinspace.com` returns **empty output** (confirming inheritance from root).
- `send.mail.jayinspace.com` returns Resend's Amazon SES SPF record, and `resend._domainkey.mail.jayinspace.com` returns your DKIM public key.
- *(Note: Querying `TXT` on non-sending subdomains like `docs.jayinspace.com` returning empty output is normal unless you explicitly added an optional per-subdomain `TXT` record; root `sp=reject` still blocks spoofing on them.)*

---

## 4. Verify Live Delivery & Alignment via `curl`

Send one real email from `mail.jayinspace.com` to an external inbox (such as Gmail or Proton Mail) to confirm `sp=reject` does not block legitimate Resend mail.

1. Load a **Sending access** Resend API key (`re_...`) without saving it to shell history, and store your test destination address:
   ```bash
   read -rs -p "Resend API Key: " RESEND_API_KEY && echo
   TO_EMAIL="you@example.com"
   ```
2. Pipe single-line JSON straight into Resend's `/emails` endpoint (avoids multi-line terminal quoting errors):
   ```bash
   printf '{"from":"Test <test@mail.jayinspace.com>","to":["%s"],"subject":"Resend DMARC Lockdown Test","text":"Testing SPF, DKIM, and DMARC alignment."}' "$TO_EMAIL" | curl -i -X POST 'https://api.resend.com/emails' -H "Authorization: Bearer ${RESEND_API_KEY}" -H 'Content-Type: application/json' --data-binary @-
   ```
   Confirm the response returns `HTTP/2 200` and a message UUID (`{"id":"..."}`).
3. Open the delivered email in your inbox, inspect the raw headers (**Show original** / **View headers**), and confirm `Authentication-Results` reports:
    - `spf=pass` (`send.mail.jayinspace.com`)
    - `dkim=pass` (`mail.jayinspace.com`)
    - `dmarc=pass` (evaluated against root `_dmarc.jayinspace.com`)
4. Clear temporary variables from your terminal:
   ```bash
   unset RESEND_API_KEY TO_EMAIL
   ```

---

## Related Guides

- [What's Next? (The Backlog)](whats-next.md): includes inbound mail aliases with Cloudflare Email Routing, which replaces the root null SPF/MX set here.
- [Phase 1: VPS Setup](../self-hosting/vps-setup/phase-one.md): the Cloudflare DNS setup this guide builds on.
- [Phase 3: Data, Backups & Monitoring](../self-hosting/vps-setup/phase-three.md): the monitoring and alerting stack that mail from your apps sits alongside.
