import { connect } from "../src/database";
import mongoose from "mongoose";
import { users, sessions } from "../src/modules/accounts/models";
import { audits } from "../src/modules/admin/models";
async function main() {
  const email = process.argv[2]?.toLowerCase();
  if (!email) throw Error("Provide the address of a verified account");
  await connect();
  await mongoose.connection.transaction(async () => {
    const user = await users.one({ email, status: "Active", ready: "yes" });
    if (!user.id || user.role !== "individual")
      throw Error("Expected an active, onboarded individual account");
    await sessions.remove({ owner: user.id });
    await users.update(user.id, { role: "super_admin" });
    await audits.add(user.id, { title: "Administrator provisioned from CLI" });
  });
}
main().finally(() => mongoose.disconnect());
