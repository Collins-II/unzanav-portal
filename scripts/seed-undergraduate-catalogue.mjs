import assert from "node:assert/strict";
import { setServers } from "node:dns/promises";
import mongoose from "mongoose";
import { programmeCode, undergraduateSchools } from "../lib/campus/undergraduate-catalogue.mjs";

assert.equal(
  process.env.RUN_UNDERGRADUATE_CATALOGUE_SEED,
  "1",
  "Set RUN_UNDERGRADUATE_CATALOGUE_SEED=1 to explicitly seed the undergraduate catalogue.",
);
assert.ok(process.env.MONGODB_URL, "MONGODB_URL is required.");

try {
  if (process.env.DNS_SERVERS) {
    setServers(process.env.DNS_SERVERS.split(",").map((server) => server.trim()).filter(Boolean));
  }
  await mongoose.connect(process.env.MONGODB_URL, { serverSelectionTimeoutMS: 15000 });
  const departments = mongoose.connection.collection("departments");
  const programmes = mongoose.connection.collection("programmes");
  const counts = await mongoose.connection.transaction(async (session) => {
    const result = {
      schools: 0, programmes: 0, existingSchools: 0, existingProgrammes: 0,
    };

    for (const school of undergraduateSchools) {
      let department = await departments.findOne({ code: school.code }, { session });
      const sameName = await departments.findOne({ name: school.name }, { session });
      if (department && department.name !== school.name) {
        throw new Error(`School code ${school.code} already belongs to "${department.name}".`);
      }
      if (sameName && department && String(sameName._id) !== String(department._id)) {
        throw new Error(`Multiple school records match "${school.name}".`);
      }
      if (!department) department = sameName;
      if (department) result.existingSchools++;
      else {
        department = {
          _id: new mongoose.Types.ObjectId(),
          code: school.code,
          name: school.name,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        await departments.insertOne(department, { session });
        result.schools++;
      }

      for (const name of school.programmes) {
        const code = programmeCode(school.code, name);
        let programme = await programmes.findOne({ code }, { session });
        const sameName = await programmes.findOne({ name, department: department._id }, { session });
        if (programme && (programme.name !== name || String(programme.department) !== String(department._id))) {
          throw new Error(`Programme code ${code} already belongs to a different catalogue entry.`);
        }
        if (sameName && programme && String(sameName._id) !== String(programme._id)) {
          throw new Error(`Multiple programme records match "${name}" under ${school.name}.`);
        }
        if (!programme) programme = sameName;
        if (programme) result.existingProgrammes++;
        else {
          await programmes.insertOne({
            _id: new mongoose.Types.ObjectId(),
            code,
            name,
            department: department._id,
            campus: "main",
            courses: [],
            createdAt: new Date(),
            updatedAt: new Date(),
          }, { session });
          result.programmes++;
        }

      }
    }

    return result;
  });

  console.log("Undergraduate catalogue seed completed:", counts);
  console.log("New programmes use Great East Road (main) provisionally; verify campus assignments before student registration.");
  console.log("Existing schools and programmes were preserved.");
} finally {
  await mongoose.disconnect();
}
