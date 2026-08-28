# registry-proxy

Cloudflare Worker proxy for Docker Hub, Kubernetes Registry, GHCR, Quay, and GitHub HTTP downloads.

Cloudflare Worker 多 Registry 镜像代理与 GitHub HTTP 下载代理。

<p>
  <a href="#中文">🇨🇳 中文</a> ·
  <a href="#english">🇺🇸 English</a>
</p>

## Proxy endpoints / 代理入口

| Use / 用途 | Proxy endpoint / 代理入口 | Upstream / 原始上游 |
| --- | --- | --- |
| Docker Hub | docker.mystack.dpdns.org | registry-1.docker.io |
| Kubernetes Registry | k8s.mystack.dpdns.org | registry.k8s.io |
| GitHub Container Registry | ghcr.mystack.dpdns.org | ghcr.io |
| Quay | quay.mystack.dpdns.org | quay.io |
| GitHub Release/source download | github.mystack.dpdns.org | github.com |
| GitHub raw files | raw.mystack.dpdns.org | raw.githubusercontent.com |

<details open>
<summary id="中文">🇨🇳 中文使用文档</summary>

## Docker/OCI 镜像拉取

将原始镜像地址中的 Registry 主机名替换为相应的代理入口。

    # Docker Hub
    docker pull docker.mystack.dpdns.org/library/alpine:latest
    docker pull docker.mystack.dpdns.org/library/nginx:latest

    # Kubernetes 官方镜像
    docker pull k8s.mystack.dpdns.org/pause:3.10

    # GHCR 公开镜像
    docker pull ghcr.mystack.dpdns.org/stefanprodan/podinfo:latest

    # Quay
    docker pull quay.mystack.dpdns.org/prometheus/prometheus:latest

连通性检查：

    curl -i https://docker.mystack.dpdns.org/v2/
    curl -i https://k8s.mystack.dpdns.org/v2/

响应头出现 docker-distribution-api-version: registry/2.0 即表示 Registry 协议链路正常。/v2/ 返回 401 且含 WWW-Authenticate 是正常的 Bearer token 认证挑战，不是故障。

## Docker daemon 配置

Docker 的 registry-mirrors 仅适用于 Docker Hub。创建或编辑 /etc/docker/daemon.json：

    {
      "registry-mirrors": [
        "https://docker.mystack.dpdns.org"
      ]
    }

应用：

    sudo systemctl daemon-reload
    sudo systemctl restart docker
    docker info | grep -A 5 "Registry Mirrors"

之后可继续使用 Docker Hub 原始镜像名：

    docker pull nginx:latest

Kubernetes Registry、GHCR 和 Quay 请使用完整代理镜像地址，或通过 K3s/containerd 配置 endpoint。

## K3s 配置

创建或编辑 /etc/rancher/k3s/registries.yaml：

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

重启 K3s：

    sudo systemctl restart k3s

endpoint 只写代理根地址，不要加 /v2/。配置后 Pod 清单仍可使用 registry.k8s.io/pause:3.10 等原始镜像名。若必须禁止直连上游，请按当前 K3s/containerd 版本验证 endpoint 回退策略。

## Helm OCI Chart

仅支持 OCI 模式 Helm Chart；传统 HTTPS Helm Repo 的 index.yaml/tgz 不在此代理范围。

    # Docker Hub OCI Chart
    helm pull oci://docker.mystack.dpdns.org/bitnamicharts/nginx

    # Cilium 官方 OCI Chart 位于 Quay
    helm pull oci://quay.mystack.dpdns.org/cilium/charts/cilium --version 1.20.1

    helm install cilium oci://quay.mystack.dpdns.org/cilium/charts/cilium \
      --version 1.20.1 \
      --namespace kube-system

如果 ghcr.mystack.dpdns.org/cilium/charts/cilium 返回 403，通常是上游路径不正确或不公开。Cilium 应使用 quay.io/cilium/charts/cilium。

## GitHub 下载

将 GitHub URL 的主机名替换为代理入口。

    原 Release：
    https://github.com/OWNER/REPO/releases/download/v1.0/app.tar.gz

    代理 Release：
    https://github.mystack.dpdns.org/OWNER/REPO/releases/download/v1.0/app.tar.gz

    原 Raw：
    https://raw.githubusercontent.com/OWNER/REPO/main/install.sh

    代理 Raw：
    https://raw.mystack.dpdns.org/OWNER/REPO/main/install.sh

jq 1.8.2 验证：

    curl -L -o /tmp/jq-test \
      https://github.mystack.dpdns.org/jqlang/jq/releases/download/jq-1.8.2/jq-linux-amd64
    chmod +x /tmp/jq-test
    /tmp/jq-test --version

预期输出：

    jq-1.8.2

速度对比：

    curl -L -o /dev/null -w 'direct: %{speed_download} bytes/s total:%{time_total}s\n' \
      https://github.com/jqlang/jq/releases/download/jq-1.8.2/jq-linux-amd64

    curl -L -o /dev/null -w 'proxy: %{speed_download} bytes/s total:%{time_total}s\n' \
      https://github.mystack.dpdns.org/jqlang/jq/releases/download/jq-1.8.2/jq-linux-amd64

## 限制与排障

- SSH Git 不支持：git@github.com:OWNER/REPO.git 使用 SSH/TCP，不能通过 Cloudflare Worker 代理。请使用 ssh.github.com:443、本地代理或跳板机。
- 服务不是持久缓存，重复拉取会再次回源。
- 不适合大镜像、模型文件、公开镜像站或高频 CI。大文件和长连接可能出现 522、超时或 EOF。
- 如果 Kubernetes 拉取报错中出现 europe-west4-docker.pkg.dev，更新到最新 Worker 代码后重试；客户端不应直接跟随该跳转。
- Blob 请求 522 通常是 Cloudflare 到 Docker CDN 超时。先测试 alpine/pause 等小镜像；大 Layer 长期失败时请使用 EC2/VPS 反向代理或 pull-through cache。
- /v2/ 的 401 与 /token 的 200 是正常流程：Registry 先返回认证挑战，客户端取得 token 后再下载 manifest/blob。
- 不要公开 Bearer token、GitHub token、API token、私钥或敏感日志。

</details>
<details>
<summary id="english">🇺🇸 English User Guide</summary>

## Pull Docker/OCI images

Replace the Registry hostname in an original image reference with the matching proxy endpoint.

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

The docker-distribution-api-version: registry/2.0 header confirms the Registry protocol path. A /v2/ 401 response containing WWW-Authenticate is a normal Bearer-token challenge.

## Docker daemon configuration

Docker registry-mirrors applies only to Docker Hub. Create or edit /etc/docker/daemon.json:

    {
      "registry-mirrors": [
        "https://docker.mystack.dpdns.org"
      ]
    }

Apply it:

    sudo systemctl daemon-reload
    sudo systemctl restart docker
    docker info | grep -A 5 "Registry Mirrors"

Docker Hub images can then retain ordinary image names:

    docker pull nginx:latest

For Kubernetes Registry, GHCR, and Quay, use full proxy image names or configure K3s/containerd endpoints.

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

Use the proxy root URL only; do not append /v2/. Workload manifests can retain upstream names, such as registry.k8s.io/pause:3.10. Verify endpoint fallback if direct upstream access must be prohibited.

## Helm OCI charts

Only Helm OCI charts are supported. Traditional HTTPS Helm repositories based on index.yaml and tgz files are out of scope.

    # Docker Hub OCI chart
    helm pull oci://docker.mystack.dpdns.org/bitnamicharts/nginx

    # Official Cilium OCI chart is on Quay
    helm pull oci://quay.mystack.dpdns.org/cilium/charts/cilium --version 1.20.1

    helm install cilium oci://quay.mystack.dpdns.org/cilium/charts/cilium \
      --version 1.20.1 \
      --namespace kube-system

A 403 for ghcr.mystack.dpdns.org/cilium/charts/cilium normally means the upstream path is wrong or not public. Use quay.io/cilium/charts/cilium for Cilium.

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

- SSH Git URLs are unsupported. git@github.com:OWNER/REPO.git is SSH/TCP and cannot pass through a free Cloudflare Worker. Use ssh.github.com:443, a local proxy, or a jump host.
- The service is not a persistent cache; repeated downloads return to upstream.
- It is not suitable for large images, model files, public mirrors, or high-volume CI. Large files and long connections can return 522, timeout, or EOF.
- If a Kubernetes pull mentions europe-west4-docker.pkg.dev, update to the latest Worker code and retry; the client should not directly follow that redirect.
- A Blob 522 usually means Cloudflare-to-Docker-CDN timeout. Test small images such as alpine or pause first. For persistent large-layer failures, use an EC2/VPS reverse proxy or pull-through cache.
- A /v2/ 401 and a /token 200 are normal: the Registry returns a challenge, then the client obtains a token for manifest/blob downloads.
- Never publish Bearer tokens, GitHub tokens, API tokens, private keys, or sensitive logs.

</details>
