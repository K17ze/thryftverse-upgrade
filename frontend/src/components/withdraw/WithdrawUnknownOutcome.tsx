import React from 'react';
import { StyleSheet, View } from 'react-native';
import { FlagshipScreen, FlagshipHeader } from '../flagship';
import { FlagshipState } from '../flagship/FlagshipState';
import { useAppTheme } from '../../theme/ThemeContext';
import { Space } from '../../theme/designTokens';

// Unknown outcome step — the withdrawal response was lost. We are polling
// the backend to determine whether the payout was committed. The user must
// not retry until the status is resolved.
// Reconciling is an area load, not a control-local spinner — the shared
// loading surface owns the grammar (shimmer + live region), the same
// treatment BidSheet/PreBidSheet give their unknown_outcome stages.
export function WithdrawUnknownOutcome() {
  const { colors } = useAppTheme();

  return (
    <FlagshipScreen
      header={
        <FlagshipHeader
          title="Checking withdrawal"
          onBack={() => { /* prevent back — don't abandon reconciliation */ }}
          backIcon="arrow-back"
        />
      }
      scrollEnabled={false}
    >
      <View style={[styles.centerContainer, { backgroundColor: colors.background }]}>
        <FlagshipState
          variant="loading"
          title="Confirming your request"
          subtitle="We lost connection while submitting your withdrawal. We are checking whether it went through. Please do not submit again until we confirm."
        />
      </View>
    </FlagshipScreen>
  );
}

const styles = StyleSheet.create({
  centerContainer: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: Space.xl },
});
