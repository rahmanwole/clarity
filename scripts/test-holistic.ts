import assert from 'node:assert/strict';
import seed from '../src/data/seedStatements.json';
import { INITIAL_WALLETS, fetchSolanaWallet, fetchSolUsdPrice } from '../src/services/solana';
import { analyzeFinances, isSelfTransfer } from '../src/engine/analytics';
import { executeAITool } from '../src/engine/aiTools';
import { askClarityAI, ChatTurn } from '../src/services/gemini';
import { classifyChatIntent, rankRecommendationsWithDecisions } from '../src/services/decisions';
import { CryptoWallet } from '../src/types/finance';

const txs = seed.transactions as any[];
const API_KEY = process.env.EXPO_PUBLIC_GEMINI_API_KEY || process.env.GEMINI_API_KEY || '';
if (API_KEY) {
  process.env.EXPO_PUBLIC_GEMINI_API_KEY = API_KEY;
}

async function main() {
  console.log('1. Testing Analytics, Self-Transfer Exclusion & Adaptive Waypoints...');
  const snap = analyzeFinances(txs, INITIAL_WALLETS, 1580, 'NGN');
  assert.ok(txs.length >= 20, `Expected >=20 demo txs, got ${txs.length}`);
  assert.ok(snap.insights.length >= 4, 'Expected at least 4 contextual insights');
  assert.equal(snap.waypoints.length, 3, 'Expected 3 adaptive waypoints');
  for (const wp of snap.waypoints) {
    assert.ok(wp.targetAmountNgn > 0, `Waypoint ${wp.title} must have positive target`);
  }
  const selfCount = txs.filter(isSelfTransfer).length;
  assert.ok(selfCount >= 2, 'Expected internal self-transfers to be detected');
  console.log(`   ✓ ${txs.length} demo txs, ${selfCount} self-transfers excluded, ${snap.waypoints.length} adaptive waypoints OK`);

  console.log('2. Testing Cross-Account Person Resolution (Name + Surname)...');
  const alex = executeAITool('find_person', { name: 'Alex' }, txs, INITIAL_WALLETS, 1580);
  assert.equal(alex.distinctPeopleFound, 1, 'Alex Rivera / Rivera Alex should cluster into 1 person');
  assert.equal(alex.people[0].totalSentNgn, 55000, 'Alex all-time sent should be ₦55,000');
  assert.equal(alex.people[0].sentCount, 3, 'Alex all-time count should be 3');

  const sam = executeAITool('find_person', { name: 'Sam' }, txs, INITIAL_WALLETS, 1580);
  assert.equal(sam.distinctPeopleFound, 1, 'Sam Okafor should cluster into 1 person');
  assert.equal(sam.people[0].totalSentNgn, 35000, 'Sam all-time sent should be ₦35,000');
  console.log('   ✓ Alex Rivera (₦55,000 / 3x cross-account) & Sam Okafor (₦35,000 / 2x) OK');

  console.log('3. Testing Solana Error Cache Preservation...');
  const price = await fetchSolUsdPrice();
  assert.ok(price > 0, `Expected valid SOL price, got ${price}`);
  const sampleWallet: CryptoWallet = {
    address: 'InvalidAddressThatFailsRPC111111111111111',
    label: 'Test Wallet',
    network: 'solana',
    solBalance: 1.25,
    tokens: [],
    totalUsd: 200,
    recentTxCount: 0,
    lastUpdated: null,
  };
  const preserved = await fetchSolanaWallet(sampleWallet, price);
  assert.equal(preserved.solBalance, sampleWallet.solBalance, 'Cached SOL must NOT wipe to 0 on error');
  assert.ok(Boolean(preserved.error), 'Error message should be set on failed sync');
  console.log('   ✓ Solana RPC error cache preservation OK');

  if (!API_KEY) {
    console.log('\n4–5. Skipping live Gemini API suites (set EXPO_PUBLIC_GEMINI_API_KEY to run).');
    console.log('\nCORE SUITES PASSED.');
    return;
  }

  console.log('4. Testing Gemini Decisions API (Ranking + Chat Intent)...');
  const ranked = await rankRecommendationsWithDecisions(snap);
  assert.ok(ranked && ranked.rankedIds.length === snap.insights.length, 'Decisions API should rank all insights');
  const intent = await classifyChatIntent('What about just last month?', 'How much did I send to Alex?');
  assert.ok(intent && intent.isFollowUp === true, 'Decisions API should detect follow-up context');
  console.log(`   ✓ Decisions ranking OK (top=${ranked.rankedIds[0]}, health=${ranked.calibratedHealth}), follow-up detection OK`);

  console.log('5. Testing Multi-Turn Gemini Chat with Function Calling...');
  const history: ChatTurn[] = [];
  const q1 = 'How much have I sent to Alex across all accounts?';
  const a1 = await askClarityAI({
    question: q1,
    history,
    transactions: txs,
    wallets: INITIAL_WALLETS,
    snapshot: snap,
    currency: 'NGN',
    ngnPerUsd: 1580,
    language: 'en',
    customApiKey: API_KEY,
  });
  assert.ok(a1.text.includes('55,000'), `Expected 55,000 in reply, got: ${a1.text}`);
  history.push({ role: 'user', text: q1 }, { role: 'model', text: a1.text });

  const q2 = 'What about just in November 2026?';
  const a2 = await askClarityAI({
    question: q2,
    history,
    transactions: txs,
    wallets: INITIAL_WALLETS,
    snapshot: snap,
    currency: 'NGN',
    ngnPerUsd: 1580,
    language: 'en',
    customApiKey: API_KEY,
  });
  assert.ok(a2.text.includes('37,000'), `Expected 37,000 in follow-up reply, got: ${a2.text}`);
  console.log('   ✓ Multi-turn Chat (₦55,000 → follow-up ₦37,000) OK');

  console.log('\nALL 5 HOLISTIC SUITES PASSED.');
}

main().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
