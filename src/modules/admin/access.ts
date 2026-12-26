import { check, Row } from "../../core/contracts";
export const roles = ["super_admin", "moderator", "staff"];
export const level = (role: string) =>
  role === "admin" ? "super_admin" : role;
const common = [
  "dashboard",
  "consoleSession",
  "contacts",
  "items",
  "needs",
  "campaigns",
  "categories",
];
const review = [
  "reports",
  "report",
  "verifications",
  "verification",
  "reviews",
  "requests",
  "organizations",
];
export function access(role: string) {
  const r = level(role);
  check(roles.includes(r), "Administration access required");
  const reads = r === "staff" ? common : [...common, ...review];
  const writes =
    r === "staff"
      ? ["contact"]
      : [
          "contact",
          "item",
          "campaign",
          "need",
          "report",
          "request",
          "review",
          "verification",
        ];
  return {
    role: r,
    reads:
      r === "super_admin"
        ? [...reads, "traffic", "users", "user", "audits", "settings", "pages"]
        : reads,
    writes:
      r === "super_admin"
        ? [...writes, "user", "role", "setting", "content", "category"]
        : writes,
  };
}
export function authorize(role: string, action: string, get: boolean) {
  const p = access(role);
  check(
    get
      ? p.reads.includes(action)
      : action === "moderate" || p.writes.includes(action),
    "Insufficient permissions",
  );
}
export function allowChange(role: string, row: Row, b: Row) {
  const p = access(role);
  const field = ["role", "status", "verified", "featured"].filter((k) => b[k]);
  check(field.length === 1, "Choose one change", 400);
  const target = b.role ? "role" : b.verified ? "verification" : row.kind;
  check(p.writes.includes(target), "Insufficient permissions");
  if (b.featured) check(["item", "campaign", "need"].includes(row.kind));
  if (b.role)
    check(
      row.kind === "user" &&
        row.status === "Active" &&
        row.ready &&
        row.role !== "organization" &&
        [...roles, "individual"].includes(b.role),
    );
  if (b.verified) check(row.kind === "user" && row.role === "organization");
}
