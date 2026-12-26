import { repository } from "../../core/repository";
export const requests = repository("request", (s) => {
  s.index({ donor: 1, date: -1 });
  s.index(
    { owner: 1, parent: 1 },
    {
      unique: true,
      partialFilterExpression: { status: { $in: ["Pending", "Accepted"] } },
    },
  );
});
export const reviews = repository("review", (s) =>
    s.index({ owner: 1, parent: 1 }, { unique: true }),
  ),
  collections = repository("collection", (s) =>
    s.index({ parent: 1 }, { unique: true }),
  ),
  assignments = repository("assignment", (s) =>
    s.index({ parent: 1 }, { unique: true }),
  );

export const offers = repository("offer", (s) => {
  s.index({ target: 1, date: -1 });
  s.index(
    { owner: 1, parent: 1 },
    { unique: true, partialFilterExpression: { status: "Pending" } },
  );
});
