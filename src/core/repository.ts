import mongoose, { Schema } from "mongoose";
import { randomUUID } from "node:crypto";
import { check, Row } from "./contracts";
mongoose.set("transactionAsyncLocalStorage", true);
export type Query = Record<string, unknown>;
export function repository(kind: string, configure?: (schema: Schema) => void) {
  const schema = new Schema(
    {
      id: { type: String, unique: true, required: true },
      kind: { type: String, required: true, enum: [kind] },
      owner: { type: String, default: "" },
      date: { type: String, required: true },
      status: String,
      parent: String,
      target: String,
      donor: String,
    },
    { strict: false, versionKey: false },
  );
  schema.index({ owner: 1, date: -1 });
  schema.index({ status: 1, date: -1 });
  schema.index({ parent: 1, date: -1 });
  if (["item", "need", "campaign"].includes(kind))
    schema.index({ status: 1, expiry: 1 });
  configure?.(schema);
  const model = mongoose.model(kind, schema, kind + "s");
  const projection = { _id: 0 };
  async function one(filter: Query): Promise<Row> {
    return (await model.findOne(filter, projection).lean<Row>()) || {};
  }
  async function get(id: string) {
    check(id, "Missing identifier", 400);
    const row = await one({ id });
    check(row.id, "Record not found", 404);
    return row;
  }
  async function list(filter: Query = {}, limit = 0, skip = 0): Promise<Row[]> {
    return model
      .find(filter, projection)
      .sort({ date: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .lean<Row[]>();
  }
  async function ids(filter: Query) {
    return model.distinct<string>("id", filter).exec();
  }
  async function latestByParent(parents: string[]) {
    if (!parents.length) return [];
    return model.aggregate<Row>([
      { $match: { parent: { $in: parents } } },
      { $sort: { parent: 1, date: -1 } },
      { $group: { _id: "$parent", last: { $first: "$$ROOT" } } },
      { $replaceRoot: { newRoot: "$last" } },
      { $project: { _id: 0 } },
    ]);
  }
  async function add(owner: string, fields: Row, id = randomUUID() as string) {
    const row: Row = {
      ...fields,
      kind,
      id,
      owner,
      date: new Date().toISOString(),
    };
    await model.create(row);
    return row;
  }
  async function update(id: string, fields: Row, guard: Query = {}) {
    const result = await model.updateOne({ id, ...guard }, { $set: fields });
    check(
      result.matchedCount,
      "This record changed. Refresh and try again.",
      409,
    );
  }
  async function remove(filter: Query) {
    return model.deleteMany(filter);
  }
  return {
    kind,
    ids,
    latestByParent,
    one,
    get,
    list,
    add,
    update,
    remove,
    count: (filter: Query = {}) => model.countDocuments(filter).exec(),
    bulk: (filter: Query, fields: Row) =>
      model.updateMany(filter, { $set: fields }).exec(),
    init: () => model.init(),
  };
}
export type Repo = ReturnType<typeof repository>;
