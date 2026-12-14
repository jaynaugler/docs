---
title: "Phase 2: Coolify Day-2 Configuration & Polish"
description: "Verifying your proxy pipeline, enabling automated security patching, Discord alerts, Docker cleanup, metrics, and local backups in Coolify."
---

# Phase 2: Coolify Day-2 Configuration & Polish

Phase 1 did the heavy lifting—your Ubuntu 26.04 VPS is locked down behind Tailscale, OVHcloud's Edge Firewall, UFW, an IPv6 `DOCKER-USER` block, and a 15-year Cloudflare Origin Certificate.

Phase 2 is the quick, ~15-minute **Day-2 polish** inside Coolify's UI. No SSH, no `iptables`, and no firewall wrestling required. This is the one phase where you can't lock yourself out, so enjoy the break. By the end of this phase, your server will patch itself, clean up dangling Docker builds automatically, alert you in Discord if anything breaks, and track its own resource usage.

!!! info "Prerequisites"
    Before starting Phase 2, make sure you have completed **Phase 1** and can reach your Coolify dashboard over Tailscale at `http://YOUR_TAILSCALE_IP:8000`. You will also need a free **Discord** account for server notifications.

---

## 1. Smoke Test Your Setup with `whoami`

Before tweaking settings, do a quick end-to-end verification that your Cloudflare Orange Cloud proxy, Traefik routing, and Origin Certificate are all working together cleanly.

1. In Coolify, go to **Projects → + Add**, create a temporary project (e.g., `sandbox-test`), and open its `production` environment.
2. Click **+ Add New Resource → Docker Image**, enter `traefik/whoami`, and click **Continue**.
3. Under **General → Network**, leave **Ports Mappings** blank and set **Ports Exposes** to `80`.
4. Under **Domains**, enter `https://whoami.yourdomain.com` and click **Deploy**.

!!! success "Verify & Clean Up"
    Open `https://whoami.yourdomain.com` in your browser. Once you see the `whoami` HTTP header output with a valid HTTPS padlock, **delete the `sandbox-test` project** in Coolify so it isn't burning resources.

---

## 2. Rename Your Server & Set the Timezone

By default, Coolify names the host it runs on `localhost`. Renaming it makes Discord alerts, logs, and future multi-server setups much easier to read.

1. Open **Servers → localhost → General**.
2. Change the **Name** from `localhost` to something descriptive (e.g., `ovh-vps`, `prod-01`, or whatever you like—this is purely informational).
3. Set **Server timezone** to **`UTC`** so nightly cleanups, patches, and backups all run on one clock. A local timezone makes Daylight Saving Time skip or repeat 2:00 AM jobs, which breaks the missed-backup checks added in [Phase 3](phase-three.md#7-create-the-out-of-band-discord-alert-channel). Just remember scheduled times are UTC (2:00 AM UTC is late evening in Atlantic time).
4. Click **Save**.

!!! tip "Keep the Dashboard Private"
    Double-check **Settings → Instance Settings → Instance's Domain** and make sure it is still **blank**. Leaving it blank ensures Coolify's admin UI remains strictly unreachable from the public internet and only accessible over Tailscale.

---

## 3. Enable Weekly Security Patching

Even though you enabled `unattended-upgrades` in Phase 1, Coolify has its own built-in server patching view that tracks package updates and notifies you when a kernel reboot is needed.

1. Go to **Servers → [Your Server] → Security → Patching**.
2. Enable **Weekly Security Updates** so Coolify handles routine patching automatically going forward.
3. Click **Actions → Check for updates** to run a manual check right now, and apply any available updates.

!!! warning "Gotcha: Stale Reboot Warning After Rebooting"
    If an update requires a reboot and you restart the VPS, Coolify's **Security → Patching** page will often *still* say a reboot is required after the server comes back online. Don't panic—just click **Actions → Check for updates** again. Coolify will re-poll the server and update the status to **Up to date** with no reboot required.

---

## 4. Set Up Discord Notifications

Silent failures are the #1 headache in self-hosting. Wiring Coolify to a private Discord channel gives you instant alerts if a deployment fails, a container crashes, or your disk starts filling up.

1. **In Discord:** Create a personal, private Discord server (just for you) and add a dedicated text channel (e.g., `#ovh-notifications`).
2. Open the channel's **Edit Channel → Integrations → Webhooks → New Webhook**, name it `Coolify`, and click **Copy Webhook URL**.
3. **In Coolify:** Go to **Notifications → Discord**.
4. Paste your URL into **Webhook URL**, click **Save changes**, and toggle **Enable**.
5. Under **Notification events**, enable at minimum:
    - [x] **Deployment failure**
    - [x] **Container status changes** (unexpected stops/crashes)
    - [x] **Disk usage warning**
    - [x] **Backup failure**
    - [x] **Traefik proxy outdated**
6. Click **Send test** and confirm the test message lands in `#ovh-notifications`.

!!! note "Why the Links Inside Discord Notifications Don't Work Yet"
    When you click a link inside a Coolify Discord notification, it won't open right away. **This is a feature, not a bug.** Because we intentionally left Coolify's **Instance's Domain** blank to keep the admin panel invisible to the public internet, Coolify doesn't have a public URL to link back to. We'll revisit this when we cover private/webhook access in a later phase.

---

## 5. Verify Nightly Docker Cleanup & Disk Alerts

JavaScript/Node builds and frequent deployments leave behind gigabytes of dangling Docker layers and build cache. Coolify handles pruning automatically, so just verify it is active.

1. Open **Servers → [Your Server] → Docker Cleanup**.
2. Confirm nightly cleanup is **enabled**, set to `0 0 * * *` (midnight daily), and configured to run on every schedule. Click **Save** if you made any changes.
3. Open **Servers → [Your Server] → Advanced**, confirm the disk space check is active, and set the **Disk usage notification threshold** to `80%`.

---

## 6. Enable Sentinel Metrics & Proxy Analytics

Coolify's Sentinel agent can track host CPU, RAM, disk, and network history natively—saving you from having to deploy a heavy Prometheus + Grafana stack.

### Sentinel Metrics
1. Go to **Servers → [Your Server] → Metrics** and click **Enable Metrics** (the default 7-day retention and 10-second interval are fine).
2. Wait 30–60 seconds and refresh the page.

!!! success "Verify Before Moving On"
    Make sure the **CPU Usage** and **Memory Usage** graphs actually populate with real data before moving to the next step.

### Proxy Traffic Analytics
1. Enable **Proxy Traffic Analytics** for your server if you want lightweight request, bandwidth, and latency stats straight from Traefik (zero client-side tracking scripts required).

!!! warning "Gotcha: Proxy Temporarily Drops When Enabling Analytics"
    Turning on Proxy Traffic Analytics triggers a Traefik reconfiguration that **temporarily interrupts the proxy**. Give it a few seconds, then navigate to **Servers → [Your Server] → Proxy → Configuration** and verify the status flips back to **Running**.

---

## 7. Check Local Backups & Update Policy

Coolify's **Instance Backup** backs up its own internal Postgres database (`coolify-db`)—meaning your project configs, encrypted environment variables, and deployment history.

1. Open **Settings → Backup → Configure Backup** and verify **Backup Enabled** is active on its default daily schedule (`0 0 * * *`).
2. Under **Retention → Local backups**, leave the retention limits set to **`0`** for now.
3. Open **Settings → Configuration → Update** and decide whether you want **Auto Update** enabled on a schedule or turned off so you can apply Coolify updates manually.

!!! info "What Does `0` Mean in Coolify Backup Retention?"
    In Coolify's local retention settings (*Backups to keep*, *Days to keep*, *Maximum storage*), **`0` means unlimited / uncapped**. That is completely fine for Phase 2 while Coolify's internal database is tiny. In **Phase 3**, we will configure proper retention limits alongside off-site S3 backups (using **Cloudflare R2**) and a self-hosted **PostgreSQL** database.

!!! warning "A Coolify Backup Is Not a Backup of Your Infrastructure"
    The Instance Backup above covers **only Coolify's own internal database** (`coolify-db`). It does **not** automatically back up:

    - **Persistent application volumes** mounted into your containers.
    - **Uploaded files** your apps store on disk.
    - **Your apps' own databases**, such as a PostgreSQL instance you deploy later. Those need their own backup schedule.
    - **Docker images.** Your registry holds the built images, and the server's local copies are not a backup.
    - **Your complete VPS configuration**, such as UFW rules, SSH config, the Tailscale setup, and anything else you changed on the host.

    These backups are also stored **on the same server** until Phase 3 adds off-site copies. If the VPS is lost, they are lost with it. Keep your `APP_KEY` in your password manager (see Phase 1), because the backups are useless without it.

---

## Phase 2 Gotchas Summary

| Gotcha | What Happens | The Fix |
| :--- | :--- | :--- |
| **Reboot warning won't clear** | After rebooting for a security patch, Coolify still flags the server as needing a reboot. | Go to **Security → Patching → Actions** and click **Check for updates** to refresh the status. |
| **Broken links in Discord alerts** | Clicking links in `#ovh-notifications` fails to load. | Expected behavior! Coolify's public **Instance's Domain** is intentionally blank to keep the UI Tailscale-only. |
| **Proxy breaks on Analytics toggle** | Enabling Proxy Traffic Analytics momentarily stops Traefik. | Wait a few seconds, then check **Proxy → Configuration** to confirm it returned to **Running**. |
| **Backup retention set to `0`** | Looks like backups might be disabled or capped at zero. | `0` actually means **unlimited** in Coolify. Safe for now; we'll cap it and wire up Cloudflare R2 off-site backups in Phase 3. |

---

## What's Next? (Phase 3 Preview)

With Phase 2 wrapped up, your Coolify instance is self-maintaining, monitored, and ready for real workloads. In **Phase 3**, we will cover:

- Setting up **off-site S3 backups** using **Cloudflare R2** (10 GB free, zero egress fees).
- Deploying a **self-hosted PostgreSQL database** kept strictly internal to Docker.

!!! tip "Push-to-deploy now lives in Phase 2.5"
    Git push-to-deploy without exposing your Coolify dashboard is covered in [Phase 2.5: Zero-Exposure CI/CD Pipeline](phase-two-five.md).
