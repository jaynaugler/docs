---
title: "Architecture Overview"
description: "How the whole self-hosted stack fits together: one flat-rate VPS, private Tailscale access, off-box builds, off-site backups, and layered monitoring."
---

# Architecture Overview

A self-hosted production stack built around a single flat-rate Linux VPS, designed to get the developer experience of a managed PaaS without usage-based billing surprises, and the safety guardrails of a larger ops setup without enterprise complexity.

[![Architecture diagram: public visitors reach Traefik through Cloudflare and a host-level cloudflared tunnel with zero open public ports behind a three-layer firewall, GitHub Actions deploys over Tailscale, PostgreSQL stays on a private Docker network, and backups, mail, and monitoring live off the box](../../assets/architecture-diagram.webp){ width=1600 height=900 loading=lazy }](../../assets/architecture-diagram.webp){ target=_blank }

*Click the diagram to open it full size.*

---

## Why This Stack Exists

Self-hosting usually fails in one of two ways: people either stop at `docker compose up -d` (leaving ports exposed, backups unverified, and downtime invisible) or over-engineer a multi-node cluster for apps that could comfortably run on one box.

None of this is novel. It's just the stuff I wish I'd set up *before* the 3 a.m. version of me found out why it matters.

This architecture takes a middle path built on three core ideas:

1. **Make the VPS disposable:** Source code lives in GitHub, built images live in the GitLab Container Registry, and daily backups land off-site in Cloudflare R2. If the server dies tomorrow, nothing irreplaceable dies with it.
2. **Expose zero public ports:** Public web traffic enters strictly through an outbound Cloudflare Tunnel, never directly to the VPS IP. Admin panels, SSH, CI triggers, and the database never touch the public internet either.
3. **Assume silent failures will happen:** A single VPS is a single point of failure, which is fine as long as recovery is straightforward and broken backups or frozen containers get loud immediately, off-box.

---

## Connecting the Dots: How the Layers Reinforce Each Other

Every piece of this stack exists because of a trade-off made somewhere else in the system.

### 1. Cloudflare Tunnel Closes the Origin-Bypass Gap

Proxying DNS through Cloudflare hides your VPS IP from casual lookups, but leaving ports `80` and `443` open still lets internet scanners (such as Shodan or Censys) hit the raw IP, read your domain off the Origin Certificate's SAN field, and send traffic straight to Traefik, bypassing Cloudflare's WAF and any future Access gates.

Instead of babysitting Cloudflare IP allowlists across firewall rule limits, **`cloudflared`** runs on the host as a lightweight `systemd` service (outside Docker, so Coolify restarts never sever ingress):

- **Zero exposed public ports:** Public DNS uses proxied `CNAME` records pointing to the tunnel (`*.cfargotunnel.com`), keeping the raw VPS IP out of DNS completely. Inbound TCP `80` and `443` are closed across all three layers: the upstream network firewall, **UFW** (IPv4 and IPv6), and **`DOCKER-USER`** (IPv4 and IPv6, dropping all unsolicited inbound traffic on the public interface).
- **End-to-end strict TLS:** `cloudflared` opens outbound encrypted connections to Cloudflare's edge and forwards requests locally to Traefik at `https://127.0.0.1:443`, validating Traefik's Cloudflare Origin Certificate against the Cloudflare Origin CA root (`caPool` + `originServerName`) with `No TLS Verify` kept **off**.

### 2. Off-Box Builds Keep the VPS Lean

Building Docker images directly on a small VPS spikes CPU and RAM and can starve live apps during a deploy. Instead, **GitHub Actions** builds your Docker image off-box and pushes it to the **GitLab Container Registry**. The VPS only pulls the pre-built image and swaps it in with zero downtime via **Coolify**. What's inside the image is up to you: any app that runs in a Docker container works in this ecosystem. See [Phase 2.5](phase-two-five.md).

### 3. Private Networking Drives the Deployment & Migration Pattern

Admin access and CI/CD run over a private **Tailscale** mesh with asymmetric Access Control Lists (ACLs):

- **Personal workstation → VPS:** Full private access for SSH, Coolify's dashboard, and rare database inspection via a temporary local SSH tunnel (`pg-tunnel` → `127.0.0.1:5433` on your machine).
- **Ephemeral CI runners (`tag:ci`) → VPS:** Restricted strictly to Coolify's deploy API on port `8000`.
- **VPS (`tag:vps`) → Personal devices:** Blocked. Even if an app container or the host were compromised, the server cannot pivot back into your personal devices.

**How this connects to databases:** Because CI runners cannot reach **PostgreSQL 18** (which has zero published ports and lives strictly on the internal `coolify` Docker network), database migrations do not run from GitHub Actions. Instead, stateful containers run pending migrations on boot, right before starting the app server:

```dockerfile
CMD ["sh", "-c", "<run-migrations> && exec <start-app>"]
```

If a migration fails, `&&` stops the app from booting, the health check fails, and Coolify keeps routing live traffic to the previous healthy container.

### 4. Shared Postgres Without Shared Blast Radius

Running one dedicated Postgres container per app wastes RAM and multiplies backup configs. A single `postgres:18-alpine` instance keeps memory overhead low and lets Coolify back up **all databases** in one scheduled job, while each app still gets its own isolated database and least-privilege role so one compromised app cannot read or drop another's data.

### 5. Off-Site Backups Need Hard Caps *and* an Offline Key

Local backups on the same disk do not survive a dead VPS, and uncapped S3 buckets slowly turn into surprise cloud bills. Coolify runs two staggered daily backups to **Cloudflare R2** (encrypted at rest by R2, 10 GB free tier, zero egress fees) with explicit retention counts and hard GB ceilings that keep combined storage under **9 GB**.

Because Coolify encrypts stored environment variables, API tokens, and SSH keys using its local `APP_KEY`, an offline copy of `APP_KEY` lives in a password manager alongside the bucket-scoped R2 credentials. Without it, an R2 backup cannot decrypt those secrets on a replacement server.

### 6. Three Monitoring Angles Because One Tool Always Has a Blind Spot

Alerting software running *on* the VPS dies *with* the VPS. Instead, three lightweight layers converge on a single off-box **Discord** channel (`#ops-alerts`), each catching what the others miss:

- **UptimeRobot (External → Edge → VPS):** Polls live public URLs every 5 minutes from outside the network to verify DNS, Cloudflare Tunnel, TLS, reverse proxy, and app availability end-to-end.
- **Healthchecks.io (VPS → External):** Acts as a dead-man's switch. Lightweight root crons verify that Postgres is running (every 15 minutes) and that fresh, non-empty local dump files were written (daily). If the VPS freezes completely or backups silently stop, the missing ping fires an alert.
- **Coolify Notifications (Active Events):** Reports immediate error context (failed deploys, R2 upload errors, disk pressure, Docker cleanup failures, and patching alerts) while muting routine success noise.

### 7. UTC Everywhere Prevents DST Glitches

The Linux host, Coolify, and Healthchecks.io schedules are all locked to **UTC**. Local timezones with Daylight Saving Time jump straight over 2:00 AM during spring-forward, silently skipping nightly jobs and triggering false missed-backup alerts.

Containers aren't configured explicitly, but most official images default to UTC unless you pass a `TZ` variable, so they line up with the host unless you change them.

### 8. Isolated Transactional Mail Protects the Root Domain

Outbound app email (**Resend**) lives on a dedicated subdomain (`mail.example.com`) rather than the root domain. That protects root reputation, leaves `@` clean for future inbound email forwarding, and lets the rest of the domain lock down completely: the root publishes a null SPF record (`v=spf1 -all`), and a single root `_dmarc` record enforces `p=reject; sp=reject`. Relaxed SPF alignment lets Resend's `send.mail.example.com` envelope pass, while spoofed mail on the root or any other subdomain is rejected.

---

## Stack at a Glance

| Layer | Tooling | Role |
|---|---|---|
| **Edge, DNS & Ingress** | Cloudflare (Proxy, WAF, Origin Cert, Tunnel) | Authoritative DNS, WAF, DMARC Management, and outbound `cloudflared` tunnel with strict Origin CA TLS |
| **Compute** | Flat-rate Linux VPS (Ubuntu LTS) | Fixed monthly cost, zero-open-port host running Docker, UFW, and IPv4/IPv6 `DOCKER-USER` lockdown |
| **Private Mesh** | Tailscale | Zero-public-port SSH, Coolify UI, `pg-tunnel`, and scoped CI triggers |
| **PaaS / Runtime** | Coolify | Container orchestration, reverse proxy (Traefik), TLS, and backup scheduling |
| **CI/CD** | GitHub Actions + GitLab Registry | Off-box Docker image builds deployed via the Coolify API |
| **Database** | PostgreSQL 18 (`postgres:18-alpine`) | Internal-only shared instance with isolated DBs and least-privilege roles per app |
| **Off-Site Backups** | Cloudflare R2 | Staggered daily S3 backups (encrypted at rest) capped under 9 GB total, plus an offline `APP_KEY` |
| **Monitoring & Alerts** | UptimeRobot + Healthchecks.io + Coolify | External probes, dead-man's switches, and failure events → Discord (`#ops-alerts`) |
| **Transactional Mail** | Resend | Subdomain sending (`mail.example.com`), plus root null SPF and DMARC `p=reject; sp=reject` |

---

## Automated Operations Schedule (UTC)

| Cadence (UTC) | Job | Purpose & Guardrails | Alerting |
|---|---|---|---|
| **Every 5 min** | External HTTP probe | Verifies public endpoints return `200` through Cloudflare Tunnel | UptimeRobot → `#ops-alerts` |
| **Every 15 min** | VPS + Postgres liveness | Root cron verifies the Postgres container is running | Healthchecks.io → `#ops-alerts` |
| **`0 2 * * *`** | Coolify instance backup | Local: 3 / 2 GB max · R2: 14 / 6 GB max | Coolify failure + 3-day missing alert |
| **`0 3 * * *`** | PostgreSQL 18 (all DBs) | Local: 3 / 2 GB max · R2: 14 / 3 GB max | Coolify failure + 3-day missing alert |
| **`30 3 * * *`** | Backup integrity check | Root cron verifies non-empty local dumps from the past 3 hours | Healthchecks.io → `#ops-alerts` |

---

## Documentation Map

- **Setup:** [Phase 1: VPS hardening](phase-one.md) (initial firewall hardening, Tailscale ACLs), [Phase 2: Coolify day-2 polish](phase-two.md), and [Phase 2.5: Zero-exposure CI/CD](phase-two-five.md)
- **Backups & monitoring:** [Phase 3: Data, Backups & Monitoring](phase-three.md)
- **Side-Quest, ingress:** [Cloudflare Tunnel & Origin Lockdown](../../side-quests/cloudflare-tunnel.md)
- **Side-Quest, credentials:** [Credential Rotation](../../side-quests/credential-rotation.md)
- **Side-Quest, database:** [Self-Hosted PostgreSQL & pgAdmin](../../side-quests/postgres-pgadmin.md)
- **Side-Quest, mail:** [Transactional Email (Resend) & DNS Lockdown](../../side-quests/transactional-email-resend.md)
- **Side-Quest, new apps:** [Deploy a New Project](../../side-quests/deploy-a-new-project.md)
- **Backlog:** [What's Next? (The Side-Quest Backlog)](../../side-quests/whats-next.md)

---

Ready? Continue with [Phase 1: VPS Setup](phase-one.md).
