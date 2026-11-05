'use client';

import { Elements, PaymentElement, useElements, useStripe } from '@stripe/react-stripe-js';
import { loadStripe, type Stripe } from '@stripe/stripe-js';
import { useEffect, useState } from 'react';
import { Sheet } from '@/components/ui/Sheet';
import { Button } from '@/components/ui/Button';
import { ApiRequestError } from '@/lib/api/http';
import { createStripeSetupIntent } from '@/lib/api/services/checkout';

function key() {
  return `card-setup-${globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`}`;
}

function CardSetupForm({ onComplete, onClose }: { onComplete: () => void; onClose: () => void }) {
  const stripe = useStripe();
  const elements = useElements();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return <form className="space-y-4" onSubmit={async (event) => {
    event.preventDefault();
    if (!stripe || !elements || busy) return;
    setBusy(true); setError('');
    try {
      const result = await stripe.confirmSetup({ elements, confirmParams: { return_url: window.location.href }, redirect: 'if_required' });
      if (result.error) throw new Error(result.error.message ?? 'Card verification was not completed');
      if (result.setupIntent?.status !== 'succeeded') throw new Error('Card setup is still pending. Check your payment methods before retrying.');
      onComplete();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Card could not be saved'); }
    finally { setBusy(false); }
  }}>
    <PaymentElement />
    {error ? <p role="alert" className="text-caption text-danger-text">{error}</p> : null}
    <Button type="submit" variant="primary" size="lg" fullWidth disabled={!stripe || busy}>{busy ? 'Verifying card…' : 'Save card securely'}</Button>
    <Button type="button" variant="quiet" size="md" fullWidth onClick={onClose} disabled={busy}>Cancel</Button>
  </form>;
}

export function StripeCardSetupSheet({ open, onClose, onComplete }: { open: boolean; onClose: () => void; onComplete: () => void }) {
  const [clientSecret, setClientSecret] = useState('');
  const [stripe, setStripe] = useState<Stripe | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (!open) return;
    let current = true;
    setLoading(true); setError(''); setClientSecret('');
    void createStripeSetupIntent(key()).then((setup) => {
      if (!current) return;
      setClientSecret(setup.setupIntentClientSecret);
      return loadStripe(setup.publishableKey).then((instance) => { if (current) setStripe(instance); });
    }).catch((cause) => {
      if (current) setError(cause instanceof ApiRequestError ? cause.message : 'Secure card setup is unavailable. Try again later.');
    }).finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [open]);

  return <Sheet open={open} onClose={onClose} title="Add payment card">
    <div className="space-y-4">
      <p className="text-caption text-text-secondary">Your card details go directly to Stripe. Thryftverse stores only a token and masked card details.</p>
      {loading ? <p role="status" className="text-body text-text-secondary">Preparing secure card form…</p> : null}
      {error ? <p role="alert" className="text-caption text-danger-text">{error}</p> : null}
      {clientSecret && stripe ? <Elements stripe={stripe} options={{ clientSecret, appearance: { theme: 'stripe' } }}><CardSetupForm onComplete={onComplete} onClose={onClose} /></Elements> : null}
    </div>
  </Sheet>;
}
