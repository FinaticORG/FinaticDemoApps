import type { AddressInfo } from 'node:net';
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import type { Server } from 'node:http';
import { createWebhookReceiver, verifyFinaticWebhookSignature } from '../src/webhook-signature';

/*
 * Vectors: tests/webhook-signature.vectors.json is a byte-exact copy of
 * FinaticORG/.github sdk-conformance/webhook-signature.json (generated from the
 * sender's own signing code). Do not hand-edit; re-copy when the source changes.
 * The demo verifies the v1 header (Finatic-Signature / X-Finatic-Signature) only,
 * so v1-only conformance cases apply directly.
 */
interface Fixture {
  name: string;
  body: string;
  headers: Record<string, string>;
}
interface Case {
  name: string;
  fixture: string;
  secrets: string[];
  expect: string;
  bodySuffix?: string;
  removeHeaders?: string[];
  setHeaders?: Record<string, string>;
}
const vectors = JSON.parse(
  readFileSync(new URL('./webhook-signature.vectors.json', import.meta.url), 'utf8'),
) as { secret: string; wrongSecret: string; fixtures: Fixture[]; cases: Case[] };

const fixture = (name: string) => vectors.fixtures.find((f) => f.name === name)!;

describe('verifyFinaticWebhookSignature against conformance vectors', () => {
  it.each(vectors.fixtures.map((f) => [f.name, f] as const))(
    '%s: sender signature verifies (header with and without sha256= prefix)',
    (_name, f) => {
      const sig = f.headers['X-Finatic-Signature'];
      // Rotation-overlap fixtures are signed with the secondary secret.
      const secrets = [vectors.secret, (vectors as any).secondarySecret as string];
      const ok = (header: string) =>
        secrets.some((secret) =>
          verifyFinaticWebhookSignature({ rawBody: f.body, signatureHeader: header, secret }),
        );
      expect(ok(sig)).toBe(true);
      expect(ok(sig.replace(/^sha256=/, ''))).toBe(true);
      if (!sig.includes(',')) expect(ok(sig.replace(/^sha256=/, '') + '00')).toBe(false);
    },
  );

  it('accepts a Buffer body identical to the string body', () => {
    const f = fixture('position_updated');
    expect(
      verifyFinaticWebhookSignature({
        rawBody: Buffer.from(f.body, 'utf8'),
        signatureHeader: f.headers['Finatic-Signature'],
        secret: vectors.secret,
      }),
    ).toBe(true);
  });

  it('rejects the wrong secret, a tampered body and a missing header', () => {
    const f = fixture('position_updated');
    const header = f.headers['X-Finatic-Signature'];
    expect(
      verifyFinaticWebhookSignature({ rawBody: f.body, signatureHeader: header, secret: vectors.wrongSecret }),
    ).toBe(false);
    expect(
      verifyFinaticWebhookSignature({ rawBody: f.body + ' ', signatureHeader: header, secret: vectors.secret }),
    ).toBe(false);
    expect(verifyFinaticWebhookSignature({ rawBody: f.body, secret: vectors.secret })).toBe(false);
    expect(
      verifyFinaticWebhookSignature({ rawBody: f.body, signatureHeader: '', secret: vectors.secret }),
    ).toBe(false);
  });

  const v2Headers = ['Finatic-Signature-V2', 'X-Finatic-Signature-V2'];
  const v1Cases = vectors.cases.filter(
    (c) =>
      [...v2Headers, 'Finatic-Signature-Timestamp'].every((h) => c.removeHeaders?.includes(h)) &&
      !(c.removeHeaders ?? []).includes('Finatic-Signature') &&
      !(c.removeHeaders ?? []).includes('X-Finatic-Signature'),
  );

  it('has v1-only conformance cases to run', () => {
    expect(v1Cases.length).toBeGreaterThanOrEqual(4);
  });

  it.each(v1Cases.map((c) => [c.name, c] as const))('conformance case %s', (_name, c) => {
    const f = fixture(c.fixture);
    const headers = { ...f.headers, ...(c.setHeaders ?? {}) };
    const header = headers['X-Finatic-Signature'];
    const body = f.body + (c.bodySuffix ?? '');
    const verified = c.secrets.some((secret) =>
      verifyFinaticWebhookSignature({ rawBody: body, signatureHeader: header, secret }),
    );
    expect(verified).toBe(c.expect === 'ok');
  });
});

describe('createWebhookReceiver HTTP behavior', () => {
  let server: Server | undefined;
  afterEach(async () => {
    await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
    server = undefined;
  });

  async function post(body: string, headers: Record<string, string>) {
    server = createWebhookReceiver(vectors.secret).listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server!.once('listening', () => resolve()));
    const { port } = server.address() as AddressInfo;
    const res = await fetch(`http://127.0.0.1:${port}/webhooks/finatic`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body,
    });
    return { status: res.status, json: (await res.json()) as unknown };
  }

  it('requires a secret', () => {
    const saved = process.env.FINATIC_WEBHOOK_SECRET;
    delete process.env.FINATIC_WEBHOOK_SECRET;
    try {
      expect(() => createWebhookReceiver()).toThrow(/FINATIC_WEBHOOK_SECRET/);
    } finally {
      if (saved !== undefined) process.env.FINATIC_WEBHOOK_SECRET = saved;
    }
  });

  it('accepts a sender-signed delivery and returns the eventId', async () => {
    const f = fixture('position_updated');
    const res = await post(f.body, { 'X-Finatic-Signature': f.headers['X-Finatic-Signature'] });
    expect(res.status).toBe(202);
    expect(res.json).toEqual({ received: true, eventId: 'evt_0f8e2b1c-4a5d-4c3b-9e7f-1a2b3c4d5e6f' });
  });

  it('rejects a tampered body with 401 invalid_signature', async () => {
    const f = fixture('position_updated');
    const res = await post(f.body.replace('AAPL', 'MSFT'), {
      'X-Finatic-Signature': f.headers['X-Finatic-Signature'],
    });
    expect(res.status).toBe(401);
    expect(res.json).toEqual({ error: 'invalid_signature' });
  });

  it('rejects a missing signature with 401', async () => {
    const f = fixture('position_updated');
    expect((await post(f.body, {})).status).toBe(401);
  });

  it('returns 400 invalid_json for a correctly signed non-JSON body', async () => {
    const { createHmac } = await import('node:crypto');
    const body = 'not json';
    const sig = createHmac('sha256', vectors.secret).update(body).digest('hex');
    const res = await post(body, { 'X-Finatic-Signature': `sha256=${sig}` });
    expect(res.status).toBe(400);
    expect(res.json).toEqual({ error: 'invalid_json' });
  });
});
