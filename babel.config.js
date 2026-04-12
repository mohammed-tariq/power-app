/* NativeWind's Babel entry is a preset (it wires react-native-css-interop + JSX importSource). */
module.exports = function (api) {
  api.cache(true);
  return {
    presets: ['babel-preset-expo', 'nativewind/babel'],
    plugins: ['react-native-reanimated/plugin'],
  };
};
