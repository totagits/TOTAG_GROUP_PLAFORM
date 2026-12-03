#!/usr/bin/env tsx
import { rejectLegacySeed } from "./core/seedPolicy";

export async function seedDemoTenantAndUsers() {
  rejectLegacySeed();
}

export async function runSeeding() {
  rejectLegacySeed();
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runSeeding().catch(error => {
    console.error("Seeding refused:", error.message);
    process.exitCode = 1;
  });
}
