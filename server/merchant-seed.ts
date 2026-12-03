import { rejectLegacySeed } from "./core/seedPolicy";

export async function seedMerchantUsers() {
  rejectLegacySeed();
}
