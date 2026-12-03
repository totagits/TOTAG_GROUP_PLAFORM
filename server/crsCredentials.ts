type WorkerCredentials = {
  permanentPassword?: string;
  temporaryPassword?: string;
};

export function matchesWorkerCredential(worker: WorkerCredentials, credential: unknown): boolean {
  if (typeof credential !== "string") return false;

  const supplied = credential.trim();
  const expected = worker.permanentPassword || worker.temporaryPassword;
  return supplied.length > 0 && supplied === expected;
}

export function publicWorkerProfile<T extends WorkerCredentials>(worker: T): Omit<T, keyof WorkerCredentials> {
  const { permanentPassword, temporaryPassword, ...profile } = worker;
  return profile;
}
