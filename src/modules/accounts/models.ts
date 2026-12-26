import { repository } from "../../core/repository";
export const users = repository("user", (s) => {
  s.add({
    email: { type: String, required: true, unique: true },
    password: { type: String, required: true },
    role: {
      type: String,
      enum: [
        "organization",
        "admin",
        "individual",
        "super_admin",
        "moderator",
        "staff",
      ],
    },
    slug: String,
  });
  s.index({ slug: 1 }, { unique: true, sparse: true });
});
export const sessions = repository("session", (s) => {
  s.add({ expires: { type: Date, expires: 0 }, hash: String });
  s.index({ hash: 1 }, { unique: true });
});
export const teams = repository("team", (s) =>
  s.index({ owner: 1, target: 1 }, { unique: true }),
);
