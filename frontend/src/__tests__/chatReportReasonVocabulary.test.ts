import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import { CHAT_REPORT_REASONS } from '../utils/reportLogic';

/**
 * The reason a chat report carries is what the safety pipeline acts on:
 * severity class, illegal-content basis, the minor-safety flag and the SLA class
 * are all read from the reason code (backend/api/src/lib/safetyCaseService.ts
 * :351-377, :410, :610-614), and a severity>=3 report is what limits the
 * author's reach (:1855+). Every chat surface used to file 'other' — severity 1
 * — so a hate-speech report and a minor-safety report were filed identically
 * and could never reach an elevated queue.
 *
 * The picker lives in the frontend; the vocabulary that decides what the
 * pipeline can do lives in the two chat report routes. There is no shared
 * contract package between the two workspaces (the same reason
 * dataExportCopyContract.test.ts:99-103 reads across the boundary), so this
 * file measures the coupling directly: a reason the picker offers must be a
 * reason the endpoint that receives it accepts, and the codes the pipeline can
 * act on must actually be offered.
 */

const read = (relative: string) =>
  readFileSync(path.resolve(__dirname, '../../../', relative), 'utf8');

/** The reason vocabularies the two chat report routes validate against. */
function routeReasonVocabulary(source: string): Set<string> {
  const codes = new Set<string>();
  // `reason: z.enum([...])` and `reason: z.string()…pipe(z.enum([...]))` are
  // both shapes the routes use; nothing else between `reason:` and the enum is
  // allowed, so a neighbouring field's enum cannot be picked up instead.
  const pattern =
    /reason:\s*z(?:\s*\.\w+\([^)]*\))*(?:\s*\.pipe\(\s*z)?\s*\.enum\(\[([\s\S]{0,900}?)\]\)/g;
  for (const match of source.matchAll(pattern)) {
    for (const code of match[1].matchAll(/'([a-z_]+)'/g)) {
      codes.add(code[1]);
    }
  }
  return codes;
}

const CONVERSATION_ROUTE = read('backend/api/src/routes/chat.ts');
const LIVE_ROUTE = read('backend/api/src/routes/streaming.ts');

const conversationVocabulary = routeReasonVocabulary(CONVERSATION_ROUTE);
const liveVocabulary = routeReasonVocabulary(LIVE_ROUTE);

const offered = CHAT_REPORT_REASONS.map((reason) => reason.key);

describe('a chat report carries the reason the reporter chose', () => {
  it('offers the reasons both chat report endpoints accept', () => {
    // The same reason list serves the DM, the group thread and the live stream,
    // so every option has to be valid on every one of those routes. A reason
    // the endpoint rejects is a report that never reaches the pipeline.
    expect(conversationVocabulary.size, 'no reason vocabulary found in routes/chat.ts').toBeGreaterThan(0);
    expect(liveVocabulary.size, 'no reason vocabulary found in routes/streaming.ts').toBeGreaterThan(0);

    for (const key of offered) {
      expect(conversationVocabulary.has(key), `${key} is offered but routes/chat.ts rejects it`).toBe(true);
      expect(liveVocabulary.has(key), `${key} is offered but routes/streaming.ts rejects it`).toBe(true);
    }

    expect(new Set(offered).size, 'a reason must not be offered twice').toBe(offered.length);
  });

  it('offers the codes the safety graph can actually act on', () => {
    // hate_speech (severity 3, illegal content) and minor_safety (severity 4)
    // are the whole point: without them in the picker the report cannot reach
    // an elevated or emergency queue, whatever the message said.
    expect(offered).toContain('hate_speech');
    expect(offered).toContain('minor_safety');
    expect(offered).toContain('scam');
    expect(offered).toContain('off_platform');
    expect(offered).toContain('harassment');
    expect(offered).toContain('spam');
    expect(offered).toContain('impersonation');
    expect(offered).toContain('other');
  });

  it('does not offer a reason that belongs to a listing or a seller', () => {
    // A message is speech. 'counterfeit' and 'prohibited' describe an item, and
    // the live-chat route rejects them outright.
    expect(offered).not.toContain('counterfeit');
    expect(offered).not.toContain('prohibited');
    expect(offered).not.toContain('unresponsive');
  });

  it('keeps the legacy chat aliases accepted at the endpoints', () => {
    // web/src/lib/api/services/{live,chat}.ts and older builds still send the
    // pre-taxonomy aliases; they resolve to their safety code at intake
    // (mapConsumerReportReasonToSafetyCode, safetyCaseService.ts:351).
    expect(conversationVocabulary.has('scam_fraud')).toBe(true);
    expect(conversationVocabulary.has('off_platform_payment')).toBe(true);
    expect(liveVocabulary.has('scam_fraud')).toBe(true);
  });
});
