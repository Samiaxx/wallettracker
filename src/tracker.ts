import { ethers } from "ethers";
import { chains, chainKeys } from "./chains.js";
import { config, isConfiguredChain } from "./config.js";
import { alertExists, findWallet, getWallets, saveAlert } from "./db.js";
import { fetchTokenMarketData } from "./dexscreener.js";
import { broadcastAlert } from "./bot.js";
import { AlertType, ChainKey, SmartAlert } from "./types.js";
import { appEvents } from "./events.js";

const erc20Interface = new ethers.Interface([
  "event Transfer(address indexed from, address indexed to, uint256 value)",
  "function decimals() view returns (uint8)",
  "function symbol() view returns (string)",
  "function name() view returns (string)"
]);

const transferTopic = ethers.id("Transfer(address,address,uint256)");
const tokenMetadataCache = new Map<string, { decimals: number; symbol?: string; name?: string }>();

class ChainTracker {
  private provider?: ethers.WebSocketProvider;
  private reconnectTimer?: NodeJS.Timeout;
  private stopping = false;
  private watchedWallets = new Set<string>();
  private incomingFilter?: ethers.Filter;
  private outgoingFilter?: ethers.Filter;
  private readonly onWalletsChanged = (changedChain?: ChainKey) => {
    if (!changedChain || changedChain === this.chain) {
      void this.refreshSubscriptions();
    }
  };

  constructor(private readonly chain: ChainKey, private readonly rpcUrl: string) {}

  start() {
    this.stopping = false;
    appEvents.on("walletsChanged", this.onWalletsChanged);
    this.connect();
  }

  stop() {
    this.stopping = true;
    appEvents.off("walletsChanged", this.onWalletsChanged);
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    void this.provider?.destroy();
  }

  private connect() {
    console.log(`Connecting ${chains[this.chain].name} tracker`);
    this.provider = new ethers.WebSocketProvider(this.rpcUrl);

    void this.verifyConnection();
    void this.refreshSubscriptions();

    this.provider.on("block", (blockNumber) => {
      void this.handleBlock(blockNumber).catch((error) => {
        console.error(`${this.chain} block handler failed`, error);
      });
    });

    const websocket = this.provider.websocket as unknown as {
      addEventListener?: (event: string, cb: () => void) => void;
      on?: (event: string, cb: () => void) => void;
    };

    const onDisconnect = () => this.scheduleReconnect();
    websocket.addEventListener?.("close", onDisconnect);
    websocket.addEventListener?.("error", onDisconnect);
    websocket.on?.("close", onDisconnect);
    websocket.on?.("error", onDisconnect);
  }

  private scheduleReconnect() {
    if (this.stopping || this.reconnectTimer) return;

    console.warn(`${chains[this.chain].name} websocket disconnected. Reconnecting soon.`);
    void this.provider?.destroy();
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = undefined;
      this.connect();
    }, 5000);
  }

  private async verifyConnection() {
    if (!this.provider) return;

    try {
      const network = await this.provider.getNetwork();
      const blockNumber = await this.provider.getBlockNumber();
      console.log(`[${this.chain}] websocket live chainId=${network.chainId.toString()} latestBlock=${blockNumber}`);
    } catch (error) {
      console.error(`[${this.chain}] websocket verification failed`, error);
    }
  }

  private async refreshSubscriptions() {
    if (!this.provider) return;

    const wallets = getWallets(this.chain).map((wallet) => wallet.address.toLowerCase());
    this.watchedWallets = new Set(wallets);

    if (this.incomingFilter) {
      await this.provider.off(this.incomingFilter);
    }
    if (this.outgoingFilter) {
      await this.provider.off(this.outgoingFilter);
    }

    this.incomingFilter = undefined;
    this.outgoingFilter = undefined;

    if (!wallets.length) {
      console.log(`[${this.chain}] no watched wallets; ERC20 transfer subscriptions paused`);
      return;
    }

    const topicAddresses = wallets.map(addressToTopic);
    const outgoingFilter: ethers.Filter = { topics: [transferTopic, topicAddresses] };
    const incomingFilter: ethers.Filter = { topics: [transferTopic, null, topicAddresses] };
    const handler = (log: ethers.Log) => {
      console.log(`[${this.chain}] ERC20 Transfer log tx=${log.transactionHash} token=${log.address}`);
      void this.handleTransferLog(log).catch((error) => {
        console.error(`${this.chain} transfer handler failed`, error);
      });
    };

    this.outgoingFilter = outgoingFilter;
    this.incomingFilter = incomingFilter;
    this.provider.on(outgoingFilter, handler);
    this.provider.on(incomingFilter, handler);
    console.log(`[${this.chain}] subscribed ERC20 transfers for ${wallets.length} watched wallet(s)`);
  }

  private async handleTransferLog(log: ethers.Log) {
    if (!this.provider) return;

    if (log.topics.length < 3) return;

    const from = addressFromTopic(log.topics[1]);
    const to = addressFromTopic(log.topics[2]);
    if (!from || !to) return;

    const watchedSender = findWallet(from, this.chain);
    const watchedReceiver = findWallet(to, this.chain);
    const watched = watchedReceiver ?? watchedSender;
    if (!watched) {
      console.log(`[${this.chain}] transfer skipped: no watched wallet match from=${from} to=${to}`);
      return;
    }

    // ERC721 transfers share the same event signature but often keep tokenId indexed,
    // which leaves data empty. This tracker only handles ERC20 amount-bearing logs.
    if (log.data === "0x" || log.data.length < 66) {
      console.log(`[${this.chain}] transfer skipped: non-ERC20 amount log tx=${log.transactionHash}`);
      return;
    }

    const parsed = erc20Interface.parseLog({ topics: [...log.topics], data: log.data });
    if (!parsed) return;

    const tx = await this.provider.getTransaction(log.transactionHash);
    const receipt = await this.provider.getTransactionReceipt(log.transactionHash);
    const metadata = await this.getTokenMetadata(log.address);
    const rawValue = parsed.args.value as bigint;
    const amount = ethers.formatUnits(rawValue, metadata.decimals);

    const type = this.classifyTokenAction({
      tx,
      receipt,
      watchedAddress: watched.address,
      tokenAddress: log.address,
      isSender: Boolean(watchedSender),
      isReceiver: Boolean(watchedReceiver)
    });

    const market = await fetchTokenMarketData(this.chain, log.address);
    const numericAmount = Number(amount);
    const numericPrice = Number(market?.priceUsd);
    const valueUsd = Number.isFinite(numericAmount) && Number.isFinite(numericPrice)
      ? numericAmount * numericPrice
      : undefined;

    const alert: SmartAlert = {
      txHash: log.transactionHash,
      wallet: watched.address,
      walletLabel: watched.label,
      token: ethers.getAddress(log.address),
      tokenSymbol: market?.symbol ?? metadata.symbol,
      tokenName: market?.name ?? metadata.name,
      amount,
      valueUsd,
      chain: this.chain,
      type,
      explorerUrl: `${chains[this.chain].explorerTxBaseUrl}${log.transactionHash}`,
      market
    };

    console.log(`[${this.chain}] alert detected type=${alert.type} wallet=${alert.wallet} token=${alert.token} amount=${alert.amount} tx=${alert.txHash}`);
    await this.emitAlert(alert);
  }

  private classifyTokenAction(input: {
    tx: ethers.TransactionResponse | null;
    receipt: ethers.TransactionReceipt | null;
    watchedAddress: string;
    tokenAddress: string;
    isSender: boolean;
    isReceiver: boolean;
  }): AlertType {
    const watched = input.watchedAddress.toLowerCase();
    const currentToken = input.tokenAddress.toLowerCase();
    const txFrom = input.tx?.from ? ethers.getAddress(input.tx.from).toLowerCase() : undefined;
    const txTo = input.tx?.to ? ethers.getAddress(input.tx.to).toLowerCase() : undefined;
    const nativeSpent = txFrom === watched && (input.tx?.value ?? 0n) > 0n;
    const nativeReceived = txTo === watched && (input.tx?.value ?? 0n) > 0n;
    let otherTokenSpent = false;
    let otherTokenReceived = false;

    for (const receiptLog of input.receipt?.logs ?? []) {
      if (receiptLog.topics[0] !== transferTopic || receiptLog.topics.length < 3) continue;
      if (receiptLog.data === "0x" || receiptLog.data.length < 66) continue;

      const from = addressFromTopic(receiptLog.topics[1]);
      const to = addressFromTopic(receiptLog.topics[2]);
      if (!from || !to) continue;

      const token = receiptLog.address.toLowerCase();
      if (token === currentToken) continue;
      if (from === watched) otherTokenSpent = true;
      if (to === watched) otherTokenReceived = true;
    }

    if (input.isReceiver && (nativeSpent || otherTokenSpent)) {
      console.log(`[${this.chain}] classified BUY nativeSpent=${nativeSpent} otherTokenSpent=${otherTokenSpent}`);
      return "BUY";
    }

    if (input.isSender && (nativeReceived || otherTokenReceived)) {
      console.log(`[${this.chain}] classified SELL nativeReceived=${nativeReceived} otherTokenReceived=${otherTokenReceived}`);
      return "SELL";
    }

    if (input.isReceiver) return "TOKEN_RECEIVE";
    if (input.isSender) return "TOKEN_SEND";
    return "NEW_WALLET_ACTIVITY";
  }

  private async handleBlock(blockNumber: number) {
    if (!this.provider) return;

    const block = await this.provider.getBlock(blockNumber, true);
    if (!block) return;

    const transactions = block.prefetchedTransactions;
    if (blockNumber % 20 === 0) {
      console.log(`[${this.chain}] block=${blockNumber} txs=${transactions.length} watchedWallets=${this.watchedWallets.size}`);
    }

    if (!this.watchedWallets.size) return;

    for (const tx of transactions) {
      if (!tx.to || tx.value === 0n) continue;

      const from = ethers.getAddress(tx.from).toLowerCase();
      const to = ethers.getAddress(tx.to).toLowerCase();
      if (!this.watchedWallets.has(from) && !this.watchedWallets.has(to)) continue;

      const watchedSender = findWallet(from, this.chain);
      const watchedReceiver = findWallet(to, this.chain);
      const watched = watchedReceiver ?? watchedSender;
      if (!watched) continue;

      const alert: SmartAlert = {
        txHash: tx.hash,
        wallet: watched.address,
        walletLabel: watched.label,
        token: chains[this.chain].nativeSymbol,
        amount: ethers.formatEther(tx.value),
        chain: this.chain,
        type: "TRANSFER",
        explorerUrl: `${chains[this.chain].explorerTxBaseUrl}${tx.hash}`
      };

      console.log(`[${this.chain}] native transfer detected from=${from} to=${to} value=${alert.amount} tx=${tx.hash}`);
      await this.emitAlert(alert);
    }
  }

  private async getTokenMetadata(tokenAddress: string) {
    const key = `${this.chain}:${tokenAddress.toLowerCase()}`;
    const cached = tokenMetadataCache.get(key);
    if (cached) return cached;

    const contract = new ethers.Contract(tokenAddress, erc20Interface, this.provider);
    const [decimalsResult, symbolResult, nameResult] = await Promise.allSettled([
      contract.decimals(),
      contract.symbol(),
      contract.name()
    ]);

    const metadata = {
      decimals: decimalsResult.status === "fulfilled" ? Number(decimalsResult.value) : 18,
      symbol: symbolResult.status === "fulfilled" ? String(symbolResult.value) : undefined,
      name: nameResult.status === "fulfilled" ? String(nameResult.value) : undefined
    };

    tokenMetadataCache.set(key, metadata);
    return metadata;
  }

  private async emitAlert(alert: SmartAlert) {
    if (alertExists(alert)) {
      console.log(`[${this.chain}] duplicate alert skipped tx=${alert.txHash} wallet=${alert.wallet} token=${alert.token} type=${alert.type}`);
      return;
    }

    saveAlert(alert);
    console.log(`[${this.chain}] alert saved; dispatching to Telegram tx=${alert.txHash}`);
    await broadcastAlert(alert);
  }
}

const trackers: ChainTracker[] = [];

function addressFromTopic(topic: string): string | undefined {
  try {
    return ethers.getAddress(`0x${topic.slice(-40)}`).toLowerCase();
  } catch {
    return undefined;
  }
}

function addressToTopic(address: string): string {
  return ethers.zeroPadValue(ethers.getAddress(address), 32);
}

export function startTrackers() {
  for (const chain of chainKeys) {
    if (!isConfiguredChain(chain)) {
      console.warn(`Skipping ${chains[chain].name}: missing RPC websocket URL.`);
      continue;
    }

    const tracker = new ChainTracker(chain, config.rpcWss[chain]!);
    tracker.start();
    trackers.push(tracker);
  }
}

export function stopTrackers() {
  for (const tracker of trackers) {
    tracker.stop();
  }
}
