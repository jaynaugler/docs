---
title: "Side-Quest: Credential Rotation"
description: "Why and how to rotate the credentials this stack creates: GitLab deploy tokens, Tailscale OAuth clients, Coolify API tokens, GitHub Actions secrets, Cloudflare tunnel and R2 tokens, and database passwords."
---

# Side-Quest: Credential Rotation

The earlier phases are very good at *creating* credentials and storing them in a password manager. They are much less good at telling you what to do with them a year later. This page is that missing chapter.

Several tokens in this stack are deliberately created with **no expiration**: the GitLab deploy tokens, the Coolify `deploy` token, and the Tailscale OAuth client. That's a reasonable trade-off, because they're tightly scoped and a forgotten expiry date that breaks your deploys at 2 a.m. is its own kind of incident. But "never expires" really means "valid until someone remembers to revoke it." That someone is you, and I'm not going to pretend I'm great at calendar reminders either.

---

## Why Bother?

- **Non-expiring tokens are forever tokens.** A token that leaks into a CI log, a screenshot, a backup, or an old laptop is valid until you revoke it, however long ago it leaked.
- **Scope limits the damage, rotation limits the window.** The tokens here are scoped to be boring if stolen. Rotating shortens how long a stolen one stays useful.
- **Rotation is a skill you want to have practiced.** The first time you rotate a credential should not be during a suspected breach. Do it once on a calm afternoon and the emergency version is just the same steps, faster.
- **Things change hands.** Every time you retire a machine, stop using a project, or hand someone access, the credentials that machine or person could see are worth replacing.

!!! tip "A reasonable rhythm"
    Rotate everything **once a year** and **immediately** after any suspected leak, a lost device, or a retired project. A yearly calendar reminder titled "rotate the keys" is enough. Nobody's grading you.

---

## The Safe Order: Add, Switch, Test, Revoke

For a normal (non-emergency) rotation, never delete the old credential first. That's how you get a broken pipeline and no idea which half is wrong.

1. **Create** the replacement with the same scope and permissions as the old one.
2. **Update** everything that uses it.
3. **Test** that the new one works end to end.
4. **Revoke** the old one, and confirm it no longer works.

!!! warning "If you suspect a leak, flip the order"
    For a compromised credential, **revoke first**, then create and deploy the replacement. A few minutes of broken deploys is cheaper than leaving a known-leaked token alive while you tidy up.

---

## Credential Inventory

| Credential | Created in | Used by | Expires? |
| :--- | :--- | :--- | :--- |
| GitLab `vps-pull` deploy token | [Phase 2.5](../self-hosting/vps-setup/phase-two-five.md) | Docker on the VPS (`/root/.docker/config.json`) | No |
| GitLab `gh-actions-push` deploy token | Phase 2.5 | GitHub Actions secrets | No |
| Tailscale OAuth client (`tag:ci`) | Phase 2.5 | GitHub Actions secrets | No |
| Coolify `gh-actions-deploy` API token | Phase 2.5 | GitHub Actions secrets | No (set to Never) |
| GitHub Actions secrets | Phase 2.5 / [Deploy a New Project](deploy-a-new-project.md) | Every project's workflow | No |
| Cloudflare Tunnel token | [Cloudflare Tunnel](cloudflare-tunnel.md) | `cloudflared` service on the VPS | No |
| Cloudflare R2 API token | [Phase 3](../self-hosting/vps-setup/phase-three.md) | Coolify backup storage | No |
| Database passwords | [PostgreSQL & pgAdmin](postgres-pgadmin.md) | App `DATABASE_URL`s, pgAdmin | No |
| Discord webhook URL | Phase 2 / Phase 3 | Coolify and Healthchecks.io notifications | No |

---

## 1. GitLab Deploy Tokens

GitLab deploy tokens can't be edited in place. You create a new one and revoke the old one. The token **username changes too**, so you'll replace both the username and the password.

**`gh-actions-push` (used by CI):**

1. In GitLab, open **Settings → Repository → Deploy tokens** on the `containers` project and create a new token with `read_registry` and `write_registry`. Use a dated name such as `gh-actions-push-2026` so you can tell old from new.
2. Save the new username and password in your password manager.
3. Update the vault, then push to every project:

    ```bash
    bootstrap-deploy --rotate GITLAB_REGISTRY_USER
    bootstrap-deploy --rotate GITLAB_REGISTRY_TOKEN
    # then, in each project repo:
    bootstrap-deploy --secrets-only
    ```

4. Trigger a deploy and confirm the GitHub Action is green.
5. Back in GitLab, **revoke** the old `gh-actions-push` token.

**`vps-pull` (used by the VPS):**

1. Create a new token with **only** `read_registry`.
2. On the VPS, log in again as root so Coolify picks it up:

    ```bash
    sudo -H docker login registry.gitlab.com -u NEW_VPS_PULL_USERNAME
    ```

3. Redeploy any app in Coolify and confirm the image pull still works.
4. Revoke the old `vps-pull` token.

---

## 2. Tailscale OAuth Client

1. In the Tailscale admin console, open **Settings → Trust credentials** and create a new OAuth client with the same scope as before: **Auth Keys → Write** and the tag **`tag:ci`**.
2. Save the new Client ID and Client Secret in your password manager.
3. Update the vault, then push to every project:

    ```bash
    bootstrap-deploy --rotate TS_OAUTH_CLIENT_ID
    bootstrap-deploy --rotate TS_OAUTH_SECRET
    # then, in each project repo:
    bootstrap-deploy --secrets-only
    ```

4. Trigger a deploy and confirm the runner still joins the tailnet.
5. **Revoke** the old OAuth client under **Settings → Trust credentials**.

!!! note "Revoking doesn't clean up everything it touched"
    Revoking a Tailscale credential invalidates its active access tokens, but not the auth keys it already minted. Those stay valid until they expire. Ephemeral CI nodes disappear on their own, so this mainly matters if you're revoking because of a leak. In that case, check the Tailscale audit logs for anything the old client created.

---

## 3. Coolify API Token

Coolify's own guidance for rotation is the same add, switch, test, revoke flow.

1. In Coolify, open **Keys & Tokens → API tokens** and create a new token named `gh-actions-deploy-2026` with **only** the `deploy` permission. Confirm **Allowed IPs** is still `100.64.0.0/10`.
2. Save it in your password manager.
3. Update the vault, then push to every project:

    ```bash
    bootstrap-deploy --rotate COOLIFY_TOKEN
    # then, in each project repo:
    bootstrap-deploy --secrets-only
    ```

4. Re-run the dry-run check from Phase 2.5 (a `400` with `You must provide uuid or tag` is a pass), then trigger a real deploy.
5. Back in **Keys & Tokens → API tokens**, **revoke** the old token. Confirm it now returns `401 Unauthenticated`.

---

## 4. GitHub Actions Secrets

GitHub Actions secrets are write-only, so you can't look at them to see what's stale. Rotating a secret means overwriting it, which the steps above already do through `bootstrap-deploy --secrets-only`.

Two housekeeping habits are worth the effort:

- **Audit old repos.** A project you've stopped deploying may still hold live credentials in its **Settings → Secrets and variables → Actions**. Delete the secrets (or the repo) when you retire a project.
- **Remember the per-repo step.** `--rotate` only updates the vault on your machine. Until you run `--secrets-only` in each repo, GitHub is still holding the old value.

---

## 5. Cloudflare

**Tunnel token (`cloudflared`):**

1. In the Cloudflare dashboard, open **Zero Trust → Networks → Tunnels**, select your tunnel, and choose **Refresh token** on the **Overview** tab. Copy the new install command.
2. On the VPS, reinstall the service with the new token:

    ```bash
    sudo cloudflared service uninstall
    sudo cloudflared service install <NEW_TOKEN>
    sudo systemctl status cloudflared --no-pager
    ```

3. Confirm the tunnel shows **Healthy** and your sites load.

Cloudflare's guidance is to rotate half of your `cloudflared` replicas at a time so traffic never drops. With a single connector on one VPS there's no other replica to carry traffic, so expect a brief blip while the service restarts. Do it when nobody's watching.

**R2 API token (`coolify-r2-backups`):**

1. Create a new bucket-scoped token with **Object Read & Write**, limited to `coolify-backups`.
2. In Coolify, open **Integrations → Storage**, update the **Access Key / Secret Key**, and click **Validate Connection & Continue**.
3. Run a backup manually and confirm it lands in the bucket.
4. Delete the old token in the Cloudflare dashboard.

---

## 6. Database Credentials

**App roles (`myapp_user`):**

1. Generate a new password (letters and digits only, or percent-encode it; see the [URL-encoding warning](postgres-pgadmin.md)).
2. In Coolify, open `postgres-primary` → **Terminal**, run `psql -U postgres`, and change it:

    ```sql
    ALTER ROLE myapp_user WITH PASSWORD 'new-password-from-password-manager';
    ```

3. Update `DATABASE_URL` in the app's **Environment Variables** in Coolify and redeploy.
4. Confirm the app connects. The old password stops working the moment you run `ALTER ROLE`, so keep steps 2 and 3 close together. Expect a short window where the app can't connect.

**The `postgres` superuser:**

The PostgreSQL image only reads its password variable when it first creates an empty data directory. Changing the password in Coolify's resource settings does **not** change the password inside an existing database. Change it in `psql` first (`ALTER ROLE postgres WITH PASSWORD '...';`), then update the value in Coolify and your password manager so they match.

**pgAdmin:** update the stored password (or just re-enter it from your password manager) after any change.

---

## 7. Everything Else

| Credential | How to rotate |
| :--- | :--- |
| **Discord webhook** | Delete the webhook in **Edit Channel → Integrations → Webhooks**, create a new one, then update Coolify's Discord notification settings and the Healthchecks.io integration. |
| **Healthchecks.io ping URLs** | Treat the URL as a secret. If one leaks, anyone can fake a heartbeat. Regenerate the check's URL and update the root cron that pings it. |
| **SSH key** | Generate a new Ed25519 key, add it to `authorized_keys`, confirm login works in a second terminal, then remove the old one. Never remove the old key before the new one is proven. |
| **Cloudflare Origin Certificate** | Lasts 15 years, so put a reminder in your calendar and enjoy not thinking about it. |
| **Coolify `APP_KEY`** | Don't rotate it as routine maintenance. It encrypts everything Coolify stores, and changing it carelessly can break your install. Treat it as a keep-safe-offline secret instead, as in [Phase 3](../self-hosting/vps-setup/phase-three.md). |

---

## Rotation Checklist

- [ ] GitLab `gh-actions-push` token replaced; vault updated; `--secrets-only` run in every repo; old token revoked
- [ ] GitLab `vps-pull` token replaced; `sudo -H docker login` re-run; old token revoked
- [ ] Tailscale OAuth client replaced; vault and repos updated; old client revoked
- [ ] Coolify `deploy` API token replaced; dry-run and real deploy pass; old token returns `401`
- [ ] Unused repos checked for leftover Actions secrets
- [ ] Cloudflare tunnel token refreshed and `cloudflared` reinstalled
- [ ] R2 API token replaced in Coolify; manual backup succeeds; old token deleted
- [ ] App database passwords changed and `DATABASE_URL`s updated
- [ ] `postgres` superuser password changed in `psql` and in Coolify
- [ ] Discord webhook and Healthchecks.io URLs replaced if exposed
- [ ] Password manager entries updated and old ones removed

---

## Related Guides

- [Phase 2.5: Zero-Exposure\* CI/CD](../self-hosting/vps-setup/phase-two-five.md): where most of these credentials are created.
- [Deploy a New Project](deploy-a-new-project.md): the `bootstrap-deploy` vault and the `--rotate` / `--secrets-only` flags.
- [Phase 3: Data, Backups & Monitoring](../self-hosting/vps-setup/phase-three.md): the R2 token, `APP_KEY`, and Discord webhook.
