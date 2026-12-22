#!/usr/bin/env bash
# Première ouverture du serveur préparé. Aucun secret passé en argument.
set -euo pipefail
export PATH=/usr/local/bin:/usr/bin:/bin
if [[ $EUID -ne 0 || ! -d /run/systemd/system ]]; then
  echo "À exécuter sur le serveur Linux préparé, avec systemd et les droits d’administration." >&2
  exit 1
fi
cd /opt/oro-stocks
for file in .env.runtime .next/BUILD_ID /etc/oro-backup/backup.env /opt/oro-stocks-backup/scripts/backup.ts; do
  [[ -f "$file" ]] || { echo "Configuration incomplète. Voir docs/PRODUCTION.md." >&2; exit 1; }
done
if systemctl is-active --quiet oro-stocks.service; then
  echo "Serveur déjà démarré. Aucune interruption." >&2
  exit 1
fi
for name in oro-stocks.service oro-backup.service oro-backup.timer; do
  if [[ -e "/etc/systemd/system/$name" ]] && ! cmp -s "deploy/$name" "/etc/systemd/system/$name"; then
    echo "Unité personnalisée $name préservée. Comparer les configurations avant activation." >&2
    exit 1
  fi
done
# Correspondance des services, sans exécuter le contenu des fichiers.
python3 - <<'PY'
from pathlib import Path
import os, pwd, stat
def source(name,account):
    p=Path(name)
    st=p.lstat()
    if not stat.S_ISREG(st.st_mode) or st.st_uid!=pwd.getpwnam(account).pw_uid or st.st_mode & 0o077:
        raise SystemExit("Vérifier propriétaire et droits des paramètres.")
    result={}
    for line in p.read_text().splitlines():
        k,sep,v=line.strip().partition('=')
        if sep and k in ('DATABASE_URL','CLOUDINARY_CLOUD_NAME'):
            if k in result: raise SystemExit('Paramètre en double.')
            result[k]=v.strip()
    if len(result)!=2 or not all(result.values()):raise SystemExit('Paramètres manquants.')
    return result
if source('.env.runtime','orostocks')!=source('/etc/oro-backup/backup.env','orobackup'):
    raise SystemExit('Aligner les valeurs DATABASE_URL et CLOUDINARY_CLOUD_NAME des deux services.')
PY
systemd-analyze verify deploy/oro-stocks.service deploy/oro-backup.service deploy/oro-backup.timer
runuser -u orostocks -- node --import tsx scripts/production.ts --check
for name in oro-stocks.service oro-backup.service oro-backup.timer; do
  install -m 0644 "deploy/$name" "/etc/systemd/system/$name"
done
systemctl daemon-reload
systemctl start oro-backup.service
systemctl enable --now oro-backup.timer
systemctl is-active --quiet oro-backup.timer
systemctl start oro-stocks.service
for attempt in {1..12}; do
  if runuser -u orostocks -- node --import tsx scripts/check-site.ts; then
    systemctl enable oro-stocks.service
    echo "Site vérifié. Transmettre à l’équipe l’adresse HTTPS du site suivie de /domaine.html."
    systemctl list-timers oro-backup.timer --no-pager
    exit 0
  fi
  sleep 5
done
systemctl stop oro-stocks.service
echo "HTTPS non confirmé. Application arrêtée, sauvegarde maintenue. Vérifier le domaine et le mandataire." >&2
exit 1
