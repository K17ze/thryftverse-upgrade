import { beforeEach, expect, it, vi } from 'vitest';

const disk = vi.hoisted(() => new Map<string, string>());
vi.mock('@react-native-async-storage/async-storage', () => ({ default: {
  getItem: vi.fn(async (key: string) => disk.get(key) ?? null),
  setItem: vi.fn(async (key: string, value: string) => { disk.set(key, value); }),
} }));
import { getStoredProfileMedia, setStoredUserAvatarForUser, setStoredUserCoverForUser } from '../preferences/profileMediaPreferences';

beforeEach(() => disk.clear());

it('retains concurrent avatar/cover updates and other account records', async () => {
  await Promise.all([
    setStoredUserAvatarForUser('a', 'https://media.test/avatar-a'),
    setStoredUserCoverForUser('a', 'https://media.test/cover-a'),
    setStoredUserAvatarForUser('b', 'https://media.test/avatar-b'),
  ]);
  expect((await getStoredProfileMedia()).byUserId).toEqual({
    a: { avatar: 'https://media.test/avatar-a', cover: 'https://media.test/cover-a' },
    b: { avatar: 'https://media.test/avatar-b', cover: null },
  });
});
