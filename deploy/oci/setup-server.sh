#!/usr/bin/env bash
# One-time preparation of a fresh Ubuntu 22.04/24.04 OCI VM (Ampere A1, Always Free).
# Run as the default "ubuntu" user:   bash setup-server.sh
set -euo pipefail

echo "==> Updating packages and installing Docker, Git, cron"
sudo apt-get update -y
sudo DEBIAN_FRONTEND=noninteractive apt-get upgrade -y
sudo DEBIAN_FRONTEND=noninteractive apt-get install -y docker.io docker-compose-v2 git cron unattended-upgrades iptables-persistent openssl
sudo systemctl enable --now docker cron
sudo usermod -aG docker "$USER"

echo "==> Opening HTTP/HTTPS in the VM firewall"
# Oracle's Ubuntu images ship iptables rules that REJECT everything except SSH.
# (The VCN Security List must ALSO allow 80/443 — see README.)
for port in 80 443; do
  sudo iptables -C INPUT -p tcp -m state --state NEW --dport "$port" -j ACCEPT 2>/dev/null \
    || sudo iptables -I INPUT 5 -p tcp -m state --state NEW --dport "$port" -j ACCEPT
done
sudo netfilter-persistent save

echo "==> Enabling automatic security updates"
sudo dpkg-reconfigure -f noninteractive unattended-upgrades

echo "==> Creating /opt/ehtiwa (secrets, backups)"
sudo mkdir -p /opt/ehtiwa/backups
sudo chown -R "$USER":"$USER" /opt/ehtiwa
chmod 700 /opt/ehtiwa

echo
echo "Done. Log out and back in (so the docker group applies), then:"
echo "  git clone <your private repo> /opt/ehtiwa/app"
echo "  bash /opt/ehtiwa/app/deploy/oci/init-env.sh"
