import { readFileSync } from "node:fs";
import { z } from "zod";
const text = z.string().trim().min(1).max(10000);
const row = z.tuple([
  text,
  text,
  text,
  text,
  text,
  z.array(text).length(3),
  z.number().int().min(0).max(2),
  text,
]);
const schema = z.object({
  basics: z.array(row).length(2),
  practical: z.array(row).length(5),
});
let runtimeCourses;
export function validatedCourses(input) { return runtimeCourses = schema.parse(input); }
export function readCourses(path = process.env.SERVICE_COURSE_FILE) {
  try {
    if (runtimeCourses) return runtimeCourses;
    if (!path) return null;
    return schema.parse(JSON.parse(readFileSync(path, "utf8")));
  } catch {
    console.error(
      "Service course file unavailable or invalid. Course sales are paused.",
    );
    return null;
  }
}
