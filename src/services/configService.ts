import apiClient from './api';
import AsyncStorage from '@react-native-async-storage/async-storage';
import APP_CONFIG from '../constants/appConfig';
import { logger } from '../utils/logger';

const CONFIG_CACHE_KEY = 'cached_app_remote_config';

const getCurrentIstMonthDay = (now = new Date()): string => {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(now);
    const month = parts.find((p) => p.type === 'month')?.value || '01';
    const day = parts.find((p) => p.type === 'day')?.value || '01';
    return `${month}-${day}`;
  } catch {
    const d = new Date(now.getTime() + 5.5 * 3600 * 1000);
    return `${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
  }
};

const isMonthDayInRange = (mmdd: string, startDate?: string, endDate?: string): boolean => {
  if (!startDate || !endDate) return false;
  if (startDate <= endDate) return mmdd >= startDate && mmdd <= endDate;
  return mmdd >= startDate || mmdd <= endDate;
};

const applyFestivalLogoConfig = (sourceConfig: any, appConfigAny: any) => {
  const today = getCurrentIstMonthDay();
  const list = Array.isArray(sourceConfig?.festivalLogos) ? sourceConfig.festivalLogos : [];
  const active =
    list.find(
      (item: any) => item && item.enabled === true && item.logoUrl && isMonthDayInRange(today, item.startDate, item.endDate)
    ) ||
    (sourceConfig?.activeFestival?.enabled && sourceConfig?.activeFestival?.logoUrl ? sourceConfig.activeFestival : null);

  if (active?.logoUrl) {
    const rawUrl = String(active.logoUrl).trim();
    if (rawUrl.startsWith('http://') || rawUrl.startsWith('https://')) {
      appConfigAny.activeFestivalLogoUrl = rawUrl;
    } else {
      const base = String(appConfigAny?.urls?.baseUrl || '').replace(/\/+$/, '');
      const path = rawUrl.startsWith('/') ? rawUrl : `/${rawUrl}`;
      appConfigAny.activeFestivalLogoUrl = base ? `${base}${path}` : null;
    }
    appConfigAny.activeFestival = active;
  } else {
    appConfigAny.activeFestivalLogoUrl = null;
    appConfigAny.activeFestival = null;
  }
};

const normalizeSocialLink = (raw: any, baseUrl: string): string => {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `${baseUrl.replace(/\/$/, '')}/${trimmed.replace(/^[@/]+/, '')}`;
};

const applyRemoteSupportAndSocialConfig = (sourceConfig: any, appConfigAny: any) => {
  const support = sourceConfig?.support || {};
  const urls = sourceConfig?.urls || {};
  if (!appConfigAny.brand || typeof appConfigAny.brand !== 'object') {
    appConfigAny.brand = {};
  }
  if (support.phoneNumber) {
    appConfigAny.brand.mobile = String(support.phoneNumber).trim();
  }
  if (support.whatsappNumber) {
    const wa = String(support.whatsappNumber).trim();
    appConfigAny.brand.whatsapp = wa;
    appConfigAny.whatsapp = wa;
  }
  if (support.email) {
    appConfigAny.brand.email = String(support.email).trim();
  }
  if (support.instagramUrl) {
    appConfigAny.brand.instagram = normalizeSocialLink(support.instagramUrl, 'https://instagram.com');
  }
  if (support.facebookUrl) {
    appConfigAny.brand.facebook = normalizeSocialLink(support.facebookUrl, 'https://facebook.com');
  }
  if (urls.youtubeUrl) {
    const yt = normalizeSocialLink(urls.youtubeUrl, 'https://youtube.com');
    appConfigAny.brand.youtubeUrl = yt;
    appConfigAny.youtubeUrl = yt;
  }
  if (urls.website) {
    appConfigAny.brand.website = String(urls.website).trim();
  }
};

export const fetchRemoteConfig = async (): Promise<typeof APP_CONFIG> => {
  try {
    logger.auth('🔄 Fetching remote app configuration...');
    // We try to request settings from the backend configuration endpoint
    const response = await apiClient.get('/config/settings', {
      skipLoading: true, // Do not flash global loading spinner on launch
      timeout: 5000,     // Short timeout so app launches quickly if offline
    } as any);

    if (response && response.data && response.data.success && response.data.data) {
      const remoteConfig = response.data.data;
      logger.auth('✅ Remote config fetched successfully. Saving to cache.');
      await AsyncStorage.setItem(CONFIG_CACHE_KEY, JSON.stringify(remoteConfig));

      // Apply the remote config values to APP_CONFIG in place
      const appConfigAny = APP_CONFIG as any;
      if (remoteConfig.urls && remoteConfig.urls.baseUrl) {
        appConfigAny.urls.baseUrl = remoteConfig.urls.baseUrl;
      }
      if (remoteConfig.theme) {
        if (!appConfigAny.theme) appConfigAny.theme = { colors: {} };
        if (!appConfigAny.colors) appConfigAny.colors = {};
        if (remoteConfig.theme.primaryColor) {
          appConfigAny.theme.colors.primary = remoteConfig.theme.primaryColor;
          appConfigAny.colors.primary = remoteConfig.theme.primaryColor;
        }
        if (remoteConfig.theme.secondaryColor) {
          appConfigAny.theme.colors.secondary = remoteConfig.theme.secondaryColor;
          appConfigAny.colors.secondary = remoteConfig.theme.secondaryColor;
        }
      }
      applyFestivalLogoConfig(remoteConfig, appConfigAny);
      applyRemoteSupportAndSocialConfig(remoteConfig, appConfigAny);

      return APP_CONFIG;
    }
  } catch (error) {
    logger.error('⚠️ Failed to fetch remote config from server:', error);
  }

  // Fallback: load from cache or local defaults
  try {
    const cached = await AsyncStorage.getItem(CONFIG_CACHE_KEY);
    if (cached) {
      logger.auth('ℹ️ Loaded app config from local cache.');
      const cachedConfig = JSON.parse(cached);

      // Apply the cached config values to APP_CONFIG in place
      const appConfigAny = APP_CONFIG as any;
      if (cachedConfig.urls && cachedConfig.urls.baseUrl) {
        appConfigAny.urls.baseUrl = cachedConfig.urls.baseUrl;
      }
      if (cachedConfig.theme) {
        if (!appConfigAny.theme) appConfigAny.theme = { colors: {} };
        if (!appConfigAny.colors) appConfigAny.colors = {};
        if (cachedConfig.theme.primaryColor) {
          appConfigAny.theme.colors.primary = cachedConfig.theme.primaryColor;
          appConfigAny.colors.primary = cachedConfig.theme.primaryColor;
        }
        if (cachedConfig.theme.secondaryColor) {
          appConfigAny.theme.colors.secondary = cachedConfig.theme.secondaryColor;
          appConfigAny.colors.secondary = cachedConfig.theme.secondaryColor;
        }
      }
      applyFestivalLogoConfig(cachedConfig, appConfigAny);
      applyRemoteSupportAndSocialConfig(cachedConfig, appConfigAny);

      return APP_CONFIG;
    }
  } catch (cacheError) {
    logger.error('Error loading cached remote config:', cacheError);
  }

  logger.auth('ℹ️ Using default local appConfig.');
  return APP_CONFIG;
};
