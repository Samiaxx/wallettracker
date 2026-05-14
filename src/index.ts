import { bot } from "./bot.js";
import { initDb } from "./db.js";
import { startServer } from "./server.js";
import { startTrackers, stopTrackers } from "./tracker.js";

async function main() {
  await initDb();
  startServer();
  startTrackers();

  await bot.launch();
  console.log("Telegram bot started.");
}

process.once("SIGINT", () => {
  stopTrackers();
  void bot.stop("SIGINT");
});

process.once("SIGTERM", () => {
  stopTrackers();
  void bot.stop("SIGTERM");
});

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
