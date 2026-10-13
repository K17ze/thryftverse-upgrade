import type { Metadata } from 'next';
import { SettingsView } from '@/components/settings/SettingsView';

export const metadata: Metadata = {
  title: 'Settings',
};

export default function SettingsPage() {
  return (
    <div className="mx-auto w-full max-w-column pb-16 pt-4 md:pt-8 lg:mx-0">
      <h1 className="px-4 pb-2 text-screen-title text-text-primary sm:px-5">
        Settings
      </h1>
      <SettingsView />
    </div>
  );
}
