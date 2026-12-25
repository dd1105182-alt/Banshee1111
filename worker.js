export default {
  async fetch(request, env) {
    const corsHeaders = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization, x-api-key, x-goog-api-key, HTTP-Referer, X-Title, Accept, x-target-url",
    };

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    const parsedUrl = new URL(request.url);

    if (parsedUrl.pathname === "/api/llm-proxy") {
      const targetUrl =
        request.headers.get("x-target-url") || parsedUrl.searchParams.get("url");

      if (!targetUrl) {
        return new Response(JSON.stringify({ error: "Нет адреса API" }), {
          status: 400,
          headers: { "Content-Type": "application/json", ...corsHeaders },
        });
      }

      const forwardHeaders = new Headers();
      for (const name of ["Authorization", "x-api-key", "x-goog-api-key", "HTTP-Referer", "X-Title", "Accept", "Content-Type"]) {
        const value = request.headers.get(name);
        if (value) forwardHeaders.set(name, value);
      }

      const forwardInit = {
        method: request.method,
        headers: forwardHeaders,
      };

      if (request.method !== "GET" && request.method !== "HEAD") {
        forwardInit.body = await request.text();
      }

      const apiResponse = await fetch(targetUrl, forwardInit);
      const responseHeaders = new Headers(apiResponse.headers);
      for (const [key, val] of Object.entries(corsHeaders)) {
        responseHeaders.set(key, val);
      }

      return new Response(apiResponse.body, {
        status: apiResponse.status,
        headers: responseHeaders,
      });
    }

    if (env && env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response("Not Found", { status: 404 });
  },
};
