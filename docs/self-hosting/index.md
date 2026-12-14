# Self-Hosting

Guides for running your own infrastructure.

## VPS Setup

- [Phase 0: Read This First](vps-setup/phase-zero.md) — scope, assumptions, trust boundaries, and known limitations before you start.
- [Architecture Overview](vps-setup/architecture-overview.md) — how the whole stack fits together: private networking, off-box builds, backups, and monitoring, with a diagram.
- [Phase 1: Self-Hosting on an OVHcloud VPS](vps-setup/phase-one.md) — the hardened Coolify + Tailscale + Cloudflare playbook.
- [Phase 2: Coolify Day-2 Configuration & Polish](vps-setup/phase-two.md) — verify the proxy pipeline, auto-patching, Discord alerts, Docker cleanup, and backups.
- [Phase 2.5: Zero-Exposure CI/CD Pipeline](vps-setup/phase-two-five.md) — GitHub Actions, a GitLab registry, ephemeral Tailscale runners, and Coolify image deploys.
- [Phase 3: Data, Backups & Monitoring](vps-setup/phase-three.md) — sandbox teardown, one-way Tailscale lockdown, off-site R2 backups, and external monitoring with Discord alerts. Need app email? See the [Resend side-quest](../side-quests/transactional-email-resend.md).
