# registry-proxy

Multi-registry Cloudflare Worker proxy for Docker Hub, Kubernetes Registry, GHCR, Quay, and GitHub HTTP downloads.

## Included routes

| Proxy hostname | Upstream |
| --- | --- |
| docker.mystack.dpdns.org | registry-1.docker.io |
| k8s.mystack.dpdns.org | registry.k8s.io |
| ghcr.mystack.dpdns.org | ghcr.io |
| quay.mystack.dpdns.org | quay.io |
| github.mystack.dpdns.org | github.com |
| raw.mystack.dpdns.org | raw.githubusercontent.com |

## Repository layout

    worker.js                  Cloudflare Worker source
    examples/daemon.json       Docker Hub mirror configuration
    examples/registries.yaml   K3s/containerd mirror endpoints
    README.md                  This guide

## Deploy

1. Create a Cloudflare Worker.
2. Replace its default code with worker.js and deploy.
3. Bind all six custom domains to the same Worker in Settings -> Domains & Routes.
4. Test a Registry endpoint:

    curl -i https://docker.mystack.dpdns.org/v2/
    docker pull docker.mystack.dpdns.org/library/alpine:latest

A 401 response that includes docker-distribution-api-version and WWW-Authenticate is a normal Docker Registry authentication challenge.

## Docker and K3s

Copy examples/daemon.json to /etc/docker/daemon.json, restart Docker, then pull Docker Hub images normally.

Copy examples/registries.yaml to /etc/rancher/k3s/registries.yaml, restart K3s, then keep upstream image references such as registry.k8s.io/pause:3.10.

## GitHub downloads

Replace github.com with github.mystack.dpdns.org for releases, and raw.githubusercontent.com with raw.mystack.dpdns.org for raw files.

    curl -L -o /tmp/jq-test \
      https://github.mystack.dpdns.org/jqlang/jq/releases/download/jq-1.8.2/jq-linux-amd64

## Important limitations

- This is a streaming proxy, not a persistent image cache.
- SSH Git URLs such as git@github.com:owner/repo.git are not supported.
- Cloudflare Worker limits make the project unsuitable for very large images, model files, public mirror services, or heavy CI traffic.
- Do not commit API tokens, registry credentials, SSH keys, or downloaded bearer tokens.
