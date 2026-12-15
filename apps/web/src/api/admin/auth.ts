import { HttpError, requestJson, requestVoid } from '../request';

interface AdminCredentials {
  username: string;
  password: string;
}

const sessionPath = '/admin/session';

function decodeSession(data: unknown) {
  if (
    !data ||
    typeof data !== 'object' ||
    !('username' in data) ||
    typeof data.username !== 'string' ||
    !data.username
  ) {
    throw new Error('Invalid administrator session response.');
  }
  return { username: data.username };
}

export function loginAdmin(credentials: AdminCredentials) {
  return requestJson('/admin/login', decodeSession, {
    method: 'POST',
    json: credentials,
  });
}

export async function getAdminSession() {
  try {
    return await requestJson(sessionPath, decodeSession);
  } catch (error) {
    if (error instanceof HttpError && error.status === 401) return null;
    throw error;
  }
}

export function logoutAdmin() {
  return requestVoid(sessionPath, { method: 'DELETE' });
}
