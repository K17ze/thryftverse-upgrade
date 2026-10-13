import React from 'react';

/**
 * Test harness surface for `@shopify/flash-list`.
 *
 * FlashList is a recycling list: its whole purpose is what it does not render.
 * Recycling cannot be observed in Node, so this surface renders every item the
 * app asked for through the app's own `renderItem`, which is the honest thing a
 * Node test can assert - that the data mapping and the item markup are correct.
 * Recycling behaviour, windowing and scroll performance are device properties
 * and are not claimed here.
 */

export const FlashList = ({
  data = [],
  renderItem,
  keyExtractor,
  ListHeaderComponent,
  ListFooterComponent,
  EmptyComponent,
  estimatedItemSize: _estimatedItemSize,
  ...rest
}: {
  data?: readonly unknown[];
  renderItem?: (info: { item: unknown; index: number }) => React.ReactNode;
  keyExtractor?: (item: unknown, index: number) => string;
  ListHeaderComponent?: React.ReactNode;
  ListFooterComponent?: React.ReactNode;
  EmptyComponent?: React.ComponentType | React.ReactNode;
  estimatedItemSize?: number;
  [prop: string]: unknown;
}) => {
  const header = typeof ListHeaderComponent === 'function'
    ? React.createElement(ListHeaderComponent as React.ComponentType, {})
    : ListHeaderComponent;
  const footer = typeof ListFooterComponent === 'function'
    ? React.createElement(ListFooterComponent as React.ComponentType, {})
    : ListFooterComponent;
  const empty = !data.length && EmptyComponent
    ? typeof EmptyComponent === 'function'
      ? React.createElement(EmptyComponent as React.ComponentType, {})
      : EmptyComponent
    : null;

  return React.createElement(
    'FlashList',
    rest,
    header,
    empty,
    data.map((item, index) =>
      React.createElement(
        React.Fragment,
        { key: keyExtractor ? keyExtractor(item, index) : String(index) },
        renderItem ? renderItem({ item, index }) : null,
      ),
    ),
    footer,
  );
};

export const FlashListCompat = FlashList;
export const useFlatList = () => ({ data: [], extraData: undefined });
export const getItemLayout = (
  _data: unknown,
  index: number,
  height: number,
  header: number = 0,
) => ({ length: height, offset: height * index + header, index });

export default { FlashList, FlashListCompat, useFlatList, getItemLayout };
