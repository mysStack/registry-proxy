const REGISTRY_MAP = {
  "docker.mystack.dpdns.org": {
    upstream: "registry-1.docker.io",
    auth: "https://auth.docker.io/token",
    dockerHub: true,
  },
  "k8s.mystack.dpdns.org": {
    upstream: "registry.k8s.io",
    auth: "https://registry.k8s.io/token",
    // Kubernetes public images are anonymous; avoid an unnecessary Docker login prompt.
    anonymous: true,
  },
  "ghcr.mystack.dpdns.org": {
    upstream: "ghcr.io",
    auth: "https://ghcr.io/token",
  },
  "quay.mystack.dpdns.org": {
    upstream: "quay.io",
    auth: "https://quay.io/v2/auth",
  },
};

const HTTP_PROXY_MAP = {
  "github.mystack.dpdns.org": "github.com",
  "raw.mystack.dpdns.org": "raw.githubusercontent.com",
};

const GITHUB_PAGES_PROXY_HOST = "helm.mystack.dpdns.org";

export default {
  async fetch(request, env) {
    try {
      const url = new URL(request.url);
      const host = url.hostname;

      if (REGISTRY_MAP[host]) {
        return handleRegistry(request, url, REGISTRY_MAP[host], env);
      }
      if (HTTP_PROXY_MAP[host]) {
        return handleHttpProxy(request, url, HTTP_PROXY_MAP[host]);
      }
      if (host === GITHUB_PAGES_PROXY_HOST) {
        return handleGitHubPagesProxy(request, url);
      }

      return new Response(
        "MyStack Proxy\n\nUnsupported host: " + host + "\n",
        {
          status: 404,
          headers: { "content-type": "text/plain; charset=utf-8" },
        }
      );
    } catch (error) {
      return new Response("Proxy Error\n" + String(error), {
        status: 500,
        headers: { "content-type": "text/plain; charset=utf-8" },
      });
    }
  },
};

async function handleRegistry(request, url, config, env) {
  if (url.pathname === "/") {
    return new Response(
      [
        "MyStack Registry Proxy",
        "",
        "Proxy Host : " + url.hostname,
        "Upstream   : " + config.upstream,
        "",
      ].join("\n"),
      { headers: { "content-type": "text/plain; charset=utf-8" } }
    );
  }

  // registry.k8s.io challenges /v2/ with a Bearer realm even for public images.
  // Reply as an anonymous Registry so Docker continues to manifest/blob requests
  // without opening an interactive Docker Hub login prompt.
  if (
    config.anonymous &&
    (url.pathname === "/v2/" || url.pathname === "/v2")
  ) {
    return new Response(null, {
      status: 200,
      headers: {
        "docker-distribution-api-version": "registry/2.0",
      },
    });
  }

  if (url.pathname === "/token") {
    return handleRegistryToken(request, url, config, env);
  }

  const target = new URL(url.toString());
  target.protocol = "https:";
  target.hostname = config.upstream;
  target.port = "";

  const headers = new Headers(request.headers);
  headers.delete("host");

  const response = await fetch(target, {
    method: request.method,
    headers,
    body: request.method === "GET" || request.method === "HEAD"
      ? undefined
      : request.body,
    redirect: "manual",
  });

  if (
    response.status >= 300 &&
    response.status < 400 &&
    response.headers.has("location")
  ) {
    return fetchRegistryRedirect(
      request,
      response.headers.get("location"),
      target
    );
  }

  return rewriteRegistryResponse(response, url.origin);
}

async function handleRegistryToken(request, url, config, env) {
  if (!config.auth) {
    return new Response("Authentication endpoint not configured", {
      status: 404,
    });
  }

  const target = new URL(config.auth);
  target.search = url.search;

  const headers = new Headers(request.headers);
  headers.delete("host");

  const dockerHubUsernameConfigured = Boolean(env.DOCKER_HUB_USERNAME);
  const dockerHubPatConfigured = Boolean(env.DOCKER_HUB_PAT);
  const dockerHubAuthConfigured = Boolean(
    config.dockerHub && dockerHubUsernameConfigured && dockerHubPatConfigured
  );
  const dockerHubAuthState = dockerHubAuthConfigured
    ? "configured"
    : !dockerHubUsernameConfigured && !dockerHubPatConfigured
      ? "missing-username-and-pat"
      : !dockerHubUsernameConfigured
        ? "missing-username"
        : "missing-pat";

  if (dockerHubAuthConfigured) {
    headers.set(
      "authorization",
      "Basic " + btoa(env.DOCKER_HUB_USERNAME + ":" + env.DOCKER_HUB_PAT)
    );
  }

  const response = await fetch(target, {
    method: request.method,
    headers,
    body: request.method === "GET" || request.method === "HEAD"
      ? undefined
      : request.body,
    redirect: "follow",
  });

  return copyResponse(
    response,
    config.dockerHub
      ? {
          "x-mystack-docker-hub-auth": dockerHubAuthConfigured
            ? "configured"
            : dockerHubAuthState,
        }
      : undefined
  );
}

async function fetchRegistryRedirect(request, location, baseUrl) {
  let target;
  try {
    target = new URL(location, baseUrl);
  } catch {
    return new Response("Invalid registry redirect", { status: 502 });
  }

  const headers = new Headers(request.headers);
  headers.delete("host");

  // registry.k8s.io 跳转到 Artifact Registry 时可能仍需要 Authorization。
  const response = await fetch(target, {
    method: request.method,
    headers,
    body: request.method === "GET" || request.method === "HEAD"
      ? undefined
      : request.body,
    redirect: "follow",
  });

  return copyResponse(response);
}

function rewriteRegistryResponse(response, origin) {
  const headers = new Headers(response.headers);
  const auth = headers.get("www-authenticate");

  if (auth) {
    headers.set(
      "www-authenticate",
      auth.replace(
        /realm="https:\/\/[^"]+"/i,
        'realm="' + origin + '/token"'
      )
    );
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

async function handleHttpProxy(request, url, upstreamHost) {
  if (url.pathname === "/") {
    return new Response(
      [
        "MyStack GitHub Proxy",
        "",
        "Proxy Host : " + url.hostname,
        "Upstream   : " + upstreamHost,
        "",
      ].join("\n"),
      { headers: { "content-type": "text/plain; charset=utf-8" } }
    );
  }

  const target = new URL(url.toString());
  target.protocol = "https:";
  target.hostname = upstreamHost;
  target.port = "";

  const headers = new Headers(request.headers);
  headers.delete("host");

  const response = await fetch(target, {
    method: request.method,
    headers,
    body: request.method === "GET" || request.method === "HEAD"
      ? undefined
      : request.body,
    redirect: "manual",
  });

  if (
    response.status >= 300 &&
    response.status < 400 &&
    response.headers.has("location")
  ) {
    return fetchHttpRedirect(
      request,
      response.headers.get("location"),
      target
    );
  }

  return copyResponse(response);
}

async function handleGitHubPagesProxy(request, url) {
  const [, owner, ...path] = url.pathname.split("/");

  if (!/^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?$/i.test(owner || "")) {
    return new Response("Invalid GitHub Pages owner", { status: 400 });
  }

  const target = new URL(url.toString());
  target.protocol = "https:";
  target.hostname = owner.toLowerCase() + ".github.io";
  target.pathname = "/" + path.join("/");
  target.port = "";

  const headers = new Headers(request.headers);
  headers.delete("host");
  headers.delete("authorization");
  headers.delete("cookie");

  const response = await fetch(target, {
    method: request.method,
    headers,
    body: request.method === "GET" || request.method === "HEAD"
      ? undefined
      : request.body,
    redirect: "manual",
  });

  if (
    response.status >= 300 &&
    response.status < 400 &&
    response.headers.has("location")
  ) {
    return fetchGitHubPagesRedirect(
      request,
      response.headers.get("location"),
      target
    );
  }

  return copyResponse(response);
}

async function fetchHttpRedirect(request, location, previousUrl) {
  let target;
  try {
    target = new URL(location, previousUrl);
  } catch {
    return new Response("Invalid redirect", { status: 502 });
  }

  const headers = new Headers(request.headers);
  headers.delete("host");

  if (target.hostname !== previousUrl.hostname) {
    headers.delete("authorization");
    headers.delete("cookie");
  }

  const response = await fetch(target, {
    method: request.method,
    headers,
    body: request.method === "GET" || request.method === "HEAD"
      ? undefined
      : request.body,
    redirect: "follow",
  });

  return copyResponse(response);
}

async function fetchGitHubPagesRedirect(request, location, previousUrl) {
  let target;
  try {
    target = new URL(location, previousUrl);
  } catch {
    return new Response("Invalid redirect", { status: 502 });
  }

  const headers = new Headers(request.headers);
  headers.delete("host");
  headers.delete("authorization");
  headers.delete("cookie");

  const response = await fetch(target, {
    method: request.method,
    headers,
    body: request.method === "GET" || request.method === "HEAD"
      ? undefined
      : request.body,
    redirect: "follow",
  });

  return copyResponse(response);
}

function copyResponse(response, additionalHeaders) {
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(additionalHeaders || {})) {
    headers.set(name, value);
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
