import type { Row } from "./contracts";
export interface Route {
  method: string;
  path: string;
  action: string;
  defaults?: Row;
  access: "admin" | "public" | "account" | "member";
}
import { accountsRoutes } from "../modules/accounts/routes";
import { catalogRoutes } from "../modules/catalog/routes";
import { adminRoutes } from "../modules/admin/routes";
import { exchangesRoutes } from "../modules/exchanges/routes";
import { communicationsRoutes } from "../modules/communications/routes";
export const routes = [
  ...accountsRoutes,
  ...catalogRoutes,
  ...adminRoutes,
  ...exchangesRoutes,
  ...communicationsRoutes,
].sort((a, b) => Number(a.path.includes(":")) - Number(b.path.includes(":")));
