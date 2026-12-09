// services/api.ts - Unified API Service
import { theme } from '@/constants/theme';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios, { AxiosRequestConfig, AxiosResponse, AxiosError, InternalAxiosRequestConfig, AxiosInstance } from 'axios';
import { router } from 'expo-router';
import * as SecureStore from "expo-secure-store";
import NetInfo from '@react-native-community/netinfo';
import { showToast } from './notification';
import { Alert, Platform } from 'react-native';
import LoadingService from './loadingServices';
import useGlobalStore from '@/store/global.store';
import * as FileSystem from 'expo-file-system/legacy';

import { logger } from '@/utils/logger';

const decodeBase64 = (str: string): string => {
  try {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=';
    let output = '';
    str = String(str).replace(/=+$/, '');
    for (let bc = 0, bs = 0, buffer, idx = 0; (buffer = str.charAt(idx++)); ~buffer && ((bs = bc % 4 ? bs * 64 + buffer : buffer), bc++ % 4) ? (output += String.fromCharCode(255 & (bs >> ((-2 * bc) & 6)))) : 0) {
      buffer = chars.indexOf(buffer);
    }
    return output;
  } catch {
    return '';
  }
};

const getSecureItemWithTimeout = async (key: string, timeoutMs = 1500): Promise<string | null> => {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      logger.warn(`⚠️ SecureStore.getItemAsync('${key}') timed out after ${timeoutMs}ms.`);
      resolve(null);
    }, timeoutMs);

    SecureStore.getItemAsync(key)
      .then((val) => {
        clearTimeout(timer);
        resolve(val);
      })
      .catch((err) => {
        clearTimeout(timer);
        logger.error(`Error reading ${key} from SecureStore:`, err);
        resolve(null);
      });
  });
};
// ============================================================================
// API LOGGER CLASS
// ============================================================================

class ApiLogger {
  private static instance: ApiLogger;
  private logs: Array<{
    timestamp: string;
    method: string;
    url: string;
    status?: number;
    duration?: number;
    requestData?: any;
    responseData?: any;
    error?: any;
    userId?: string;
  }> = [];

  static getInstance(): ApiLogger {
    if (!ApiLogger.instance) {
      ApiLogger.instance = new ApiLogger();
    }
    return ApiLogger.instance;
  }

  private async appendToLogFile(text: string) {
    if (!FileSystem.documentDirectory) return;
    try {
      const fileUri = FileSystem.documentDirectory + 'api_logs.txt';
      let existingContent = '';
      const info = await FileSystem.getInfoAsync(fileUri);
      if (info.exists) {
        existingContent = await FileSystem.readAsStringAsync(fileUri);
      }
      const newContent = existingContent ? existingContent + '\n' + text : text;
      // Truncate to keep only last 500 lines to save space and memory
      const lines = newContent.split('\n');
      const truncatedContent = lines.slice(-500).join('\n');
      await FileSystem.writeAsStringAsync(fileUri, truncatedContent);
    } catch (e) {
      console.log('Error writing log to file:', e);
    }
  }

  logRequest(config: InternalAxiosRequestConfig, startTime: number) {
    const requestData = this.safeParseRequestData(config.data);

    const logEntry = {
      timestamp: new Date().toISOString(),
      method: config.method?.toUpperCase() || 'UNKNOWN',
      url: config.url || 'UNKNOWN',
      requestData,
      startTime,
    };

    logger.log('🚀 API REQUEST:', {
      timestamp: logEntry.timestamp,
      method: logEntry.method,
      url: logEntry.url,
      data: logEntry.requestData,
      headers: config.headers,
    });

    this.logs.push(logEntry);

    // Write to file
    const logString = `[${logEntry.timestamp}] REQ: ${logEntry.method} ${logEntry.url}`;
    this.appendToLogFile(logString);

    return logEntry;
  }

  private safeParseRequestData(data: any): any {
    if (!data) return undefined;

    try {
      if (typeof data === 'object') {
        return data;
      } else if (typeof data === 'string') {
        // Optimization: heuristics to check if it looks like JSON before trying to parse
        // This prevents SyntaxErrors for regular strings like "undefined" or plain text
        const trimmed = data.trim();
        if ((trimmed.startsWith('{') && trimmed.endsWith('}')) ||
          (trimmed.startsWith('[') && trimmed.endsWith(']'))) {
          return JSON.parse(data);
        }
        // If it doesn't look like JSON (e.g. "undefined", "null", plain text), just return it
        return data;
      } else {
        return String(data);
      }
    } catch (parseError) {
      // If parsing fails despite looking like JSON, just return the string representation
      // We silence the warning to prevent log noise for inevitable edge cases
      return String(data);
    }
  }

  logResponse(response: AxiosResponse, startTime: number) {
    const duration = Date.now() - startTime;
    const logEntry = {
      timestamp: new Date().toISOString(),
      method: response.config.method?.toUpperCase() || 'UNKNOWN',
      url: response.config.url || 'UNKNOWN',
      status: response.status,
      duration,
      responseData: response.data,
    };

    logger.log('✅ API RESPONSE:', {
      timestamp: logEntry.timestamp,
      method: logEntry.method,
      url: logEntry.url,
      status: logEntry.status,
      duration: `${duration}ms`,
      data: logEntry.responseData,
    });

    // Update the last log entry
    const lastLog = this.logs[this.logs.length - 1];
    if (lastLog && lastLog.url === logEntry.url) {
      Object.assign(lastLog, logEntry);
    }

    // Write to file
    const logString = `[${logEntry.timestamp}] RES: ${logEntry.method} ${logEntry.url} -> ${logEntry.status} (${duration}ms)`;
    this.appendToLogFile(logString);

    return logEntry;
  }

  logError(error: AxiosError, startTime: number) {
    const duration = Date.now() - startTime;
    const logEntry = {
      timestamp: new Date().toISOString(),
      method: error.config?.method?.toUpperCase() || 'UNKNOWN',
      url: error.config?.url || 'UNKNOWN',
      status: error.response?.status,
      duration,
      error: {
        message: error.message,
        response: error.response?.data,
        status: error.response?.status,
      },
    };

    logger.log('❌ API ERROR:', {
      timestamp: logEntry.timestamp,
      method: logEntry.method,
      url: logEntry.url,
      status: logEntry.status,
      duration: `${duration}ms`,
      error: logEntry.error,
    });

    // Update the last log entry
    const lastLog = this.logs[this.logs.length - 1];
    if (lastLog && lastLog.url === logEntry.url) {
      Object.assign(lastLog, logEntry);
    }

    // Write to file
    const errorMessage = error.response?.data ? JSON.stringify(error.response.data) : error.message;
    const logString = `[${logEntry.timestamp}] ERR: ${logEntry.method} ${logEntry.url} -> ${logEntry.status || 'NET_ERROR'} (${duration}ms) - ${errorMessage}`;
    this.appendToLogFile(logString);

    return logEntry;
  }

  getLogs() {
    return this.logs;
  }

  clearLogs() {
    this.logs = [];
  }

  exportLogs() {
    return JSON.stringify(this.logs, null, 2);
  }

  getApiSummary() {
    const totalRequests = this.logs.length;
    const successfulRequests = this.logs.filter(log => log.status && log.status >= 200 && log.status < 300).length;
    const failedRequests = this.logs.filter(log => log.error).length;
    const averageDuration = this.logs.reduce((sum, log) => sum + (log.duration || 0), 0) / totalRequests || 0;

    return {
      totalRequests,
      successfulRequests,
      failedRequests,
      successRate: totalRequests > 0 ? (successfulRequests / totalRequests) * 100 : 0,
      averageDuration: Math.round(averageDuration),
    };
  }
}

// ============================================================================
// UTILITY FUNCTIONS
// ============================================================================

const checkNetworkState = async () => {
  try {
    const netInfo = await NetInfo.fetch();
    return netInfo.isConnected !== false;
  } catch {
    return true;
  }
};

const isPublicEndpoint = (url: string | undefined): boolean => {
  if (!url) return false;

  const publicEndpoints = [
    '/auth/login',
    '/auth/login-mpin',
    '/auth/register',
    '/auth/check-mobile',
    '/auth/verify-otp',
    '/auth/refresh-token',
    '/register/complete',
    '/version/verify-version',
    '/branches',
    '/intro-screens',
    '/config/settings',
    '/app-visible'
  ];
  return publicEndpoints.some(endpoint => url.includes(endpoint));
};

// ============================================================================
// TOKEN MANAGEMENT
// ============================================================================

const checkTokenValidity = async () => {
  try {
    let token = await getSecureItemWithTimeout("token");
    if (!token) {
      token = await getSecureItemWithTimeout("accessToken");
    }
    if (!token) {
      token = await getSecureItemWithTimeout("authToken");
    }

    if (!token || typeof token !== 'string' || token.trim() === '') {
      logger.log('No valid token found, but not logging out automatically');
      // Don't automatically logout - let the user continue
      return null;
    }

    const tokenParts = token.split('.');
    if (tokenParts.length !== 3) {
      logger.error("Invalid token format - not a valid JWT, but not logging out");
      // Don't automatically logout for invalid token format
      return null;
    }

    try {
      const tokenData = JSON.parse(decodeBase64(tokenParts[1]));
      const expirationTime = tokenData.exp * 1000;
      const currentTime = Date.now();
      const timeUntilExpiry = expirationTime - currentTime;

      logger.log('🔍 Token analysis:', {
        currentTime: new Date(currentTime).toISOString(),
        expirationTime: new Date(expirationTime).toISOString(),
        timeUntilExpiry: `${Math.round(timeUntilExpiry / 1000)} seconds`,
        isExpired: currentTime >= expirationTime
      });

      if (currentTime >= expirationTime) {
        logger.log('🔄 Token expired, attempting refresh...');
        const refreshToken = await getSecureItemWithTimeout("refreshToken");
        if (refreshToken) {
          try {
            logger.log('🔄 Token expired, attempting refresh...');
            const response = await apiClient.post('/auth/refresh-token', { refreshToken });
            const newToken = response.data.token;
            const newAccessToken = response.data.accessToken || response.data.token;
            const newRefreshToken = response.data.refreshToken || response.data.refreshtoken;

            await SecureStore.setItemAsync("token", newToken);
            await SecureStore.setItemAsync("accessToken", newAccessToken);
            if (newRefreshToken) {
              await SecureStore.setItemAsync("refreshToken", newRefreshToken);
            }
            await SecureStore.setItemAsync("authToken", newToken);

            logger.log('✅ Token refreshed successfully');
            return newToken;
          } catch (error) {
            logger.log('❌ Token refresh failed, initiating automatic logout');
            logger.error('Token refresh error details:', error);
            // Token refresh failed, initiate automatic logout
            await handleLogout();
            return null;
          }
        } else {
          logger.log('❌ No refresh token available, initiating automatic logout');
          // No refresh token available, initiate automatic logout
          await handleLogout();
          return null;
        }
      } else {
        logger.log('✅ Token is still valid according to client-side validation');
        // Return the current token - let the server decide if it's valid
        return token;
      }
    } catch (error) {
      logger.error("Error parsing token:", error);
      // Don't automatically logout on parsing error
      return null;
    }

    return token;
  } catch (error) {
    logger.error("Error checking token:", error);
    // Don't automatically logout on error
    return null;
  }
};

const handleLogout = async () => {
  try {
    logger.log('🚪 Initiating automatic logout and clearing storage...');

    // Use the global store's logout function
    const logout = useGlobalStore.getState().logout;
    if (logout) {
      logger.log('🔄 Calling global store logout...');
      await logout();
    } else {
      logger.log('⚠️ Global store logout not available, clearing storage manually...');
      // Fallback: clear storage manually
      await SecureStore.deleteItemAsync("authToken");
      await SecureStore.deleteItemAsync("token");
      await SecureStore.deleteItemAsync("accessToken");
      await SecureStore.deleteItemAsync("refreshToken");
      await SecureStore.deleteItemAsync("user_mpin");
      await SecureStore.deleteItemAsync("user_biometric_mpin");
      await AsyncStorage.removeItem("userData");
      await AsyncStorage.removeItem("fcmToken");
      await AsyncStorage.removeItem("lastSentFcmToken");
      await AsyncStorage.removeItem("expoPushToken");
      await AsyncStorage.removeItem("expoPushTokenPayload");

      logger.log('✅ Storage cleared successfully');

      // Redirect to login screen
      router.replace("/(auth)/login");
    }
  } catch (error) {
    logger.error("❌ Logout error:", error);
    // Even if there's an error, try to redirect to login
    try {
      router.replace("/(auth)/login");
    } catch (redirectError) {
      logger.error("❌ Redirect error:", redirectError);
    }
  }
};

// ============================================================================
// API CLIENT SETUP
// ============================================================================

const apiLogger = ApiLogger.getInstance();

const apiClient: AxiosInstance = axios.create({
  baseURL: theme.baseUrl,
  timeout: 15000,
  headers: {
    'Content-Type': 'application/json',
    'Accept': 'application/json',
  }
});

// Request interceptor
apiClient.interceptors.request.use(
  async (config: InternalAxiosRequestConfig): Promise<InternalAxiosRequestConfig> => {
    const startTime = Date.now();

    // Log the request
    apiLogger.logRequest(config, startTime);

    // Only show loading if not explicitly skipped via config
    // Use (config as any).skipLoading to skip the global loading overlay
    const skipLoading = (config as any).skipLoading === true;
    if (!skipLoading) {
      LoadingService.show();
    }
    (config as any)._skipLoading = skipLoading; // Store for response interceptor

    // Store start time for response logging
    (config as any).startTime = startTime;

    // Add client platform header
    config.headers = config.headers || new axios.AxiosHeaders();
    config.headers['x-client-platform'] = Platform.OS;

    try {
      let token = await getSecureItemWithTimeout("token");

      if (!token) {
        token = await getSecureItemWithTimeout("accessToken");
      }

      if (!token) {
        token = await getSecureItemWithTimeout("authToken");
      }

      if (token) {
        config.headers = config.headers || new axios.AxiosHeaders();
        config.headers.Authorization = `Bearer ${token}`;
        logger.log('✅ Auth token loaded & Authorization header configured');
      } else {
        const url = config.url || '';
        if (isPublicEndpoint(url)) {
          logger.log(`ℹ️ [Auth] Public endpoint called without token: ${url}`);
        } else {
          logger.warn(`⚠️ [Auth] Protected endpoint called without token in SecureStore: ${url}`);
        }
      }
    } catch (error) {
      logger.error('Error setting authorization header:', error);
    }

    return config;
  },
  (error: AxiosError) => {
    LoadingService.hide();
    logger.error('Request interceptor error:', error);
    return Promise.reject(error);
  }
);

// Mutex lock and failed requests queue for 401 token refresh
let isRefreshing = false;
let failedQueue: Array<{
  resolve: (token: string | null) => void;
  reject: (error: any) => void;
}> = [];

const processQueue = (error: any, token: string | null = null) => {
  failedQueue.forEach((prom) => {
    if (error) {
      prom.reject(error);
    } else {
      prom.resolve(token);
    }
  });
  failedQueue = [];
};

// Response interceptor
apiClient.interceptors.response.use(
  (response: AxiosResponse) => {
    const startTime = (response.config as any).startTime || Date.now();
    apiLogger.logResponse(response, startTime);

    // Only hide loading if it was shown (not skipped)
    const skipLoading = (response.config as any)._skipLoading === true;
    if (!skipLoading) {
      LoadingService.hide();
    }
    return response;
  },
  async (error: AxiosError) => {
    const startTime = (error.config as any)?.startTime || Date.now();
    apiLogger.logError(error, startTime);

    // Only hide loading if it was shown (not skipped)
    const skipLoading = (error.config as any)?._skipLoading === true;
    if (!skipLoading) {
      LoadingService.hide();
    }

    // Mutex lock and failed requests queue for 401 token refresh
    // Handle 401 Unauthorized
    if (error.response?.status === 401) {
      logger.log('401 Unauthorized - attempting token refresh');

      // Check if this is a public endpoint that shouldn't trigger token refresh
      const url = error.config?.url || '';
      if (isPublicEndpoint(url)) {
        logger.log('⚠️ 401 on public endpoint, skipping token refresh');
        return Promise.reject(error);
      }

      // Check if this is already a retry attempt to prevent infinite loops
      const isRetry = error.config?.headers?.['X-Retry-Attempt'];
      if (isRetry) {
        logger.log('❌ Already retried once, stopping to prevent infinite loop');
        LoadingService.hide(); // Ensure loading is hidden
        await handleLogout();
        return Promise.reject(error);
      }

      const originalRequest = error.config;
      if (!originalRequest) {
        return Promise.reject(error);
      }

      // If token refresh is already in-flight, queue this request
      if (isRefreshing) {
        logger.log('⏳ Token refresh already in progress, queuing request');
        return new Promise((resolve, reject) => {
          failedQueue.push({ resolve, reject });
        })
          .then((token) => {
            if (originalRequest.headers) {
              originalRequest.headers.Authorization = `Bearer ${token}`;
              originalRequest.headers['X-Retry-Attempt'] = 'true';
            }
            return apiClient.request(originalRequest);
          })
          .catch((err) => {
            return Promise.reject(err);
          });
      }

      isRefreshing = true;

      try {
        logger.log('🔄 Starting token refresh process...');
        const refreshToken = await getSecureItemWithTimeout("refreshToken");

        if (!refreshToken) {
          logger.log('❌ No refresh token available, initiating logout');
          LoadingService.hide(); // Ensure loading is hidden
          processQueue(new Error('No refresh token available'), null);
          isRefreshing = false;
          await handleLogout();
          return Promise.reject(error);
        }

        // Attempt to refresh the token with timeout
        const refreshPromise = apiClient.post('/auth/refresh-token', { refreshToken });
        const timeoutPromise = new Promise((_, reject) =>
          setTimeout(() => reject(new Error('Token refresh timeout')), 10000)
        );

        const response = await Promise.race([refreshPromise, timeoutPromise]) as any;
        const newToken = response.data.token;
        const newAccessToken = response.data.accessToken || response.data.token;
        const newRefreshToken = response.data.refreshToken || response.data.refreshtoken;

        // Store new tokens
        await SecureStore.setItemAsync("token", newToken);
        await SecureStore.setItemAsync("accessToken", newAccessToken);
        if (newRefreshToken) {
          await SecureStore.setItemAsync("refreshToken", newRefreshToken);
        }
        await SecureStore.setItemAsync("authToken", newToken);

        logger.log('✅ Token refreshed successfully, resolving queued requests and retrying original');

        processQueue(null, newToken);
        isRefreshing = false;

        // Retry the original request with new token
        originalRequest.headers.Authorization = `Bearer ${newToken}`;
        originalRequest.headers['X-Retry-Attempt'] = 'true';
        return apiClient.request(originalRequest);
      } catch (refreshError) {
        logger.error('❌ Error during token refresh:', refreshError);
        logger.log('❌ Token refresh failed, rejecting queued requests and initiating logout');
        processQueue(refreshError, null);
        isRefreshing = false;
        LoadingService.hide(); // Ensure loading is hidden
        await handleLogout();
        return Promise.reject(error);
      }
    }

    // Handle network errors
    if (!error.response) {
      const isConnected = await checkNetworkState();
      if (!isConnected) {
        return Promise.reject(error);
      }
    }

    return Promise.reject(error);
  }
);

// Active request promise tracker for deduplication & offline GET cache
const activeRequestsMap = new Map<string, Promise<any>>();
const memoryGetCache = new Map<string, { data: any; timestamp: number }>();
const API_CACHE_PREFIX = '@api_get_cache:';

const shouldCacheGetUrl = (url?: string): boolean => {
  if (!url) return false;
  const skipPatterns = ['/auth/', '/payments/check', '/payments/status', '/version/verify-version'];
  return !skipPatterns.some((pattern) => url.includes(pattern));
};

const getCachedGetResponse = async <T = any>(
  key: string,
  config: AxiosRequestConfig
): Promise<AxiosResponse<T> | null> => {
  try {
    let cached = memoryGetCache.get(key);
    if (!cached) {
      const raw = await AsyncStorage.getItem(`${API_CACHE_PREFIX}${key}`);
      if (raw) {
        cached = JSON.parse(raw);
        if (cached) memoryGetCache.set(key, cached);
      }
    }
    if (cached && cached.data !== undefined) {
      logger.log(`📦 [Offline Cache] Serving cached GET response for: ${config.url}`);
      return {
        data: cached.data,
        status: 200,
        statusText: 'OK (Cached)',
        headers: {},
        config: config as InternalAxiosRequestConfig,
        fromCache: true,
      } as unknown as AxiosResponse<T>;
    }
  } catch {
    // Ignore cache read failures
  }
  return null;
};

const saveCachedGetResponse = (key: string, url: string | undefined, data: any) => {
  if (!shouldCacheGetUrl(url) || data === undefined) return;
  const entry = { data, timestamp: Date.now() };
  memoryGetCache.set(key, entry);
  AsyncStorage.setItem(`${API_CACHE_PREFIX}${key}`, JSON.stringify(entry)).catch(() => {});
};

// Helper to generate a unique key for a request
const getRequestKey = (config: AxiosRequestConfig): string => {
  const method = (config.method || 'get').toLowerCase();
  const url = config.url || '';
  const params = config.params ? JSON.stringify(config.params) : '';
  const data = config.data ? (typeof config.data === 'string' ? config.data : JSON.stringify(config.data)) : '';
  return `${method}:${url}:${params}:${data}`;
};

// Wrap the original request method to implement Request Merging/Deduplication + Offline Cache Fallback
const originalRequest = apiClient.request.bind(apiClient);
apiClient.request = function <T = any, R = AxiosResponse<T>, D = any>(config: AxiosRequestConfig<D>): Promise<R> {
  const method = (config.method || 'get').toLowerCase();
  // Only merge/cache GET requests to avoid side effects on POST/PUT/DELETE
  if (method !== 'get') {
    return originalRequest(config) as Promise<R>;
  }

  const key = getRequestKey(config);
  if (activeRequestsMap.has(key)) {
    logger.log(`🔄 [API Deduplication] Merging duplicate GET request for URL: ${config.url}`);
    return activeRequestsMap.get(key)! as Promise<R>;
  }

  const runGet = async (): Promise<R> => {
    try {
      // Fast-path: if offline and we have a cached GET response, return it immediately without waiting for timeout
      if (shouldCacheGetUrl(config.url)) {
        const netInfo = await NetInfo.fetch().catch(() => null);
        if (netInfo && netInfo.isConnected === false) {
          const cached = await getCachedGetResponse<T>(key, config);
          if (cached) {
            return cached as unknown as R;
          }
        }
      }

      const response = (await originalRequest(config)) as AxiosResponse<T>;
      saveCachedGetResponse(key, config.url, response?.data);
      return response as unknown as R;
    } catch (error: any) {
      // Fallback to cached response on network failure (no error.response)
      if (!error?.response && shouldCacheGetUrl(config.url)) {
        const cached = await getCachedGetResponse<T>(key, config);
        if (cached) {
          return cached as unknown as R;
        }
      }
      throw error;
    } finally {
      activeRequestsMap.delete(key);
    }
  };

  const promise = runGet();
  activeRequestsMap.set(key, promise);
  return promise;
};


// ============================================================================
// API FUNCTIONS
// ============================================================================

// Authentication APIs
export const authAPI = {
  checkMobile: async (mobileNumber: string) => {
    return apiClient.post('/auth/check-mobile', { mobile_number: mobileNumber });
  },

  verifyOtp: async (mobileNumber: string, otp: string) => {
    return apiClient.post('/auth/verify-otp', { mobile_number: mobileNumber, otp });
  },

  refreshToken: async (refreshToken: string) => {
    return apiClient.post('/auth/refresh-token', { refreshToken });
  },

  logout: async () => {
    return apiClient.post('/auth/logout');
  }
};

// User APIs
export const userAPI = {
  getProfile: async () => {
    return apiClient.get('/user/profile');
  },

  updateProfile: async (userData: any) => {
    return apiClient.put('/user/profile', userData);
  },

  deactivateUser: async (userId: number | string) => {
    return apiClient.post(`/deactivateUser/${userId}`);
  },

  uploadProfileImage: async (userId: number | string, fileUri: string) => {
    try {
      // Extract file extension from URI
      const uriParts = fileUri.split('.');
      const fileExtension = uriParts[uriParts.length - 1]?.toLowerCase() || 'jpg';

      // Determine MIME type based on extension
      let mimeType = 'image/jpeg';
      let fileName = 'profile.jpg';

      if (fileExtension === 'png') {
        mimeType = 'image/png';
        fileName = 'profile.png';
      } else if (fileExtension === 'gif') {
        mimeType = 'image/gif';
        fileName = 'profile.gif';
      } else if (fileExtension === 'webp') {
        mimeType = 'image/webp';
        fileName = 'profile.webp';
      }

      const formData = new FormData();
      formData.append('file', {
        uri: fileUri,
        type: mimeType,
        name: fileName,
      } as any);
      formData.append('userId', userId.toString());

      logger.log('Uploading with formData:', {
        userId: userId.toString(),
        fileName,
        mimeType,
        uri: fileUri
      });

      return apiClient.post('/upload', formData, {
        headers: {
          'Content-Type': 'multipart/form-data',
        },
        timeout: 30000, // 30 second timeout
      });
    } catch (error) {
      logger.error('Error in uploadProfileImage:', error);
      throw error;
    }
  },

  updateFcmTokenWithCompleteData: async (payload: any, userId: number | string, deviceType: string) => {
    return apiClient.post('/notifications/token', {
      // ...payload,
      token: payload?.deviceToken,
      userId: userId,
      device_type: deviceType
    });
  },
  // Notifications API
  getNotifications: async (userId: number | string) => {
    return apiClient.get(`/notifications/${userId}`);
  },

  markNotificationAsRead: async (notificationId: string) => {
    return apiClient.put(`/notifications/${notificationId}`);
  },

  deleteNotification: async (notificationId: string) => {
    return apiClient.delete(`/notifications/${notificationId}`);
  },

  markAllNotificationsAsRead: async () => {
    return apiClient.put('/notifications/mark-all-read');
  }
};

// Investment APIs
export const investmentAPI = {
  getInvestmentsByUser: async (userId: number | string) => {
    return apiClient.get(`/investments/user/${userId}`);
  },

  getUserInvestments: async (userId: number | string) => {
    return apiClient.get(`/investments/user_investments/${userId}`);
  },

  getInvestmentDetails: async (investmentId: number | string) => {
    return apiClient.get(`/investments/${investmentId}`);
  },

  createInvestment: async (investmentData: any) => {
    return apiClient.post('/investments', investmentData);
  }
};

// Payment APIs
export const paymentAPI = {
  processPayment: async (amount: number | string) => {
    return apiClient.post('/payments/process', { amount });
  },

  getPaymentHistory: async () => {
    return apiClient.get('/payments/history');
  },

  getPaymentStatus: async (paymentId: string) => {
    return apiClient.get(`/payments/status/${paymentId}`);
  },

  generateInvoice: async (invoiceData: {
    transactionId: number | string;
  }) => {
    return apiClient.post('/payments/generate-invoice', invoiceData, {
      responseType: 'blob', // Important for file downloads
      timeout: 30000, // 30 second timeout for file generation
    });
  }
};

// Maintenance APIs
export const maintenanceAPI = {
  checkMaintenanceStatus: async () => {
    return apiClient.get('/maintenance/status');
  }
};

export interface CreateAdvanceBookingPayload {
  userId: number | string;
  goldWeight: number;
  totalAmount: number;
  userName: string;
  userEmail: string;
  userMobile: string;
  ratePerGram: number;
  bookingAmount: number;
  paymentMode: string;
  accountNumber: number | string;
  source: string;
  expiryDate: string;
}

// Advance Booking APIs
export const advanceBookingAPI = {
  createBooking: async (payload: CreateAdvanceBookingPayload) => {
    return apiClient.post('/advancebookings', payload);
  },
  getBookingsByUser: async (userId: string | number) => {
    return apiClient.get(`/advancebookings?userId=${userId}`);
  }
};

// Bills APIs
export const billsAPI = {
  getUserBills: async (userId: string | number) => {
    return apiClient.get(`/bills/my-bills?userId=${userId}`);
  },

  payBill: async (payload: { billId: string | number; userId: string | number }) => {
    return apiClient.post('/bills/pay', payload);
  }
};

// Rewards APIs
export const rewardsAPI = {
  getMyReferrals: async (userId: string | number) => {
    return apiClient.get(`/rewards/my-referrals?userId=${userId}`);
  },
  getWalletInfo: async (userId: string | number) => {
    return apiClient.get(`/rewards/wallet?userId=${userId}`);
  },
  getReferralRules: async () => {
    try {
      return await apiClient.get('/rewards/referral-investment-config', { skipLoading: true } as any);
    } catch (e) {
      try {
        return await apiClient.get('/rewards/rules', { skipLoading: true } as any);
      } catch (err2) {
        return await apiClient.get('/rewards/referral-rules', { skipLoading: true } as any);
      }
    }
  },
  redeemPoints: async (payload: { points: number; payment_method: string; payment_details: string; userId?: number | string }) => {
    return apiClient.post('/rewards/redeem', payload);
  }
};

// Tickets APIs
export const ticketsAPI = {
  createTicket: async (payload: {
    name?: string;
    phone?: string;
    email?: string;
    subject: string;
    message: string;
    referenceType?: string;
    referenceId?: string | number;
  }) => {
    return apiClient.post('/tickets', payload);
  }
};

// Lucky Draw APIs
export const luckyDrawAPI = {
  getLuckyDraws: async (status?: string) => {
    const url = status ? `/lucky-draw?status=${status}` : '/lucky-draw';
    return apiClient.get(url);
  },

  getLuckyDrawDetails: async (id: number | string) => {
    return apiClient.get(`/lucky-draw/${id}`);
  }
};

// Offers APIs
export const offersAPI = {
  getOffers: async () => {
    return apiClient.get('/offers');
  },
  getOfferById: async (id: number | string) => {
    return apiClient.get(`/offers/${id}`);
  }
};

// ============================================================================
// EXPORTS
// ============================================================================

export default apiClient;
export { apiLogger, checkTokenValidity, handleLogout, checkNetworkState };
