---
title: "Phase 1: Self-Hosting on an OVHcloud VPS"
description: "The hardened Coolify + Tailscale + Cloudflare playbook for an unmanaged Ubuntu VPS on OVHcloud."
---

# Phase 1: Self-Hosting on an OVHcloud VPS

!!! info "New here? Read Phase 0 first"
    [Phase 0: Read This First](phase-zero.md) covers the scope, assumptions, and trust boundaries for this whole series.

A practical, end-to-end guide to turning a fresh unmanaged Ubuntu 26.04 VPS on OVHcloud into a locked-down, self-hosted PaaS (like a private, flat-rate Vercel/Heroku) with automatic HTTPS, wildcard subdomains, zero public SSH exposure, and Cloudflare DDoS/WAF protection.

Budget an evening and keep a password manager open. Getting locked out of your own server is educational, but not in a fun way.

---

## Before You Start (Prerequisites)

Tick these off before opening your terminal:

- [ ] **Provisioned OVHcloud VPS running Ubuntu 26.04:** Have your initial `ubuntu` login credentials and public IPv4/IPv6 addresses from OVHcloud's welcome email handy. *(Stick to **Ubuntu 26.04**—other distros or older Ubuntu releases handle `ssh.socket` and `cloud-init` SSH drop-ins differently.)*
- [ ] **A Password Manager (e.g., Proton Pass Free):** Needed from **Step 1**. You will store your Linux `sudo` password, SSH key passphrase, Coolify's master `/data/coolify/source/.env` (`APP_KEY`), and your Cloudflare Origin Certificate private key off the server.
- [ ] **Tailscale Account (Tailnet):** Needed early (Step 3). Sign up for a free Tailscale account and install the Tailscale client on your main desktop/laptop before locking SSH down to `tailscale0`.
- [ ] **Local Terminal with OpenSSH:** Native on Linux/macOS, or **WSL2** / Windows OpenSSH on Windows, so `ssh`, `ssh-keygen`, `nc`, and `curl` are ready.
- [ ] **Cloudflare Account + Domain (only needed near the end):** You can complete Steps 1 through 7 (OS hardening, SSH rotation, Tailscale, OVH Edge Firewall, Coolify install, and IPv6 lockdown) without a domain.
    * *Timing tip:* If you already own a domain at another registrar (Namecheap, Porkbun, etc.), point its nameservers to Cloudflare **before** you start so DNS propagation finishes in the background. If you are buying a fresh domain directly through Cloudflare Registrar, it activates almost instantly and can wait until Step 8.

!!! note "Placeholders"

    Replace these values with your own throughout the guide:

    * `YOUR_VPS_IPV4` — Your VPS public IPv4 address from OVHcloud
    * `YOUR_VPS_IPV6` — Your VPS public IPv6 address from OVHcloud
    * `YOUR_TAILSCALE_IP` — Your VPS `100.x.y.z` Tailscale IPv4 address
    * `youruser` — Your dedicated non-root Linux username
    * `53333` — Your chosen custom SSH port (pick any high port between `49152` and `65535`)
    * `yourdomain.com` — Your domain registered/managed on Cloudflare

---

## 1. Architecture & Tool Stack

The goal of this setup is **zero public administrative surface**. At the end of this phase, the public internet can only talk to your web apps through Cloudflare on ports `80` and `443`; the [Cloudflare Tunnel side-quest](../../side-quests/cloudflare-tunnel.md) then closes even those. SSH, Coolify's dashboard, and databases are invisible to internet scanners.

!!! warning "Lessons Learned: Proxying Does Not Lock Down the Origin"
    Yes, the steps below have you open `80` and `443`. I wrote them, shipped them, and learned better afterwards. Consider this my apology in admonition form.

    Opening ports `80` and `443` to the public internet, even behind Cloudflare's proxy, leaves your VPS origin IP directly reachable. Automated scanners (such as Shodan and Censys) sweep IPv4 on port `443`, read your domain off the Origin Certificate's SAN field, and can send traffic straight to Traefik, bypassing Cloudflare's WAF and any future Access gates.

    **Recommended:** Before moving on to Phase 2, jump to [Side-Quest: Cloudflare Tunnel & Origin Lockdown](../../side-quests/cloudflare-tunnel.md) to switch ingress to an outbound `cloudflared` tunnel with strict TLS and close ports `80` and `443` across your upstream firewall, UFW, and `DOCKER-USER`.

```
PUBLIC VISITORS (HTTPS)
  Browser ──▶ Cloudflare Edge (WAF / Orange Cloud / Full Strict SSL)
                ──▶ OVHcloud Edge Firewall (IPv4: permits 80/443 only; closed by the Tunnel side-quest)
                      ──▶ Coolify Traefik Proxy (15-yr Cloudflare Origin Cert)
                            ──▶ Your Dockerized Apps (Internal Docker Network)
                                  └──▶ Databases (Internal only, zero host ports)

ADMIN ACCESS (PRIVATE ONLY)
  Desktop / Laptop ──▶ Tailscale WireGuard Tunnel (UDP 41641)
                         ├──▶ SSH on custom port 53333 (Ed25519 key in ~/.ssh/ovh/)
                         └──▶ Coolify Dashboard on http://YOUR_TAILSCALE_IP:8000
```

| Tool / Layer | Role in This Stack | Why We Chose It |
| :--- | :--- | :--- |
| **OVHcloud VPS (Ubuntu 26.04)** | Flat-rate compute host | Predictable monthly pricing with zero surprise metered cloud bills. |
| **Tailscale** | Zero-trust WireGuard mesh VPN | Eliminates public SSH and public dashboard exposure without managing VPN servers or static home IPs. |
| **UFW + `ip6tables` (`DOCKER-USER`)** | Host-level firewall (IPv4 & IPv6) | Default-deny inbound policy on the OS, plus an explicit IPv6 block for Docker containers. |
| **OVHcloud Edge Network Firewall** | Upstream stateless IPv4 firewall | Drops unauthorized IPv4 traffic *before* it reaches the VM—crucial because Docker bypasses UFW on IPv4. |
| **Coolify (Docker + Traefik)** | Self-hosted PaaS & reverse proxy | Git-push deployments, container orchestration, and automatic routing via built-in Traefik. |
| **Cloudflare** | DNS, Wildcard SSL, Proxy/WAF | Hides the VPS origin IP, absorbs DDoS/bot traffic, and provides a free 15-year wildcard Origin Certificate. |

---

## 2. Key Architectural Decisions (The "Why")

Before running commands, it helps to understand *why* this architecture makes specific trade-offs:

* **Tailscale-only SSH & Dashboard (and skipping Fail2ban):** Because UFW and OVHcloud's Edge Firewall drop all public traffic to SSH and Coolify (`8000`, `6001`, `6002`), automated internet scanners can never reach `sshd`. Skipping Fail2ban avoids unnecessary daemon overhead on a sandbox where no public SSH traffic exists to ban.
* **Rotating the SSH port *even behind Tailscale*:** Moving SSH off port `22` to a high port (e.g., `53333`) adds clean defense-in-depth in case a firewall rule is ever temporarily relaxed.
* **Isolated `~/.ssh/ovh/` keys per machine:** Instead of reusing a default `~/.ssh/id_ed25519` key or copying a private key from desktop to laptop, each device generates its own dedicated keypair inside `~/.ssh/ovh/`. If a laptop is ever lost or stolen, you delete a single line from `~/.ssh/authorized_keys` on the server without locking out your desktop.
* **OVHcloud Edge Firewall is mandatory with Docker:** Docker writes `iptables` NAT and `FORWARD` rules that execute *before* UFW's `INPUT` chain. Even if UFW denies port `8000`, Docker exposes published container ports to the public IPv4 internet anyway. OVHcloud's Edge Firewall runs outside the VM, so Docker cannot bypass it.
* **Fixing IPv6 with `DOCKER-USER` instead of editing Netplan:** OVHcloud's Edge Firewall is IPv4-only. Rather than fighting `cloud-init` and Netplan (where a YAML typo can break networking), we leave OS IPv6 intact, skip `AAAA` records in Cloudflare, and drop unsolicited public IPv6 traffic to Docker containers via `/etc/ufw/after6.rules`.
* **Cloudflare Origin Certificate (15-year) vs. Grey Cloud vs. Let's Encrypt DNS-01:**

| Mode | Setup Effort | Pros | Trade-offs |
| :--- | :--- | :--- | :--- |
| **Grey Cloud (DNS Only)** | None (works out of the box) | Unlimited subdomain depth (`a.b.yourdomain.com`), no Cloudflare upload/timeout caps, automatic Let's Encrypt HTTP-01. | Exposes your VPS IPv4 in DNS; no Cloudflare WAF or caching. |
| **Orange Cloud + Origin Cert** *(Used here)* | ~5 mins once | Hides origin IP, adds Cloudflare WAF/DDoS, zero ACME renewal headaches for 15 years. | Only trusted by Cloudflare (turning Orange Cloud off causes browser SSL errors); Free plan wildcard covers 1 subdomain level (`app.yourdomain.com`). |
| **Orange Cloud + Traefik DNS-01** | ~10 mins once | Publicly trusted Let's Encrypt certs; lets you toggle Orange Cloud on/off per subdomain freely. | Requires managing a Cloudflare DNS API token inside Traefik. |

---

## 3. Step-by-Step Build Guide

!!! warning "Golden Rule — Never Lock Yourself Out"

    Whenever you change SSH or firewall settings, **keep your working terminal open**. Always verify a fresh login in a *second* terminal window before closing your original session. If anything goes horribly wrong, OVHcloud provides an emergency browser-based KVM console in the Control Panel.

### Step 1: Initial Login, Patching & Dedicated User

OVHcloud disables `root` SSH login by default and emails a one-time password link for the default `ubuntu` user.

1. **Connect and set the initial password:**

    ```bash
    ssh ubuntu@YOUR_VPS_IPV4
    ```

    *(First login forces a password change and disconnects you; log right back in with the new password.)*

2. **Update the OS and enable automatic security patches:**

    ```bash
    sudo apt update && sudo apt upgrade -y
    sudo apt install -y unattended-upgrades
    sudo dpkg-reconfigure --priority=low unattended-upgrades
    ```

    *(Select **Yes** when prompted.)*

3. **Create your dedicated `sudo` user:**

    ```bash
    sudo adduser youruser
    sudo usermod -aG sudo youruser
    ```

!!! success "Verify"
    Run `systemctl is-active unattended-upgrades` (returns `active`) and confirm `groups youruser` includes `sudo`.

### Step 2: Dedicated `~/.ssh/ovh/` Keys, Hardening & Port Rotation

1. **On your local desktop**, create an isolated folder for OVH SSH keys, generate an Ed25519 keypair, and copy the public key to the VPS:

    ```bash
    mkdir -p ~/.ssh/ovh && chmod 700 ~/.ssh/ovh
    ssh-keygen -t ed25519 -f ~/.ssh/ovh/id_ed25519 -C "desktop-ovh"
    ssh-copy-id -i ~/.ssh/ovh/id_ed25519.pub youruser@YOUR_VPS_IPV4
    ```

2. **Test key login in a second terminal** before touching SSH config:

    ```bash
    ssh -i ~/.ssh/ovh/id_ed25519 youruser@YOUR_VPS_IPV4
    sudo whoami   # Must return: root
    ```

3. **Lock down SSH and rotate the port (beating `cloud-init` and `ssh.socket`):**
    Modern Ubuntu images include `/etc/ssh/sshd_config.d/50-cloud-init.conf` with `PasswordAuthentication yes`. Because OpenSSH honors the **first** matching directive it reads, prefix your drop-in file with `00-`.

    ```bash
    sudo tee /etc/ssh/sshd_config.d/00-hardening.conf > /dev/null <<'EOF'
    Port 53333
    PermitRootLogin no
    PasswordAuthentication no
    PubkeyAuthentication yes
    KbdInteractiveAuthentication no
    EOF

    sudo sshd -t
    sudo systemctl daemon-reload
    sudo systemctl is-active --quiet ssh.socket && sudo systemctl restart ssh.socket || sudo systemctl restart ssh
    ```

4. **Retire the default `ubuntu` user:**

    ```bash
    sudo passwd -l ubuntu
    sudo rm -f /home/ubuntu/.ssh/authorized_keys
    ```

!!! success "Verify"
    * Run `sudo ss -tlnp | grep -E "53333|ssh"` — confirm `sshd` listens on `53333` and **not** `22`.
    * Run `sudo sshd -T | grep -E "permitrootlogin|passwordauthentication"` — both must return `no`.
    * In a second terminal, confirm `ssh -i ~/.ssh/ovh/id_ed25519 -p 53333 youruser@YOUR_VPS_IPV4` logs in cleanly without a password prompt.

### Step 3: Tailscale & Initial Host Firewall (UFW)

1. **Install Tailscale on the VPS and authenticate:**

    ```bash
    curl -fsSL https://tailscale.com/install.sh | sh
    sudo tailscale up
    ```

    Open the printed login URL to authorize the VPS into your tailnet.

2. **Disable Key Expiry (CRITICAL):**
    In the [Tailscale Admin Console](https://login.tailscale.com/admin/machines), click the `...` menu on your VPS and select **Disable key expiry**. Without this, Tailscale disconnects the server after 180 days, locking you out of Tailscale-only SSH.

3. **Grab your VPS Tailscale IPv4 and test SSH over Tailscale:**

    ```bash
    tailscale ip -4
    ```

    In a second terminal on your local machine (with Tailscale running):

    ```bash
    ssh -i ~/.ssh/ovh/id_ed25519 -p 53333 youruser@YOUR_TAILSCALE_IP
    ```

4. **Lock UFW down to Tailscale only:**

    ```bash
    sudo apt install -y ufw
    sudo ufw default deny incoming
    sudo ufw default allow outgoing
    sudo ufw allow in on tailscale0 to any port 53333 proto tcp
    sudo ufw allow 41641/udp
    sudo ufw enable
    ```

    *(Port `41641/udp` lets Tailscale establish fast, direct peer-to-peer WireGuard tunnels instead of routing through relay servers.)*

5. **Add an SSH alias on your local desktop (`~/.ssh/config`):**

    ```sshconfig
    Host ovh-vps
        HostName YOUR_TAILSCALE_IP
        User youruser
        Port 53333
        IdentityFile ~/.ssh/ovh/id_ed25519
    ```

    Set strict permissions: `chmod 600 ~/.ssh/config`.

!!! success "Verify"
    * `ssh ovh-vps` logs straight in over Tailscale.
    * `ssh -i ~/.ssh/ovh/id_ed25519 -p 53333 youruser@YOUR_VPS_IPV4` hangs and times out (public SSH is dead).
    * `sudo ss -tulpn | awk '{print $1, $5, $7}'` shows only `sshd`, `tailscaled`, local `systemd-resolve` (`127.0.0.53`), `chronyd` (`127.0.0.1`), and DHCP (`68/udp`).

### Step 4: OVHcloud Edge Network Firewall (Stateless IPv4)

Before installing Docker or Coolify, seal your public IPv4 at OVHcloud's network edge so Docker can never expose unintended ports to the internet.

In the OVHcloud Control Panel, go to **Bare Metal Cloud → Network → IP**, select your VPS IPv4, open the **Edge Firewall** tab, and add these 8 rules **in order** (add Sequence `19` last). Leave **Source (CIDR)** blank (`0.0.0.0/0`) and **Fragments** unchecked on all rules.

!!! warning "Why rules 0, 1, and 2 matter"

    OVHcloud's Edge Firewall is **stateless** (it inspects inbound packets without tracking outbound sessions). Without allowing `ESTABLISHED` TCP replies, source port `53` (DNS replies), and source port `123` (NTP time sync), your server will lose outbound internet access.

| Sequence | Action | Protocol | Source Port | Dest. Port | TCP Option | Purpose |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **0** | `PERMIT` | `TCP` | *(blank)* | *(blank)* | `ESTABLISHED` | Return traffic for outbound `apt`, `git`, Docker pulls |
| **1** | `PERMIT` | `UDP` | `53` | *(blank)* | — | Outbound DNS query responses |
| **2** | `PERMIT` | `UDP` | `123` | *(blank)* | — | Outbound NTP clock sync (`chronyd`) |
| **3** | `PERMIT` | `ICMP` | *(blank)* | *(blank)* | — | Ping and network diagnostics |
| **4** | `PERMIT` | `UDP` | *(blank)* | `41641` | — | Direct Tailscale WireGuard tunnels |
| **5** | `PERMIT` | `TCP` | *(blank)* | `80` | `None` | Public HTTP to Traefik |
| **6** | `PERMIT` | `TCP` | *(blank)* | `443` | `None` | Public HTTPS to Traefik |
| **19** | `DENY` | `IPv4` | *(blank)* | *(blank)* | — | Drops everything else (including Coolify `8000`/`6001`/`6002` & accidental Docker ports) |

Toggle **Firewall enabled** once all 8 rules show `OK`.

!!! success "Verify"
    On the VPS, run `curl -I https://cloudflare.com && tailscale status`. Both should respond immediately without hanging.

### Step 5: Prep SSH & UFW for Coolify

Coolify manages its own host (`localhost`) by SSHing from inside its container to `host.docker.internal` as `root` using an SSH key. We allow key-only `root` SSH **strictly** from loopback and private Docker subnets—keeping `root` blocked everywhere else (even over Tailscale).

1. **Update `/etc/ssh/sshd_config.d/00-hardening.conf`:**

    ```bash
    sudo tee /etc/ssh/sshd_config.d/00-hardening.conf > /dev/null <<'EOF'
    Port 53333
    PasswordAuthentication no
    PubkeyAuthentication yes
    KbdInteractiveAuthentication no

    Match Address 127.0.0.1,::1,172.16.0.0/12,10.0.0.0/8
        PermitRootLogin prohibit-password

    Match all
        PermitRootLogin no
    EOF

    sudo sshd -t && sudo systemctl reload ssh
    ```

2. **Add web, Docker-to-host, and Tailscale dashboard rules to UFW:**

    ```bash
    # Public web traffic for Traefik
    sudo ufw allow 80/tcp
    sudo ufw allow 443/tcp

    # Coolify container -> host SSH on custom port
    sudo ufw allow from 10.0.0.0/8 to any port 53333 proto tcp
    sudo ufw allow from 172.16.0.0/12 to any port 53333 proto tcp

    # Coolify Sentinel container -> host API on port 8000
    sudo ufw allow from 10.0.0.0/8 to any port 8000 proto tcp
    sudo ufw allow from 172.16.0.0/12 to any port 8000 proto tcp

    # Coolify dashboard, realtime, and terminal over Tailscale only
    sudo ufw allow in on tailscale0 to any port 8000 proto tcp
    sudo ufw allow in on tailscale0 to any port 6001 proto tcp
    sudo ufw allow in on tailscale0 to any port 6002 proto tcp
    ```

!!! success "Verify"
    Test OpenSSH's `Match Address` evaluation directly:

    ```bash
    sudo sshd -T -C user=root,host=localhost,addr=172.17.0.2 | grep permitrootlogin   # Must return: prohibit-password
    sudo sshd -T -C user=root,host=external,addr=100.64.0.1 | grep permitrootlogin    # Must return: no
    ```

### Step 6: Install Coolify & Validate `localhost`

1. **Run the official installer as `root`:**

    ```bash
    sudo -i
    curl -fsSL https://cdn.coollabs.io/coolify/install.sh | bash
    ```

    *Note:* You will see a warning `! SSH PermitRootLogin is disabled.` during install—**this is a harmless false positive** because the script checks `sshd -T` without passing a Docker source IP. Ignore the public IP URL printed at the end.

2. **Register your admin account immediately:**
    Open `http://YOUR_TAILSCALE_IP:8000` in your browser and create your admin account (public registration locks after the first account is created).

3. **Point `localhost` to your custom SSH port:**

    * In Coolify, go to **Servers → localhost → General**.
    * Change **SSH Port** from `22` to `53333`, click **Save**, then click **Validate Server**.

4. **Ensure Sentinel & Traefik are healthy:**
    Because initial boot tried port `22`, Traefik may briefly show `exited` and Sentinel may show `out of sync`.

    * Go to **Servers → localhost → Proxy** and click **Start Proxy** (or **Restart Proxy**) if it hasn't auto-recovered.
    * Go to **Servers → localhost → Sentinel → Configuration** and click **Sync** if Sentinel hasn't synced within a minute.

5. **Back up Coolify's master secrets OFF the server:**
    Copy `/data/coolify/source/.env` (specifically `APP_KEY` and DB credentials) into your password manager—you need this to decrypt backups if you ever rebuild.

    ```bash
    cat /data/coolify/source/.env
    exit
    ```

!!! success "Verify"
    Coolify shows `localhost` as **Reachable**, **Sentinel In Sync**, and **Proxy Running**.

### Step 7: External Security Audit & Sealing the IPv6 Docker Leak

Never assume firewall rules work—probe your server from the outside.

1. **Scan your public IPv4 from your local workstation:**

    ```bash
    for p in 22 80 443 5432 6001 6002 6379 8000 53333; do
      nc -zv -w 2 YOUR_VPS_IPV4 $p 2>&1
    done
    ```

    *Expected:* Only `80` and `443` succeed; every other port times out. (After the [Cloudflare Tunnel side-quest](../../side-quests/cloudflare-tunnel.md), `80` and `443` time out too.)

2. **Audit Docker container bindings on the VPS:**

    ```bash
    docker ps --format "table {{.Names}}\t{{.Ports}}"
    ```

    *Expected:* `coolify-db` (`5432/tcp`) and `coolify-redis` (`6379/tcp`) have **no** host IP bindings.

3. **Seal the hidden IPv6 Docker leak:**
    Coolify creates an IPv6-enabled Docker network and inserts `ip6tables` `DNAT` rules for ports `8000`, `6001`, `6002`, and `8080`. Because OVHcloud's Edge Firewall only covers IPv4, those ports become reachable over public IPv6! (Check with `sudo ip6tables -t nat -L -n`.)

    First verify your public network interface name (usually `ens3` on OVHcloud):

    ```bash
    ip -o -4 route show to default | awk '{print $5}'
    ```

    Back up `/etc/ufw/after6.rules` and append a persistent `DOCKER-USER` block (replace `ens3` if your interface differs):

    ```bash
    sudo cp /etc/ufw/after6.rules /etc/ufw/after6.rules.bak

    sudo tee -a /etc/ufw/after6.rules > /dev/null <<'EOF'

    # BEGIN DOCKER-USER IPV6 LOCKDOWN
    *filter
    :DOCKER-USER - [0:0]
    -A DOCKER-USER -i ens3 -m conntrack --ctstate ESTABLISHED,RELATED -j RETURN
    -A DOCKER-USER -i ens3 -j DROP
    -A DOCKER-USER -j RETURN
    COMMIT
    # END DOCKER-USER IPV6 LOCKDOWN
    EOF

    sudo ufw reload
    ```

!!! success "Verify"
    * Run `sudo ip6tables -S DOCKER-USER` and `sudo ip6tables -L FORWARD -n --line-numbers | head -n 5` — confirm `DOCKER-USER` is rule `1` ahead of `DOCKER-FORWARD`.
    * Test your public IPv6 ports (`80`, `8000`, `53333`) using `nc -6` (or an online IPv6 port scanner if your home ISP doesn't support IPv6) — all should report closed/offline.
    * Run `curl -I http://YOUR_VPS_IPV4` from your local machine — should return `HTTP/1.1 503 Service Unavailable` (Coolify's Traefik error page, *not* a Coolify login screen).

### Step 8: Cloudflare Wildcard DNS & Smoke Test

Start in **DNS only (grey cloud)** mode to verify DNS, Traefik, and HTTPS cleanly before adding Cloudflare proxying.

1. **Add IPv4-only `A` records in Cloudflare (`DNS → Records`):**

    * `A` | `@` | `YOUR_VPS_IPV4` | **DNS only** (grey cloud)
    * `A` | `*` | `YOUR_VPS_IPV4` | **DNS only** (grey cloud)
      *(Skip `AAAA` records so visitors always traverse your OVHcloud-firewalled IPv4 path.)*

2. **Set the Wildcard Domain in Coolify:**
    Go to **Servers → localhost → General**, set **Wildcard Domain** to `https://yourdomain.com` (no trailing slash), and click **Save**.

3. **Deploy a throwaway `traefik/whoami` test container:**

    * **Projects → Add** → create `sandbox-test` → **+ Add New Resource → Docker Image** → `traefik/whoami`.
    * Under **General → Network**, leave **Ports Mappings** blank and set **Ports Exposes** to `80`.
    * Set **Domains** to `https://whoami.yourdomain.com` and click **Deploy**.

!!! success "Verify"
    Open `https://whoami.yourdomain.com` in your browser (wait ~20s on first load for Let's Encrypt). Confirm it loads with a valid HTTPS padlock and prints the `whoami` request headers.

### Step 9: Clean Baseline Snapshot

Before flipping to Cloudflare Orange Cloud or deploying real apps, go to the **OVHcloud Control Panel → Bare Metal Cloud → VPS → Snapshot** and capture a clean snapshot (or trigger a backup). You now have a verified, hardened rollback point.

### Step 10: Enable Cloudflare Orange Cloud (15-Year Origin Certificate)

1. **Create the Origin Certificate in Cloudflare:**

    * Go to **SSL/TLS → Origin Server → Origin Certificates → Create Certificate**.
    * Keep **RSA (2048)**, confirm hostnames cover `yourdomain.com` and `*.yourdomain.com`, choose **15 years**, click **Create**, and keep the tab open (the private key is shown only once).

2. **Save the certificate and key on the VPS:**

    ```bash
    sudo install -d -m 700 /data/coolify/proxy/certs
    sudo nano /data/coolify/proxy/certs/yourdomain.com.crt   # Paste Certificate PEM
    sudo nano /data/coolify/proxy/certs/yourdomain.com.key   # Paste Private Key PEM
    sudo chmod 600 /data/coolify/proxy/certs/yourdomain.com.key
    ```

3. **Load the certificate in Coolify's Traefik Dynamic Configuration:**

    * In Coolify, go to **Servers → localhost → Proxy → Dynamic Configurations → + Add**.
    * Name it `cloudflare-origin.yaml` and save:

    ```yaml
    tls:
      certificates:
        - certFile: /traefik/certs/yourdomain.com.crt
          keyFile: /traefik/certs/yourdomain.com.key
    ```

    *Note:* Coolify mounts `/data/coolify/proxy/` to `/traefik/` inside the proxy container. Traefik hot-reloads this automatically—empty proxy logs simply mean zero errors.

4. **Positively verify Traefik is serving the Origin Cert before flipping DNS:**
    Run this from your local machine using an unused subdomain (so it doesn't match the cached Let's Encrypt cert from `whoami`):

    ```bash
    echo | openssl s_client -connect YOUR_VPS_IPV4:443 -servername certcheck.yourdomain.com 2>/dev/null | openssl x509 -noout -issuer -subject -dates
    ```

    *Expected:* Issuer and Subject show **CloudFlare Origin Certificate** with a 15-year validity window.

5. **Set Cloudflare SSL/TLS to Full (Strict) and enable Orange Cloud:**

    * **SSL/TLS → Overview → Configure** → choose **Full (Strict)** → **Save**.
    * **SSL/TLS → Edge Certificates** → enable **Always Use HTTPS**.
    * **DNS → Records** → edit both `@` and `*` `A` records to **Proxied (orange cloud)** and save.

!!! success "Verify"
    Wait ~30 seconds, then run:

    ```bash
    dig +short whoami.yourdomain.com          # Should return Cloudflare edge IPs, NOT your VPS IP
    curl -I https://whoami.yourdomain.com     # Should return HTTP/2 200 with server: cloudflare
    ```

    Once confirmed, delete the temporary `sandbox-test` / `whoami` project in Coolify.

### Step 11: Adding a Second Machine (e.g., Windows + WSL2 Laptop)

Because password SSH is disabled, `ssh-copy-id` will not work from a new machine. You generate a separate keypair on the laptop and authorize it using your existing desktop session.

1. **Install Tailscale on Windows** (not inside WSL2—WSL automatically routes through Windows Tailscale) and sign into your tailnet.

    * *Instant win:* You can already open `http://YOUR_TAILSCALE_IP:8000` in your laptop's browser.

2. **Generate a dedicated laptop keypair inside WSL2:**

    ```bash
    mkdir -p ~/.ssh/ovh && chmod 700 ~/.ssh/ovh
    ssh-keygen -t ed25519 -f ~/.ssh/ovh/id_ed25519 -C "laptop-ovh"
    cat ~/.ssh/ovh/id_ed25519.pub
    ```

3. **Authorize the laptop key from your desktop's VPS session:**
    Transfer that single public key line to your desktop (Taildrop or password manager), SSH into the VPS (`ssh ovh-vps`), and append it:

    ```bash
    echo "PASTE_LAPTOP_PUBLIC_KEY_HERE" >> ~/.ssh/authorized_keys
    chmod 600 ~/.ssh/authorized_keys
    ```

4. **Add the SSH alias in WSL2 on your laptop (`~/.ssh/config`):**

    ```sshconfig
    Host ovh-vps
        HostName YOUR_TAILSCALE_IP
        User youruser
        Port 53333
        IdentityFile ~/.ssh/ovh/id_ed25519
    ```

    Run `chmod 600 ~/.ssh/config`.

!!! success "Verify"
    Run `ssh ovh-vps` from WSL2 on the laptop and confirm you land straight in the VPS shell.

---

## 4. Gotchas & War Stories (Save Yourself Hours)

| Gotcha | What Happens | The Fix |
| :--- | :--- | :--- |
| **`50-cloud-init.conf` overrides `sshd_config`** | Editing the bottom of `/etc/ssh/sshd_config` silently fails to disable passwords because cloud-init includes `PasswordAuthentication yes` at the top. | Put hardening rules in `/etc/ssh/sshd_config.d/00-hardening.conf` so OpenSSH reads them first. |
| **Ubuntu 26.04 `ssh.socket` ignores port changes** | Running `systemctl reload ssh` after changing `Port` leaves SSH stuck on port `22`. | Run `sudo systemctl daemon-reload` and restart `ssh.socket`. |
| **Tailscale 180-day Key Expiry** | Your VPS drops off Tailscale after 6 months, cutting off Tailscale-only SSH. | Disable **Key Expiry** for the VPS in the Tailscale Admin Console immediately. |
| **OVHcloud Edge Firewall is stateless & IPv4-only** | Enabling a catch-all `DENY` breaks `apt`, `curl`, and Docker pulls unless return traffic is explicitly allowed. | Add `TCP ESTABLISHED` (seq 0), `UDP src 53` (seq 1), and `UDP src 123` (seq 2) before `DENY IPv4` (seq 19). |
| **Docker bypasses UFW on IPv4 *and* IPv6** | Coolify's IPv6 Docker network injects `ip6tables` DNAT rules exposing ports `8000`, `6001`, `6002`, and `8080` publicly, bypassing UFW and OVH's IPv4-only Edge Firewall. | Drop unsolicited inbound `ens3` forwarded traffic in `DOCKER-USER` inside `/etc/ufw/after6.rules`. |
| **Home ISP without IPv6 hides IPv6 leaks** | `nc -6` from home returns `Network is unreachable`, giving a false sense of safety. | Audit `sudo ip6tables -t nat -L -n` on the VPS and verify externally with a web-based IPv6 port scanner. |
| **Coolify installer `PermitRootLogin` warning** | Installer prints `! SSH PermitRootLogin is disabled` even though `Match Address` is configured correctly. | Harmless false positive—the script checks `sshd -T` without a source IP. Just update port to `53333` in Coolify UI and click **Validate Server**. |
| **Sentinel `out of sync` / Traefik `exited`** | Sentinel tries pushing to `host.docker.internal:8000` and gets blocked by UFW; initial boot couldn't SSH on port `22`. | Allow `10.0.0.0/8` and `172.16.0.0/12` to port `8000` in UFW, then Sync Sentinel / Start Proxy in Coolify UI. |
| **Empty Traefik proxy logs** | Looks like nothing loaded after adding `cloudflare-origin.yaml`. | Normal—Traefik logs at `ERROR` level by default. Verify positively with `openssl s_client`. |
| **Cloudflare Free Tier wildcard depth** | `dev.app.yourdomain.com` throws a TLS error under Orange Cloud. | Cloudflare's free Universal SSL wildcard only covers one subdomain level (`*.yourdomain.com`). Keep subdomains flat (`dev-app.yourdomain.com`). |
| **WSL2 + Tailscale double-install** | Installing Tailscale inside WSL2 conflicts with Windows networking. | Install Tailscale on the Windows host only; WSL2 routes through it automatically. |

---

## 5. Safe Ongoing Habits Inside Coolify

* **Leave `Ports Mappings` blank on web apps:** Only fill in **Ports Exposes** (the port your app listens on inside the container). Traefik routes public `80`/`443` traffic internally over the Docker network without punching host ports.
* **Keep databases internal:** Leave **Make it publicly available** turned **OFF** on Postgres, MongoDB, and Redis services. Connect from your workstation via an SSH tunnel (`ssh -L`) over Tailscale if you ever need a local GUI client.
* **Dashboard stays private unless you need Git webhooks:** Keeping Coolify exclusively at `http://YOUR_TAILSCALE_IP:8000` means zero public attack surface. If you later want automatic push-to-deploy webhooks from GitHub/GitLab, assign Coolify a subdomain (`https://coolify.yourdomain.com`) behind Cloudflare Orange Cloud and add a Cloudflare WAF rule blocking all traffic to that hostname except your IP *while excluding* `/webhooks/*`.
* **Never edit `/data/coolify/proxy/docker-compose.yml` over SSH:** Coolify overwrites manual disk edits when the proxy restarts—always manage proxy config through Coolify's UI.

---

## Official Documentation References

* [Coolify OpenSSH Server Configuration](https://coolify.io/docs/core/infrastructure/servers/openssh)
* [Coolify Security & Hardening Guide](https://coolify.io/docs/knowledge-base/how-to/secure-your-server)
* [Coolify Cloudflare DDoS & Origin Certificate Guide](https://coolify.io/docs/integrations/security/cloudflare/ddos-protection)
* [OVHcloud Edge Network Firewall Documentation](https://docs.ovhcloud.com/en/guides/bare-metal-cloud/dedicated-servers/firewall-network)