import assert from "node:assert/strict";
import test from "node:test";

import worker from "../worker.js";

test("Docker Hub token requests use configured Worker credentials", async () => {
  const originalFetch = globalThis.fetch;
  const requests = [];

  globalThis.fetch = async (target, options) => {
    requests.push({ target: target.toString(), headers: new Headers(options.headers) });
    return new Response(JSON.stringify({ token: "short-lived-token" }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };

  try {
    const response = await worker.fetch(
      new Request(
        "https://docker.mystack.dpdns.org/token?service=registry.docker.io&scope=repository%3Alibrary%2Falpine%3Apull"
      ),
      {
        DOCKER_HUB_USERNAME: "example-user",
        DOCKER_HUB_PAT: "example-pat",
      }
    );

    assert.equal(response.status, 200);
    assert.equal(response.headers.get("x-mystack-docker-hub-auth"), "configured");
    assert.equal(requests.length, 1);
    assert.equal(requests[0].target, "https://auth.docker.io/token?service=registry.docker.io&scope=repository%3Alibrary%2Falpine%3Apull");
    assert.equal(
      requests[0].headers.get("authorization"),
      "Basic ZXhhbXBsZS11c2VyOmV4YW1wbGUtcGF0"
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Docker Hub token requests replace client credentials with Worker credentials", async () => {
  const originalFetch = globalThis.fetch;
  const requests = [];

  globalThis.fetch = async (target, options) => {
    requests.push({ target: target.toString(), headers: new Headers(options.headers) });
    return new Response(JSON.stringify({ token: "short-lived-token" }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };

  try {
    const response = await worker.fetch(
      new Request(
        "https://docker.mystack.dpdns.org/token?service=registry.docker.io&scope=repository%3Amingys%2Fks-core%3Apull",
        { headers: { authorization: "Basic client-credential" } }
      ),
      {
        DOCKER_HUB_USERNAME: "example-user",
        DOCKER_HUB_PAT: "example-pat",
      }
    );

    assert.equal(response.status, 200);
    assert.equal(response.headers.get("x-mystack-docker-hub-auth"), "configured");
    assert.equal(requests.length, 1);
    assert.equal(
      requests[0].headers.get("authorization"),
      "Basic ZXhhbXBsZS11c2VyOmV4YW1wbGUtcGF0"
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Docker Hub token requests stay anonymous when Worker credentials are absent", async () => {
  const originalFetch = globalThis.fetch;
  const requests = [];

  globalThis.fetch = async (target, options) => {
    requests.push({ target: target.toString(), headers: new Headers(options.headers) });
    return new Response(JSON.stringify({ token: "anonymous-token" }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };

  try {
    const response = await worker.fetch(
      new Request("https://docker.mystack.dpdns.org/token?service=registry.docker.io"),
      {}
    );

    assert.equal(response.status, 200);
    assert.equal(
      response.headers.get("x-mystack-docker-hub-auth"),
      "missing-username-and-pat"
    );
    assert.equal(requests.length, 1);
    assert.equal(requests[0].headers.get("authorization"), null);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Docker Hub token diagnostics identify a missing PAT", async () => {
  const originalFetch = globalThis.fetch;

  globalThis.fetch = async () => new Response("{}", { status: 200 });

  try {
    const response = await worker.fetch(
      new Request("https://docker.mystack.dpdns.org/token?service=registry.docker.io"),
      { DOCKER_HUB_USERNAME: "example-user" }
    );

    assert.equal(
      response.headers.get("x-mystack-docker-hub-auth"),
      "missing-pat"
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Docker Hub token diagnostics identify a missing username", async () => {
  const originalFetch = globalThis.fetch;

  globalThis.fetch = async () => new Response("{}", { status: 200 });

  try {
    const response = await worker.fetch(
      new Request("https://docker.mystack.dpdns.org/token?service=registry.docker.io"),
      { DOCKER_HUB_PAT: "example-pat" }
    );

    assert.equal(
      response.headers.get("x-mystack-docker-hub-auth"),
      "missing-username"
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("GitHub Pages Helm proxy maps an owner-prefixed chart path", async () => {
  const originalFetch = globalThis.fetch;
  const requests = [];

  globalThis.fetch = async (target, options) => {
    requests.push({ target: target.toString(), headers: new Headers(options.headers) });
    return new Response("apiVersion: v1", { status: 200 });
  };

  try {
    const response = await worker.fetch(
      new Request(
        "https://helm.mystack.dpdns.org/argoproj/argo-helm/index.yaml",
        {
          headers: {
            authorization: "Basic should-not-leave-the-proxy",
            cookie: "session=should-not-leave-the-proxy",
          },
        }
      ),
      {}
    );

    assert.equal(response.status, 200);
    assert.equal(requests.length, 1);
    assert.equal(
      requests[0].target,
      "https://argoproj.github.io/argo-helm/index.yaml"
    );
    assert.equal(requests[0].headers.get("authorization"), null);
    assert.equal(requests[0].headers.get("cookie"), null);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("GitHub Pages Helm proxy rejects an invalid owner", async () => {
  const response = await worker.fetch(
    new Request("https://helm.mystack.dpdns.org/argo_proj/argo-helm/index.yaml"),
    {}
  );

  assert.equal(response.status, 400);
});
