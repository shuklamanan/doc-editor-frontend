const BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:8080';

interface RequestOptions extends RequestInit {
  headers?: Record<string, string>;
}

export const getAccessToken = () => localStorage.getItem('accessToken');
export const setAccessToken = (access: string) => {
  localStorage.setItem('accessToken', access);
};
export const clearTokens = () => {
  localStorage.removeItem('accessToken');
  localStorage.removeItem('user');
};

let isRefreshing = false;
let refreshSubscribers: ((token: string) => void)[] = [];

const subscribeTokenRefresh = (cb: (token: string) => void) => {
  refreshSubscribers.push(cb);
};

const onRefreshed = (token: string) => {
  refreshSubscribers.forEach((cb) => cb(token));
  refreshSubscribers = [];
};

export const apiRequest = async (url: string, options: RequestOptions = {}): Promise<Response> => {
  const absoluteUrl = url.startsWith('http') ? url : `${BASE_URL}${url}`;
  
  const headers = {
    'Content-Type': 'application/json',
    ...options.headers,
  } as Record<string, string>;
  
  if (options.body instanceof FormData) {
    delete headers['Content-Type'];
  }

  const accessToken = getAccessToken();
  if (accessToken) {
    headers['Authorization'] = `Bearer ${accessToken}`;
  }

  const response = await fetch(absoluteUrl, {
    ...options,
    headers,
    credentials: 'include', // Always send cookies (for refresh token)
  });

  // Handle 401 (Unauthorized) or 403 (Forbidden) as potential token expiry
  if (response.status === 401 || response.status === 403) {
    if (url.includes('/api/auth/login') || url.includes('/api/auth/signup') || url.includes('/api/auth/refresh')) {
      return response;
    }

    if (!isRefreshing) {
      isRefreshing = true;

      try {
        // Call refresh endpoint - the browser automatically sends the HttpOnly cookie
        const refreshResponse = await fetch(`${BASE_URL}/api/auth/refresh`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include', // Send the refresh token cookie
        });

        if (refreshResponse.ok) {
          const data = await refreshResponse.json();
          setAccessToken(data.accessToken);
          isRefreshing = false;
          onRefreshed(data.accessToken);
        } else {
          isRefreshing = false;
          clearTokens();
          window.dispatchEvent(new Event('auth-logout'));
          return response;
        }
      } catch (err) {
        isRefreshing = false;
        clearTokens();
        window.dispatchEvent(new Event('auth-logout'));
        return response;
      }
    }

    return new Promise((resolve) => {
      subscribeTokenRefresh(async (newToken) => {
        headers['Authorization'] = `Bearer ${newToken}`;
        resolve(fetch(absoluteUrl, { ...options, headers, credentials: 'include' }));
      });
    });
  }

  return response;
};
