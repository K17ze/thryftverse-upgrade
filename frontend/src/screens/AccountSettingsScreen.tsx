import React, { useEffect } from 'react';
import { View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { FlagshipScreen, FlagshipHeader } from '../components/flagship';
import { useAppTranslation } from '../i18n/useAppTranslation';

/**
 * Compatibility wrapper — private details editing has been unified into
 * EditProfileScreen. This screen redirects immediately so old navigation
 * entrypoints don't break, while ensuring there is only one canonical
 * profile/account editor.
 */
export default function AccountSettingsScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { t } = useAppTranslation('settings');

  useEffect(() => {
    // Replace so Back from EditProfile doesn't return to this redirect stub.
    navigation.replace('EditProfile', {});
  }, [navigation]);

  return (
    <FlagshipScreen
      header={
        <FlagshipHeader
          title={t('accountSettingsStub.title')}
          subtitle={t('accountSettingsStub.redirecting')}
          onBack={() => navigation.goBack()}
        />
      }
    >
      <View />
    </FlagshipScreen>
  );
}
