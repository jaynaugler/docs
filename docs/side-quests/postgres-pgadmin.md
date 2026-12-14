---
title: "Side-Quest: Self-Hosted PostgreSQL & Local pgAdmin 4"
description: "A shared PostgreSQL 18 instance on Coolify, a zero-exposed-port SSH tunnel (pg-tunnel), local pgAdmin 4, and the day-to-day workflow for stateful apps."
---

# Side-Quest: Self-Hosted PostgreSQL & Local pgAdmin 4

Databases are where "it works on my machine" turns into "where did my data go." Let's make that second one less likely.

This guide assumes the VPS, Coolify, and CI/CD pipeline from [Phase 1](../self-hosting/vps-setup/phase-one.md) through [Phase 2.5](../self-hosting/vps-setup/phase-two-five.md) are already in place. It covers:

1. Deploying a shared PostgreSQL 18 instance on the OVH VPS via Coolify.
2. Provisioning an isolated database and role per app.
3. A zero-exposed-port SSH tunnel (`pg-tunnel`) for local access.
4. Local pgAdmin 4 alongside a local PostgreSQL server.
5. The day-to-day workflow for stateful apps.

!!! warning "Set Up Backups Before Storing Real Data"
    This guide does not set up backups. Off-site backups to Cloudflare R2 are covered in [Phase 3](../self-hosting/vps-setup/phase-three.md#5-configure-scheduled-backups-free-tier-retention-caps) (step 5B covers `postgres-primary`). Don't store data you can't lose in `postgres-primary` until they are in place.

---

## 1. Deploy Shared PostgreSQL 18 in Coolify

Run **one shared PostgreSQL instance** inside a dedicated `infrastructure` project, then isolate each app into its own database and least-privilege role. This keeps idle VPS RAM low and gives you a single database target to manage.

1. **Create the project and resource:** In Coolify, create a project named `infrastructure` (or `shared-services`). Inside its `production` environment, click **Add New Resource → PostgreSQL**.
2. **Pin PostgreSQL 18 and save credentials:**
    - Rename the resource (for example, `postgres-primary`).
    - Pin the image to `postgres:18-alpine` (never `latest`—an automatic major-version jump will refuse to mount an older data directory).
    - Leave the initial database as `postgres`, copy the generated **Postgres Password** into your password manager, and click **Save**.
3. **Keep network access private:** Confirm **Public Access** remains set to **Private** (the default) so port `5432` is never exposed to the public internet.
4. **Start the database:** Click **Start** and check the **Logs** tab to confirm PostgreSQL is ready to accept connections.

!!! note "TBD: Persistent Storage Check for PostgreSQL 18"
    **Final version of this step is still to be written and tested.** In theory, you need to confirm that the database's data survives a restart. The official PostgreSQL 18 image changed its default data directory layout compared to earlier majors, so the volume path Coolify mounts by default may need adjusting. The rough plan:

    1. Check the resource's **Persistent Storage** tab and note the mount path.
    2. Compare it against the data directory the image expects (see the official `postgres` image docs for 18).
    3. Create a throwaway table, restart the resource, and confirm the table is still there.
    4. Adjust the mount path if it is not.

!!! info "Cross-Project Networking in Coolify"
    Coolify Projects are organizational folders—they do not isolate Docker networks for standalone containers. Standalone **Databases** and standalone **Docker Image** apps automatically join Coolify's shared `coolify` Docker network, so there is no **Connect to Predefined Network** toggle to enable. *(That toggle only appears on Docker Compose stacks and One-Click Services.)*

### Verify Containers Share the `coolify` Network

On the VPS, list running containers on the `coolify` network:

```bash
docker ps --filter network=coolify --format 'table {{.Names}}\t{{.Status}}'
```

!!! note "Container Names Are Coolify UUIDs"
    Coolify names containers using their resource UUIDs rather than display names. Grab your Postgres container UUID from this list (or from the Coolify URL) for the tunnel commands below.

---

## 2. Provision an Isolated App User & Database

Never give apps the `postgres` superuser login. For each stateful app, open `postgres-primary` → **Terminal** in Coolify, start `psql -U postgres`, and create a dedicated role and database:

```sql
CREATE USER myapp_user WITH PASSWORD 'strong-password-from-password-manager';
CREATE DATABASE myapp_db OWNER myapp_user;
REVOKE ALL ON DATABASE myapp_db FROM PUBLIC;
```

Verify permissions inside `psql`:

- Run `\du`: `myapp_user` should appear with **no extra attributes/roles** (blank attributes column).
- Run `\l`: `myapp_db` should list `myapp_user` as its **Owner**.

Copy the internal hostname from `postgres-primary` → **General → Postgres URL (internal)** and add the scoped connection string to the app's **Environment Variables → Developer View** in Coolify:

```env
DATABASE_URL=postgresql://myapp_user:STRONG_PASSWORD@<internal-postgres-host>:5432/myapp_db
```

!!! warning "URL-Encode Special Characters in Passwords"
    A password containing characters such as `@`, `/`, `:`, `#`, `?`, or `%` breaks the connection string, because they have special meaning in a URL. Either generate passwords from letters and digits only, or percent-encode them (`@` → `%40`, `/` → `%2F`, `#` → `%23`, `:` → `%3A`, `?` → `%3F`, `%` → `%25`). The same applies to the `psql "postgresql://USER:PASS@..."` commands later in this guide.

Quick check from Coolify's Terminal (returns `0` when Postgres is accepting connections):

```bash
pg_isready -d "postgresql://myapp_user:STRONG_PASSWORD@<internal-postgres-host>:5432/myapp_db"
echo $?
```

---

## 3. Local CLI Tools & SSH Tunnel to Coolify Postgres

Because port `5432` stays private, local inspection and GUI access go through a temporary local SSH tunnel over Tailscale (`127.0.0.1:5433` → Postgres container `5432`).

### Install PostgreSQL 18 Client Tools Locally (Ubuntu)

Ubuntu's default repositories often don't carry PostgreSQL 18, so add the official PostgreSQL (PGDG) apt repository first. The `postgresql-common` package ships a script that does this:

```bash
sudo apt install -y postgresql-common
sudo /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh
sudo apt install -y postgresql-client-18
```

Confirm with `psql --version`. If your Ubuntu release is too new or old for the script, follow the manual steps at [postgresql.org/download/linux/ubuntu](https://www.postgresql.org/download/linux/ubuntu/).

### One-Time VPS & SSH Prerequisites

1. **Allow local SSH forwarding on the VPS:** If a tunnel fails with `administratively prohibited`, verify `sudo sshd -T | grep -i allowtcpforwarding`. Set `AllowTcpForwarding local` in `/etc/ssh/sshd_config` (or `/etc/ssh/sshd_config.d/*.conf`), test with `sudo sshd -t`, and run `sudo systemctl reload ssh`.
2. **Allow your VPS SSH user to inspect Docker containers:**

    ```bash
    ssh -t ovh-vps 'sudo usermod -aG docker "$USER"'
    ```

    !!! warning "Re-login required, and docker group is root-equivalent"
        The group change does not apply until you start a new SSH session (disconnect and reconnect). Also, membership in the `docker` group is effectively root access on the VPS, which is a trade-off on an otherwise hardened box. If that bothers you, skip the group change and instead allow only `docker inspect` via a narrow `sudo` rule, then prefix the inspect command with `sudo`.

3. **Add an SSH host alias in local `~/.ssh/config`** (storing your Tailscale IP, user, and custom SSH port):

    ```sshconfig
    Host ovh-vps
      HostName YOUR_VPS_TAILSCALE_IP
      User YOUR_VPS_USER
      Port YOUR_CUSTOM_SSH_PORT
    ```

    Lock down permissions if newly created: `chmod 600 ~/.ssh/config`.

### Manual Tunnel & Verification

1. **Get the Postgres container's current internal IP on the VPS:**

    ```bash
    docker inspect -f '{{(index .NetworkSettings.Networks "coolify").IPAddress}}' <coolify_uuid>
    ```

2. **Open the local tunnel** (leave this terminal open; `Ctrl+C` closes it):

    ```bash
    ssh -v -N -L 127.0.0.1:5433:<CONTAINER_IP>:5432 ovh-vps
    ```

3. **Verify reachability and authentication from a second local terminal:**

    ```bash
    # Check that Postgres is reachable through the tunnel (echo $? should return 0)
    pg_isready -h 127.0.0.1 -p 5433
    echo $?

    # Verify actual user, password, and database access
    psql "postgresql://USER:PASS@127.0.0.1:5433/DBNAME" -c "SELECT current_user, current_database();"
    ```

!!! tip "`pg_isready` vs. `psql`"
    `pg_isready` only verifies that PostgreSQL is listening and accepting TCP connections—it does not validate usernames, passwords, or database names. Always follow up with `psql` to confirm real credentials.

### Automate It with `pg-tunnel`

Docker can reassign container IPs after restarts. Add this helper function to `~/.bashrc` so it resolves the live IP dynamically and binds `127.0.0.1:5433` every time:

```bash
pg-tunnel() {
  local vps="${1:-ovh-vps}"
  local container="${2:-YOUR_COOLIFY_UUID}"
  local ip

  ip="$(ssh "$vps" "docker inspect -f '{{(index .NetworkSettings.Networks \"coolify\").IPAddress}}' $container")" || return 1
  if [[ -z "$ip" ]]; then
    echo "Error: could not resolve IP for container '${container}' on ${vps}." >&2
    return 1
  fi

  echo "Tunnel open: 127.0.0.1:5433 -> ${ip}:5432 via ${vps} (Ctrl+C to close)"
  ssh -N -o ExitOnForwardFailure=yes -L "127.0.0.1:5433:${ip}:5432" "$vps"
}
```

Reload with `source ~/.bashrc`, then run `pg-tunnel` whenever you need production DB access.

!!! warning "Bash Quoting Gotcha"
    Keep `"${1:-ovh-vps}"` (with `1:-`) or a plain string `"ovh-vps"`. Writing `"${ovh-vps}"` triggers Bash's default-value expansion (`$ovh` is unset, so it evaluates to `vps` instead of `ovh-vps`).

---

## 4. Local PostgreSQL & pgAdmin 4 Setup (Ubuntu APT)

Running pgAdmin locally saves VPS RAM and keeps a database admin interface off the public internet.

!!! tip "Desktop Mode Is Lighter"
    The steps below install pgAdmin in **web mode**, which runs Apache in the background all the time. If you would rather skip Apache and the port juggling, the same APT repository offers a desktop package (`pgadmin4-desktop`) that runs as a normal app. The server registration table below works for both.

### Install pgAdmin 4 (Web Mode via APT)

1. Follow the official Ubuntu APT repository instructions at [pgadmin.org/download](https://www.pgadmin.org/download/).
2. **Fix the Apache port `80` conflict:** By default, Apache attempts to bind port `80`, which often conflicts with Docker or local web services and throws an error during setup. Edit Apache's port config:

    ```bash
    sudo nano /etc/apache2/ports.conf
    ```

    Change `Listen 80` to an unused local port (for example, `Listen 8089`), save, and restart Apache:

    ```bash
    sudo systemctl restart apache2
    ```

3. **Run the pgAdmin web setup script** to create your pgAdmin login email and password:

    ```bash
    sudo /usr/pgadmin4/bin/setup-web.sh
    ```

4. Open `http://127.0.0.1:8089/pgadmin4/login?next=/pgadmin4/` in your browser and sign in.

### Install a Local PostgreSQL Server for Development

The pgAdmin APT package installs the client only—install PostgreSQL locally so you have a server listening on `127.0.0.1:5432`. This uses the PGDG repository added in section 3, so your local major version matches production:

```bash
sudo apt update && sudo apt install -y postgresql-18
sudo systemctl enable --now postgresql
```

Set a password for the local `postgres` role (using `\password` prompts interactively, avoiding shell-escaping issues if your password contains special characters):

```bash
sudo -u postgres psql -c "\password postgres"
```

### Register Both Servers in pgAdmin 4

Right-click **Servers → Register → Server** for each environment:

| Field | Local Dev | Coolify Prod (OVH) |
|---|---|---|
| **Name** | `Local Dev` | `Coolify Prod (OVH)` |
| **Background color** | Default | **Red or Orange** (visual guardrail) |
| **Host name/address** | `127.0.0.1` | `127.0.0.1` |
| **Port** | `5432` | `5433` *(requires `pg-tunnel` running)* |
| **Maintenance database** | `postgres` | `postgres` |
| **Username** | `postgres` | `postgres` *(or scoped app user)* |
| **Save password?** | Optional | **Unchecked** (paste from password manager) |
| **SSH Tunnel tab** | Leave blank | **Leave blank** (`pg-tunnel` handles it) |

---

## 5. Day-to-Day App Development Workflow

Day-to-day, **you rarely touch the Coolify database directly.** Development happens against local PostgreSQL, schema changes live in Git as migrations, and app containers apply pending migrations automatically on boot.

### Local Dev Loop (95% of Your Time)

Point your gitignored local `.env` at your local database (either your native APT PostgreSQL service or a per-project `compose.yaml` running `postgres:18-alpine`):

```env
DATABASE_URL=postgresql://postgres:YOUR_LOCAL_PASSWORD@127.0.0.1:5432/myapp_dev
```

Code, seed data, and wipe/reset local dev databases freely with zero impact on production.

### Versioned Migrations in Git

Avoid ad-hoc `ALTER TABLE` commands against production. Track schema changes as sequential migration files committed alongside the app code:

- **SvelteKit / TypeScript:** Drizzle Kit, `dbmate`, or `node-pg-migrate`
- **FastAPI / Python:** Alembic (with SQLAlchemy) or `yoyo-migrations`

### Automatic Migrations on Deploy

Because builds run off-box in GitHub Actions—and Tailscale (`tag:ci`) intentionally restricts runners to Coolify's API port `8000`—CI never talks to Postgres directly. Instead, run pending migrations in your `Dockerfile` `CMD` right before launching the app server:

```dockerfile
# Example: SvelteKit + migrator
CMD ["sh", "-c", "node build/migrate.js && exec node build/index.js"]

# Example: FastAPI + Alembic
CMD ["sh", "-c", "alembic upgrade head && exec uvicorn app.main:app --host 0.0.0.0 --port 8000"]
```

If a migration fails, `&&` aborts before the web server starts, the container's health check fails, and Coolify keeps routing traffic to the previous healthy container.

!!! note "Migrations That Succeed but Are Wrong"
    The `&&` guard only protects against a migration that fails outright. A migration that applies cleanly but is wrong (bad data change, wrong default) is already live. Prefer migrations that can be reversed with a follow-up migration, and take a backup before any risky one (once backups exist, see [Phase 3](../self-hosting/vps-setup/phase-three.md)).

!!! warning "Destructive Schema Changes"
    For breaking changes (dropping or renaming a column/table), split the rollout across two deploys: first ship code that stops reading the old column, then drop the column in a follow-up migration so the old container doesn't break mid-swap.

### Full Lifecycle Cheat Sheet

| Phase | Where It Happens | What You Do |
|---|---|---|
| **One-time app setup** | Coolify (`postgres-primary` Terminal) + App `.env` | Create isolated `myapp_user` + `myapp_db`, paste internal `DATABASE_URL` into the app's Coolify Developer View, run `bootstrap-deploy` (see [Deploy a New Project](deploy-a-new-project.md)). |
| **Daily feature work** | Local machine (`127.0.0.1:5432`) | Code locally, generate and run migrations against local Postgres, inspect tables in pgAdmin `Local Dev`. |
| **Shipping updates** | Git → GitHub Actions → Coolify | `git push origin main`. Actions builds & pushes image → Coolify pulls & swaps → container applies pending migrations on boot. |
| **Rare prod inspection** | `pg-tunnel` (`127.0.0.1:5433`) + pgAdmin | Run `pg-tunnel`, connect to `Coolify Prod (OVH)` in pgAdmin, press `Ctrl+C` to close the tunnel when done. |

---

## Related Guides

- [Deploy a New Project](deploy-a-new-project.md): the per-project checklist this guide plugs into.
- [Phase 2.5: Zero-Exposure CI/CD](../self-hosting/vps-setup/phase-two-five.md): why CI runners can only reach Coolify's API port.
- [Phase 3: Data, Backups & Monitoring](../self-hosting/vps-setup/phase-three.md): off-site R2 backups for `postgres-primary` and Coolify.
