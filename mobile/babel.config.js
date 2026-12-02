module.exports = {
  presets: ['module:@react-native/babel-preset'],
  plugins: [
    // Must stay last: the worklets plugin (Reanimated 4 moved it into
    // react-native-worklets) rewrites worklets and expects to run after every
    // other transform.
    [
      'react-native-worklets/plugin',
      {
        relativeSourceLocation: true,
      },
    ],
  ],
};
