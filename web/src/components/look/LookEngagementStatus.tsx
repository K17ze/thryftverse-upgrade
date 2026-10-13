import { Notice } from '@/components/ui/Notice';

export function LookEngagementStatus({ kind, checking, onCheck }: {
  kind?: 'like' | 'save';
  checking: boolean;
  onCheck: () => void;
}) {
  if (!kind) return null;
  return (
    <Notice role="status" tone="warning" edge="band" className="mt-3"
      action={<button type="button" onClick={onCheck} disabled={checking} aria-busy={checking} className="pressable min-h-11 px-2 font-semibold disabled:opacity-50">{checking ? 'Checking…' : 'Check result'}</button>}
    >
      {checking ? 'Checking the result…' : `${kind === 'save' ? 'Save' : 'Like'} result is unconfirmed. Check before trying again.`}
    </Notice>
  );
}
