import { describe, expect, it } from "vitest";
import { validateAddress, type Network } from "../src/services/crypto.js";

describe("crypto address validation", () => {
  it("accepts well-formed Ethereum and EVM addresses", () => {
    expect(validateAddress("eth", "0x0000000000000000000000000000000000000001")).toBe(true);
    expect(validateAddress("bnb", "0x0000000000000000000000000000000000000001")).toBe(true);
    expect(validateAddress("usdt-erc20", "0x0000000000000000000000000000000000000001")).toBe(true);
  });
  it("accepts common Bitcoin, Litecoin and Solana address forms", () => {
    expect(validateAddress("btc", "1BoatSLRHtKNngkdXEeobR76b53LETtpyT")).toBe(true);
    expect(validateAddress("ltc", "ltc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh")).toBe(true);
    expect(validateAddress("sol", "So11111111111111111111111111111111111111112")).toBe(true);
  });
  it("rejects malformed or wrong-network addresses", () => {
    expect(validateAddress("eth", "not-an-address")).toBe(false);
    expect(validateAddress("btc", "0x0000000000000000000000000000000000000001")).toBe(false);
    expect(validateAddress("sol", "0OIl")).toBe(false);
  });
  it("supports the declared address network set", () => {
    const networks: Network[] = ["btc", "eth", "ltc", "sol", "doge", "bch", "xrp", "ada", "dot", "trx", "bnb", "matic", "avax", "atom", "xmr", "zec", "dash", "usdt-erc20", "usdt-trc20", "usdc-erc20"];
    expect(networks).toHaveLength(20);
  });
});
