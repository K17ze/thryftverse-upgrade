import React from 'react';
import { Ionicons } from '@expo/vector-icons';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';

type AgentIconName = keyof typeof Ionicons.glyphMap;

function resolveAgentIcon(category?: string, name?: string): AgentIconName {
  const identity = `${category || ''} ${name || ''}`.toLowerCase();

  if (identity.includes('guard') || identity.includes('moderation')) {
    return 'checkmark-circle-outline';
  }
  if (identity.includes('trade') || identity.includes('market')) {
    return 'trending-up-outline';
  }
  if (identity.includes('brief') || identity.includes('digest')) {
    return 'newspaper-outline';
  }
  if (identity.includes('deal') || identity.includes('commerce')) {
    return 'bag-handle-outline';
  }
  if (identity.includes('safety') || identity.includes('scam')) {
    return 'lock-closed-outline';
  }
  if (identity.includes('style') || identity.includes('wardrobe')) {
    return 'color-palette-outline';
  }
  if (identity.includes('automation') || identity.includes('schedule')) {
    return 'timer-outline';
  }

  return 'chatbubble-ellipses-outline';
}

export function AgentIcon({
  category,
  name,
  // The ladder's standard navigation/action rung — the previous default of 21
  // sat between rungs (13/15/17/21 are the documented false-rungs the ladder
  // contract retired) and every consumer passes an explicit IconSize anyway.
  size = IconSize.standard,
  color,
}: {
  category?: string;
  name?: string;
  size?: number;
  color: string;
}) {
  return (
    <AppIcon
      name={resolveAgentIcon(category, name)}
      size={size}
      color={color}
      decorative
    />
  );
}
