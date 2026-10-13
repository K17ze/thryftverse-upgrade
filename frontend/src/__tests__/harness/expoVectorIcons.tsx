import React from 'react';

/**
 * Test harness surface for `@expo/vector-icons`.
 *
 * Why it exists: the real package is loaded through Node's CommonJS loader when
 * an app module imports it, and its `require('react-native')` then reaches
 * React Native's real Flow entry, which Node cannot parse. The whole importing
 * test file fails to collect with `SyntaxError: Unexpected token 'typeof'`.
 *
 * What it is: the same host-element shape the React Native harness uses for
 * `View` and `Text`. An icon renders as a host element named after the font
 * family and forwards every prop it was given, so a test can assert which glyph
 * name, point size, colour and accessibility label the app asked for. That is
 * the whole of what a Node test can know about an icon: the glyph itself is a
 * TrueType drawing produced on the device, and no claim about it is made here.
 */

const iconFamily = (family: string) => {
  const Icon = React.forwardRef((props: Record<string, unknown>, ref: unknown) =>
    React.createElement(family, { ref, ...props }),
  );
  Icon.displayName = family;
  return Icon;
};

export const Ionicons = iconFamily('Ionicons');
export const MaterialIcons = iconFamily('MaterialIcons');
export const MaterialCommunityIcons = iconFamily('MaterialCommunityIcons');
export const MaterialIconsOutlined = iconFamily('MaterialIconsOutlined');
export const FontAwesome = iconFamily('FontAwesome');
export const FontAwesome5 = iconFamily('FontAwesome5');
export const Feather = iconFamily('Feather');
export const Entypo = iconFamily('Entypo');
export const SimpleLineIcons = iconFamily('SimpleLineIcons');
export const Octicons = iconFamily('Octicons');
export const Zocial = iconFamily('Zocial');

const families = {
  Ionicons,
  MaterialIcons,
  MaterialCommunityIcons,
  MaterialIconsOutlined,
  FontAwesome,
  FontAwesome5,
  Feather,
  Entypo,
  SimpleLineIcons,
  Octicons,
  Zocial,
};

export default families;
