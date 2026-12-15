import { requestJson } from '../request';

function decodeHealth(data: unknown) {
  if (
    !data ||
    typeof data !== 'object' ||
    !('status' in data) ||
    typeof data.status !== 'string'
  ) {
    throw new Error('Invalid system health response.');
  }
  return { status: data.status };
}

export function getSystemHealth() {
  return requestJson('/health', decodeHealth);
}
