# Side-Quests

Optional detours that support the main self-hosting path: per-project deploys, databases, transactional email, the backlog of what to build next, and other things you only need once a project calls for them.

- [Side-Quest: Deploy a New Project](deploy-a-new-project.md) — one-time `ci-templates` setup, then the per-project checklist: Dockerfile, GitLab image name, Coolify resource, bootstrap script, and GitHub Actions.
- [Side-Quest: Credential Rotation](credential-rotation.md) — why non-expiring tokens deserve a yearly checkup, the add-switch-test-revoke order, and per-credential steps for GitLab, Tailscale, Coolify, Cloudflare, and Postgres, with a checklist.
- [Side-Quest: Cloudflare Tunnel & Origin Lockdown](cloudflare-tunnel.md) — switch ingress to an outbound `cloudflared` tunnel with strict Origin CA TLS, cut DNS over to tunnel CNAMEs, and close ports `80`/`443` across the upstream firewall, UFW, and `DOCKER-USER`.
- [Self-Hosted PostgreSQL & Local pgAdmin 4](postgres-pgadmin.md) — a shared PostgreSQL 18 instance on Coolify, a zero-exposed-port SSH tunnel (`pg-tunnel`), local pgAdmin 4, and the day-to-day migration workflow.
- [Side-Quest: Transactional Email (Resend) & DNS Lockdown](transactional-email-resend.md) — Resend on a `mail.` subdomain via Cloudflare, null SPF on the root, a root DMARC `p=reject; sp=reject` policy, and `dig`/`curl` verification.
- [Side-Quest: What's Next? (The Backlog)](whats-next.md) — the app-driven shelf: Turnstile, Cloudflare Email Routing, Sanity, Access gates, Sentry, web analytics, and SHA-tagged deploys, each with a trigger for when to bother.
