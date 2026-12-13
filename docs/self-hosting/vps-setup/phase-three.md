---
title: "Phase 3: Data, Backups, Monitoring & Mail"
description: "Hardening the VPS for stateful workloads: clean up the pipeline sandbox, lock down outbound Tailscale, then add PostgreSQL, R2 backups, uptime monitoring and Resend mail."
---

# Phase 3: Data, Backups, Monitoring & Mail

With the off-box CI/CD pipeline live and automated, Phase 3 hardens the VPS for stateful workloads—adding self-hosted PostgreSQL, off-site Cloudflare R2 backups, external uptime and heartbeat monitoring, and Resend DNS lockdown.

Before deploying databases or alerting, complete the two prerequisites below to clear out test artifacts and enforce one-way network isolation on the tailnet.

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

## What's Next

PostgreSQL is covered in its own guide: [Side-Quest: Self-Hosted PostgreSQL & Local pgAdmin 4](../../side-quests/postgres-pgadmin.md). **Off-site backups to Cloudflare R2 are next**, and a database should not hold real data until they are in place.
