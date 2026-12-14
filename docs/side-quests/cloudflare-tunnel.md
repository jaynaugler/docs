---
title: "Side-Quest: Cloudflare Tunnel & Origin Lockdown"
description: "Switch public ingress to an outbound cloudflared tunnel with strict Origin CA TLS, cut DNS over to tunnel CNAMEs, and close ports 80 and 443 across the upstream firewall, UFW, and DOCKER-USER."
---

# Side-Quest: Cloudflare Tunnel & Origin Lockdown

Think of this as the sequel to "I opened `80` and `443` behind Cloudflare and called it secure."

Proxying your DNS through Cloudflare hides your VPS IP from casual lookups, but leaving ports `80` and `443` open to the public internet still leaves your origin directly reachable. Automated scanners (such as Shodan and Censys) sweep IPv4 on port `443`, read your domain off your Origin Certificate's SAN field, and can send traffic straight to Traefik, bypassing Cloudflare's WAF, rate limits, and any future Access gates.

This side-quest switches public ingress to an outbound **Cloudflare Tunnel (`cloudflared`)** running as a lightweight host `systemd` service, validates Traefik's Origin Certificate strictly over loopback, and closes public ports `80` and `443` across every firewall layer.

This builds on [Phase 1](../self-hosting/vps-setup/phase-one.md), where the firewall layers and Origin Certificate were first set up. You can do it any time after Phase 1: if you've already finished Phase 1 (or even later phases), go straight to it. Nothing needs to be redone, and your existing Traefik Origin Certificate keeps working.

!!! note "Why Host `systemd` Instead of Docker?"
    Running `cloudflared` directly on the Linux host (~25 MB RAM) keeps ingress decoupled from Docker and Coolify. Restarting, upgrading, or troubleshooting Coolify will never sever your tunnel connection.

---

## Prerequisites

- A working VPS with Coolify (Traefik) serving HTTPS using a **Cloudflare Origin Certificate**
- Private admin SSH access over **Tailscale**, so closing public ports never risks locking you out
- A domain managed by **Cloudflare DNS** with **Zero Trust** enabled (free tier)

---

## Step 1: Create the Tunnel & Install `cloudflared`

1. Open **Cloudflare Dashboard → Zero Trust → Networks → Tunnels → Create a tunnel**.
2. Choose **Cloudflared**, give it a name (e.g., `vps-ingress`), and save.
3. On the **Install and run a connector** screen, select **Debian / Ubuntu** and copy the installation block (including the `sudo cloudflared service install <TOKEN>` command).
4. SSH into your VPS over Tailscale and run the copied install commands.

!!! success "Verify"
    Confirm the host service is running and the tunnel status flips to **Healthy** in the Cloudflare Zero Trust dashboard:

    ```bash
    sudo systemctl status cloudflared --no-pager
    ```

---

## Step 2: Configure Strict Origin CA TLS Verification

Rather than turning **No TLS Verify** on, you can keep end-to-end TLS verification strict on the loopback hop (`127.0.0.1:443`) by giving `cloudflared` Cloudflare's public Origin CA Root certificate.

1. Download Cloudflare's public **Origin CA Root Certificate** (RSA or ECC, matching the key type of your Origin Certificate) from Cloudflare's SSL documentation and save it to `/etc/cloudflared/origin-ca.pem`:

    ```bash
    sudo mkdir -p /etc/cloudflared
    sudo nano /etc/cloudflared/origin-ca.pem
    # Paste the Cloudflare Origin CA Root PEM, then save and exit

    sudo chmod 644 /etc/cloudflared/origin-ca.pem
    ```

!!! success "Verify"
    Confirm the file parses cleanly as Cloudflare's Origin CA:

    ```bash
    openssl x509 -in /etc/cloudflared/origin-ca.pem -noout -subject
    # Expected: subject=C = US, O = "Cloudflare, Inc.", OU = Cloudflare Origin SSL Certificate Authority, ...
    ```

2. In **Cloudflare Zero Trust → Networks → Tunnels → (your tunnel) → Public Hostname**, add routes for both your root domain (`example.com`) and wildcard subdomains (`*.example.com`) with these settings:
    - **Service Type:** `HTTPS`
    - **URL:** `127.0.0.1:443` *(use `127.0.0.1` instead of `localhost` to avoid IPv6 `::1` loopback mismatches)*
    - **Additional application settings → TLS:**
        - **Origin Server Name:** `example.com`
        - **CA Pool:** `/etc/cloudflared/origin-ca.pem`
        - **No TLS Verify:** **OFF**

!!! success "Verify"
    Check `cloudflared` logs on the VPS and confirm it pulled the new configuration with `caPool` and `originServerName` set:

    ```bash
    sudo journalctl -u cloudflared -n 15 --no-pager
    ```

---

## Step 3: Cut Over DNS from `A` Records to Tunnel `CNAME`s

Cloudflare Zero Trust will not automatically overwrite existing `A` records, and exact `A` records take precedence over a `*` wildcard `CNAME`.

1. Copy your 36-character **Tunnel ID** from **Zero Trust → Networks → Tunnels**. Your target will be `<TUNNEL_ID>.cfargotunnel.com`.
2. Open **Cloudflare Dashboard → `example.com` → DNS → Records**.
3. Delete your old web `A` records pointing to your raw VPS IP (e.g., `@`, `docs`, `www`).
    - **Leave untouched:** all `MX` and `TXT` records (transactional mail, DKIM, SPF, and `_dmarc`).
4. Immediately add two **Proxied** (orange-cloud) `CNAME` records:
    - **Root:** Type `CNAME`, Name `@`, Target `<TUNNEL_ID>.cfargotunnel.com`, Proxy status **Proxied**
    - **Wildcard:** Type `CNAME`, Name `*`, Target `<TUNNEL_ID>.cfargotunnel.com`, Proxy status **Proxied**

!!! success "Verify"
    Confirm your VPS IP no longer appears anywhere in **DNS → Records**, then test live traffic and check for silent TLS errors before touching any firewall:

    ```bash
    # From your workstation
    curl -I https://example.com
    curl -I https://docs.example.com

    # On the VPS (should show zero ERR or x509 lines)
    sudo journalctl -u cloudflared -n 15 --no-pager
    ```

---

## Step 4: Close Public Ports `80` and `443` (Outside-In)

Work from the outermost perimeter inward so every layer is verified independently and easy to roll back.

### 4.1 Upstream Network Firewall

1. Open your VPS provider's upstream network firewall (e.g., OVHcloud Edge Network Firewall).
2. Delete the inbound `PERMIT` rules for **TCP `80`** and **TCP `443`**.
3. Keep your TCP `established` rule, UDP rules (for Tailscale and `cloudflared` QUIC), and default `DENY` rule intact.

!!! success "Verify"
    Test both paths immediately from your workstation:

    ```bash
    # Should return HTTP/2 200 (proves traffic is strictly using the tunnel)
    curl -I https://docs.example.com

    # Both should time out cleanly (proves direct origin bypass is dead)
    curl -vk --max-time 5 https://<VPS_PUBLIC_IP>
    curl -vk --max-time 5 http://<VPS_PUBLIC_IP>
    ```

### 4.2 UFW (Host Firewall)

Remove the public IPv4 and IPv6 `80/tcp` and `443/tcp` allow rules while leaving `tailscale0` and internal Docker subnet rules untouched:

```bash
sudo ufw delete allow 80/tcp
sudo ufw delete allow 443/tcp
```

!!! success "Verify"
    Confirm no public `80/tcp` or `443/tcp` rules remain:

    ```bash
    sudo ufw status numbered
    ```

### 4.3 `DOCKER-USER` Lockdown (IPv4 & IPv6 Defense-in-Depth)

Docker inserts its own `iptables` rules ahead of UFW for published container ports. Locking down `DOCKER-USER` on your public interface (replace `ens3` if your public NIC differs; check with `ip route get 1.1.1.1`) ensures unsolicited public traffic is dropped at the host kernel even if the upstream firewall is ever disabled.

!!! tip "Why This Doesn't Break the Tunnel"
    Loopback traffic (`127.0.0.1:443`), Tailscale (`tailscale0`), internal Docker bridges, and reply packets from outbound container requests (`ESTABLISHED,RELATED`) all bypass the public-interface `DROP` rule.

1. **Persist the IPv4 lockdown** in `/etc/ufw/after.rules` (append below the existing `COMMIT`):

    ```bash
    sudo cp /etc/ufw/after.rules /etc/ufw/after.rules.bak

    sudo tee -a /etc/ufw/after.rules >/dev/null <<'EOF'

    # BEGIN DOCKER-USER IPV4 LOCKDOWN
    *filter
    :DOCKER-USER - [0:0]
    -A DOCKER-USER -i ens3 -m conntrack --ctstate ESTABLISHED,RELATED -j RETURN
    -A DOCKER-USER -i ens3 -j DROP
    -A DOCKER-USER -j RETURN
    COMMIT
    # END DOCKER-USER IPV4 LOCKDOWN
    EOF
    ```

2. **Confirm the IPv6 lockdown** in `/etc/ufw/after6.rules`. Phase 1 already added this block, so only append it if the check finds nothing:

    ```bash
    grep -q "BEGIN DOCKER-USER IPV6 LOCKDOWN" /etc/ufw/after6.rules && echo "present" || echo "missing"
    ```

    If it prints `missing`:

    ```bash
    sudo cp /etc/ufw/after6.rules /etc/ufw/after6.rules.bak

    sudo tee -a /etc/ufw/after6.rules >/dev/null <<'EOF'

    # BEGIN DOCKER-USER IPV6 LOCKDOWN
    *filter
    :DOCKER-USER - [0:0]
    -A DOCKER-USER -i ens3 -m conntrack --ctstate ESTABLISHED,RELATED -j RETURN
    -A DOCKER-USER -i ens3 -j DROP
    -A DOCKER-USER -j RETURN
    COMMIT
    # END DOCKER-USER IPV6 LOCKDOWN
    EOF
    ```

3. **Apply live immediately** (without waiting for a reboot):

    ```bash
    # IPv4
    sudo iptables -F DOCKER-USER
    sudo iptables -A DOCKER-USER -i ens3 -m conntrack --ctstate ESTABLISHED,RELATED -j RETURN
    sudo iptables -A DOCKER-USER -i ens3 -j DROP
    sudo iptables -A DOCKER-USER -j RETURN

    # IPv6
    sudo ip6tables -F DOCKER-USER
    sudo ip6tables -A DOCKER-USER -i ens3 -m conntrack --ctstate ESTABLISHED,RELATED -j RETURN
    sudo ip6tables -A DOCKER-USER -i ens3 -j DROP
    sudo ip6tables -A DOCKER-USER -j RETURN
    ```

---

## Step 5: Final End-to-End Verification

Run this final sign-off from both your workstation and the VPS:

```bash
# From your workstation: live site returns 200, raw IP times out
curl -I https://docs.example.com
curl -vk --max-time 5 https://<VPS_PUBLIC_IP>
```

```bash
# On the VPS: confirm clean UFW, active IPv4/IPv6 DOCKER-USER chains, and clean tunnel logs
sudo ufw status numbered
sudo iptables -L DOCKER-USER -n -v --line-numbers
sudo ip6tables -L DOCKER-USER -n -v --line-numbers
sudo journalctl -u cloudflared -n 15 --no-pager
```

Your VPS now has **zero exposed public ports** on both IPv4 and IPv6, with all public web traffic authenticated and encrypted through Cloudflare Tunnel. Congratulations, you're now the world's most boring target. That's the goal.

---

## Related Guides

- [Phase 1: VPS Setup](../self-hosting/vps-setup/phase-one.md): the original firewall layers and Origin Certificate this side-quest tightens.
- [Architecture Overview](../self-hosting/vps-setup/architecture-overview.md): how the tunnel fits with Tailscale, Coolify, and monitoring.
- [Phase 3: Data, Backups & Monitoring](../self-hosting/vps-setup/phase-three.md): UptimeRobot now probes through the tunnel, so it doubles as a tunnel health check.
