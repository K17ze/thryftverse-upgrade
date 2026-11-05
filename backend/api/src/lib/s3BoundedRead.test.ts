import { Readable } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock('@aws-sdk/client-s3', async (original) => ({ ...await original<typeof import('@aws-sdk/client-s3')>(), S3Client: class { send = mocks.send; } }));
vi.mock('../config.js', () => ({ config: { s3Bucket: 'creator' } }));
import { getObjectBounded } from './s3.js';
describe('bounded S3 receipt reads', () => {
  it('rejects an oversized declared response and closes the body', async () => {
    const body = Readable.from([Buffer.from('large')]);
    mocks.send.mockResolvedValueOnce({ ContentLength: 5, Body: body });
    await expect(getObjectBounded('clip', 4, new AbortController().signal)).rejects.toThrow('limit');
    expect(body.destroyed).toBe(true);
  });
  it('bounds streamed data even without ContentLength', async () => {
    const body = Readable.from([Buffer.from('123'), Buffer.from('45')]);
    mocks.send.mockResolvedValueOnce({ Body: body });
    await expect(getObjectBounded('clip', 4, new AbortController().signal)).rejects.toThrow('limit');
    expect(body.destroyed).toBe(true);
  });
  it('returns the exact bounded object and forwards cancellation to S3', async () => {
    const signal = new AbortController().signal;
    mocks.send.mockResolvedValueOnce({ ContentLength: 4, Body: Readable.from([Buffer.from('12'), Buffer.from('34')]) });
    expect(await getObjectBounded('clip', 4, signal)).toEqual(Buffer.from('1234'));
    expect(mocks.send).toHaveBeenLastCalledWith(expect.anything(), { abortSignal: signal });
  });
  it('aborts a body that stalls after headers instead of waiting for another chunk', async () => {
    const controller = new AbortController();
    const body = new Readable({ read() {} });
    mocks.send.mockResolvedValueOnce({ Body: body });
    const read = getObjectBounded('clip', 1024, controller.signal);
    const expectation = expect(read).rejects.toThrow('aborted');
    await new Promise((resolve) => setImmediate(resolve));
    controller.abort();
    await expectation;
    expect(body.destroyed).toBe(true);
  });
});
