import { rejectLegacySeed } from "./core/seedPolicy";

export async function seedFarmUsers() {
  rejectLegacySeed();
}
