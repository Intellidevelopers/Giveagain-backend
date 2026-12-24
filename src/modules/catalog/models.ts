import { repository } from "../../core/repository";
export const items = repository("item", (s) => {
    s.add({
      quantity: String,
      allocated: String,
      category: String,
      city: String,
    });
    s.index({ status: 1, category: 1, city: 1, date: -1 });
  }),
  needs = repository("need"),
  campaigns = repository("campaign"),
  updates = repository("update"),
  saved = repository("saved", (s) =>
    s.index({ owner: 1, parent: 1 }, { unique: true }),
  );
