import type { Metadata } from 'next';
import { SettingsScaffold } from '@/components/settings/SettingsScaffold';
import { AccountRecoveryView } from '@/components/settings/AccountRecoveryView';

export const metadata: Metadata = { title: 'Secure your account' };
export default async function AccountRecoveryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <SettingsScaffold title="Secure your account"><AccountRecoveryView caseId={id} /></SettingsScaffold>;
}
