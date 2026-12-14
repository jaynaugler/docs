---
title: "Phase 0: Read This First"
description: "What the self-hosting journey is and isn't: scope, assumptions, trust boundaries, and known limitations, before you touch a server."
---

# Phase 0: Read This First

This is the "before you start" page for the whole self-hosting series. It sets expectations: what you are building, what it costs you in time and trust, and where the edges are. Nothing here needs a terminal, so this is the safest page in the series. Enjoy it.

---

## What This Is (and Isn't)

This documents **one person's working infrastructure**, written down so it can be repeated. It is not a universal best-practice guide.

- Commands and configurations are specific to the documented versions (Ubuntu 26.04, PostgreSQL 18, and the Coolify, Tailscale and Cloudflare interfaces as they looked when written).
- The setup prioritizes **simplicity, privacy, and personal preferences** over portability.
- Vendor choices are intentional, not endorsements. Each one is a trade-off, and the phase docs explain why it was picked.
- Security measures **reduce exposure but don't guarantee security**. "Zero public administrative surface" is a design goal, not a promise.
- The documentation is maintained as the infrastructure evolves. If a screen or flag doesn't match, trust the vendor's current docs and treat these pages as the intent.

!!! warning "Not a Compliance or Production-Grade Guide"
    This is a hobby-to-small-project platform on a single server. If you need audited controls, an SLA, or regulated data handling, use it as a starting point at most.

---

## The Journey

| Phase | What You Get |
|---|---|
| [Phase 1: VPS Setup](phase-one.md) | A hardened Ubuntu VPS with Tailscale-only admin access, Coolify, and Cloudflare in front. |
| [Phase 2: Day-2 Polish](phase-two.md) | Smoke test, auto-patching, Discord alerts, Docker cleanup, and local backups. |
| [Phase 2.5: Zero-Exposure CI/CD](phase-two-five.md) | Push-to-deploy via GitHub Actions, a private registry, and ephemeral Tailscale runners. |
| [Phase 3: Data, Backups & Monitoring](phase-three.md) | Tailscale lockdown, off-site R2 backups, and external monitoring with Discord alerts. |
| [Side-Quests](../../side-quests/index.md) | Optional detours, such as deploying a project, running PostgreSQL, or sending transactional email. |

Phases are meant to be done in order. Side-quests can be done once the phases they build on are in place.

---

## Assumptions

Going in, the guides assume you:

- Are comfortable in a Linux terminal and with SSH keys, and are fine editing config files as root.
- Have a **single unmanaged VPS** at OVHcloud running **Ubuntu 26.04**. Other providers or distros will need adjustments, especially around SSH socket activation and the provider's edge firewall.
- Own a domain and are willing to manage its DNS in **Cloudflare**.
- Have accounts with Tailscale, GitHub, GitLab (for the container registry), and a password manager. Most of this runs on free tiers, and the limits of those tiers are called out where they matter.
- Are the only administrator. There is no multi-user access model, role separation, or audit trail beyond what the tools provide.

---

## Documented Trust Boundaries

Every component you add is something you trust. This is the full list, and what each one is trusted with.

| Component | Trust assumption |
|---|---|
| **OVHcloud** | Physical infrastructure and network provider |
| **Cloudflare** | DNS, proxy, and TLS termination |
| **Tailscale** | Private administrative connectivity |
| **Coolify** | Application deployment and management |
| **GitHub Actions** | CI execution environment |
| **GitLab Registry** | Private container image storage |

Some of these deserve a plain-language note:

- **Cloudflare sees your traffic.** With the orange cloud on, TLS terminates at Cloudflare, so it can read requests and responses before re-encrypting them to your origin.
- **Coolify holds the keys.** It has root-level SSH access to the host and stores your encrypted environment variables. Whoever controls the Coolify dashboard controls the server.
- **GitHub Actions runs your build with secrets.** CI joins your tailnet as an ephemeral, tightly restricted node, but it is still code running on infrastructure you don't own.
- **The hosting provider can see the disk.** OVHcloud has physical access to the VM. Nothing in this series encrypts data at rest against the provider.

### Broad Docker Address Ranges in the Firewall

UFW rules in Phase 1 trust two large private ranges, `172.16.0.0/12` and `10.0.0.0/8`, for Coolify's own host communication. Coolify runs inside Docker and manages its host by SSHing back to it, so those ranges are allowed to reach the custom SSH port and Coolify's port `8000`. The SSH daemon also allows key-only `root` login from those same ranges and from loopback, and denies `root` everywhere else.

This is a **deliberate convenience**, not a tight rule. In practice it means:

- Any container on the host's Docker networks can attempt to connect to host SSH and Coolify's port `8000`. Both still require valid credentials (a key for SSH, a login for Coolify), but the network path is open.
- A compromised container is therefore closer to the host than it would be under narrower rules.
- `10.0.0.0/8` is much larger than the handful of Docker subnets actually in use. Narrowing these rules to the exact Docker subnets is possible, at the cost of having to revisit them if Docker's address allocation changes.

---

## Known Limitations

Better to know these up front than to discover them later.

- **Single server, single point of failure.** There is no high availability or failover. If the VPS dies, everything is down until you rebuild or restore.
- **Backups are staged.** Phase 2 only backs up Coolify's own database to the same server, and off-site backups arrive in Phase 3. See [Phase 2](phase-two.md#7-check-local-backups-update-policy) for exactly what is and isn't covered. Until Phase 3 is done, don't treat the server as holding anything you can't afford to lose.
- **The edge firewall is IPv4-only.** OVHcloud's edge firewall doesn't cover IPv6, so Phase 1 adds an explicit `ip6tables` rule for Docker. Docker also bypasses UFW for published ports on IPv4, which is why the edge firewall is mandatory.
- **Origin certificate trade-off.** The 15-year Cloudflare Origin Certificate is only trusted by Cloudflare. If you turn the orange cloud off for a hostname, browsers will show certificate errors for it.
- **Private by design means local access.** Admin access works only over Tailscale. If Tailscale or your tailnet account is unavailable, you are relying on the provider's console to get back in.
- **Free tiers change.** Storage limits, CI minutes, and retention policies are the vendors' to alter.

---

## Before You Move On

- [ ] You are comfortable with the trust boundaries above.
- [ ] You know the setup is a single server with staged backups.
- [ ] You have a password manager ready. Phase 1 needs one from the first step.

Still here? Good sign. Take a look at the [Architecture Overview](architecture-overview.md) to see how the pieces fit together, then start with [Phase 1: VPS Setup](phase-one.md).
