import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { POST, GET } from '../api/interactions.mjs';
import { GET as healthGET } from '../api/health.mjs';
import requisition from '../lib/requisition.js';

const {
  verifyDiscordSignature,
  decodeRequisitionCustomId,
  decodeCeoCustomId
} = requisition;

function createSignedRequest(payload, privateKey, publicKeyHex, timestamp = '1700000000') {
  const rawBody = JSON.stringify(payload);
  const signature = crypto.sign(null, Buffer.from(timestamp + rawBody), privateKey).toString('hex');
  return {
    publicKeyHex,
    request: new Request('https://example.vercel.app/api/interactions', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-signature-ed25519': signature,
        'x-signature-timestamp': timestamp
      },
      body: rawBody
    })
  };
}

function generateDiscordKeyPair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const spki = publicKey.export({ format: 'der', type: 'spki' });
  const rawPublicHex = spki.subarray(-32).toString('hex');
  return { privateKey, publicKeyHex: rawPublicHex };
}

test('Ed25519 signature verification accepts valid signatures and rejects tampered/missing ones', () => {
  const { privateKey, publicKeyHex } = generateDiscordKeyPair();
  const timestamp = '1700000000';
  const body = JSON.stringify({ type: 1 });
  const signature = crypto.sign(null, Buffer.from(timestamp + body), privateKey).toString('hex');

  assert.equal(verifyDiscordSignature(body, signature, timestamp, publicKeyHex), true);
  assert.equal(verifyDiscordSignature(body + ' ', signature, timestamp, publicKeyHex), false);
  assert.equal(verifyDiscordSignature(body, signature, '1700000001', publicKeyHex), false);
  assert.equal(verifyDiscordSignature(body, '00'.repeat(64), timestamp, publicKeyHex), false);
  assert.equal(verifyDiscordSignature(body, 'bad', timestamp, publicKeyHex), false);
  assert.equal(verifyDiscordSignature(body, signature, timestamp, ''), false);
});

test('GET /api/health and GET /api/interactions return 200 JSON', async () => {
  const healthRes = await healthGET();
  assert.equal(healthRes.status, 200);
  const healthJson = await healthRes.json();
  assert.equal(healthJson.ok, true);
  assert.equal(healthJson.interactionsEndpoint, '/api/interactions');

  const interactionsGetRes = await GET();
  assert.equal(interactionsGetRes.status, 200);
  const interactionsGetJson = await interactionsGetRes.json();
  assert.equal(interactionsGetJson.ok, true);
});

test('POST /api/interactions rejects invalid signature with 401', async () => {
  const { publicKeyHex } = generateDiscordKeyPair();
  process.env.DISCORD_PUBLIC_KEY = publicKeyHex;

  const req = new Request('https://example.vercel.app/api/interactions', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-signature-ed25519': 'ab'.repeat(64),
      'x-signature-timestamp': '1700000000'
    },
    body: JSON.stringify({ type: 1 })
  });

  const res = await POST(req);
  assert.equal(res.status, 401);
});

test('POST /api/interactions responds to Discord PING (type 1)', async () => {
  const { privateKey, publicKeyHex } = generateDiscordKeyPair();
  process.env.DISCORD_PUBLIC_KEY = publicKeyHex;

  const { request } = createSignedRequest({ type: 1 }, privateKey, publicKeyHex);
  const res = await POST(request);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { type: 1 });
});

test('POST /api/interactions returns stateless modal for /requisition and /ceo-decision and /complete-requisition', async () => {
  const { privateKey, publicKeyHex } = generateDiscordKeyPair();
  process.env.DISCORD_PUBLIC_KEY = publicKeyHex;

  // /requisition
  {
    const { request } = createSignedRequest({
      type: 2,
      data: {
        name: 'requisition',
        options: [
          { name: 'office', type: 3, value: 'Head Office (DHK)' },
          { name: 'category', type: 3, value: 'IT & Hardware' },
          { name: 'department', type: 3, value: 'Reservation' }
        ]
      }
    }, privateKey, publicKeyHex);

    const res = await POST(request);
    assert.equal(res.status, 200);
    const json = await res.json();
    assert.equal(json.type, 9);
    assert.ok(json.data.custom_id.length <= 100);
    assert.deepEqual(decodeRequisitionCustomId(json.data.custom_id), {
      office: 'Head Office (DHK)',
      category: 'IT & Hardware',
      department: 'Reservation'
    });
    assert.equal(json.data.components.length, 4);
  }

  // /ceo-decision
  {
    const { request } = createSignedRequest({
      type: 2,
      data: {
        name: 'ceo-decision',
        options: [
          { name: 'decision', type: 3, value: 'On Hold' },
          { name: 'assigned_to', type: 3, value: 'Tanvir' }
        ]
      }
    }, privateKey, publicKeyHex);

    const res = await POST(request);
    const json = await res.json();
    assert.equal(json.type, 9);
    assert.deepEqual(decodeCeoCustomId(json.data.custom_id), {
      decision: 'On Hold',
      assignedTo: 'Tanvir'
    });
    assert.equal(json.data.components[1].components[0].required, true);
  }

  // /complete-requisition
  {
    const { request } = createSignedRequest({
      type: 2,
      data: { name: 'complete-requisition' }
    }, privateKey, publicKeyHex);

    const res = await POST(request);
    const json = await res.json();
    assert.equal(json.type, 9);
    assert.equal(json.data.custom_id, 'modal_complete');
  }
});

test('POST /api/interactions defers modal submit and posts Apps Script result to Discord webhook', async () => {
  const { privateKey, publicKeyHex } = generateDiscordKeyPair();
  process.env.DISCORD_PUBLIC_KEY = publicKeyHex;
  process.env.APPS_SCRIPT_URL = 'https://script.google.com/macros/s/fake/exec';
  process.env.BOT_API_SECRET = 'test-secret';

  const fetchCalls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    fetchCalls.push({ url, init });
    if (String(url).startsWith('https://script.google.com')) {
      return new Response(JSON.stringify({
        ok: true,
        reqId: 'REQ-2026-010',
        status: 'Pending',
        ceoApproval: 'Pending',
        item: 'Office Chair',
        office: 'Head Office (DHK)',
        category: 'Furniture & Admin',
        department: 'HR & Admin',
        reqBy: 'Monir',
        targetDate: '2026-12-05',
        budgetFormatted: '৳12,000'
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    return new Response(JSON.stringify({ id: 'msg_1' }), {
      status: 200,
      headers: { 'content-type': 'application/json' }
    });
  };

  try {
    const { request } = createSignedRequest({
      type: 5,
      application_id: 'app_123',
      token: 'tok_456',
      data: {
        custom_id: 'modal_req:0:3:3',
        components: [
          { type: 1, components: [{ type: 4, custom_id: 'item', value: 'Office Chair' }] },
          { type: 1, components: [{ type: 4, custom_id: 'reqBy', value: 'Monir' }] },
          { type: 1, components: [{ type: 4, custom_id: 'targetDate', value: '2026-12-05' }] },
          { type: 1, components: [{ type: 4, custom_id: 'budget', value: '12000' }] }
        ]
      }
    }, privateKey, publicKeyHex);

    const res = await POST(request);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { type: 5, data: { flags: 64 } });

    // Allow microtasks/async follow-up to complete
    await new Promise(resolve => setTimeout(resolve, 20));

    assert.equal(fetchCalls.length, 2);
    const appsBody = JSON.parse(fetchCalls[0].init.body);
    assert.equal(appsBody.action, 'submit');
    assert.equal(appsBody.office, 'Head Office (DHK)');
    assert.equal(appsBody.category, 'Furniture & Admin');
    assert.equal(appsBody.department, 'HR & Admin');
    assert.equal(appsBody.secret, 'test-secret');

    assert.equal(
      fetchCalls[1].url,
      'https://discord.com/api/v10/webhooks/app_123/tok_456/messages/@original'
    );
    assert.equal(fetchCalls[1].init.method, 'PATCH');
    const webhookBody = JSON.parse(fetchCalls[1].init.body);
    assert.equal(webhookBody.embeds[0].title, '✅ Requisition Submitted: REQ-2026-010');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

