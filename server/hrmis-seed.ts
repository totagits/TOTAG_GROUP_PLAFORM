import { rejectLegacySeed } from "./core/seedPolicy";

export async function seedHRMISData() {
  rejectLegacySeed();
}
