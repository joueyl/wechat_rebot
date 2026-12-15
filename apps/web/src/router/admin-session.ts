import { ref } from 'vue';
import { getAdminSession } from '../api/admin/auth';

export const adminUsername = ref<string>();
let verifiedAt = 0;

export function setAdminUsername(username?: string) {
  adminUsername.value = username;
  verifiedAt = Date.now();
}

export async function verifyAdminSession() {
  if (Date.now() - verifiedAt < 15_000) return adminUsername.value;
  try {
    setAdminUsername((await getAdminSession())?.username);
  } catch {
    // Allow the login page to open if Nest is not reachable.
    adminUsername.value = undefined;
  }
  return adminUsername.value;
}
