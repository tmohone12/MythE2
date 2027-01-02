# MythE2 restore point: 2027-01-01

This is the deployed state after phase 4 (living world and factions).

- Git tag: `restore-point-2027-01-01` (annotated), on merge commit `ea14590446f3ce7324c229b0a626bf2ddd0fad77` (PR #15).
- GitHub release: https://github.com/tmohone12/MythE2/releases/tag/restore-point-2027-01-01
- Images on the VPS: `mythe2-app:restore-point-2027-01-01` (0be9fffc8af8) and `mythe2-mcp:restore-point-2027-01-01` (8bcf5e34830b).
- Library volume backup: `/root/backups/mythe2_library-20270102-012305-restore-point.tgz` (contents of the `mythe2_library` volume, taken 2027-01-01 8:23 PM ET).
- Environment backup: `/root/backups/mythe2-env-20270102-012305-restore-point.bak` (copy of `/opt/mythe2/deploy/vps/.env`).

The deployed checkout is `/opt/mythe2`. Compose lives in `/opt/mythe2/deploy/vps`, project `mythe2`, with the `mcp` profile. The library volume `mythe2_library` is mounted at `/var/lib/mythe2` and stored at `/var/lib/docker/volumes/mythe2_library/_data`.

Restoring the volume replaces every story and world file with the restore-point copy. Stories played after the restore point are lost unless you back them up first. Run these commands as root on the VPS.

## 0. Back up the current state first

```bash
umask 077
TS=$(date -u +%Y%m%d-%H%M%S)
tar -czf /root/backups/mythe2_library-$TS-before-restore.tgz -C /var/lib/docker/volumes/mythe2_library/_data .
cp -p /opt/mythe2/deploy/vps/.env /root/backups/mythe2-env-$TS-before-restore.bak
ls -l /root/backups/*$TS-before-restore*
```

## 1. Check out the code at the tag

```bash
cd /opt/mythe2
umask 022
git -c credential.helper= -c 'credential.helper=!gh auth git-credential' fetch --tags origin
git checkout --detach restore-point-2027-01-01
git rev-parse HEAD   # must print ea14590446f3ce7324c229b0a626bf2ddd0fad77
```

Always use `umask 022` for git operations here. A restrictive umask makes source files mode 600, and the MCP container (which runs as user `nextjs`) then crash-loops with EACCES.

## 2. Stop the containers

```bash
cd /opt/mythe2/deploy/vps
docker compose -p mythe2 --profile mcp stop
```

## 3. Restore the library volume from the tarball

```bash
DATA=/var/lib/docker/volumes/mythe2_library/_data
find "$DATA" -mindepth 1 -delete
tar -xzpf /root/backups/mythe2_library-20270102-012305-restore-point.tgz -C "$DATA"
ls -la "$DATA"
```

`tar -p` keeps the saved ownership and modes (owner uid 1001, the `nextjs` user in the containers). Do not delete the volume itself.

## 4. Restore the .env

```bash
cp -p /root/backups/mythe2-env-20270102-012305-restore-point.bak /opt/mythe2/deploy/vps/.env
chmod 600 /opt/mythe2/deploy/vps/.env
```

## 5. Restore the images

Either retag the saved images (fast, exact):

```bash
docker tag mythe2-app:restore-point-2027-01-01 mythe2-app:latest
docker tag mythe2-mcp:restore-point-2027-01-01 mythe2-mcp:latest
cd /opt/mythe2/deploy/vps
docker compose -p mythe2 --profile mcp up -d --no-build
```

Or rebuild from the checked-out tag:

```bash
cd /opt/mythe2/deploy/vps
docker compose -p mythe2 --profile mcp up -d --build
```

## 6. Verify

```bash
docker ps -a --filter name=mythe2 --format '{{.Names}} {{.Image}} {{.Status}} {{.Ports}}'
curl -s -o /dev/null -w 'app %{http_code}\n' http://127.0.0.1:3300/
export HOME=/root XDG_RUNTIME_DIR=/run/user/0 PATH=/root/.local/bin:$PATH
raven-loremaster mcp test mythe2
```

Both containers should be Up, the app should answer 200, and the MCP test should connect and list its tools.

## 7. Return the checkout to main later

```bash
cd /opt/mythe2
umask 022
git checkout main
git -c credential.helper= -c 'credential.helper=!gh auth git-credential' pull --ff-only origin main
```
