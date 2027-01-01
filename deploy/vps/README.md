# MythE2 single-host deployment

Run `docker compose up -d --build` here. The app listens on `127.0.0.1:3300` and stores files in the `library` volume mounted at `/var/lib/mythe2` (UID 1001). Optional narrator keys go in `.env`. Keep this single-user app private. Use local Linux storage with file locking, not a shared network drive.

Stop the app before copying the entire volume, including hidden recovery files and private settings. Restore into an empty directory with the same owner. Never merge logs or use `down -v` for upgrades.
