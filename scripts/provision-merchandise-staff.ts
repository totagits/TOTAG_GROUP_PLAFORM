import { open, readFile, unlink } from "node:fs/promises";
import { pool } from "../server/db";
import { provisionMerchandiseStaff } from "../server/merchandiseStaffSetup";

async function main() {
  const [rosterPath, outputPath]=process.argv.slice(2);
  if (!rosterPath || !outputPath || process.argv.length!==4)
    throw new Error("Pass a private roster JSON file and a new private setup-links output path.");
  const input=JSON.parse(await readFile(rosterPath,"utf8"));
  let created=false;
  try {
    await provisionMerchandiseStaff(input,async links=>{
      const file=await open(outputPath,"wx",0o600);
      created=true;
      try { await file.writeFile(JSON.stringify(links,null,2)+"\n"); }
      finally { await file.close(); }
    });
    console.log("Staff setup links written to the private output file.");
  } catch(error) {
    if (created) await unlink(outputPath);
    throw error;
  }
}

try {
  await main();
} catch {
  console.error("Provisioning failed. Verify the roster, target database, staff origin, and new output path.");
  process.exitCode=1;
} finally {
  await pool.end();
}
