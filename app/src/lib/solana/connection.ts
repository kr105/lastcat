/**
 * Singleton Solana `Connection` used by every store and subscription.
 *
 * Exposing a single instance matters because @solana/web3.js opens a
 * WebSocket lazily on the first `onAccountChange`/`onLogs` call and
 * reuses it for every subsequent subscription on the same connection.
 * If stores created their own connections we'd end up with multiple
 * WS pipes to Helius and quadruple the cost of the live feed.
 */

import { Connection } from '@solana/web3.js';
import { CLUSTER, RPC_URL, WS_URL } from './constants';
import { makeResilientFetch } from './rpcFetch';

let _conn: Connection | null = null;

export function getConnection(): Connection {
	if (_conn) return _conn;
	_conn = new Connection(RPC_URL, {
		commitment: 'confirmed',
		wsEndpoint: WS_URL,
		// Longer confirmation tolerance — devnet RPCs can be flaky.
		confirmTransactionInitialTimeout: 60_000,
		// Wrap fetch with retry + (on devnet) public-devnet fallback so
		// transient 5xx bursts from Helius don't surface as "Connection
		// problem" in the UI. WS subscriptions use a separate transport
		// and aren't affected — web3.js manages that reconnect itself.
		fetch: makeResilientFetch(RPC_URL, CLUSTER === 'devnet' ? 'devnet' : 'mainnet')
	});
	return _conn;
}
