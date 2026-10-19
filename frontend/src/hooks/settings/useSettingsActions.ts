import React from 'react';
import { Linking } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/types';
import { useStore } from '../../store/useStore';
import { useToast } from '../../context/ToastContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { t } from '../../i18n';
import { logoutFromSession } from '../../services/authApi';
import { clearRecentSearches } from '../../services/searchHistory';

type NavT = NativeStackNavigationProp<RootStackParamList>;

export interface UseSettingsActionsResult {
  /** Sign-out flow: server logout → store logout (owns the cache purge) → auth landing. */
  handleLogout: () => Promise<void>;
  handleClearSearchHistory: () => Promise<void>;
  handleOpenExternal: (url: string) => Promise<void>;
}

/**
 * Sign-out, clear-search-history, and open-external-link actions for the
 * Settings screen.
 */
export function useSettingsActions(): UseSettingsActionsResult {
  const navigation = useNavigation<NavT>();
  const logout = useStore((state) => state.logout);
  const { show } = useToast();
  const { t: ts } = useAppTranslation('settings');

  const handleLogout = React.useCallback(async () => {
    await logoutFromSession();
    // logout() owns the centralized purge (F14) — cancel in-flight
    // requests, clear all query caches, drop private store state.
    logout();
    navigation.replace('AuthLanding');
  }, [logout, navigation]);

  const handleClearSearchHistory = React.useCallback(async () => {
    // Canonical scoped clear (R5): resolve the active identity exactly how
    // searchHistory's readers do — current user id, 'guest' when signed
    // out — so the cleared key is the one recents surfaces actually read.
    // getState() at call time (not a captured render value) so the identity
    // that owns the tap is the identity that gets cleared. The observable
    // result gates the toast: a rejected storage delete never reports
    // success for history that survived.
    const cleared = await clearRecentSearches(useStore.getState().currentUser?.id);
    if (cleared) {
      show(ts('toast.searchHistoryCleared'), 'success');
    } else {
      show(ts('toast.searchHistoryClearFailed'), 'error');
    }
  }, [show, ts]);

  const handleOpenExternal = React.useCallback(
    async (url: string) => {
      try {
        await Linking.openURL(url);
      } catch {
        show(t('settings.toast.unableOpenLink'), 'error');
      }
    },
    [show]
  );

  return {
    handleLogout,
    handleClearSearchHistory,
    handleOpenExternal,
  };
}
