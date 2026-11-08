import type { Metadata } from 'next';
import { LoginView } from '@/components/auth/LoginView';

export const metadata: Metadata = {
  // Matches the mobile login.title copy ("Sign in") — the auth entry
  // reads identically on both clients.
  title: 'Sign in',
};

export default function LoginPage() {
  return <LoginView />;
}
