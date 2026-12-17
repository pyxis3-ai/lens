<div align="center">

# lens

**Lightweight in-cluster observability for LLM &amp; AI/ML serving on Kubernetes.**

LLM endpoint discovery, full resource browser, in-browser `kubectl exec`, service health board, host metrics &amp; alerts, nginx/WAF &amp; fail2ban security

[![Site](https://img.shields.io/badge/lens.pyxis3.ai-10b981?style=flat-square&logo=googlechrome&logoColor=white)](https://lens.pyxis3.ai/?utm_source=github&utm_medium=readme&utm_campaign=lens)
[![Demo](https://img.shields.io/badge/demo-app.lens.pyxis3.ai-326CE5?style=flat-square&logo=kubernetes&logoColor=white)](https://app.lens.pyxis3.ai/?utm_source=github&utm_medium=readme&utm_campaign=lens)
[![License: MIT](https://img.shields.io/badge/License-MIT-3da639?style=flat-square)](LICENSE)
[![Bun](https://img.shields.io/badge/Bun-14151a?logo=bun&logoColor=fbf0df&style=flat-square)](https://bun.sh)
[![Vue 3](https://img.shields.io/badge/Vue%203-4FC08D?logo=vuedotjs&logoColor=fff&style=flat-square)](https://vuejs.org)
[![Kubernetes](https://img.shields.io/badge/Kubernetes-326CE5?logo=kubernetes&logoColor=fff&style=flat-square)](https://kubernetes.io)
[![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=fff&style=flat-square)](https://www.typescriptlang.org)

<sub>

[**What it does**](#what-it-does) | [**Why**](#why-this-exists) | [**Architecture**](#architecture) | [**Configuration**](#configuration) | [**Run locally**](#run-locally) | [**In cluster**](#run-in-cluster) | [**Where it fits**](#where-it-fits)

</sub>

</div>

<p align="center"><img src="assets/dashboard.png" alt="lens - LLM endpoint discovery: runtime, model list, and probe latency for every inference Service, with a live system bar and workload tabs" width="860" /></p>

---

A single Bun process, running inside the cluster, that serves a Vue 3 dashboard plus the REST/WebSocket APIs behind it. It is read-only by default and built for the operational pattern of running open-source LLM inference on Kubernetes (vLLM, TGI, llama.cpp, Ollama): discover every inference endpoint, browse and `kubectl exec` into workloads, watch host pressure and per-service health, and triage ingress/WAF/SSH security - all from the browser, with no Electron download, no metrics-server, and no separate auth proxy.

**Demo - [app.lens.pyxis3.ai](https://app.lens.pyxis3.ai/?utm_source=github&utm_medium=readme&utm_campaign=lens)**, login required (the live cluster gates every app behind an SSO forward-auth gateway - one-factor, staff/admins; exec gives shell access to the live cluster). **Site - [lens.pyxis3.ai](https://lens.pyxis3.ai/?utm_source=github&utm_medium=readme&utm_campaign=lens)**.

## What it does

- **LLM / inference endpoint discovery** - scans every cluster `Service` on its declared TCP ports for an OpenAI-compatible `/v1/models` response, ranking candidates by image heuristics (vllm / tgi / llama-server / ollama / sglang first) and probing in batches with a short timeout. Reports the model list, probe latency, and inferred runtime - from `owned_by`, then the `Server` header, then the image - refreshed every 30s and cached, with a manual rescan. No outbound traffic, no tokens spent. _This is the headline view for an LLM-serving cluster._
- **Full resource browser** - pods, deployments, statefulsets, daemonsets, replicasets, services, ingresses, configmaps, secrets, PVCs, cronjobs, jobs, nodes, certificates, namespaces, service accounts, roles and bindings, network policies, storage classes, volumes, autoscalers, Helm releases, custom resource definitions with the objects of each, and events - each with a `kubectl describe` view that names what owns the object (one click jumps to it) and what uses it (the pods that mount or read a ConfigMap, Secret or claim, or run under a service account), plus a raw `/api/v1/...` passthrough for anything not surfaced. Every column header sorts its table. One search box on the tab row (`⌘K` or `/`) filters every list, next to the namespace picker: plain text is a pattern (a regular expression) on name and namespace, `!text` keeps what does not match, `-l app=web,tier!=db` filters by labels and `-f text` matches letters in order with gaps. A warning-sign toggle keeps only what is not healthy in every list. `c` copies the open row's name and `n` its namespace. Built to make the inference layer legible (which pod is `ContainerCreating` vs. actually serving, KEDA scalers, per-tenant `ResourceQuotas`).
- **Tree and scan** - the **xray** tab draws the cluster as a tree: each workload, its pods, and under every pod its containers and the ConfigMaps, Secrets, claims and service account it uses, with ReplicaSets folded into their Deployment and a workload marked when a pod under it is not healthy. The **scan** tab checks the cluster for common mistakes, most serious first: pods that are not running or not ready, workloads below their replicas, Ingresses naming a Service or TLS Secret that does not exist, claims that are not bound; pods no controller runs, pods sharing the host's network or processes, privileged containers, containers without a memory limit or on a tag that moves, Services that select no pod, failed Jobs; and containers without requests or probes, workloads scaled to zero, suspended CronJobs and ConfigMaps, Secrets and claims nothing uses. It also says what is out of date: a container whose registry now has a newer build of the same tag (one digest query per image every 6 hours, for images that were pulled from a registry; nothing is downloaded), a node on k0s when a newer k0s release is out (asked of GitHub's releases; this one also raises an alert), and, with host access, package updates waiting, a pending reboot and unused images on the server.
- **Several clusters** - point `KUBECONFIG` at one or more kubeconfig files (colon-separated) and a picker on the tab row switches every list, describe view, log, shell and action to another context. Contexts that sign in with a token, a token file or a client certificate are offered; ones that need an outside login program are left out. Each cluster's certificate is checked against the authority its kubeconfig names, unless that sets `insecure-skip-tls-verify`. The host views (metrics, disk, security, health) stay on the cluster Lens runs in.
- **In-browser `kubectl exec`** - a real shell on any pod via `xterm.js` over WebSocket. Critical for AI/ML serving when you need to inspect model weights, tokenizer state, or attach to a running vLLM process. **Attach** connects to the container's own process instead of starting a shell. Pod **log tailing** sits alongside both, under the pod's row, with a choice of container, the logs of the run before the last restart, timestamps, line wrap and full screen.
- **Port forward** - every port a pod or Service declares opens in the browser under `/forward/<cluster>/<pod|service>/<namespace>/<name>/<port>/`, relayed through the Kubernetes API server, so an app with no Ingress can be looked at. The relayed page is sandboxed and gets none of your Lens cookies; an app that links to its files by absolute path (`/assets/...`) loads only partly, since those paths leave the forward.
- **Server terminal and disk** - with host access switched on (`HOST_ACCESS=true`, see _Run in cluster_), the bottom panel gains a **terminal** tab, a login shell on the node itself that stays open while you switch tabs, and a **disk** tab: how full the filesystem is, every volume by the space it really takes against what its claim requested, and every container image marked in use or unused. One button removes the unused images, the ones no pod, Deployment, StatefulSet, DaemonSet, CronJob or Job names (workloads scaled to zero count as using theirs) after showing the list; nothing is removed if any of those lists could not be read. The same view lists the biggest files and folders outside the volumes, and, with `BACKUP_CRONJOB` set, the backups: schedule, whether it is suspended, last run, last successful run, snapshots kept and their size. A server waiting for a reboot raises an alert. Sizes are measured in the background when Lens starts, every six hours and on request.
- **Edit anything, and put it back** - the describe view of every kind (for a Pod, a tab beside its logs and shell) except Helm releases has an edit button: change the object (image, replicas, environment, anything) and save. Kubernetes lets only a few fields of a running Pod change (its images among them) and Lens shows its refusal for the rest. Lens keeps the version from before every save for the retention period, and a menu puts any of them back. Needs `update` on those kinds.
- **Log search across the cluster** - one box in the bottom panel finds a text in the logs of every pod at once, straight from the node's log files (`POD_LOG_DIR`), so lines from a container's earlier runs and from rotated files are found too; nothing is shipped or stored elsewhere. Logs of a pod that has been deleted are gone with it.
- **Workload actions** - restart a Deployment, StatefulSet or DaemonSet and scale the first two; roll a Deployment back to any ReplicaSet it still keeps (the version replaced is kept and can be put back); start a CronJob's run now; cordon, uncordon or drain a node (drain evicts every pod except DaemonSet and finished ones, honours disruption budgets and names the pods that refused); delete an object of any kind, or kill a pod at once without waiting for a clean stop. Tick several rows and delete, kill or restart them in one go. A pod's restart count says on hover when and why it last stopped (a server reboot restarts every container once), and one button sets the counts back to zero the only way Kubernetes allows, by restarting the deployment, statefulset or daemonset behind every pod that has restarted. **Gated behind RBAC** (with a read-only ClusterRole Kubernetes refuses each of these and Lens shows the refusal) and capped at a safe replica ceiling.
- **Service health board** - discovers every host across your Ingresses, probes its health path over HTTPS (a certificate browsers would reject counts as down) and, from inside the cluster, the Service behind the route that serves that path (with the host's name), and reports status + latency; a host is up when both answer below 500, or 503 with `Retry-After`, a planned maintenance, so a sign-in in front of a site can't hide a stopped app (each app's NetworkPolicy lets the lens namespace in) - an at-a-glance uptime board for everything the cluster exposes, refreshed every 30s. It, the **alerts** with their thresholds, the node's figures, the security suite and the events are the tabs of a bottom panel that expands, collapses and resizes like an editor's terminal (a click on the bar or `` ` `` toggles it); the page above it is the resource browser alone, so a restart can be watched in the events without leaving the pod list; the bar itself is the status bar: alert count, hosts up, CPU, steal, memory, swap, disk, network and the live dot, and every figure on it opens its detail: CPU, memory, network, load and uptime open the node tab (each core, the memory breakdown, traffic since boot, pending package updates and whether a reboot is waiting, and 24 h / 7 d / 30 d history of CPU, memory, load, disk and network), disk opens the disk tab, steal its history. Hosts are probed four at a time, so the latency shown is each service's own rather than the ingress queueing a burst of every host at once.
- **Host metrics & alerts** - node CPU (aggregate + per-core), memory, swap, disk, and load read straight from the host `/proc` every 2s - **no metrics-server required** (so no per-pod live usage; GPU shows by request/allocation). Per-metric `warn`/`crit` **thresholds** are configurable and persisted, raising alerts you can dismiss until they clear, also across a restart of Lens (a dismissed alert stays in the list, greyed, and can be brought back; CPU is judged by its average over a minute, and an alert clears once the value is 10% below its threshold, so one hovering there does not come and go), streamed live over WebSocket and sent to a webhook (`ALERT_WEBHOOK`) and to a Matrix room (`ALERT_MATRIX_URL`, `ALERT_MATRIX_ROOM`, `ALERT_MATRIX_TOKEN`) once an alert has lasted a minute, with a second message when it clears. With `BACKUP_CRONJOB` set, a critical alert says when that job cannot be read or, unless it is suspended, has had no successful run for 36 hours. **CPU steal** - the share of time the hypervisor runs other machines while this one has work to do - is measured even where the guest kernel reports none (KVM hosts that don't offer steal-time): once a minute a worker thread spins for a second, and every pause of 50 µs or more that the guest's own scheduler doesn't explain (`/proc/thread-self/schedstat`) counts as taken. The status bar shows the last 10 minutes and the longest pause, a click opens 24 h / 7 d / 30 d history in the bottom panel, it has its own alert threshold, and with `NODE_NAME` set it is written onto the Node as a `CPUSteal` condition, so `kubectl describe node` and k9s show it too.
- **Security suite** - **fail2ban** jails in one table (addresses banned now, bans and attempts in the current log; with host access the banned addresses are fail2ban's own answer, otherwise they are worked out from the whole log, restored bans included; with host access each banned address also shows when its ban ends and a button that lifts it, and with `BAN_JAIL` set every attacking address in the SSH, fail2ban and attack views has a ban button that puts it in that jail - never a private address or your own). With `GEOIP_CLAIM` set, every address in these views carries its country and network owner, looked up locally in GeoLite2 databases - nothing is sent to an outside service, **nginx ingress** access-log analytics (traffic by status / host / IP / path / user-agent / TLS version, bytes, response and upstream times), a persisted **attack log** with retention (the requests the ingress itself stopped: firewall blocks, rate limits and dropped connections, not every error an app answers) that names the firewall rule behind each blocked request when ModSecurity writes its JSON audit log to the ingress output (`SecAuditEngine RelevantOnly`, `SecAuditLogFormat JSON`, `SecAuditLog /dev/stdout`), an **SSH** view with the attempts and, apart from them, every accepted sign-in by address and key, so one that isn't yours stands out, and **TLS certificate expiry** warnings.
- **Says what went wrong, asks before it acts** - a list or panel that fails to load shows a line with the reason (`Could not load deployments: Kubernetes answered 403 ...`) until a load goes through, and the server passes Kubernetes' and fail2ban's own refusals on; every action (restart, scale, delete, ban, lift a ban, remove images, restore a version) asks in a dialog on the page and reports its result in a notice.
- **On a phone** - the page fits a phone's width: tables, tab rows, header rows and the status bar each stay on one line that swipes sideways and can be added to the home screen as an app (`manifest.webmanifest`).
- **Live & lightweight** - expensive scans are TTL-cached; system metrics, pods, health, and alerts stream over a single WebSocket; history persists in an embedded SQLite file.

## Why this exists

The big Kubernetes dashboards (Lens Desktop, Headlamp, Octant) are general-purpose and heavy. AI/ML serving has different debugging needs:

- Inference pods are large (multi-GB model weights), slow to start, and you need to know _exactly_ which one is in `ContainerCreating` versus actually serving traffic.
- `kubectl exec` is the fastest way to confirm a vLLM/TGI process is healthy without exporting `/metrics` for every diagnostic.
- Multi-tenant LLM serving leans on `ResourceQuotas` and `KEDA` - you want pressure visible per namespace, not just per node - and the box itself (host load, ingress traffic, SSH/WAF noise) matters as much as the pods.

lens is single-binary scope: enough to operate an LLM-serving cluster from inside it, without a 200 MB Electron download or a separate auth proxy.

## Architecture

```
┌──────────────┐  HTTPS / WS   ┌────────────────────────────┐  K8s API   ┌─────────────┐
│  Vue 3 SPA   │ ────────────> │  Bun server (TypeScript)   │ ─────────> │ K8s control │
│  xterm.js    │ <──────────── │  • REST proxy + describe   │ <───────── │   plane     │
└──────────────┘   live feed   │  • exec / log WS bridge    │            └─────────────┘
                               │  • metrics + alert loop    │  host /proc, /var/log
                               │  • health + security scans │ <───────────────────────
                               │  • SQLite (history)        │
                               └────────────────────────────┘
```

One process does everything. It authenticates to the API server with the service-account token mounted at `/var/run/secrets/kubernetes.io/serviceaccount/token` (cached and refreshed) - no external secrets store. A background loop samples host `/proc` and pushes metrics, alerts, and health over the WebSocket; scans (LLM, nginx logs, fail2ban) are memoized with short TTLs; thresholds, the attack log and steal samples persist in an embedded `bun:sqlite` database, kept 30 days.

### LLM-endpoint discovery (`/api/llm`)

The server enumerates every cluster `Service`, ranks candidates by container-image heuristics, probes `http://<svc>.<ns>.svc.cluster.local:<port>/v1/models` with a short timeout in batches, and reports the parsed model list plus the time-to-first-byte. Runtime is identified from `data[0].owned_by` (authoritative), then the `Server` header, then the image name. Results are cached; `↻ rescan` bypasses the cache.

## Configuration

Everything is environment-driven, with sane in-cluster defaults; nothing is required to boot.

| Variable                                                        | Default                               | Purpose                                                                                                |
| --------------------------------------------------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `PORT`                                                          | `3002`                                | HTTP/WS listen port                                                                                    |
| `DB_PATH`                                                       | `/data/lens.db`                       | SQLite file (thresholds, attack log, steal history)                                                    |
| `HOST_PROC`                                                     | `/proc`                               | host `/proc` mount for node metrics                                                                    |
| `NODE_NAME`                                                     | -                                     | node Lens runs on, for its `CPUSteal` condition                                                        |
| `F2B_LOG`                                                       | `/host-var-log/fail2ban.log`          | fail2ban log to parse                                                                                  |
| `AUTH_LOG`                                                      | `/host-var-log/auth.log`              | host auth log                                                                                          |
| `NGINX_NAMESPACE` / `NGINX_LABEL`                               | `nginx-ingress` / `app=nginx-ingress` | where to find the ingress controller for access logs                                                   |
| `ALERT_WEBHOOK`                                                 | -                                     | optional URL to POST threshold alerts                                                                  |
| `K8S_API` / `K8S_WS` / `K8S_TOKEN_PATH`                         | in-cluster defaults                   | API server + service-account token                                                                     |
| `KUBECONFIG`                                                    | -                                     | kubeconfig files (colon-separated) whose contexts join the cluster picker                              |
| `API_SECRET`                                                    | -                                     | optional shared secret every API and terminal request must carry (`x-api-secret` header)               |
| `HOST_ACCESS`                                                   | -                                     | `true` adds the server terminal and the disk tab                                                       |
| `GEOIP_CLAIM`                                                   | -                                     | `namespace/claim` of a volume holding `GeoLite2-City.mmdb` and `GeoLite2-ASN.mmdb` (needs host access) |
| `BACKUP_CRONJOB` / `BACKUP_DIR`                                 | -                                     | `namespace/name` of the backup CronJob and the folder on the node that holds its snapshots             |
| `BAN_JAIL`                                                      | -                                     | fail2ban jail the ban button adds an address to (needs host access)                                    |
| `ALERT_MATRIX_URL` / `ALERT_MATRIX_ROOM` / `ALERT_MATRIX_TOKEN` | -                                     | homeserver address, room id and access token for alerts in Matrix                                      |
| `POD_LOG_DIR`                                                   | `/host-var-log/pods`                  | the node's pod log folder, for the log search                                                          |
| `HOST_CTR`                                                      | `ctr -n k8s.io`                       | containerd client on the node (k0s: `k0s ctr -n k8s.io`)                                               |

Alert thresholds (CPU / memory / disk / swap / load / steal) ship with defaults and are editable at runtime - changes persist to `DB_PATH`.

## Run locally

Requires [Bun](https://bun.sh/) and access to a Kubernetes cluster (a `kind` / `k3d` / `k0s` cluster is fine).

```sh
bun install
bun run dev       # frontend (Vite, HMR)
bun run server    # backend (Bun) on :3002
```

## Run in cluster

```sh
bun install --frozen-lockfile
bun run build
bun run server    # serves the built page and the API on :3002 (PORT)
```

Run these in a pod that has Bun and a checkout of this repository (the `oven/bun` image works), with `DB_PATH` on a writable volume. Deploy as a `Deployment` + `ServiceAccount`. Bind a **read-only** `ClusterRole` (`get`, `list` on every kind you want listed, and `watch` on pods so they update the moment they change instead of every 10 seconds; custom resources and Helm releases, which are Secrets, included) by default. Each action needs its own grant: `update` on a kind to edit it or roll a Deployment back, `delete` to delete, `patch` on `deployments`, `statefulsets` and `daemonsets` to restart, on `deployments/scale` and `statefulsets/scale` to scale and on `nodes` to cordon, `create` on `jobs` to start a CronJob's run, on `pods/eviction` to drain, on `pods/exec` and `pods/attach` for the shell and attach, and `get` and `create` on `pods/proxy` and `services/proxy` for port forwards. For full coverage, mount the host `/proc` (metrics) and the node's `/var/log` (fail2ban), and give the SA read access to the ingress-controller namespace (nginx logs). To see CPU steal on the Node, set `NODE_NAME` from the downward API (`spec.nodeName`) and grant `patch` on `nodes/status`; without it, steal still shows in Lens. The server terminal and the disk tab are opt-in and need the whole machine: set `HOST_ACCESS=true`, run the pod with `hostPID: true` and a `privileged` container, and grant `get`/`list` on `persistentvolumes`; anyone who can open Lens is then root on the node.

## Where it fits

Open-source AI-/LLM-infrastructure tooling published by [PYXIS3](https://pyxis3.ai/?utm_source=github&utm_medium=readme&utm_campaign=lens). lens is the in-cluster operations layer for a Kubernetes cluster serving vLLM / TGI / llama.cpp / Ollama side by side.

## Status

Single-developer project, used in production on the PYXIS3 homelab cluster. Read-only by default; `exec` and all write actions (scale / restart / delete) are gated behind RBAC, and the server terminal and image cleanup behind `HOST_ACCESS`.

## Contributing

Issues, ideas, and PRs are welcome - keep PRs focused on a single concern and follow the existing conventions. Run `bun run build`, `bun run typecheck` (`vue-tsc`, which checks the templates too) and `bun run lint` before submitting. Since lens talks to a live Kubernetes API, verifying against a real (or `kind` / `k3d` / `k0s`) cluster is especially valued.

## Support & sponsors

lens is free, open-source, and has no tracking or ads. If it's useful to you, you can support continued development - pay what you like, once or monthly:

<p align="center">
  <a href="https://donate.stripe.com/3cI6oI7Gh1PG0eV8MJ5kk00"><img src="https://img.shields.io/badge/%20Donate%20once-pay%20what%20you%20like-635bff?logo=stripe&logoColor=white" alt="Donate once via Stripe" height="30" /></a>
  &nbsp;
  <a href="https://buy.stripe.com/00wbJ2f8J51S9Pv1kh5kk01"><img src="https://img.shields.io/badge/%20Sponsor%20monthly-recurring-56c4e6?logo=stripe&logoColor=white" alt="Sponsor monthly via Stripe" height="30" /></a>
</p>

## License

[MIT](LICENSE) © 2026 Omar A.
