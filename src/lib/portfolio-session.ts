const STORAGE_KEY = "fund-watch-portfolio-session";

type SessionPayload = {
  exp: number;
};

function decodePayload(token: string): SessionPayload | null {
  try {
    const encoded = token.split(".")[0];
    const base64 = encoded.replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
    return JSON.parse(atob(padded)) as SessionPayload;
  } catch {
    return null;
  }
}

export function getPortfolioToken() {
  const token = sessionStorage.getItem(STORAGE_KEY);
  if (!token) return null;
  const payload = decodePayload(token);
  if (!payload || payload.exp * 1000 <= Date.now()) {
    sessionStorage.removeItem(STORAGE_KEY);
    return null;
  }
  return token;
}

export function storePortfolioToken(token: string) {
  sessionStorage.setItem(STORAGE_KEY, token);
}

export function clearPortfolioToken() {
  sessionStorage.removeItem(STORAGE_KEY);
}
