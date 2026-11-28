const rawServerUrl =
  (import.meta.env.VITE_SERVER_URL as string | undefined)?.trim().replace(/\/+$/, '') || '';

export function getApiUrl(path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return rawServerUrl ? `${rawServerUrl}${normalized}` : normalized;
}

export function getWsUrl(): string {
  if (rawServerUrl) {
    if (rawServerUrl.startsWith('https://')) {
      return `wss://${rawServerUrl.slice('https://'.length)}/ws`;
    }
    if (rawServerUrl.startsWith('http://')) {
      return `ws://${rawServerUrl.slice('http://'.length)}/ws`;
    }
    return `${rawServerUrl}/ws`;
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}
