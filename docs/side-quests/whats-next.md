---
title: "Side-Quest: What's Next? (The Side-Quest Backlog)"
description: "The app-driven backlog after the core infrastructure is done: bot protection, inbound mail aliases, a headless blog CMS, staging access gates, error tracking, web analytics, and immutable SHA-tagged deploys."
---

# What's Next? (The Side-Quest Backlog)

Okay, that was a *lot* of infrastructure. Between hardening the VPS, locking down Tailscale ACLs, wiring up CI/CD, wrestling Apache off port 80 for pgAdmin 4, capping Cloudflare R2 backups under the free tier, routing three separate monitoring tools into Discord, and convincing Resend and DMARC to get along—the foundation is officially production-ready.

I'm taking a break from sysadmin work to actually build things. Everything below is **strictly app-driven**—none of it is required right now, and each item stays on the shelf until a real project needs it *and* I have enough coffee and patience to bother.

!!! success "Core Infrastructure Status: Done"
    The VPS, automated off-site R2 backups, shared PostgreSQL 18 instance, zero-port `pg-tunnel`, external uptime checks, dead-man's-switch heartbeats, Discord alerting, and locked-down Resend transactional mail are all live. Future projects can ship immediately on top of this stack.

---

## Side-Quest Cheat Sheet

| Side-Quest | Tooling | When to Actually Bother |
|---|---|---|
| **Bot Protection** | Cloudflare Turnstile | Right before shipping any public form, signup, or password reset |
| **Inbound Mail Aliases** | Cloudflare Email Routing | When you want `contact@` or `admin@jayinspace.com` forwarding to a real inbox |
| **Headless Blog CMS** | Sanity (Free Tier) | When it's time to publish posts on `jayinspace.com/blog` instead of just hosting docs about hosting a blog |
| **Staging Access Gates** | Cloudflare Zero Trust / Access | Before deploying a half-baked staging URL or client demo you don't want indexed |
| **Error Tracking** | Sentry (Free Tier) | Once real users are hitting live apps and reproducing bugs locally stops being enough |
| **Web Analytics** | Cloudflare Web Analytics / PostHog / Umami | When you want proof that someone other than UptimeRobot visits your sites |
| **Immutable SHA Deploys** | GitHub Actions + Coolify API | Before a production app has real users and instant, deterministic rollbacks matter |

---

## The Remaining Side-Quests

### 1. Bot Protection (Cloudflare Turnstile)

* **Why:** Public contact forms and auth endpoints are spam magnets, and one bored scraper can burn through a Resend daily sending quota in minutes.
* **The Plan:** Drop Cloudflare Turnstile's invisible CAPTCHA widget onto any public form submission, signup, or password reset route and verify the token server-side before triggering Resend or hitting Postgres.
* **Trigger:** First public form goes live.

### 2. Inbound Mail Hygiene (Cloudflare Email Routing)

* **Why:** Transactional mail is isolated on `mail.jayinspace.com` (Resend), which leaves the root domain free for clean human-facing aliases like `contact@jayinspace.com` or `admin@jayinspace.com` without paying for a hosted mailbox.
* **The Plan:** Enable Cloudflare Email Routing on `jayinspace.com` and forward aliases to a private inbox.
* **Watch-out:** Enabling this will intentionally overwrite the root Null SPF (`v=spf1 -all`) and Null MX records we set during the [Resend lockdown](transactional-email-resend.md)—Cloudflare's wizard handles the root MX/SPF swap automatically, and `mail.jayinspace.com` stays untouched.
* **Trigger:** Need a public-facing `@jayinspace.com` contact address.

### 3. Headless CMS for `jayinspace.com/blog` (Sanity Free Tier)

* **Why:** Self-hosting a CMS eats VPS RAM for no good reason when a hosted free tier handles editing, media, and content APIs off-box.
* **The Plan:** Use hosted Sanity Studio (zero VPS footprint) and pull posts into the site at build or request time via `@sanity/client` using Portable Text or a Markdown plugin.
* **Trigger:** Ready to write and publish actual blog content.

### 4. Staging Access Gates (Cloudflare Zero Trust / Access)

* **Why:** Sometimes you want to share a work-in-progress staging subdomain or client preview over HTTPS without writing throwaway auth middleware or letting search engines index broken drafts.
* **The Plan:** Put a Cloudflare Access policy (one-time email PIN or GitHub/Google login) in front of `staging.*` or demo subdomains at the edge—zero application code required.
* **Trigger:** First staging environment or client demo that shouldn't be public.

### 5. Centralized Error Tracking (Sentry)

* **Why:** `docker logs` is fine when you're the only user, less fun when a frontend crash happens silently in someone else's browser.
* **The Plan:** Wire up Sentry on the free tier to capture unhandled frontend/backend exceptions, stack traces, and source maps—and immediately configure hard quota/rate limits so a runaway loop can never trigger a surprise bill.
* **Trigger:** First production app with real outside users.

### 6. Lightweight Web Analytics

* **Why:** Right now, UptimeRobot is doing a lot of heavy lifting as the most loyal visitor to `jayinspace.com`.
* **The Plan:** Pick whichever fits the project once traffic actually matters:
    * **Cloudflare Web Analytics:** Privacy-first, zero cookies, zero VPS overhead (easiest default).
    * **PostHog:** Product/event analytics with strict free-tier billing caps enabled.
    * **Self-Hosted Umami:** Full data ownership on the VPS + shared Postgres if an app warrants it.
* **Trigger:** Actually caring about traffic numbers.

### 7. Immutable SHA-Tagged Deploys (GitHub Actions → GitLab Registry → Coolify)

* **Why:** Pulling `:latest` works fine while prototyping, but it's a mutable pointer. If a deploy breaks production, rolling back means rebuilding or guessing which image used to be `:latest`. Pinning to the Git commit SHA guarantees the exact container running in Coolify maps 1:1 to a commit in GitHub.
* **The Plan:** Update the reusable GitHub Actions workflow to tag and push each build with the commit SHA (e.g., `sha-<short-sha>`). Then call Coolify's API (`PATCH /api/v1/applications/{uuid}`) to update `docker_registry_image_tag` right before triggering the deploy hook. Finally, enable a GitLab Container Registry cleanup policy so old SHA images auto-prune instead of piling up forever.
* **Trigger:** First production app where clean one-click rollbacks and an audit trail actually matter.

---

!!! tip "The Golden Rule for This Page"
    Don't solve operational problems you don't have yet. If an item above isn't actively blocking a real app, leave it unchecked, grab a coffee, and go write code instead.
