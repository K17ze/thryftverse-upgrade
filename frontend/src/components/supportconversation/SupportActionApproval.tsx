import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import { AnimatedPressable } from '../AnimatedPressable';
import { useAppTheme } from '../../theme/ThemeContext';
import { useToast } from '../../context/ToastContext';
import { getSupportAction, fetchSupportConversationActions, confirmSupportAction, rejectSupportAction } from '../../services/supportConversationApi';
import type { SupportActionProposal } from '../../contracts/support';
import { Control, Radius, Space, Stroke } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';

export function SupportActionApproval({ message }: { message: { metadata: Record<string, unknown> } }) {
  const actionId = [message.metadata.supportActionId, message.metadata.actionProposalId, message.metadata.actionId].find((value) => typeof value === 'string') as string | undefined;
  const { colors } = useAppTheme(); const { show } = useToast();
  const [action, setAction] = useState<SupportActionProposal | null>(null); const [loading, setLoading] = useState(Boolean(actionId)); const [busy, setBusy] = useState(false);
  const load = async () => { if (!actionId) return; setLoading(true); try { setAction(await getSupportAction(actionId)); } catch { setAction(null); } finally { setLoading(false); } };
  useEffect(() => { void load(); }, [actionId]);
  if (!actionId) return null;
  const decide = (approve: boolean) => {
    if (!action) return;
    Alert.alert(approve ? 'Approve this support action?' : 'Decline this support action?', action.consequenceSummary, [
      { text: 'Cancel', style: 'cancel' },
      { text: approve ? 'Approve' : 'Decline', style: approve ? 'default' : 'destructive', onPress: () => {
        setBusy(true);
        const command = approve ? confirmSupportAction(actionId) : rejectSupportAction(actionId);
        void command.then(() => load()).then(() => show(approve ? 'Approval result refreshed from the server.' : 'Decline result refreshed from the server.')).catch(() => { show('The action result could not be confirmed. Check its status before retrying.'); void load(); }).finally(() => setBusy(false));
      } },
    ]);
  };
  return <View style={[styles.wrap, { borderColor: colors.borderSubtle }]}>
    {loading ? <ActivityIndicator size="small" color={colors.textMuted} /> : action ? <>
      <Text style={[styles.summary, { color: colors.textPrimary }]}>{action.consequenceSummary}</Text>
      <Text style={[styles.state, { color: colors.textMuted }]}>{action.state.replaceAll('_', ' ')}</Text>
      {action.state === 'proposed' ? <View style={styles.actions}><AnimatedPressable accessibilityRole="button" disabled={busy} onPress={() => decide(true)} style={[styles.button, { borderColor: colors.border }]}><Text style={{ color: colors.textPrimary }}>{busy ? 'Saving…' : 'Approve'}</Text></AnimatedPressable><AnimatedPressable accessibilityRole="button" disabled={busy} onPress={() => decide(false)} style={[styles.button, { borderColor: colors.border }]}><Text style={{ color: colors.dangerText }}>Decline</Text></AnimatedPressable></View> : null}
    </> : <Text style={[styles.state, { color: colors.textMuted }]}>Action status unavailable. Refresh the conversation to retry.</Text>}
  </View>;
}

export function SupportActionList({ conversationId }: { conversationId: string }) {
  const { colors } = useAppTheme(); const [actions, setActions] = useState<SupportActionProposal[]>([]); const [loading, setLoading] = useState(true);
  const load = async () => { setLoading(true); try { setActions(await fetchSupportConversationActions(conversationId)); } catch { setActions([]); } finally { setLoading(false); } };
  useEffect(() => { void load(); }, [conversationId]);
  if (loading) return <ActivityIndicator size="small" color={colors.textMuted} />;
  if (!actions.length) return null;
  return <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.list}>
    {actions.filter((action) => action.state === 'proposed' || action.state === 'confirmed' || action.state === 'executing' || action.state === 'succeeded' || action.state === 'failed' || action.state === 'unknown_outcome').map((action) => <View key={action.id} style={[styles.listCard, { backgroundColor: colors.surface }]}><SupportActionApproval message={{ metadata: { supportActionId: action.id } }} /></View>)}
  </ScrollView>;
}

const styles = StyleSheet.create({
  wrap: { marginTop: Space.sm, padding: Space.smPlus, borderWidth: Stroke.hairline, borderRadius: Radius.sm, gap: Space.sm },
  summary: { ...TypographyV2.bodyStrong, fontWeight: '600' },
  state: { ...TypographyV2.meta, textTransform: 'capitalize' },
  actions: { flexDirection: 'row', gap: Space.sm },
  button: { minHeight: Control.row, paddingHorizontal: Space.smMd, justifyContent: 'center', borderWidth: Stroke.hairline, borderRadius: Radius.xs },
  list: { paddingHorizontal: Space.smMd, paddingVertical: Space.sm, gap: Space.sm },
  listCard: { width: 280, borderRadius: Radius.sm },
});
