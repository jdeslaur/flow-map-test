/**
 * Direct Cribl REST API client for smoke testing.
 * Bypasses the iframe fetch proxy by using a bearer token directly.
 */

export interface CriblApiConfig {
  baseUrl: string;
  token: string;
}

function getConfig(): CriblApiConfig {
  const baseUrl = process.env.CRIBL_CLOUD_URL;
  const token = process.env.CRIBL_API_TOKEN;
  if (!baseUrl || !token) {
    throw new Error(
      'Missing CRIBL_CLOUD_URL or CRIBL_API_TOKEN in .env.test — see README for setup'
    );
  }
  return {
    baseUrl: baseUrl.replace(/\/+$/, ''),
    token,
  };
}

export function criblApi() {
  const { baseUrl, token } = getConfig();
  const apiBase = `${baseUrl}/api/v1`;

  async function get<T>(path: string): Promise<T> {
    const res = await fetch(`${apiBase}${path}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new Error(`GET ${path} → ${res.status}\n${detail}`);
    }
    return res.json() as Promise<T>;
  }

  async function post<T>(path: string, body: unknown): Promise<T> {
    const res = await fetch(`${apiBase}${path}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new Error(`POST ${path} → ${res.status}\n${detail}`);
    }
    return res.json() as Promise<T>;
  }

  async function upload(path: string, filePath: string): Promise<unknown> {
    const { readFile } = await import('node:fs/promises');
    const fileBuffer = await readFile(filePath);
    const formData = new FormData();
    formData.append('file', new Blob([fileBuffer]), 'app.tgz');

    const res = await fetch(`${apiBase}${path}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${token}` },
      body: formData,
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new Error(`PUT ${path} → ${res.status}\n${detail}`);
    }
    return res.json();
  }

  return { get, post, upload, apiBase, baseUrl };
}
