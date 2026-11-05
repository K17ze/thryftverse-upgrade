'use client';

/**
 * CreateMoodboardSheet — name + canvas theme, mirroring the mobile
 * createMoodboard(title, theme) flow. The board is created privately in
 * the boardPrefs overlay (POST /moodboards when live) and the chosen
 * theme lands in the moodboards overlay so the canvas opens styled.
 */

import { useState,useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/Button';
import { Sheet } from '@/components/ui/Sheet';
import { useToast } from '@/components/ui/Toast';
import { useSignupWall } from '@/components/auth/SignupWall';
import { DATA_MODE } from '@/lib/api/client';
import { parseApiError } from '@/lib/api/http';
import {createRecoveredMoodboard,pendingBoardCreation} from '@/lib/api/services/moodboardCreation';
import { DEFAULT_MOODBOARD_THEME } from '@/lib/data/fixtures-content';
import { useMoodboardThemes } from './useMoodboardThemes';
import { useBoardPrefs } from '@/components/profile/boardPrefs';
import { useMoodboardEdits } from '@/lib/store/moodboards';
import { useSession } from '@/lib/session/SessionProvider';

const LIVE = DATA_MODE === 'live';

interface CreateMoodboardSheetProps {
  open: boolean;
  onClose: () => void;
}

export function CreateMoodboardSheet({ open, onClose }: CreateMoodboardSheetProps) {
  const router = useRouter();
  const { show } = useToast();
  const { user } = useSession();
  const { requireAuth, wall } = useSignupWall();
  const queryClient = useQueryClient();
  const addMoodboard = useBoardPrefs((s) => s.addMoodboard);
  const setBoardTheme = useMoodboardEdits((s) => s.setBoardTheme);
  const [name, setName] = useState('');
  const { themes } = useMoodboardThemes();
  const [themeId, setThemeId] = useState(DEFAULT_MOODBOARD_THEME.id);
  const [creating, setCreating] = useState(false);
  const [recovering,setRecovering]=useState(false);
  useEffect(()=>{
    if(!LIVE||!open||!user?.id)return;
    try {
      const pending=pendingBoardCreation(user.id);
      setRecovering(!!pending);
      if(pending){setName(pending.command.title);setThemeId(pending.command.theme);}
    }catch{show('Board recovery storage could not be read.','error');}
  },[open,user?.id,show]);

  const create = async () => {
    const title = name.trim();
    if (!title || creating) return;

    if (LIVE) {
      // Live create is a real POST /moodboards — the board exists on the
      // server and opens through the live detail fetch. Guests hit the
      // signup wall; a failed write surfaces an error, never a fake board.
      if (!requireAuth('create_board')) return;
      setCreating(true);
      try {
        if(!user?.id)throw new Error('Sign in to create a board.');
        const pending=pendingBoardCreation(user.id);
        const { id } = await createRecoveredMoodboard(user.id,pending?.command??{
          title,
          visibility: 'private',
          theme: themeId,
        });
        if (!id) throw new Error('Missing board id');
        setRecovering(false);
        setName('');
        setThemeId(DEFAULT_MOODBOARD_THEME.id);
        onClose();
        void queryClient.invalidateQueries({ queryKey: ['moodboards'] });
        void queryClient.invalidateQueries({ queryKey: ['home', 'member-edits'] });
        show('Moodboard created', 'success');
        router.push(`/moodboard/${id}`);
      } catch (err) {
        if(user?.id){try {setRecovering(!!pendingBoardCreation(user.id));}catch{setRecovering(true);}}
        show(parseApiError(err).message ?? 'Couldn’t create the board — try again.', 'error');
      } finally {
        setCreating(false);
      }
      return;
    }

    const id = `mb-local-${Date.now().toString(36)}`;
    addMoodboard({
      id,
      ownerId: user?.id ?? 'me',
      title,
      kind: 'moodboard',
      itemIds: [],
      isPrivate: true,
      createdAt: new Date().toISOString(),
    });
    setBoardTheme(id, themeId);
    void queryClient.invalidateQueries({ queryKey: ['moodboards'] });
    setName('');
    setThemeId(DEFAULT_MOODBOARD_THEME.id);
    onClose();
    show('Moodboard created', 'success');
    router.push(`/moodboard/${id}`);
  };

  return (
    <>
    <Sheet open={open} onClose={onClose} title="New moodboard" maxWidth={480}>
      <div className="px-5 pb-5">
        <input
          value={name}
          disabled={creating||recovering}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void create();
          }}
          placeholder="Name this board"
          aria-label="Moodboard name"
          maxLength={60}
          autoFocus
          className="h-11 w-full rounded-lg bg-input px-3.5 text-body text-input-text outline-none placeholder:text-text-muted focus-visible:ring-2 focus-visible:ring-brand"
        />

        <fieldset className="mt-4" disabled={creating||recovering}>
          <legend className="text-label text-text-muted">
            Canvas theme
          </legend>
          <div
            role="radiogroup"
            aria-label="Canvas theme"
            className="mt-2 flex flex-wrap gap-2"
          >
            {themes.map((t) => (
              <button
                key={t.id}
                type="button"
                role="radio"
                aria-checked={themeId === t.id}
                aria-label={t.label}
                onClick={() => setThemeId(t.id)}
                className="pressable flex h-11 w-11 items-center justify-center"
              >
                {/* 44px target around the 36px swatch — hit area is
                    separate from the visible shape. */}
                <span
                  aria-hidden
                  className={`h-9 w-9 rounded-full transition-shadow ${
                    themeId === t.id
                      ? 'ring-2 ring-brand ring-offset-2 ring-offset-surface'
                      : 'ring-1 ring-border'
                  }`}
                  style={{ backgroundColor: t.backgroundColor }}
                />
              </button>
            ))}
          </div>
          <p className="mt-2 text-meta text-text-muted">
            {themes.find((t) => t.id === themeId)?.label} — boards
            start private; share when ready.
          </p>
        </fieldset>

        <Button
          variant="primary"
          size="md"
          fullWidth
          disabled={!name.trim() || creating}
          onClick={() => void create()}
          className="mt-5"
        >
          {creating ? 'Resolving creation…' : recovering ? 'Resume board creation' : 'Create moodboard'}
        </Button>
      </div>
    </Sheet>
    {wall}
    </>
  );
}
