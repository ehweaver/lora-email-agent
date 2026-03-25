// Simple localStorage-based mock auth

export interface UserProfile {
  username: string;
}

const STORAGE_KEY = "outreach-agent-user";

export function getUser(): UserProfile | null {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as UserProfile;
  } catch {
    return null;
  }
}

export function saveUser(profile: UserProfile): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
}

export function logout(): void {
  localStorage.removeItem(STORAGE_KEY);
}
