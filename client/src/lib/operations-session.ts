export type OperationsWorkspace = 'farm' | 'merchant' | 'tgm';

export interface OperationsProfile {
  id: number;
  username: string;
  firstName: string | null;
  lastName: string | null;
  role: string;
  department: string;
  isActive: boolean;
}

export async function loadOperationsSession(workspace: OperationsWorkspace): Promise<OperationsProfile> {
  const response = await fetch(`/api/auth/session?workspace=${workspace}`, { cache: 'no-store' });
  if (!response.ok) throw new Error('A valid staff session is required.');
  const { user } = await response.json();
  return user;
}

export async function endOperationsSession(): Promise<void> {
  const response = await fetch('/api/auth/logout', { method: 'POST' });
  if (!response.ok) throw new Error('Could not sign out. Try again.');
}
