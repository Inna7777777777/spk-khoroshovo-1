# Production Docker operations

## Container healthchecks

The production Compose file defines:

- **API:** Node.js 22 is present in `deploy/api.Dockerfile`. The check uses the built-in Node 22 Fetch API against `http://127.0.0.1:4000/api/ready`; interval 30s, timeout 5s, 3 retries, 40s start period.
- **Web:** the final stage is `nginx:1.27-alpine`. The image build explicitly verifies that `wget` is available, then the check requests `http://127.0.0.1/`; interval 30s, timeout 5s, 3 retries, 10s start period.
- **PostgreSQL:** retains its existing `pg_isready` healthcheck.

No healthcheck is added for **Caddy**, **LiveKit**, or **MediaMTX** in this change. The repository's Dockerfiles/configuration do not establish a verified in-container probe command for those upstream images, and the deployed image contents have not been inspected from the VPS. A speculative `curl`/`wget` probe could mark a functioning service unhealthy. Add checks only after verifying the exact deployed image and a reliable native readiness endpoint/command.

These checks report container-local readiness; they do not prove public DNS, firewall, media UDP reachability, or end-to-end camera/video functionality.

## Safe Docker housekeeping

Run `bash deploy/cleanup-docker.sh` during a quiet maintenance window, preferably weekly.

The script runs only:

```sh
docker image prune -f --filter "until=168h"
docker builder prune -f --filter "until=168h"
```

The image prune command removes dangling images only; it does not remove named images still retained by tags. The builder prune command removes build cache older than seven days. Neither command removes containers, networks, or volumes. In particular, the script does not use `--volumes` and does not touch PostgreSQL, Caddy, LiveKit, MediaMTX, or application data volumes.

Review the output and available disk space after each run. Do not replace these commands with `docker system prune -a` or any volume-prune command.

Example weekly cron entry (adjust the checkout path and maintenance time for the server):

```cron
30 4 * * 0 cd /opt/spk-khoroshovo-1 && /bin/bash deploy/cleanup-docker.sh >> /var/log/spk-docker-cleanup.log 2>&1
```

Install the cron entry only after reviewing the script and choosing an appropriate maintenance window.
