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
[Latest: Side-Quest: PostgreSQL](side-quests/postgres-pgadmin.md){ .md-button .hero__secondary }

</div>

<div class="hero__media" markdown>

<div class="hero__frame" markdown>
![Cartoon astronaut floating while working on a laptop](assets/hero.webp){ width=900 height=900 loading=eager fetchpriority=high srcset="assets/hero-480.webp 480w, assets/hero-720.webp 720w, assets/hero.webp 900w" sizes="(min-width: 60em) 30rem, 100vw" }
</div>

<p class="hero__credit">Image by catalyststuff — <a href="https://www.magnific.com" target="_blank" rel="noopener">Magnific.com</a></p>

</div>

</div>

## Explore

<div class="grid cards" markdown>

- :lucide-server: **[Self-Hosting](self-hosting/index.md)**

    ---

    Guides for running your own infrastructure.

- :lucide-compass: **[Phase 0: Read This First](self-hosting/vps-setup/phase-zero.md)**

    ---

    What the self-hosting journey is and isn't: scope, assumptions, trust boundaries, and known limits.

- :lucide-rocket: **[Phase 1: VPS Setup](self-hosting/vps-setup/phase-one.md)**

    ---

    The hardened Coolify + Tailscale + Cloudflare playbook, step by step.

- :lucide-sparkles: **[Phase 2: Coolify Day-2 Polish](self-hosting/vps-setup/phase-two.md)**

    ---

    Smoke test, auto-patching, Discord alerts, Docker cleanup, and backups in Coolify.

- :lucide-git-branch: **[Phase 2.5: Zero-Exposure CI/CD](self-hosting/vps-setup/phase-two-five.md)**

    ---

    Push-to-deploy with GitHub Actions, a container registry, and ephemeral Tailscale runners.

- :lucide-package-check: **[Side-Quest: Deploy a New Project](side-quests/deploy-a-new-project.md)**

    ---

    The per-project checklist from Dockerfile to a live subdomain with Coolify and GitHub Actions.

- :lucide-database: **[Phase 3: Data, Backups, Monitoring & Mail](self-hosting/vps-setup/phase-three.md)**

    ---

    Clean up the test sandbox and lock down outbound Tailscale, ahead of PostgreSQL, R2 backups, and monitoring.

- :lucide-hard-drive: **[Side-Quest: PostgreSQL & pgAdmin](side-quests/postgres-pgadmin.md)**

    ---

    A shared PostgreSQL 18 on Coolify, a zero-exposed-port SSH tunnel, local pgAdmin 4, and a migration-based workflow.

</div>
