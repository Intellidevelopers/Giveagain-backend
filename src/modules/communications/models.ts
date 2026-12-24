import { repository } from "../../core/repository";
export const messages = repository("message", (s) =>
    s.index(
      { parent: 1, owner: 1, clientId: 1 },
      {
        unique: true,
        partialFilterExpression: { clientId: { $type: "string" } },
      },
    ),
  ),
  notifications = repository("notification"),
  contacts = repository("contact");
