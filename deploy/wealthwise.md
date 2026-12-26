# GiveAgain on wealthwiseedu.com

Run from the backend checkout as the same Linux account that owns the repository and the PM2 process. Use Node 22.23 or later and PM2. Check that port 4124 is available. The API listens only on loopback.

1. Configure the server .env from .env.example. Use production MongoDB with transaction support, dedicated Redis, Gmail and Cloudinary credentials, two unique signing secrets and FRONTEND_URL set to the real HTTPS website origin without a path. Do not copy local database or Redis addresses. Keep .env out of Git.
2. Run bash deploy/release.sh to build, check providers and start one worker. Confirm pm2 status and run pm2 save. If startup is not already configured, run pm2 startup and follow its output.
3. As root run bash deploy/install-nginx.sh /etc/nginx/sites-enabled/ACTUAL_SITE_FILE with the existing website file. This assumes the supplied TikBase include and the standard nginx conf.d directory inside http. The installer backs up the site and checks the local HTTPS route. Keep the standalone nginx.conf example disabled.
4. Check https://wealthwiseedu.com/giveagain/ready and https://wealthwiseedu.com/giveagain/api/v1/workspace from outside the server. The base URL redirects to a health response. Socket.IO uses /giveagain/socket.io/ as its transport path.
5. For a separately hosted frontend, proxy its own /api/v1/ and /socket.io/ to the backend on the same machine or via the public prefix. When proxying via the public prefix, rewrite the upstream cookie path from /giveagain/ back to / on the frontend domain. Keep media URLs under /api/v1/media/ on that domain. Do not replace the existing Wealthwise /api/ route.

## GitHub

Verify the github.com SSH host fingerprint against GitHub's published fingerprints before accepting the host with ssh -T git@github.com. Run bash deploy/git-access.sh and register the printed public key under repository Settings > Deploy keys with write access disabled. Run the script again. It changes only this checkout after checking read access. Future updates use bash deploy/release.sh --pull. Git pull alone updates source without rebuilding or restarting PM2.
