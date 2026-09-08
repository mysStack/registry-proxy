# registry-proxy

[🇨🇳 中文](README-CN.md) | **🇺🇸 English**

Cloudflare Worker proxy for Docker Hub, Kubernetes Registry, GHCR, Quay, and GitHub HTTP downloads.

## Proxy endpoints

| Use | Proxy endpoint | Upstream |
| --- | --- | --- |
| Docker Hub | docker.mystack.dpdns.org | registry-1.docker.io |
| Kubernetes Registry | k8s.mystack.dpdns.org | registry.k8s.io |
| GitHub Container Registry | ghcr.mystack.dpdns.org | ghcr.io |
| Quay | quay.mystack.dpdns.org | quay.io |
| GitHub Release/source download | github.mystack.dpdns.org | github.com |
| GitHub raw files | raw.mystack.dpdns.org | raw.githubusercontent.com |
| GitHub Pages Helm repositories | helm.mystack.dpdns.org | `<owner>.github.io` |

## Pull Docker/OCI images

Replace the upstream Registry hostname with the corresponding proxy hostname.

    # Docker Hub
    docker pull docker.mystack.dpdns.org/library/alpine:latest
    docker pull docker.mystack.dpdns.org/library/nginx:latest

    # Kubernetes Registry
    docker pull k8s.mystack.dpdns.org/pause:3.10

    # Public GHCR image
    docker pull ghcr.mystack.dpdns.org/stefanprodan/podinfo:latest

    # Quay
    docker pull quay.mystack.dpdns.org/prometheus/prometheus:latest

Connectivity check:

    curl -i https://docker.mystack.dpdns.org/v2/
    curl -i https://k8s.mystack.dpdns.org/v2/

The docker-distribution-api-version: registry/2.0 response header confirms a Registry protocol path. A 401 response containing WWW-Authenticate is a normal Bearer-token challenge.

## Docker daemon configuration

Docker registry-mirrors only applies to Docker Hub. Create or edit /etc/docker/daemon.json:

    {
      "registry-mirrors": [
        "https://docker.mystack.dpdns.org"
      ]
    }

Apply it:

    sudo systemctl daemon-reload
    sudo systemctl restart docker
    docker info | grep -A 5 "Registry Mirrors"

Docker Hub images can then retain their standard names:

    docker pull nginx:latest

For Kubernetes Registry, GHCR, and Quay, use a complete proxy image reference or configure K3s/containerd endpoints.

## K3s configuration

Create or edit /etc/rancher/k3s/registries.yaml:

    mirrors:
      "docker.io":
        endpoint:
          - "https://docker.mystack.dpdns.org"
      "registry.k8s.io":
        endpoint:
          - "https://k8s.mystack.dpdns.org"
      "ghcr.io":
        endpoint:
          - "https://ghcr.mystack.dpdns.org"
      "quay.io":
        endpoint:
          - "https://quay.mystack.dpdns.org"

Restart K3s:

    sudo systemctl restart k3s

Use the proxy root URL only; do not append /v2/. Workload manifests can retain upstream names such as registry.k8s.io/pause:3.10. Endpoint fallback differs by K3s/containerd version, so verify it when direct upstream access must be prohibited.

## Helm charts

### OCI charts

    # Docker Hub OCI chart
    helm pull oci://docker.mystack.dpdns.org/bitnamicharts/nginx

    # Official Cilium OCI chart is hosted on Quay
    helm pull oci://quay.mystack.dpdns.org/cilium/charts/cilium --version 1.20.1

    helm install cilium oci://quay.mystack.dpdns.org/cilium/charts/cilium \
      --version 1.20.1 \
      --namespace kube-system

A 403 for ghcr.mystack.dpdns.org/cilium/charts/cilium normally means the upstream path is incorrect or not public. Use quay.io/cilium/charts/cilium for Cilium.

### Traditional Helm repositories on GitHub Pages

Public Helm repositories hosted at `<owner>.github.io` are available through this URL format:

    https://helm.mystack.dpdns.org/<owner>/<repository-path>

The owner is the GitHub user or organization. Relative `.tgz` URLs in `index.yaml` continue to work through the proxy.

    # Original: https://argoproj.github.io/argo-helm
    helm repo add argo https://helm.mystack.dpdns.org/argoproj/argo-helm
    helm repo update
    helm search repo argo

    helm upgrade --install argocd argo/argo-cd \
      --namespace argocd \
      --create-namespace

Another example:

    # Original: https://jetstack.github.io/charts
    helm repo add jetstack https://helm.mystack.dpdns.org/jetstack/charts

This endpoint intentionally supports GitHub Pages only; it is not a general-purpose HTTP proxy.

## GitHub downloads

Replace only the GitHub hostname.

    Original Release:
    https://github.com/OWNER/REPO/releases/download/v1.0/app.tar.gz

    Proxied Release:
    https://github.mystack.dpdns.org/OWNER/REPO/releases/download/v1.0/app.tar.gz

    Original raw file:
    https://raw.githubusercontent.com/OWNER/REPO/main/install.sh

    Proxied raw file:
    https://raw.mystack.dpdns.org/OWNER/REPO/main/install.sh

jq 1.8.2 validation:

    curl -L -o /tmp/jq-test \
      https://github.mystack.dpdns.org/jqlang/jq/releases/download/jq-1.8.2/jq-linux-amd64
    chmod +x /tmp/jq-test
    /tmp/jq-test --version

Expected output:

    jq-1.8.2

Speed comparison:

    curl -L -o /dev/null -w 'direct: %{speed_download} bytes/s total:%{time_total}s\n' \
      https://github.com/jqlang/jq/releases/download/jq-1.8.2/jq-linux-amd64

    curl -L -o /dev/null -w 'proxy: %{speed_download} bytes/s total:%{time_total}s\n' \
      https://github.mystack.dpdns.org/jqlang/jq/releases/download/jq-1.8.2/jq-linux-amd64

## Limits and troubleshooting

- SSH Git URLs are unsupported. git@github.com:OWNER/REPO.git uses SSH/TCP and cannot pass through a Cloudflare Worker. Use ssh.github.com:443, a local proxy, or a jump host.
- This is not a persistent cache; repeat downloads go to the upstream again.
- It is not suitable for large images, model files, public mirrors, or high-volume CI. Large files and long connections can return 522, timeout, or EOF.
- If a Kubernetes pull mentions europe-west4-docker.pkg.dev, update to the latest Worker code and retry; the client should not directly follow that redirect.
- A Blob 522 usually means a Cloudflare-to-Docker-CDN timeout. Test small images such as alpine or pause first. For persistent large-layer failures, use an EC2/VPS reverse proxy or pull-through cache.
- A /v2/ 401 and a /token 200 are normal: the Registry issues a challenge, then the client gets a token for manifest/blob downloads.
- Never publish Bearer tokens, GitHub tokens, API tokens, private keys, or sensitive logs.
