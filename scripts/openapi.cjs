const { routes } = require("../dist/core/routes");
const pathParams = /:(\w+)/g;
const spec = {
  openapi: "3.0.3",
  info: { title: "GiveAgain", version: "1.0.0" },
  servers: [{ url: "/api/v1" }],
  components: {
    securitySchemes: {
      session: { type: "apiKey", name: "ga_access", in: "cookie" },
      refresh: { type: "apiKey", name: "ga_refresh", in: "cookie" },
    },
  },
  paths: {},
};
const shapes = {
  register: "email password phone name terms role",
  login: "email password",
  verify: "email code",
  forgot: "email",
  resend: "email",
  reset: "email code password",
  password: "current password",
  profile:
    "name bio phone city state area country interests purpose type privacy representative position website identification documents photo cover ready step alerts",
  item: "title category description quantity city state area condition collection images notes defects brand",
  campaign:
    "title description category city quantity required fulfilled updates expiry images",
  need: "title description category city quantity expiry priority notes images",
  offer: "id source title quantity condition collection message images",
  request: "donationId reason use collection message",
  accept: "quantity",
  review: "requestId title rating",
  message: "text image clientId",
  conversation: "requestId",
  collection: "requestId location scheduledAt method notes",
  dispute: "reason",
  moderate: "status internal verified role featured",
  report: "targetId title category",
  team: "permission",
  invite: "email permission",
  respond: "id title",
  contact: "email message",
  upload: "image",
};
for (const r of [
  ...routes,
  { path: "/media/:id", method: "GET", action: "image", access: "public" },
]) {
  const path = r.path.replace(pathParams, "{$1}");
  const route = (spec.paths[path] ??= {});
  const params = [...r.path.matchAll(pathParams)].map((m) => ({
    in: "path",
    name: m[1],
    required: true,
    schema: { type: "string" },
  }));
  if (r.method === "GET" && !params.length)
    for (const name of ["limit", "page"])
      params.push({
        in: "query",
        name,
        schema: { type: "integer", minimum: 1 },
      });
  route[r.method.toLowerCase()] = {
    summary: r.action + " · " + r.access,
    tags: [path.split("/")[1]],
    parameters: params,
    security:
      r.action === "refresh"
        ? [{ refresh: [] }]
        : r.access === "public"
          ? []
          : [{ session: [] }],
    responses: {
      200: { description: "Success" },
      400: { description: "Validation failed" },
      401: { description: "Sign in required" },
      403: { description: "Access denied" },
      404: { description: "Not found" },
      409: { description: "Conflict" },
      429: { description: "Rate limited" },
    },
  };
  if (r.method !== "GET")
    route[r.method.toLowerCase()].requestBody = {
      content: {
        "application/json": {
          schema: {
            type: "object",
            properties: Object.fromEntries(
              (shapes[r.action] || "id title description")
                .split(" ")
                .map((k) => [k, { type: "string" }]),
            ),
          },
        },
      },
    };
}
require("fs").writeFileSync("openapi.json", JSON.stringify(spec, null, 2));
