module.exports = function (api) {
  const isTest = api.env("test");
  api.cache.using(() => process.env.NODE_ENV);

  const plugins = [
    // 1️⃣ Worklets Core plugin — should be at the top
    "react-native-worklets-core/plugin",

    // 2️⃣ CSS interop setup for NativeWind (skip in Jest test env to avoid _ReactNativeCSSInterop hoist error)
    ...(!isTest
      ? [
          require("react-native-css-interop/dist/babel-plugin").default,
          [
            "@babel/plugin-transform-react-jsx",
            {
              runtime: "automatic",
              importSource: "react-native-css-interop",
            },
          ],
        ]
      : []),

    // 5️⃣ Reanimated plugin — must be the LAST one
    [
      "react-native-reanimated/plugin",
      {
        relativeSourceLocation: true,
      },
    ],
  ];

  // Remove console logs in production environment
  if (process.env.NODE_ENV === "production") {
    plugins.push("transform-remove-console");
  }

  return {
    presets: [
      [
        "babel-preset-expo",
        isTest
          ? { jsxRuntime: "automatic" }
          : {
              jsxImportSource: "nativewind",
              jsxRuntime: "automatic",
            },
      ],
    ],
    plugins,
  };
};
