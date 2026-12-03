import { rejectLegacySeed } from "./core/seedPolicy";

export async function seedDatabase() {
  rejectLegacySeed();
}
