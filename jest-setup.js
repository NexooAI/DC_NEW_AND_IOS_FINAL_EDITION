// Mocks for Global Native Modules
jest.setTimeout(30000);


import 'react-native-gesture-handler/jestSetup';
import mockSafeAreaContext from 'react-native-safe-area-context/jest/mock';

jest.mock('expo/src/winter/fetch/FetchResponse', () => ({
  NativeResponse: class {},
  FetchResponse: class {},
}));

// Mock SafeAreaContext
jest.mock('react-native-safe-area-context', () => ({
    ...mockSafeAreaContext,
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
    SafeAreaProvider: ({ children }) => children,
}));

// Mock Expo Modules Core
jest.mock('expo-modules-core', () => ({
    EventEmitter: jest.fn(() => ({
        addListener: jest.fn(),
        removeSubscription: jest.fn(),
    })),
    NativeModulesProxy: {},
    ProxyNativeModule: {},
    requireOptionalNativeModule: jest.fn(),
    requireNativeModule: jest.fn(() => ({
        NativeResponse: class NativeResponse {},
        NativeRequest: class NativeRequest {},
        NativeHeaders: class NativeHeaders {},
    })),
    createPermissionHook: jest.fn(() => ({ status: 'granted', canAskAgain: true, granted: true, expires: 'never' })),
    requireNativeViewManager: jest.fn(),
    UnavailabilityError: class UnavailabilityError extends Error {},
    NativeResponse: class NativeResponse {},
    NativeRequest: class NativeRequest {},
    NativeHeaders: class NativeHeaders {},
}), { virtual: true });

// Mock Expo Haptics
jest.mock('expo-haptics', () => ({
    impactAsync: jest.fn(),
    notificationAsync: jest.fn(),
    selectionAsync: jest.fn(),
    ImpactFeedbackStyle: {
        Light: 'light',
        Medium: 'medium',
        Heavy: 'heavy',
    },
    NotificationFeedbackType: {
        Success: 'success',
        Warning: 'warning',
        Error: 'error',
    },
}));

// Mock Expo Asset
jest.mock('expo-asset', () => ({
    Asset: {
        loadAsync: jest.fn(() => Promise.resolve([])),
        fromModule: jest.fn(() => ({ uri: 'test-uri', localUri: 'test-local-uri', downloadAsync: jest.fn() })),
    },
    useAssets: jest.fn(() => [[], undefined]),
}));

// Mock AsyncStorage
jest.mock('@react-native-async-storage/async-storage', () =>
    require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

// Mock SecureStore
jest.mock('expo-secure-store', () => ({
    getItemAsync: jest.fn(),
    setItemAsync: jest.fn(),
    deleteItemAsync: jest.fn(),
}));

// Mock NetInfo
jest.mock('@react-native-community/netinfo', () => ({
    addEventListener: jest.fn(() => jest.fn()),
    fetch: jest.fn(() => Promise.resolve({ isConnected: true })),
}));

jest.mock('expo-router', () => {
    const innerMockStack = ({ children }) => children;
    innerMockStack.Screen = () => null;
    return {
        useRouter: () => ({
            push: jest.fn(),
            replace: jest.fn(),
            back: jest.fn(),
        }),
        useNavigation: () => ({
            navigate: jest.fn(),
            goBack: jest.fn(),
            addListener: jest.fn(() => jest.fn()),
            setOptions: jest.fn(),
            isFocused: jest.fn(() => true),
            dispatch: jest.fn(),
        }),
        useLocalSearchParams: jest.fn(() => ({})),
        useFocusEffect: (cb) => require('react').useEffect(cb, []),
        usePathname: jest.fn(() => ''),
        Stack: innerMockStack,
    };
});

// Mock React Navigation (Single, correct mock)
jest.mock('@react-navigation/native', () => {
    return {
        useNavigation: () => ({
            navigate: jest.fn(),
            goBack: jest.fn(),
            addListener: jest.fn(() => jest.fn()),
            setOptions: jest.fn(),
            isFocused: jest.fn(() => true),
            dispatch: jest.fn(),
        }),
        useFocusEffect: (cb) => require('react').useEffect(cb, []),
        useIsFocused: jest.fn(() => true),
        NavigationContainer: ({ children }) => children,
    };
});

// Mock Expo Font
jest.mock('expo-font', () => ({
    isLoaded: jest.fn(() => true),
    loadAsync: jest.fn(() => Promise.resolve()),
}));

// Mock Vector Icons
jest.mock('@expo/vector-icons', () => {
    const { View } = require('react-native');
    return {
        Ionicons: View,
        MaterialCommunityIcons: View,
        Feather: View,
        FontAwesome: View,
        FontAwesome5: View,
        MaterialIcons: View, // Specifically added for MenuNavigation
    };
});

// Mock Reanimated
jest.mock('react-native-reanimated', () => {
    const Reanimated = require('react-native-reanimated/mock');
    Reanimated.default.call = () => { };
    return Reanimated;
});

// Mock Global Store (Zustand)
const mockStoreState = {
    user: { id: 'test-user-id', name: 'Test User', email: 'test@example.com', mobile: '1234567890' },
    isLoggedIn: true,
    login: jest.fn(),
    logout: jest.fn(),
    language: 'en',
    setLanguage: jest.fn(),
    isVisibilityCacheValid: jest.fn(() => true),
    getCachedVisibility: jest.fn(() => ({ data: {}, timestamp: Date.now() })),
    setCachedVisibility: jest.fn(),
    cachedVisibility: { data: {}, timestamp: Date.now() },
    isTabVisible: true,
    setTabVisibility: jest.fn(),
    isRatesCacheValid: jest.fn(() => true),
    getCachedRates: jest.fn(() => null),
    setCachedRates: jest.fn(),
    clearCachedRates: jest.fn(),
    isSchemesCacheValid: jest.fn(() => true),
    getCachedSchemes: jest.fn(() => null),
    setCachedSchemes: jest.fn(),
    clearCachedSchemes: jest.fn(),
    isBranchesCacheValid: jest.fn(() => true),
    getCachedBranches: jest.fn(() => null),
    setCachedBranches: jest.fn(),
    clearCachedBranches: jest.fn(),
    isAboutPageCacheValid: jest.fn(() => true),
    getCachedAboutPage: jest.fn(() => null),
    setCachedAboutPage: jest.fn(),
    clearCachedAboutPage: jest.fn(),
    setAppConfig: jest.fn(),
    debugState: jest.fn(() => ({})),
};

const mockUseGlobalStore = jest.fn((selector) => {
    return selector ? selector(mockStoreState) : mockStoreState;
});
mockUseGlobalStore.getState = jest.fn(() => mockStoreState);

jest.mock('@/store/global.store', () => {
    const { theme } = require('./src/constants/theme');
    return {
        __esModule: true,
        default: mockUseGlobalStore,
        useAppTheme: jest.fn(() => theme),
        getAppConfig: jest.fn(() => ({})),
    };
});

// Mock API Service
jest.mock('@/services/api', () => ({
    get: jest.fn(),
    post: jest.fn(),
    put: jest.fn(),
    delete: jest.fn(),
}));

// Mock WebView
jest.mock('react-native-webview', () => {
    const { View } = require('react-native');
    return {
        WebView: View,
        default: View,
    };
});

// Mock YouTube Iframe
jest.mock('react-native-youtube-iframe', () => {
    const { View } = require('react-native');
    const React = require('react');
    const YoutubePlayer = React.forwardRef((props, ref) => {
        return React.createElement(View, props);
    });
    return {
        __esModule: true,
        default: YoutubePlayer,
    };
});

// Mock Linear Gradient
jest.mock('expo-linear-gradient', () => ({
    LinearGradient: require('react-native').View,
}));

// Mock Expo Localization
jest.mock('expo-localization', () => ({
    getLocales: () => [{ languageCode: 'en' }],
    locale: 'en-US',
    locales: [{ languageCode: 'en' }],
}));

// Mock Expo Notifications
jest.mock('expo-notifications', () => ({
    setNotificationHandler: jest.fn(),
    addNotificationResponseReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
    removeNotificationSubscription: jest.fn(),
}));

// Mock Logger
jest.mock('@/utils/logger', () => ({
    logger: {
        log: jest.fn(),
        error: jest.fn(),
        warn: jest.fn(),
        info: jest.fn(),
    }
}));

// Mock Expo Clipboard
jest.mock('expo-clipboard', () => ({
    getStringAsync: jest.fn(() => Promise.resolve('')),
    setStringAsync: jest.fn(() => Promise.resolve()),
    hasStringAsync: jest.fn(() => Promise.resolve(false)),
}));

// Mock Language Hooks & Context
jest.mock('@/hooks/useTranslation', () => ({
    useTranslation: () => ({
        t: (key, options) => {
            if (options && typeof options === 'object' && options.defaultValue !== undefined) {
                return options.defaultValue;
            }
            return key;
        },
        locale: 'en',
        setLocale: jest.fn(),
        supportedLocales: ['en', 'ta', 'te', 'hi', 'mal'],
        isEnglish: true,
        isMalayalam: false,
        isTamil: false,
    }),
}));

jest.mock('@/contexts/LanguageContext', () => ({
    useLanguage: () => ({ isLoading: false, language: 'en', setLanguage: jest.fn() }),
}));

// Mock useOtpAutoFetch
jest.mock('@/hooks/useOtpAutoFetch', () => ({
    useOtpAutoFetch: jest.fn(),
}));

// Mock Expo File System
jest.mock('expo-file-system/legacy', () => ({
    documentDirectory: 'test-directory/',
    cacheDirectory: 'test-cache/',
    writeAsStringAsync: jest.fn(),
    readAsStringAsync: jest.fn(),
    deleteAsync: jest.fn(),
    downloadAsync: jest.fn(() => Promise.resolve({ status: 200, uri: 'test-download-uri.pdf' })),
    moveAsync: jest.fn(() => Promise.resolve()),
}));

jest.mock('expo-file-system', () => ({
    documentDirectory: 'test-directory/',
    cacheDirectory: 'test-cache/',
    writeAsStringAsync: jest.fn(),
    readAsStringAsync: jest.fn(),
    deleteAsync: jest.fn(),
    downloadAsync: jest.fn(() => Promise.resolve({ status: 200, uri: 'test-download-uri.pdf' })),
    moveAsync: jest.fn(() => Promise.resolve()),
}));

// Mock Expo Print & Sharing
jest.mock('expo-print', () => ({
    printToFileAsync: jest.fn(() => Promise.resolve({ uri: 'test-print-uri.pdf' })),
}));

jest.mock('expo-sharing', () => ({
    isAvailableAsync: jest.fn(() => Promise.resolve(true)),
    shareAsync: jest.fn(() => Promise.resolve()),
}));

// Mock Expo Blur (Override)
jest.mock('expo-blur', () => ({
    BlurView: require('react-native').View,
}));

// Mock Expo Image Picker
jest.mock('expo-image-picker', () => ({
    launchImageLibraryAsync: jest.fn(),
    launchCameraAsync: jest.fn(),
    requestMediaLibraryPermissionsAsync: jest.fn(),
    requestCameraPermissionsAsync: jest.fn(),
}));

// Mock Expo Local Authentication
jest.mock('expo-local-authentication', () => ({
    hasHardwareAsync: jest.fn(() => Promise.resolve(true)),
    isEnrolledAsync: jest.fn(() => Promise.resolve(true)),
    authenticateAsync: jest.fn(() => Promise.resolve({ success: true })),
    SecurityLevel: {
        NONE: 0,
        SECRET: 1,
        BIOMETRIC: 2,
    },
}));

// Mock useBiometrics hook
jest.mock('@/hooks/useBiometrics', () => ({
    useBiometrics: () => ({
        isSupported: true,
        biometricType: [1, 2],
        isEnrolled: true,
        isEnabled: false,
        authenticate: jest.fn(() => Promise.resolve({ success: true, mpin: '1234' })),
        enableBiometrics: jest.fn(() => Promise.resolve(true)),
        disableBiometrics: jest.fn(() => Promise.resolve()),
        checkBiometrics: jest.fn(() => Promise.resolve()),
    }),
}));

// Mock Firebase
jest.mock('@react-native-firebase/app', () => ({
    initializeApp: jest.fn(),
    app: jest.fn(() => ({
        utils: jest.fn(),
    })),
}));

jest.mock('@react-native-firebase/crashlytics', () => {
    return () => ({
        log: jest.fn(),
        recordError: jest.fn(),
        setCrashlyticsCollectionEnabled: jest.fn(),
        setUserId: jest.fn(),
        setAttribute: jest.fn(),
        setAttributes: jest.fn(),
        checkForUnsentReports: jest.fn(() => Promise.resolve(false)),
        deleteUnsentReports: jest.fn(() => Promise.resolve()),
        sendUnsentReports: jest.fn(),
    });
});



