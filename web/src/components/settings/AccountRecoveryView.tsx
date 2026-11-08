'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';
import * as security from '@/lib/api/services/security';

export function AccountRecoveryView({ caseId }: { caseId: string }) {
  const { show } = useToast(); const [challengeId, setChallengeId] = useState(''); const [proof, setProof] = useState(''); const [busy, setBusy] = useState(false); const [restored, setRestored] = useState<string | null>(null);
  const incident = useQuery({ queryKey: ['security', 'incident', caseId], queryFn: ({ signal }) => security.fetchCompromiseIncident(caseId, signal) });
  const begin = async () => { setBusy(true); try { const c = await security.createAccountRecoveryChallenge(caseId, 'email'); setChallengeId(c.challengeId); show('A verification challenge was sent. Check your trusted email.', 'success'); } catch { show('Could not send a recovery challenge.', 'error'); } finally { setBusy(false); } };
  const verify = async () => { if (!challengeId || !proof.trim()) return; setBusy(true); try { const result = await security.verifyAccountRecoveryChallenge(caseId, challengeId, proof.trim()); if (!result.verified) { show('The code was not accepted. Check it and try again.', 'error'); return; } const status = await security.restoreAccountAccess(caseId, result.restoreToken); setRestored(status.state); await incident.refetch(); show('Access restoration was confirmed. Security holds may remain during the monitoring period.', 'success'); } catch { await incident.refetch(); show('Recovery could not be confirmed. Refresh the case status before retrying.', 'error'); } finally { setBusy(false); } };
  if (incident.isLoading) return <p role="status" className="p-4">Loading recovery case…</p>;
  if (incident.isError || !incident.data) return <div className="p-4"><p role="alert">Recovery case could not be loaded.</p><Button variant="outline" size="md" onClick={() => void incident.refetch()}>Try again</Button></div>;
  const data = incident.data;
  return <div className="space-y-5 p-4">
    <section aria-label="Incident status"><h2 className="text-section-title font-semibold">Case status: {restored ?? data.state.replaceAll('_', ' ')}</h2><p className="mt-2 text-body text-text-secondary">{data.sessionsRevokedCount ?? 0} sessions revoked. Payout hold: {data.payoutHoldActive ? 'active' : 'inactive'}; withdrawal hold: {data.withdrawalHoldActive ? 'active' : 'inactive'}.</p>{data.cooldownUntil ? <p className="mt-1 text-caption text-text-muted">Security cooldown until {new Date(data.cooldownUntil).toLocaleString('en-GB')}.</p> : null}</section>
    {restored || data.state === 'restored_monitored' || data.state === 'closed_genuine' ? <p role="status">Your recovery result is recorded. Some high-risk actions stay restricted while monitoring completes.</p> : <section className="space-y-3 border-t border-border-subtle pt-4"><h3 className="text-body font-medium">Verify a trusted email</h3>{!challengeId ? <Button variant="primary" size="md" disabled={busy} onClick={() => void begin()}>{busy ? 'Sending…' : 'Send verification code'}</Button> : <><label htmlFor="recovery-code" className="block text-caption">Verification code</label><input id="recovery-code" autoComplete="one-time-code" value={proof} onChange={(e) => setProof(e.target.value)} className="min-h-11 w-full rounded-md border border-border bg-input px-3" /><Button variant="primary" size="md" disabled={busy || !proof.trim()} onClick={() => void verify()}>{busy ? 'Verifying…' : 'Verify and restore access'}</Button></>}</section>}
  </div>;
}
