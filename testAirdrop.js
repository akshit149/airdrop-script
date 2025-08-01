const { ethers } = require("ethers");
const fs = require("fs");

const CONFIG = {
  wsProviderURL: "wss://socket-testnet.qubetics.work",
  privateKey: "",
  contractAddress: "0xD4891E1792eFC4f55dE01637E8B51C6eF8b76372",
  csvFilePath: "./addresses.csv",
  abiFilePath: "./abi.json",
  BATCH_SIZE: 70,
  GAS_BUFFER: 120,
  BATCH_DELAY: 1200,
  startIndex: 0,
  endIndex: 28000,
};

// Load ABI
const loadABI = (path) => {
  try {
    const content = fs.readFileSync(path, "utf8");
    return JSON.parse(content);
  } catch (error) {
    throw new Error(`Failed to load ABI: ${error.message}`);
  }
};

// Parse CSV and return a subset of addresses and amounts between startIndex and endIndex
const parseCSV = (filePath, startIndex, endIndex) => {
  const content = fs.readFileSync(filePath, "utf8");
  const lines = content.trim().split("\n");
  const headers = lines[0].split(",").map((s) => s.trim().toLowerCase());
  const addressIndex = headers.indexOf("address");
  const amountIndex = headers.indexOf("amount");

  const addressMap = new Map();
  let invalid = 0;
  console.log(`Processing lines from ${startIndex + 1} to ${endIndex + 1}...`);

  // Process only the subset of lines between startIndex and endIndex
  const linesToProcess = lines.slice(startIndex + 1, endIndex + 2); // +1 to skip header, +1 for inclusive

  linesToProcess.forEach((line, index) => {
    const columns = line.split(",").map((s) => s.trim());

    if (columns.length <= Math.max(addressIndex, amountIndex)) {
      console.log(`Skipping invalid entry at line ${index + 2}: ${line}`);
      invalid++;
      return;
    }

    const address = columns[addressIndex];
    const amount = columns[amountIndex];

    if (!address || !amount || !ethers.isAddress(address)) {
      console.log(`Skipping invalid entry at line ${index + 2}: ${line}`);
      invalid++;
      return;
    }

    const key = address.toLowerCase();
    const onePercentAmount = ethers.parseEther(amount);

    addressMap.set(key, { address, amount: onePercentAmount });
  });

  const addresses = Array.from(addressMap.values()).map((v) => v.address);
  const amounts = Array.from(addressMap.values()).map((v) => v.amount);

  console.log(`Parsed ${addresses.length} addresses`);
  if (invalid > 0) console.log(`Skipped ${invalid} invalid entries`);

  return { addresses, amounts };
};

// Send batch
const sendBatch = async (
  contract,
  addresses,
  amounts,
  batchNum,
  totalBatches
) => {
  console.log(
    `\nBatch ${batchNum}/${totalBatches}: Processing ${addresses.length} addresses...`
  );

  try {
    const gasEstimate = await contract.setAirdrops.estimateGas(
      addresses,
      amounts
    );
    const gasLimit = (gasEstimate * BigInt(CONFIG.GAS_BUFFER)) / 100n;

    console.log(`Gas estimate: ${gasEstimate}, limit: ${gasLimit}`);

    const tx = await contract.setAirdrops(addresses, amounts, {
      gasLimit,
    });
    console.log(`Transaction hash: ${tx.hash}`);

    const receipt = await tx.wait();
    console.log(`Confirmed in block ${receipt.blockNumber}`);
    console.log(`Gas used: ${receipt.gasUsed}/${gasLimit}`);

    let success = 0;
    let failed = 0;
    const failedAddresses = [];

    receipt.logs.forEach((log) => {
      try {
        const parsed = contract.interface.parseLog(log);
        if (parsed.name === "NativeTokenSent") {
          success++;
        } else if (parsed.name === "FailedTransfer") {
          failed++;
          failedAddresses.push(parsed.args.recipient);
        }
      } catch (e) {
        // Ignore parsing errors
      }
    });

    console.log(`Results: ${success} successful, ${failed} failed`);

    if (failedAddresses.length > 0) {
      console.log("Failed addresses:", failedAddresses.join(", "));
    }

    return { success, failed, skipped: 0, failedAddresses };
  } catch (error) {
    console.error(`Batch ${batchNum} transaction failed: ${error.message}`);
    return {
      success: 0,
      failed: addresses.length,
      skipped: 0,
      failedAddresses: addresses,
    };
  }
};

// Process batches with the start and end index for CSV file range
const processBatches = async (contract, addresses, amounts) => {
  const totalBatches = Math.ceil(addresses.length / CONFIG.BATCH_SIZE);

  let totalSuccess = 0;
  let totalFailed = 0;
  const allFailed = [];

  console.log(`Processing ${totalBatches} batches between indices...`);

  for (let i = 0; i < totalBatches; i++) {
    const start = i * CONFIG.BATCH_SIZE;
    const end = Math.min(start + CONFIG.BATCH_SIZE, addresses.length);

    const batchAddresses = addresses.slice(start, end);
    const batchAmounts = amounts.slice(start, end);

    const result = await sendBatch(
      contract,
      batchAddresses,
      batchAmounts,
      i + 1,
      totalBatches
    );

    totalSuccess += result.success;
    totalFailed += result.failed;
    allFailed.push(...result.failedAddresses);

    if (i < totalBatches - 1) {
      console.log(`Waiting ${CONFIG.BATCH_DELAY / 1000} seconds...`);
      await new Promise((resolve) => setTimeout(resolve, CONFIG.BATCH_DELAY));
    }
  }

  console.log(
    `\nFinal results: ${totalSuccess} successful, ${totalFailed} failed`
  );

  return { totalSuccess, totalFailed, allFailed };
};

// Main execution function
const main = async () => {
  console.log("Starting optimized airdrop script \n");

  try {
    // Setup
    const abi = loadABI(CONFIG.abiFilePath);
    const provider = new ethers.WebSocketProvider(CONFIG.wsProviderURL);
    await provider.ready;

    const wallet = new ethers.Wallet(CONFIG.privateKey, provider);
    const contract = new ethers.Contract(CONFIG.contractAddress, abi, wallet);

    console.log(`Wallet address: ${wallet.address}`);
    console.log(`------------------------`);

    // Parse CSV - processing only the lines from startIndex to endIndex
    const { addresses, amounts } = parseCSV(
      CONFIG.csvFilePath,
      CONFIG.startIndex,
      CONFIG.endIndex
    );

    if (addresses.length === 0) {
      throw new Error("No valid addresses found in CSV");
    }

    // Calculate totals (for estimation only)
    const totalToSend = amounts.reduce((sum, amount) => sum + amount, 0n);
    const originalTotal = totalToSend * 100n;

    console.log("\nProcessing summary:");
    console.log(`Unique CSV addresses: ${addresses.length}`);
    console.log(
      `Original CSV total: ${ethers.formatEther(originalTotal)} tokens`
    );
    console.log(
      `Estimated send amount (1%): ${ethers.formatEther(totalToSend)} tokens`
    );
    console.log(
      "Note: Actual send amount may be less due to existing allocations"
    );

    // Execute airdrops with batch processing
    const { totalSuccess, totalFailed, allFailed } = await processBatches(
      contract,
      addresses,
      amounts
    );

    // Show failed addresses
    if (allFailed.length > 0) {
      console.log(`\nFailed addresses (${allFailed.length}):`);
      allFailed.forEach((addr) => console.log(`  ${addr}`));
    }

    console.log("\nAirdrop completed successfully!");
    console.log(`Final summary: ${totalSuccess} sent, ${totalFailed} failed`);
  } catch (error) {
    console.error(`Fatal error: ${error.message}`);
    process.exit(1);
  }
};

// Start the process
main();
