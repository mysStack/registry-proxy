# registry-proxy

**🇨🇳 中文** | [🇺🇸 English](README.md)

Cloudflare Worker 多 Registry 镜像代理与 GitHub HTTP 下载代理。

## 代理入口

| 用途 | 代理入口 | 原始上游 |
| --- | --- | --- |
| Docker Hub | docker.mystack.dpdns.org | registry-1.docker.io |
| Kubernetes Registry | k8s.mystack.dpdns.org | registry.k8s.io |
| GitHub Container Registry | ghcr.mystack.dpdns.org | ghcr.io |
| Quay | quay.mystack.dpdns.org | quay.io |
| GitHub Release/源码下载 | github.mystack.dpdns.org | github.com |
| GitHub Raw 文件 | raw.mystack.dpdns.org | raw.githubusercontent.com |
| GitHub Pages Helm 仓库 | helm.mystack.dpdns.org | `<owner>.github.io` |

## Docker/OCI 镜像拉取

将原始镜像地址的 Registry 主机名替换为对应代理域名。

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

响应头出现 docker-distribution-api-version: registry/2.0 即表示 Registry 协议链路正常。/v2/ 返回 401 且包含 WWW-Authenticate 是正常的 Bearer token 认证挑战。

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

endpoint 只写代理根地址，不要添加 /v2/。配置后仍可在 Pod 清单中使用 registry.k8s.io/pause:3.10 等原始镜像名。若必须禁止直连上游，请按当前 K3s/containerd 版本验证 endpoint 回退策略。

## Helm Chart

### OCI Chart

    # Docker Hub OCI Chart
    helm pull oci://docker.mystack.dpdns.org/bitnamicharts/nginx

    # Cilium 官方 OCI Chart 位于 Quay
    helm pull oci://quay.mystack.dpdns.org/cilium/charts/cilium --version 1.20.1

    helm install cilium oci://quay.mystack.dpdns.org/cilium/charts/cilium \
      --version 1.20.1 \
      --namespace kube-system

如果 ghcr.mystack.dpdns.org/cilium/charts/cilium 返回 403，通常是上游路径不正确或不公开。Cilium 应使用 quay.io/cilium/charts/cilium。

### GitHub Pages 上的传统 Helm 仓库

对于托管在 `<owner>.github.io` 的公开 Helm 仓库，代理 URL 格式为：

    https://helm.mystack.dpdns.org/<owner>/<仓库路径>

`owner` 是 GitHub 用户名或组织名。`index.yaml` 中使用相对路径的 `.tgz` Chart 包也会继续通过代理下载。

    # 原地址：https://argoproj.github.io/argo-helm
    helm repo add argo https://helm.mystack.dpdns.org/argoproj/argo-helm
    helm repo update
    helm search repo argo

    helm upgrade --install argocd argo/argo-cd \
      --namespace argocd \
      --create-namespace

另一个示例：

    # 原地址：https://jetstack.github.io/charts
    helm repo add jetstack https://helm.mystack.dpdns.org/jetstack/charts

该入口刻意只支持 GitHub Pages，不是任意网址的通用 HTTP 代理。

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

