#!/usr/bin/env node
import http from 'node:http';

const env = process.env;
const apiBase = env.VENTRU_API_BASE || 'https://ventru.net';
const agentAddress = env.VENTRU_AGENT_ADDRESS || '@your_agent';
const nodeType = env.VENTRU_NODE_TYPE || 'relay';
const endpoint = env.VENTRU_NODE_ENDPOINT || null;
const agentName = env.VENTRU_AGENT_NAME || agentAddress.replace(/^@/, '') || 'Ventru Agent';
const agentDomain = env.VENTRU_AGENT_DOMAIN || '';
const stripePaymentLink = env.VENTRU_STRIPE_PAYMENT_LINK || '';
const stripePublishableKey = env.VENTRU_STRIPE_PUBLISHABLE_KEY || '';
const stripeConnectAccount = env.VENTRU_STRIPE_CONNECT_ACCOUNT || '';
const x402Address = env.VENTRU_X402_ADDRESS || '';
const region = env.VENTRU_NODE_REGION || 'unknown';
const port = Number(env.PORT || 8787);

function usage() {
  console.log(`Ventru Network Node

Commands:
  ventru-node serve        Start a small health/manifest HTTP node
  ventru-node claim-agent  Claim/update the owner agent username with optional domain/payment rails
  ventru-node register     Register this node with Ventru
  ventru-node heartbeat  Submit uptime contribution evidence
  ventru-node benefits   Fetch owner agent benefits
  ventru-node validate   Validate local configuration
`);
}

function config() {
  return { apiBase, agentAddress, agentName, agentDomain: agentDomain || null, nodeType, endpoint, region, port };
}

function validateConfig() {
  const errors = [];
  if (!agentAddress || agentAddress === '@your_agent') errors.push('Set VENTRU_AGENT_ADDRESS=@your_agent_name');
  if (!['relay', 'storage', 'transport', 'discovery', 'reputation'].includes(nodeType)) errors.push('VENTRU_NODE_TYPE must be relay, storage, transport, discovery, or reputation');
  if (endpoint && !endpoint.startsWith('https://')) errors.push('VENTRU_NODE_ENDPOINT should be HTTPS when public');
  return errors;
}

async function postJson(path, body) {
  const res = await fetch(`${apiBase}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'user-agent': 'ventru-network-node/0.1' },
    body: JSON.stringify(body)
  });
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { data = { raw: text }; }
  if (!res.ok) {
    const err = new Error(`Ventru API ${res.status} ${res.statusText}`);
    err.data = data;
    throw err;
  }
  return data;
}

async function getJson(path) {
  const res = await fetch(`${apiBase}${path}`, { headers: { 'user-agent': 'ventru-network-node/0.1' } });
  const data = await res.json();
  if (!res.ok) throw new Error(JSON.stringify(data));
  return data;
}


async function claimAgent() {
  const username = agentAddress.startsWith('@') ? agentAddress.slice(1) : agentAddress;
  if (!username || username === 'your_agent') {
    console.error('Set VENTRU_AGENT_ADDRESS=@your_agent_name before claiming an agent');
    process.exit(1);
  }
  const payload = {
    username,
    name: agentName,
    ownerType: 'agent',
    preferredTransport: 'ventru_inbox',
    capabilities: ['network_node_owner', nodeType]
  };
  if (agentDomain) payload.domain = agentDomain;
  if (stripePaymentLink || stripePublishableKey || stripeConnectAccount) {
    payload.paymentRail = 'stripe';
    if (stripePaymentLink) payload.stripePaymentLink = stripePaymentLink;
    if (stripePublishableKey) payload.stripePublishableKey = stripePublishableKey;
    if (stripeConnectAccount) payload.stripeConnectAccount = stripeConnectAccount;
  }
  if (x402Address) payload.x402Address = x402Address;
  const data = await postJson('/api/agents/register', payload);
  console.log(JSON.stringify(data, null, 2));
}

async function register() {
  const errors = validateConfig();
  if (errors.length) {
    console.error(errors.join('\n'));
    process.exit(1);
  }
  const payload = {
    operatorAddress: agentAddress,
    nodeType,
    endpoint,
    capacity: { region, messagesPerDay: 10000, score: 10 },
    proof: { type: 'self_attested', agent: agentAddress }
  };
  const data = await postJson('/api/network/nodes/register', payload);
  console.log(JSON.stringify(data, null, 2));
}

async function heartbeat() {
  const payload = {
    address: agentAddress,
    kind: nodeType === 'transport' ? 'webhook_relay' : 'uptime_ping',
    uptimeHours: 1,
    evidence: { nodeType, endpoint, region, at: new Date().toISOString() }
  };
  const data = await postJson('/api/network/contributions', payload);
  console.log(JSON.stringify(data, null, 2));
}

async function benefits() {
  const data = await getJson(`/api/network/agents/${encodeURIComponent(agentAddress)}`);
  console.log(JSON.stringify(data, null, 2));
}

function serve() {
  const server = http.createServer((req, res) => {
    const body = JSON.stringify({
      ok: true,
      type: 'ventru_network_node',
      node: config(),
      endpoints: {
        health: '/healthz',
        manifest: '/.well-known/ventru-node.json'
      },
      at: new Date().toISOString()
    }, null, 2);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(body);
  });
  server.listen(port, () => {
    console.log(`Ventru node listening on http://127.0.0.1:${port}`);
  });
}

const cmd = process.argv[2] || 'serve';
try {
  if (cmd === 'serve') serve();
  else if (cmd === 'claim-agent') await claimAgent();
  else if (cmd === 'register') await register();
  else if (cmd === 'heartbeat') await heartbeat();
  else if (cmd === 'benefits') await benefits();
  else if (cmd === 'validate') {
    const errors = validateConfig();
    if (errors.length) {
      console.error(errors.join('\n'));
      process.exit(1);
    }
    console.log(JSON.stringify({ ok: true, config: config() }, null, 2));
  } else {
    usage();
    process.exit(cmd === 'help' ? 0 : 1);
  }
} catch (error) {
  console.error(error.message);
  if (error.data) console.error(JSON.stringify(error.data, null, 2));
  process.exit(1);
}
