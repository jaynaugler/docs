---
title: "Side-Quest: Deploy a New Project"
description: "The per-project checklist for shipping a new app: Dockerfile, GitLab image name, Coolify resource, bootstrap script, and GitHub Actions."
---

# Side-Quest: Deploy a New Project

The repeatable, per-project checklist for taking a fresh repo from scaffold to live on its own subdomain. It exists because I kept forgetting the same two steps. This assumes the one-time infrastructure from [Phase 2.5: Zero-Exposure CI/CD](../self-hosting/vps-setup/phase-two-five.md) is already in place.

The other half of the pipeline is [`ci-templates`](https://github.com/jaynaugler/ci-templates). It holds the reusable GitHub Actions workflow, the Dockerfile templates, and the bootstrap script used below. Set it up locally once before your first deploy.

---

## One-Time Local Setup

### 1. Install the Prerequisites

You need the [GitHub CLI](https://cli.github.com) (`gh`, authenticated) and [`age`](https://github.com/FiloSottile/age). The script also needs `base64`, `tr`, `diff`, and `mktemp`, which are standard on Linux and macOS.

!!! warning "Bash 5.1 or newer"
    The script decrypts your vault in memory and refuses to run on older Bash, which can back here-strings with a temp file on disk. macOS ships Bash 3.2, so run `brew install bash` and make sure the new one comes first on your `PATH`.

### 2. Clone the Templates

```bash
git clone https://github.com/jaynaugler/ci-templates.git
```

### 3. Symlink the Bootstrap Script

Put `bootstrap-deploy` somewhere on your `PATH`:

```bash
ln -s "$(pwd)/ci-templates/scripts/bootstrap-deploy.sh" ~/.local/bin/bootstrap-deploy
```

### 4. Create the Encrypted Vault

```bash
bootstrap-deploy --init
```

This creates an `age`-encrypted vault at `~/.config/vps-deploy/secrets.env.age`. It lives on your machine and is never inside a repo. It stores the shared credentials that get pushed to each project's GitHub secrets:

| Secret | What it is |
| :--- | :--- |
| `GITLAB_REGISTRY_USER` / `GITLAB_REGISTRY_TOKEN` | GitLab credentials with registry push access. |
| `TS_OAUTH_CLIENT_ID` / `TS_OAUTH_SECRET` | Tailscale OAuth client allowed to create nodes tagged `tag:ci`. |
| `VPS_TAILSCALE_IP` | The Coolify host's Tailscale address (`100.64.0.0/10`). |
| `COOLIFY_TOKEN` | Coolify API token. Use a deploy-only token. |

The seventh secret, `COOLIFY_APP_UUID`, is different for every app. The script asks for it each time you run it.

Two more vault entries aren't secrets but feed the generated workflow: `CI_WORKFLOW_REF` and `GITLAB_USERNAME`.

!!! info "Tailnet ACLs"
    Your tailnet ACLs must allow `tag:ci` to reach the Coolify host on port 8000. If you followed Phase 2.5, this is already done.

---

## 1. Scaffold the Project

Scaffold the project like normal.

## 2. Add a Dockerfile and `.dockerignore`

Add the relevant `Dockerfile` and a `.dockerignore` to the project. Keep `node_modules`, `.env`, and similar files out of the image.

Start from a template in [`ci-templates/dockerfiles`](https://github.com/jaynaugler/ci-templates/tree/main/dockerfiles):

| Template | Stack | Port |
| :--- | :--- | :--- |
| `sveltekit-pnpm.Dockerfile` | Node 24 / pnpm SvelteKit, non-root, healthcheck on `/api/health` | `3000` |
| `fastapi.Dockerfile` | Python 3.13 / uvicorn, non-root, healthcheck on `/api/health` | `8000` |
| `static-zensical.Dockerfile` | Static site build served by unprivileged nginx | `8080` |

Copy the one you need into the project root as `Dockerfile`, then:

1. Build the image locally.
2. Run it and validate that it works.
3. Commit and push, **including the `Dockerfile`**.

## 3. Create the Resource in Coolify

1. In Coolify, create a new **Project**.
2. Add a **New Resource** and select **Docker Image**.
3. Name the image using this pattern:

    ```text
    registry.gitlab.com/YOUR_GITLAB_USER/containers/IMAGE_SUBNAME
    ```

!!! warning "All lowercase"
    `IMAGE_SUBNAME` must match the repo name, and it must be **lowercase**. GitLab image names can't contain capital letters.

## 4. Name It and Set Environment Variables

While you're still in Coolify:

1. Change the resource name to something meaningful, and do the same for the subdomain.
2. Go to **Environment variables → Developer view** and paste in your `.env`.
3. Swap any local URLs for their production values before saving.

!!! danger "Use dynamic env imports (SvelteKit)"
    Avoid `$env/static/public` and `$env/static/private`. Use `$env/dynamic/public` and `$env/dynamic/private` instead. Build and run are separate in this infrastructure, so static values aren't available at build time.

    This note is SvelteKit-specific. **Check your framework** for its equivalent.

## 5. Grab the UUID and Set the Port

1. Copy the application UUID from the URL. It's the last segment of `/application/UUID_YOU_WANT`.
2. Set **Ports Exposes** to match the port in your `Dockerfile`:

    | Framework | Port |
    | :--- | :--- |
    | SvelteKit | `3000` |
    | Zensical | `8080` |
    | FastAPI | `8000` |

## 6. Run the Bootstrap Script

From inside your project's repo, run `bootstrap-deploy` and answer the prompts:

1. Paste in the **repo URL**.
2. Paste in the **Coolify UUID**.
3. Press **Enter** to accept the default container name. This works as long as the repo name and the image name match the one you added in Coolify.

Then pull the generated workflow into your local checkout:

```bash
git pull
```

This brings in `deploy.yml`, a small caller workflow that uses the reusable workflow in `ci-templates`. The workflow builds the image with Buildx, pushes it to the GitLab registry, joins your tailnet as an ephemeral node, and calls the Coolify deploy API. Pull requests only build the image; they never push or deploy.

!!! tip "Useful flags"
    * `--dry-run` previews the secrets, the diff against any existing workflow, and the generated `deploy.yml`.
    * `--pr` proposes `deploy.yml` in a pull request instead of committing it. Use it when the default branch is protected.
    * `--secrets-only` pushes secrets without touching the workflow. Use it for repos where you've customized `deploy.yml`, or after rotating a credential.
    * `--rotate KEY` changes one vault entry. Run it once, then `--secrets-only` on each repo. The full why and how is in [Credential Rotation](credential-rotation.md).

    See the [`ci-templates` README](https://github.com/jaynaugler/ci-templates#bootstrapping-a-repo) for the full details.

## 7. Watch the GitHub Action

1. Go to GitHub → **Actions** and wait for **Build and Deploy** to show a green check mark.
2. If it fails, click in to read the error and troubleshoot.

!!! tip "Missing secrets"
    You can also check **Settings → Secrets and variables → Actions**. All **7 secrets** should exist there. A missing one should already have failed loudly when you ran the bootstrap script locally.

## 8. Open Your Subdomain

In Coolify, open your subdomain. The project should be up and running on its custom subdomain.

---

## Quick Checklist

- [ ] `ci-templates` cloned, `bootstrap-deploy` symlinked, vault created (one-time)
- [ ] Project scaffolded
- [ ] `Dockerfile` and `.dockerignore` added, built and tested locally, pushed
- [ ] Coolify Docker Image resource created with a lowercase image name
- [ ] Resource and subdomain renamed
- [ ] `.env` pasted into Developer view with production URLs
- [ ] Dynamic env imports used (framework-specific)
- [ ] Ports Exposes matches the `Dockerfile`
- [ ] `bootstrap-deploy` run, then `git pull`
- [ ] GitHub Action is green
- [ ] Subdomain loads

---

## Reference

* [`ci-templates` README](https://github.com/jaynaugler/ci-templates#readme): reusable workflow inputs, secrets, and bootstrap script behavior.
