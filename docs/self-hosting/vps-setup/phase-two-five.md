---
title: "Phase 2.5: Zero-Exposure* CI/CD Pipeline"
description: "Wiring up GitHub Actions, a single GitLab Container Registry hub, ephemeral Tailscale runners, and Coolify Docker Image deployments with zero public admin surface."
---

# Phase 2.5: Zero-Exposure\* CI/CD Pipeline

With Phase 1 and Phase 2 done, your VPS is hardened and self-maintaining. Now it's time to wire up **push-to-deploy** without giving up our zero-public-admin posture—and without letting heavy Node/TypeScript builds OOM your VPS.

(Spoiler: I picked the hardest option on purpose. It's a personality trait.)

!!! note "\*Zero-Exposure"
    Not *actually* zero. More like mostly zero. The essence of zero. Super almost not quite, sorta kinda not-really zero.

    What it precisely means: the **administrative and CI path** (Coolify's dashboard and deploy API, plus SSH) is never reachable from the public internet. It's reachable only over Tailscale. It does **not** mean the whole setup is invisible: your apps are public by design, the VPS still has a public IP and an outbound Cloudflare Tunnel, and the registry is pulled over the public internet. Think "private CI/CD for a Tailscale-only Coolify instance." Less catchy, more accurate, so I kept the catchy title and added this footnote.

---

## Choose Your Own Adventure (The 4 Git Deployment Paths)

Before diving in, let's be completely candid: **there are four totally valid ways to hook Git up to a Tailscale-only Coolify instance, and this guide deliberately chooses the hardest one (Option 3).**

| Path | How It Works | Public Attack Surface | Key Trade-Off |
| :--- | :--- | :--- | :--- |
| **1. Manual Deploy** | Push to Git, open Coolify over Tailscale, click **Deploy**. | **Zero** | Zero extra setup. Completely valid if you don't mind clicking a button when you ship. |
| **2. CI + Ephemeral Tailscale (VPS Builds)** | GitHub Actions runs tests, joins Tailscale as `tag:ci`, and triggers Coolify to pull & build on your VPS. | **Zero** | No container registry or `Dockerfile` required, but heavy JS/Node builds still eat your VPS RAM and disk. |
| **3. CI Docker Build + Registry + Tailscale *(This Guide)*** | GitHub Actions builds the Docker image, pushes to GitLab CR, joins Tailscale, and tells Coolify to pull `:latest`. | **Zero** | Most moving parts upfront, but zero public admin exposure, real CI quality gates, and zero VPS build OOMs. |
| **4. Cloudflare WAF Webhook + GitHub App** | Give Coolify a subdomain behind a Cloudflare WAF rule blocking everything (`403`) *except* `/webhooks/*`. | **Minimal (non-zero)** | Closest to native Vercel (no CI YAML per repo, native PR previews), at the cost of exposing Coolify's webhook route. |

!!! tip "Full Disclosure: Option 1 or Option 4 Are Totally Valid"
    If you just want your first project live in five minutes, **Option 1 (Manual Deploy)** is completely fine. If you want effortless Vercel-style push-to-deploy across lots of small repos and are comfortable with a WAF-locked webhook endpoint, **Option 4** is also a great choice.

    This guide walks through **Option 3** because it refuses to open *any* public path to Coolify and keeps heavy container builds off your VPS—so your server stays rock-solid even five projects from now.

---

Instead of building containers on your server or exposing Coolify webhooks to the public internet, we use a **hybrid CI/CD pipeline**:

```text
git push (GitHub)
  └──▶ GitHub Actions (builds Docker image on GitHub's runners)
         ├──▶ Pushes slim image to GitLab Container Registry (1 private hub project)
         └──▶ Joins Tailscale ephemerally (tag:ci → locked to VPS port 8000 only)
                └──▶ POST /api/v1/deploy (deploy-only token)
                       └──▶ Coolify pulls :latest & swaps container (zero VPS build load)
```

!!! info "Why GitHub Actions + GitLab Container Registry?"
    * **GitHub Free** gives generous CI compute (2,000 min/month private, unlimited public), but caps private container storage at 500 MB.
    * **GitLab Free** gives **10 GiB** of private container storage per project plus native automated tag cleanup, and lets you nest multiple apps inside a single `containers` project.
    * Combining them gives you the best of both free tiers while keeping your VPS strictly focused on running lightweight production containers.

---

## 1. Create the GitLab Container Registry Hub (One-Time)

We use one private GitLab project as a personal Docker Hub for all of your apps.

1. In GitLab, create a new **private**, blank project named `containers` (no need to initialize with a README).
    * Your apps will live at nested paths like `registry.gitlab.com/your-gitlab-user/containers/app-name`.
    * *(Note: Using your GitLab username in the registry path is completely safe—usernames are public by design, while the private project blocks all unauthenticated pulls and pushes.)*
2. **Enable automatic cleanup immediately** so old image layers never hit the 10 GiB limit:
    * Go to **Settings → Packages and registries → Cleanup policies** and toggle it **On**.
    * Set it to run **every day**, keep tags matching `latest`, keep the **5 most recent tags** per image, and remove older tags after **7 days**.
3. **Create two scoped Deploy Tokens** under **Settings → Repository → Deploy tokens** (save both usernames and passwords in your password manager right away):
    * **VPS Pull Token:** Name it `vps-pull`, leave expiration blank (and put a yearly [rotation](../../side-quests/credential-rotation.md) reminder in your calendar), and check **only** `read_registry`.
    * **CI Push Token:** Name it `gh-actions-push`, leave expiration blank, and check **both** `read_registry` and `write_registry`.

!!! warning "Gotcha: Refresh After Creating the First Token"
    GitLab's UI sometimes won't display the second token cleanly right after you create the first one. **Refresh the page** after saving `vps-pull`, then create `gh-actions-push`.

!!! note "Container Registry vs. Package Registry"
    Leave `read_package_registry` and `write_package_registry` unchecked—we are dockerizing everything, so we only use the **Container Registry** (**Deploy → Container registry**).

---

## 2. Log Your VPS Into GitLab Registry (One-Time)

SSH into your VPS (`ssh ovh-vps`) and authenticate Docker **as `root`**, since Coolify executes image pulls using `/root/.docker/config.json`.

```bash
sudo -H docker login registry.gitlab.com -u PASTE_VPS_PULL_USERNAME
```

Paste your `vps-pull` token password when prompted.

!!! warning "Gotcha: Always Use `sudo -H`"
    Plain `sudo` on Ubuntu preserves your regular user's `$HOME` variable, so `docker login` will print `Login Succeeded` while silently saving credentials to `~/.docker/config.json` instead of `/root/.docker/config.json`—causing Coolify pulls to fail with `unauthorized`. If you accidentally ran it without `-H`, re-run with `sudo -H` and clean up the stray file with `sudo rm -f ~/.docker/config.json`.

**Verify:**

```bash
sudo grep "registry.gitlab.com" /root/.docker/config.json
```

Confirm `"registry.gitlab.com"` appears in the output.

---

## 3. Lock Down Tailscale for Ephemeral CI (One-Time)

By default, Tailscale lets every device talk to every other device. We'll restrict normal access to your human devices (`autogroup:member`) and lock CI runners (`tag:ci`) strictly to Coolify's API port (`8000`)—never SSH or your personal machines.

1. Open the Tailscale Admin Console → **Access controls → JSON Editor** and update your policy (replace `VPS_TAILSCALE_IP` with your VPS's `100.x.x.x` address):

    ```json
    {
      "tagOwners": {
        "tag:ci": ["autogroup:admin"]
      },
      "grants": [
        {
          "src": ["autogroup:member"],
          "dst": ["*"],
          "ip": ["*"]
        },
        {
          "src": ["tag:ci"],
          "dst": ["VPS_TAILSCALE_IP"],
          "ip": ["tcp:8000"]
        }
      ]
    }
    ```

2. Click **Save** and confirm `ssh ovh-vps` still works normally.
3. Generate an OAuth client under **Settings → Trust credentials** (OAuth clients) so you never have to rotate 90-day static auth keys:
    * Give it a description (e.g., `github-actions-deploy`).
    * Under **Keys**, enable **Auth Keys → Write** (note: selecting **Write** automatically includes **Read**, which is expected and fine).
    * Assign the tag **`tag:ci`** and click **Generate**.
    * Save the **Client ID** and **Client Secret** (`tskey-client-...`) in your password manager.

!!! warning "Gotcha: Missing `Auth Keys → Write` Causes a `404`"
    `tailscale/github-action@v3` requires **Auth Keys → Write** with `tag:ci` attached. If you only grant Device permissions, GitHub Actions will loop and fail with `Status: 404, Message: "not found"`.

---

## 4. Enable Coolify's Deploy-Only API (One-Time)

1. In Coolify, go to **Keys & Tokens → API tokens** and enable **API Access**.
2. You will see a warning: *"API access is open to every source."* Set **Allowed IPs** to Tailscale's full CGNAT range:
    * `100.64.0.0/10`
    * *(Do **not** enter a single IP—ephemeral GitHub Actions runners get a brand-new `100.x.x.x` IP on every run.)*
3. Create a new API token named `gh-actions-deploy`:
    * Select **only** the **`deploy`** permission.
    * Set expiration to **Never** (safe here because it's `deploy`-only and locked to Tailscale). "Never" still means you should rotate it eventually; see [Credential Rotation](../../side-quests/credential-rotation.md).
    * Save the token in your password manager.

**Verify (Dry Run):**
From your local machine over Tailscale, send a `POST` request without an app UUID:

```bash
curl -i -X POST \
  -H "Authorization: Bearer YOUR_COOLIFY_TOKEN" \
  "http://VPS_TAILSCALE_IP:8000/api/v1/deploy"
```

!!! success "Expected Result: HTTP `400`"
    Getting `HTTP/1.1 400 Bad Request` with `{"message":"You must provide uuid or tag"}` is a **100% pass**—it proves your request cleared Tailscale, Coolify's `100.64.0.0/10` IP allowlist, and Bearer token authentication.
    *(Note: Leaving off `-X POST` returns `405 Method Not Allowed`, because `/api/v1/deploy` rejects `GET` requests.)*

---

## 5. End-to-End Plumbing Test (`pipeline-test`)

Before wiring up a real app, prove the entire loop with a ~20 MB `nginx:alpine` container.

### A. Create the Coolify Resource

1. In Coolify, create a throwaway project and click **+ Add New Resource → Docker Image**.
2. Set **Image** to `registry.gitlab.com/your-gitlab-user/containers/pipeline-test` and **Tag** to `latest`.
3. Under **General**, set **Domains** to `https://test.yourdomain.com`, set **Ports Exposes** to `80`, and click **Save** *(do not click Deploy yet)*.
4. Copy the app's **UUID** from the browser URL bar (the random string after `/application/`).

### B. Add GitHub Actions Secrets

Create a test GitHub repo named `pipeline-test`, then go to **Settings → Secrets and variables → Actions** and add these 7 **Repository secrets**:

| Secret Name | Value |
| :--- | :--- |
| `GITLAB_REGISTRY_USER` | `gh-actions-push` deploy token username |
| `GITLAB_REGISTRY_TOKEN` | `gh-actions-push` deploy token password |
| `TS_OAUTH_CLIENT_ID` | Tailscale OAuth Client ID |
| `TS_OAUTH_SECRET` | Tailscale OAuth Client Secret (`tskey-client-...`) |
| `VPS_TAILSCALE_IP` | Your VPS `100.x.x.x` Tailscale IP |
| `COOLIFY_TOKEN` | Your `deploy`-only Coolify API token |
| `COOLIFY_APP_UUID` | The Coolify UUID copied above |

### C. Push the Test Files

Add these three files to your repo (replace `your-gitlab-user` in `deploy.yml` with your lowercase GitLab username):

**`index.html`**

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>Pipeline Test</title>
  </head>
  <body style="font-family: sans-serif; padding: 3rem;">
    <h1>Plumbing works — v1</h1>
  </body>
</html>
```

**`Dockerfile`**

```dockerfile
FROM nginx:alpine
COPY index.html /usr/share/nginx/html/index.html
EXPOSE 80
```

**`.github/workflows/deploy.yml`**

```yaml
name: Build and Deploy

on:
  push:
    branches: ["main"]
  workflow_dispatch:

env:
  IMAGE_NAME: registry.gitlab.com/your-gitlab-user/containers/pipeline-test

jobs:
  build-and-deploy:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout code
        uses: actions/checkout@v4

      - name: Compute short commit SHA
        run: echo "SHORT_SHA=${GITHUB_SHA::7}" >> "$GITHUB_ENV"

      - name: Set up Docker Buildx
        uses: docker/setup-buildx-action@v3

      - name: Log in to GitLab Container Registry
        uses: docker/login-action@v3
        with:
          registry: registry.gitlab.com
          username: ${{ secrets.GITLAB_REGISTRY_USER }}
          password: ${{ secrets.GITLAB_REGISTRY_TOKEN }}

      - name: Build and push image
        uses: docker/build-push-action@v6
        with:
          context: .
          push: true
          tags: |
            ${{ env.IMAGE_NAME }}:latest
            ${{ env.IMAGE_NAME }}:sha-${{ env.SHORT_SHA }}
          cache-from: type=gha
          cache-to: type=gha,mode=max

      - name: Connect to Tailscale (ephemeral)
        uses: tailscale/github-action@v3
        with:
          oauth-client-id: ${{ secrets.TS_OAUTH_CLIENT_ID }}
          oauth-secret: ${{ secrets.TS_OAUTH_SECRET }}
          tags: tag:ci

      - name: Trigger Coolify deployment
        run: |
          curl -fsS -X POST \
            -H "Authorization: Bearer ${{ secrets.COOLIFY_TOKEN }}" \
            "http://${{ secrets.VPS_TAILSCALE_IP }}:8000/api/v1/deploy?uuid=${{ secrets.COOLIFY_APP_UUID }}&force=true"
```

Commit and push to `main`:

```bash
git add .
git commit -m "test: v1 plumbing"
git push -u origin main
```

!!! success "Verify All Four Checkpoints"
    1. **GitHub → Actions:** Every step turns green (ignore the harmless `sudo: preserving the entire environment is not supported, '-E' is ignored` warning in the Tailscale step).
    2. **GitLab → `containers` → Deploy → Container registry:** Click into the nested `pipeline-test` row and confirm both `latest` and `sha-xxxxxxx` are present.
    3. **Coolify → Deployments:** Coolify pulls the image and starts the container.
    4. **Browser:** Open `https://test.yourdomain.com` and confirm **Plumbing works — v1** loads over Cloudflare HTTPS.

Finally, bump `v1` to `v2` in `index.html`, commit, and push. Confirm `https://test.yourdomain.com` updates automatically within ~30 seconds without touching Coolify, and verify no lingering `tag:ci` runner remains in **Tailscale → Machines**. Once verified, delete the throwaway `pipeline-test` resource in Coolify, its folder in GitLab's Container Registry, and the test GitHub repo.

---

## Phase 2.5 Gotchas Summary

| Gotcha | What Happens | The Fix |
| :--- | :--- | :--- |
| **GitLab second deploy token hidden** | UI doesn't show the second token form/entry right after creating the first. | Refresh the **Deploy tokens** page after creating `vps-pull`. |
| **Plain `sudo docker login`** | Prints `Login Succeeded`, but writes to `~/.docker/config.json` instead of `/root/`. | Always use `sudo -H docker login ...` and remove `~/.docker/config.json`. |
| **Tailscale `Status: 404, Message: "not found"`** | `tailscale/github-action@v3` cannot mint an ephemeral key. | Ensure the OAuth client under **Trust credentials** has **Keys → Auth Keys → Write** with `tag:ci` attached. |
| **Coolify API `405 Method Not Allowed`** | Plain `curl` sends `GET`, which `/api/v1/deploy` rejects. | Always pass `-X POST` in both manual tests and `deploy.yml`. |
| **Coolify API `Allowed IPs` with static IP** | Ephemeral CI runners get blocked with `403`. | Allowlist Tailscale's full CGNAT range: `100.64.0.0/10`. |
| **Harmless `sudo -E` warning in Actions** | GitHub Ubuntu runners print `'-E' is ignored` during Tailscale setup. | Safe to ignore as long as the step exits green. |

!!! tip "Deploying a new project?"
    The per-project checklist lives in [Deploy a New Project](../../side-quests/deploy-a-new-project.md).

!!! tip "Next up"
    Continue with [Phase 3: Data, Backups & Monitoring](phase-three.md).
