import { setServers } from "node:dns/promises";
import mongoose from "mongoose";

const MONGODB_URL = process.env.MONGODB_URL;
const DEFAULT_DNS_SERVERS = ["8.8.8.8", "1.1.1.1"];

/**
 * Tuned for networks that silently drop or stall long-lived TLS connections:
 * idle pooled sockets are recycled, stalled sockets time out so retryable
 * operations move to a fresh connection, and server selection waits long
 * enough to ride through a short outage.
 */
export const mongoConnectionOptions = {
  bufferCommands: false,
  family: 4,
  maxPoolSize: 10,
  minPoolSize: 0,
  maxIdleTimeMS: 30_000,
  connectTimeoutMS: 10_000,
  socketTimeoutMS: 20_000,
  serverSelectionTimeoutMS: 20_000,
  heartbeatFrequencyMS: 10_000,
  retryReads: true,
  retryWrites: true,
} as const;

interface MongooseCache {
  conn: typeof mongoose | null;
  promise: Promise<typeof mongoose> | null;
  listening?: boolean;
}

declare global {
  var motiveMongoose: MongooseCache | undefined;
}

// Cache the connection on globalThis so dev hot-reloads and serverless invocations reuse it.
const cached: MongooseCache = (globalThis.motiveMongoose ??= { conn: null, promise: null });

function errorSummary(error: unknown) {
  const errorName = error instanceof Error ? error.name : "UnknownError";
  const code = error && typeof error === "object" && "code" in error ? (error as { code?: unknown }).code : undefined;
  return { errorName, errorCode: typeof code === "string" || typeof code === "number" ? code : undefined };
}

// The MongoDB driver uses the promise resolver for Atlas SRV and TXT lookups.
function configureDnsServers() {
  const configured = (process.env.DNS_SERVERS ?? "").split(",").map((server) => server.trim()).filter(Boolean);
  try {
    setServers(configured.length ? configured : DEFAULT_DNS_SERVERS);
  } catch {
    console.warn("[database] DNS_SERVERS is invalid; using the default public resolvers.");
    setServers(DEFAULT_DNS_SERVERS);
  }
}

function watchConnection() {
  if (cached.listening) return;
  cached.listening = true;
  const connection = mongoose.connection;
  connection.on("disconnected", () => console.warn("[database] connection lost; the driver is reconnecting."));
  connection.on("reconnected", () => console.info("[database] connection restored."));
  connection.on("error", (error: unknown) => console.error("[database] connection error:", errorSummary(error)));
  // Only an explicit close ends the client; transient outages are recovered by the driver.
  connection.on("close", () => {
    cached.conn = null;
    cached.promise = null;
  });
}

export async function connectToDatabase() {
  if (!MONGODB_URL) throw new Error("MONGODB_URL is missing");
  // After the first successful connection, keep the single client even while it
  // is reconnecting. Opening another client here would leak sockets and monitors.
  if (cached.conn) return cached.conn;

  if (!cached.promise) {
    watchConnection();
    configureDnsServers();
    cached.promise = mongoose.connect(MONGODB_URL, mongoConnectionOptions).catch((error) => {
      // Allow the next request to retry instead of caching the failure forever.
      cached.promise = null;
      console.error("[database] connection failed:", errorSummary(error));
      throw error;
    });
  }

  cached.conn = await cached.promise;
  return cached.conn;
}
