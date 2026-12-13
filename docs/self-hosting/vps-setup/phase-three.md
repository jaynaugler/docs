---
title: "Phase 3: Data, Backups, Monitoring & Mail"
description: "Hardening the VPS for stateful workloads: clean up the pipeline sandbox, lock down outbound Tailscale, then add off-site Cloudflare R2 backups, with uptime monitoring and Resend mail to follow."
---

# Phase 3: Data, Backups, Monitoring & Mail

With the off-box CI/CD pipeline live and automated, Phase 3 hardens the VPS for stateful workloads—adding self-hosted PostgreSQL, off-site Cloudflare R2 backups, external uptime and heartbeat monitoring, and Resend DNS lockdown.

Before deploying databases or alerting, complete the two prerequisites below to clear out test artifacts and enforce one-way network isolation on the tailnet. Numbering continues through the rest of the phase, so the off-site backup steps that follow are **3 through 6**.

---

## Prerequisites

### 1. Tear Down the `pipeline-test` Sandbox

Remove the throwaway test app top-down so nothing tries to pull an image after it is deleted:

1. **Coolify:** Open the `pipeline-test` resource → **Configuration → Danger Zone → Delete**. Keep the container and volume cleanup options checked, then delete the test project if it is now empty.
2. **GitLab Container Registry:** Open the `containers` project → **Deploy → Container Registry** → click the trash icon next to `pipeline-test` to delete the image folder and all tags.
3. **GitHub:** Open the `pipeline-test` repository → **Settings → Danger Zone → Delete this repository**.
4. **VPS Docker cache *(optional)*:** On your next SSH session, clear the unreferenced local image:
   ```bash
   docker image prune -f
   ```

*(No Cloudflare DNS cleanup is required—subdomains are routed via the wildcard record.)*

---

### 2. Lock Down Outbound Tailscale on the VPS

By default, a user-owned VPS on Tailscale inherits the allow-all rule and can initiate connections back to personal devices (laptop, desktop, phone). Tagging the VPS as `tag:vps` and removing the catch-all rule enforces **one-way access**: personal devices and `tag:ci` runners can connect inbound to the VPS (with return traffic allowed automatically by Tailscale's stateful firewall), while the VPS cannot initiate outbound connections to anything on the tailnet.

#### Step 1: Update the Tailscale Policy File

In **Tailscale Admin Console → Access controls**, replace the default `"src": ["*"]` catch-all rule with the policy matching your file format (`grants` or legacy `acls`), keeping any custom sections you already use:

=== "Grants (Modern)"

    ```json
    {
      "tagOwners": {
        "tag:vps": ["autogroup:admin"],
        "tag:ci":  ["autogroup:admin"]
      },
      "grants": [
        // Personal devices can reach each other
        {
          "src": ["autogroup:member"],
          "dst": ["autogroup:self"],
          "ip":  ["*"]
        },
        // Personal devices can reach all ports on the VPS (SSH, Coolify UI, etc.)
        {
          "src": ["autogroup:member"],
          "dst": ["tag:vps"],
          "ip":  ["*"]
        },
        // Ephemeral GitHub Actions runners can only hit Coolify's API on the VPS
        {
          "src": ["tag:ci"],
          "dst": ["tag:vps"],
          "ip":  ["tcp:8000"]
        }
      ]
    }
    ```

=== "ACLs (Legacy)"

    ```json
    {
      "tagOwners": {
        "tag:vps": ["autogroup:admin"],
        "tag:ci":  ["autogroup:admin"]
      },
      "acls": [
        { "action": "accept", "src": ["autogroup:member"], "dst": ["autogroup:self:*"] },
        { "action": "accept", "src": ["autogroup:member"], "dst": ["tag:vps:*"] },
        { "action": "accept", "src": ["tag:ci"],           "dst": ["tag:vps:8000"] }
      ]
    }
    ```

Click **Save**.

#### Step 2: Tag the VPS

1. Open **Tailscale Admin Console → Machines**.
2. Click the **`...`** menu next to the OVH VPS → **Edit ACL tags**.
3. Assign **`tag:vps`** and click **Save**.

!!! info "Automatic Side Effects of Tagging"
    Assigning `tag:vps` strips the user identity from the node (so it no longer inherits `autogroup:member`) and automatically **disables key expiry**, preventing the headless VPS from dropping off Tailscale after 180 days.

#### Step 3: Verify Both Directions

- **Inbound works:** From your laptop or desktop, open Coolify (`http://<vps-tailscale-ip>:8000`) and open a fresh SSH session to the VPS.
- **Outbound is blocked:** From inside the VPS SSH session, ping a personal device's Tailscale IP and confirm **100% packet loss**:
  ```bash
  ping -c 3 <personal-device-tailscale-ip>
  ```
- **CI still works *(optional)*:** Trigger a manual `workflow_dispatch` run on a live repo (such as `docs.jayinspace.com`) to confirm `tag:ci` still reaches `tag:vps:8000`.

!!! warning "Use Standard `ping`, Not `tailscale ping`"
    `tailscale ping` operates at the WireGuard/control diagnostic layer and bypasses ACL packet filters. Always verify outbound blocks with standard `ping` or a TCP check (`nc -zv`).

---

## Off-Site Automated Backups (Cloudflare R2)

This part wires up Cloudflare R2 as an S3-compatible off-site backup target in Coolify, schedules staggered daily backups for both Coolify and PostgreSQL 18 with hard storage ceilings under R2's 10 GB free tier, and saves your offline `APP_KEY` for disaster recovery.

!!! info "Requires `postgres-primary`"
    Step 5B backs up the shared PostgreSQL instance, so deploy it first with [Side-Quest: Self-Hosted PostgreSQL & Local pgAdmin 4](../../side-quests/postgres-pgadmin.md). If you haven't yet, you can still complete steps 3, 4, 5A and 6 now and come back for 5B.

### What Actually Needs to Be Backed Up

For a stateless-app + shared-database stack, only three things cannot be rebuilt directly from GitHub and GitLab Container Registry:

1. **Coolify's internal database** (projects, domains, encrypted environment variables, and deployment config)
2. **`postgres-primary`** (all application databases inside the shared PostgreSQL 18 instance)
3. **Coolify's `APP_KEY`** (stored offline once—required to decrypt the Coolify database backup)

*(Only add Docker volume backups later if an app writes user uploads to local VPS disk instead of object storage.)*

---

### 3. Create the Cloudflare R2 Bucket & Scoped API Token

1. **Enable R2 and create the bucket:**
    - In the Cloudflare Dashboard, open **Storage & databases → R2 Object Storage** and complete the sign-up (includes **10 GB/month free** with zero egress fees; the retention caps below keep usage safely under that limit).
    - Click **Create bucket**, give it a clear name (for example, `coolify-backups`), and select **Eastern North America (ENAM)** to sit close to the Montreal VPS.
2. **Generate a bucket-scoped API token:**
    - Once the bucket is created, click **R2 Object Storage** again in the sidebar to return to the overview page, then click **Manage API tokens** under **Account Details**.
    - Click **Create API token** (or **Create Account API Token**), name it `coolify-r2-backups`, set permissions to **Object Read & Write**, and restrict **Specify bucket(s)** to `coolify-backups` only.
3. **Save the credentials in your password manager before leaving the page:**
    - **Access Key ID**
    - **Secret Access Key**
    - **Jurisdiction-specific endpoint for S3 clients** (base URL ending in `.r2.cloudflarestorage.com`, with no bucket name or trailing slash appended)

---

### 4. Connect Cloudflare R2 in Coolify

1. In Coolify's left sidebar, open **Integrations → Storage** and click **+ Add**.
2. Fill in the S3 details:
    - **Name:** `Cloudflare R2`
    - **Endpoint:** Your R2 S3 endpoint URL *(no bucket name, no trailing slash)*
    - **Bucket:** `coolify-backups`
    - **Region:** `auto`
    - **Access Key / Secret Key:** From your scoped R2 API token
3. Click **Validate Connection & Continue** and confirm Coolify reports a valid connection.

---

### 5. Configure Scheduled Backups & Free-Tier Retention Caps

Coolify evaluates all three retention settings independently (`0` = unlimited) and prunes the oldest snapshots as soon as **whichever limit hits first**. Setting **Backups to keep** + **Max storage (GB)** while leaving **Days to keep** at `0` prevents redundant rules and guarantees a hard ceiling.

#### Combined Storage Budget

| Backup Target | Cron Schedule | Missing Backup Alert | Local (Keep / Max GB) | S3 R2 (Keep / Max GB) | Days to Keep |
|---|---|---|---|---|---|
| **Coolify Instance** | `0 2 * * *` *(2:00 AM daily)* | `3` | `3` / `2 GB` | `14` / `6 GB` | `0` |
| **PostgreSQL 18** | `0 3 * * *` *(3:00 AM daily)* | `3` | `3` / `2 GB` | `14` / `3 GB` | `0` |
| **Total S3 Ceiling** | Staggered by 1 hour | — | — | **9 GB max** *(under 10 GB free tier)* | — |

!!! tip "Zero Surprise R2 Bills"
    Capping Coolify at **6 GB** and PostgreSQL at **3 GB** keeps combined off-site backup storage at or below **9 GB**—leaving a clean buffer inside Cloudflare R2's 10 GB free tier.

#### 5A. Coolify Instance Backups

1. Open **Settings → Backup**.
2. Enable **Backup Enabled** and **Save to S3**, and select **Cloudflare R2**.
3. Set the schedule to `0 2 * * *` (daily at 2:00 AM).
4. Set **Missing backup alert after** to `3`.
5. Configure retention:
    - **Backups to keep:** `3` (Local) / `14` (S3)
    - **Days to keep:** `0`
    - **Maximum storage (GB):** `2` (Local) / `6` (S3)
6. Click **Save**, then click **Back up now** and verify the backup file appears inside `coolify-backups` in the Cloudflare R2 dashboard.

#### 5B. PostgreSQL 18 (`postgres-primary`) Backups

1. Open your `infrastructure` project → `postgres-primary` → **Backups** → **+ Add**.
2. Toggle **Backup All Databases** ON so future app databases created inside `postgres-primary` are captured automatically.
3. Toggle **Save to S3** ON and select **Cloudflare R2**.
4. Set the schedule to `0 3 * * *` (daily at 3:00 AM, staggered one hour after Coolify's own dump).
5. Set **Missing backup alert after** to `3`.
6. Configure retention:
    - **Backups to keep:** `3` (Local) / `14` (S3)
    - **Days to keep:** `0`
    - **Maximum storage (GB):** `2` (Local) / `3` (S3)
7. Click **Save**, then click **Back up now** and confirm the PostgreSQL dump lands in your R2 bucket alongside Coolify's backup folder.

---

### 6. Save Coolify's `APP_KEY` Offline

!!! warning "Required for Disaster Recovery"
    Coolify encrypts stored environment variables, API tokens, and SSH keys using the `APP_KEY` on the VPS. Without a copy of `APP_KEY`, an S3 backup of Coolify's database cannot decrypt those secrets on a replacement server.

Pull the key from the VPS and store it in your password manager alongside your R2 credentials:

```bash
ssh ovh-vps "sudo grep -E '^(APP_KEY|APP_PREVIOUS_KEYS)=' /data/coolify/source/.env"
```

Confirm the output includes `APP_KEY=base64:...` and verify it is saved off-box.

---

## What's Next

Off-site backups are in place. Still to come in this phase: external uptime and heartbeat monitoring, and Resend mail.
