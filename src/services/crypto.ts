const TIMEOUT_MS = 10_000;
const COINGECKO = "https://api.coingecko.com/api/v3";
const USD_FX = "https://open.er-api.com/v6/latest/USD";
const BSC_USDT = "0x55d398326f99059fF775485246999027B3197955";

export const NETWORKS = [
  ["btc", "Bitcoin"], ["eth", "Ethereum"], ["ltc", "Litecoin"], ["sol", "Solana"],
  ["doge", "Dogecoin"], ["bch", "Bitcoin Cash"], ["xrp", "XRP"], ["ada", "Cardano"],
  ["dot", "Polkadot"], ["trx", "TRON"], ["bnb", "BNB Smart Chain"], ["matic", "Polygon"],
  ["avax", "Avalanche"], ["atom", "Cosmos"], ["xmr", "Monero"], ["zec", "Zcash"],
  ["dash", "Dash"], ["usdt-erc20", "USDT (ERC-20)"], ["usdt-trc20", "USDT (TRC-20)"],
  ["usdc-erc20", "USDC (ERC-20)"]
] as const;
export type Network = typeof NETWORKS[number][0];

const COINS: Record<string, string> = {
  btc: "bitcoin", bitcoin: "bitcoin", xbt: "bitcoin",
  eth: "ethereum", ethereum: "ethereum", ltc: "litecoin", litecoin: "litecoin",
  sol: "solana", solana: "solana", bnb: "binancecoin", doge: "dogecoin", dogecoin: "dogecoin",
  xrp: "ripple", ada: "cardano", dot: "polkadot", trx: "tron",
  matic: "matic-network", polygon: "matic-network", avax: "avalanche-2",
  atom: "cosmos", usdt: "tether", usdc: "usd-coin", link: "chainlink",
  uni: "uniswap", shib: "shiba-inu", ton: "the-open-network", near: "near",
  apt: "aptos", arb: "arbitrum", op: "optimism", pepe: "pepe"
};

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS), headers: { accept: "application/json", ...init?.headers } });
  if (!response.ok) throw new Error(response.status === 429 ? "The data provider is rate-limiting requests. Try again shortly." : `Crypto data provider returned HTTP ${response.status}.`);
  return await response.json() as T;
}

export function validateAddress(network: Network, address: string): boolean {
  const value = address.trim();
  if (value.length < 20 || value.length > 120 || /\s/.test(value)) return false;
  switch (network) {
    case "eth": case "bnb": case "matic": case "avax": case "usdt-erc20": case "usdc-erc20":
      return /^0x[a-fA-F0-9]{40}$/.test(value);
    case "sol": return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value);
    case "btc": return /^(bc1[ac-hj-np-z02-9]{11,71}|[13][a-km-zA-HJ-NP-Z1-9]{25,34})$/.test(value);
    case "ltc": return /^(ltc1[ac-hj-np-z02-9]{11,71}|[LM3][a-km-zA-HJ-NP-Z1-9]{25,34})$/.test(value);
    case "usdt-trc20": case "trx": return /^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(value);
    case "doge": return /^[D9A][1-9A-HJ-NP-Za-km-z]{25,34}$/.test(value);
    case "bch": return /^(bitcoincash:)?(q|p)[a-z0-9]{40,60}$/i.test(value);
    case "xrp": return /^r[1-9A-HJ-NP-Za-km-z]{24,34}$/.test(value);
    case "ada": return /^addr1[0-9a-z]{20,100}$/i.test(value);
    case "dot": return /^1[1-9A-HJ-NP-Za-km-z]{46,49}$/.test(value);
    case "atom": return /^cosmos1[0-9a-z]{38,60}$/.test(value);
    case "xmr": return /^[48][0-9AB][1-9A-HJ-NP-Za-km-z]{93,104}$/.test(value);
    case "zec": return /^(t1|t3)[a-zA-Z0-9]{33}$/.test(value);
    case "dash": return /^X[1-9A-HJ-NP-Za-km-z]{33}$/.test(value);
  }
}

export async function getCoinPrice(coin: string, currency = "usd"): Promise<{ id: string; price: number; currency: string }> {
  const id = COINS[coin.trim().toLowerCase()];
  const vs = currency.trim().toLowerCase();
  if (!id) throw new Error("Unknown coin. Try BTC, ETH, SOL, LTC, BNB, DOGE, XRP, ADA, USDT or USDC.");
  if (!/^[a-z]{3}$/.test(vs)) throw new Error("Enter a three-letter fiat currency code, such as USD, INR or EUR.");
  const data = await requestJson<Record<string, Record<string, number>>>(`${COINGECKO}/simple/price?ids=${encodeURIComponent(id)}&vs_currencies=${encodeURIComponent(vs)}`);
  const price = data[id]?.[vs];
  if (typeof price !== "number" || !Number.isFinite(price)) throw new Error("A price for that coin/currency is not currently available.");
  return { id, price, currency: vs.toUpperCase() };
}

export async function convertCurrency(amount: number, from: string, to: string): Promise<number> {
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1e15) throw new Error("Amount must be greater than zero and no more than 1 quadrillion.");
  const fromCode = from.trim().toLowerCase();
  const toCode = to.trim().toLowerCase();
  const fromCoin = COINS[fromCode];
  const toCoin = COINS[toCode];
  const fiatPattern = /^[a-z]{3}$/;
  if (!fromCoin && !fiatPattern.test(fromCode)) throw new Error("Unsupported source currency.");
  if (!toCoin && !fiatPattern.test(toCode)) throw new Error("Unsupported target currency.");
  const ids = [...new Set([fromCoin, toCoin].filter((v): v is string => Boolean(v)))];
  const data = ids.length ? await requestJson<Record<string, Record<string, number>>>(`${COINGECKO}/simple/price?ids=${ids.join(",")}&vs_currencies=usd`) : {};
  const fx = await requestJson<{ result?: string; rates?: Record<string, number> }>(USD_FX);
  if (!fx.rates || fx.result !== "success") throw new Error("Fiat exchange rates are temporarily unavailable.");
  const fromRate = fx.rates[fromCode.toUpperCase()];
  const toRate = fx.rates[toCode.toUpperCase()];
  const fromUsd = fromCoin ? data[fromCoin]?.usd : (typeof fromRate === "number" && fromRate > 0 ? 1 / fromRate : undefined);
  const toUsd = toCoin ? data[toCoin]?.usd : (typeof toRate === "number" && toRate > 0 ? 1 / toRate : undefined);
  if (typeof fromUsd !== "number" || !Number.isFinite(fromUsd) || typeof toUsd !== "number" || !Number.isFinite(toUsd) || toUsd <= 0) {
    throw new Error("One of those currency rates is not currently available.");
  }
  return amount * fromUsd / toUsd;
}

async function rpc(url: string, method: string, params: unknown[]): Promise<unknown> {
  const data = await requestJson<{ result?: unknown; error?: { message?: string } }>(url, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params })
  });
  if (data.error) throw new Error(data.error.message ?? "Blockchain RPC request failed.");
  return data.result;
}

export async function getAddressBalance(kind: "eth" | "ltc" | "sol" | "usdt-bep20", address: string): Promise<{ amount: number; symbol: string }> {
  if (kind === "eth") {
    if (!validateAddress("eth", address)) throw new Error("That does not look like a valid Ethereum address.");
    const raw = await rpc("https://ethereum-rpc.publicnode.com", "eth_getBalance", [address, "latest"]);
    return { amount: Number(BigInt(String(raw))) / 1e18, symbol: "ETH" };
  }
  if (kind === "usdt-bep20") {
    if (!validateAddress("bnb", address)) throw new Error("That does not look like a valid BNB Smart Chain address.");
    const data = "0x70a08231" + address.slice(2).toLowerCase().padStart(64, "0");
    const raw = await rpc("https://bsc-rpc.publicnode.com", "eth_call", [{ to: BSC_USDT, data }, "latest"]);
    return { amount: Number(BigInt(String(raw))) / 1e18, symbol: "USDT" };
  }
  if (kind === "sol") {
    if (!validateAddress("sol", address)) throw new Error("That does not look like a valid Solana address.");
    const raw = await rpc("https://solana-rpc.publicnode.com", "getBalance", [address, { commitment: "confirmed" }]) as { value?: number } | null;
    if (typeof raw?.value !== "number") throw new Error("Solana RPC returned an invalid balance.");
    return { amount: raw.value / 1e9, symbol: "SOL" };
  }
  if (!validateAddress("ltc", address)) throw new Error("That does not look like a valid Litecoin address.");
  const raw = await requestJson<{ chain_stats?: { funded_txo_sum?: number; spent_txo_sum?: number } }>(`https://litecoinspace.org/api/address/${encodeURIComponent(address)}`);
  const stats = raw.chain_stats;
  if (!stats || typeof stats.funded_txo_sum !== "number" || typeof stats.spent_txo_sum !== "number") throw new Error("Litecoin explorer returned an invalid balance.");
  return { amount: (stats.funded_txo_sum - stats.spent_txo_sum) / 1e8, symbol: "LTC" };
}

export async function getTransaction(kind: "btc" | "eth" | "ltc" | "sol" | "usdt-bep20", hash: string): Promise<{ title: string; description: string; url: string }> {
  if (kind === "btc") {
    if (!/^[a-fA-F0-9]{64}$/.test(hash)) throw new Error("Bitcoin TXID must be 64 hexadecimal characters.");
    const tx = await requestJson<{ status?: { confirmed?: boolean }; fee?: number; vin?: unknown[]; vout?: unknown[] }>(`https://mempool.space/api/tx/${hash}`);
    return { title: "Bitcoin transaction", description: `Status: ${tx.status?.confirmed ? "Confirmed" : "Unconfirmed"}\nInputs: ${tx.vin?.length ?? "—"} · Outputs: ${tx.vout?.length ?? "—"}\nFee: ${typeof tx.fee === "number" ? (tx.fee / 1e8).toFixed(8) + " BTC" : "—"}`, url: `https://mempool.space/tx/${hash}` };
  }
  if (kind === "ltc") {
    if (!/^[a-fA-F0-9]{64}$/.test(hash)) throw new Error("Litecoin TXID must be 64 hexadecimal characters.");
    const tx = await requestJson<{ status?: { confirmed?: boolean }; fee?: number; vin?: unknown[]; vout?: unknown[] }>(`https://litecoinspace.org/api/tx/${hash}`);
    return { title: "Litecoin transaction", description: `Status: ${tx.status?.confirmed ? "Confirmed" : "Unconfirmed"}\nInputs: ${tx.vin?.length ?? "—"} · Outputs: ${tx.vout?.length ?? "—"}\nFee: ${typeof tx.fee === "number" ? (tx.fee / 1e8).toFixed(8) + " LTC" : "—"}`, url: `https://litecoinspace.org/tx/${hash}` };
  }
  if (kind === "sol") {
    if (hash.length < 80 || hash.length > 100 || !/^[1-9A-HJ-NP-Za-km-z]+$/.test(hash)) throw new Error("That does not look like a valid Solana transaction signature.");
    const status = await rpc("https://solana-rpc.publicnode.com", "getSignatureStatuses", [[hash], { searchTransactionHistory: true }]) as { value?: Array<{ confirmationStatus?: string; err?: unknown } | null> } | null;
    const item = status?.value?.[0];
    if (!item) throw new Error("Transaction not found on Solana.");
    return { title: "Solana transaction", description: `Status: ${item.err ? "Failed" : item.confirmationStatus ?? "Processed"}`, url: `https://explorer.solana.com/tx/${hash}` };
  }
  if (!/^0x[a-fA-F0-9]{64}$/.test(hash)) throw new Error("Transaction hash must be 0x followed by 64 hexadecimal characters.");
  const endpoint = kind === "eth" ? "https://ethereum-rpc.publicnode.com" : "https://bsc-rpc.publicnode.com";
  const tx = await rpc(endpoint, "eth_getTransactionByHash", [hash]) as { from?: string; to?: string | null; value?: string; blockNumber?: string | null } | null;
  if (!tx) throw new Error("Transaction not found on this network.");
  const receipt = await rpc(endpoint, "eth_getTransactionReceipt", [hash]) as { status?: string } | null;
  return { title: kind === "eth" ? "Ethereum transaction" : "BSC transaction (USDT BEP-20 supported)", description: `Status: ${receipt?.status === "0x1" ? "Success" : receipt?.status === "0x0" ? "Failed" : "Pending"}\nFrom: ${tx.from ?? "—"}\nTo: ${tx.to ?? "Contract creation"}\nNative value: ${tx.value ? (Number(BigInt(tx.value)) / 1e18).toFixed(8) : "0"} ${kind === "eth" ? "ETH" : "BNB"}\nBlock: ${tx.blockNumber ? BigInt(tx.blockNumber).toString() : "Pending"}`, url: `${kind === "eth" ? "https://etherscan.io" : "https://bscscan.com"}/tx/${hash}` };
}
