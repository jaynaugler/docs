---
hide:
  - navigation
  - toc
---

<div class="hero" markdown>

<div class="hero__copy" markdown>

<p class="hero__eyebrow">Dev &amp; Ops Docs</p>

# Things I got tired of <span class="hero__gradient">figuring out twice.</span>

Practical guides, setup playbooks, and hard-won fixes across web dev, backend, and self-hosting. Mostly for future me and a few peers—steal whatever's useful.

[Browse the docs](self-hosting/index.md){ .md-button .md-button--primary }
[Latest: Side-Quest: Credential Rotation](side-quests/credential-rotation.md){ .md-button .hero__secondary }

</div>

<div class="hero__media" markdown>

<div class="hero__frame" markdown>
![Cartoon astronaut floating while working on a laptop](assets/hero.webp){ width=900 height=900 loading=eager fetchpriority=high srcset="assets/hero-480.webp 480w, assets/hero-720.webp 720w, assets/hero.webp 900w" sizes="(min-width: 60em) 30rem, 100vw" }
</div>

<p class="hero__credit">Image by catalyststuff — <a href="https://www.magnific.com" target="_blank" rel="noopener">Magnific.com</a></p>

</div>

</div>

## Explore

### Self-Hosting Journey

Do these in order. Start with Phase 0.

<div class="grid cards" markdown>

- :lucide-compass: **[Phase 0: Read This First](self-hosting/vps-setup/phase-zero.md)**

    ---

    Scope, assumptions, trust boundaries, and known limits.

- :lucide-network: **[Architecture Overview](self-hosting/vps-setup/architecture-overview.md)**

    ---

    The whole stack in one diagram: private networking, off-box builds, backups, and monitoring.

- :lucide-rocket: **[Phase 1: VPS Setup](self-hosting/vps-setup/phase-one.md)**

    ---

    The hardened Coolify + Tailscale + Cloudflare playbook, step by step.

- :lucide-sparkles: **[Phase 2: Coolify Day-2 Polish](self-hosting/vps-setup/phase-two.md)**

    ---

    Smoke test, auto-patching, Discord alerts, Docker cleanup, and local backups.

- :lucide-git-branch: **[Phase 2.5: Zero-Exposure CI/CD](self-hosting/vps-setup/phase-two-five.md)**

    ---

    Push-to-deploy with GitHub Actions, a container registry, and ephemeral Tailscale runners.

- :lucide-database: **[Phase 3: Data, Backups & Monitoring](self-hosting/vps-setup/phase-three.md)**

    ---

    Sandbox cleanup, Tailscale lockdown, off-site R2 backups, and external monitoring with Discord alerts.

</div>

### Side-Quests

Optional detours, once the phases they build on are in place.

<div class="grid cards" markdown>

- :lucide-package-check: **[Side-Quest: Deploy a New Project](side-quests/deploy-a-new-project.md)**

    ---

    The per-project checklist from Dockerfile to a live subdomain with Coolify and GitHub Actions.

- :lucide-key-round: **[Side-Quest: Credential Rotation](side-quests/credential-rotation.md)**

    ---

    Why "never expires" isn't a plan, plus a safe add-switch-test-revoke routine and a checklist for every token in the stack.

- :lucide-shield-check: **[Side-Quest: Cloudflare Tunnel & Origin Lockdown](side-quests/cloudflare-tunnel.md)**

    ---

    Move ingress to an outbound `cloudflared` tunnel with strict TLS and close ports 80 and 443 on every firewall layer.

- :lucide-hard-drive: **[Side-Quest: PostgreSQL & pgAdmin](side-quests/postgres-pgadmin.md)**

    ---

    A shared PostgreSQL 18 on Coolify, a zero-exposed-port SSH tunnel, local pgAdmin 4, and a migration-based workflow.

- :lucide-mail: **[Side-Quest: Transactional Email (Resend)](side-quests/transactional-email-resend.md)**

    ---

    Resend on a dedicated subdomain, plus null SPF and a root DMARC reject policy so nobody can spoof your domain.

- :lucide-list-todo: **[Side-Quest: What's Next?](side-quests/whats-next.md)**

    ---

    The app-driven backlog: Turnstile, inbound mail aliases, a headless CMS, access gates, Sentry, analytics, and SHA-tagged deploys.

</div>
