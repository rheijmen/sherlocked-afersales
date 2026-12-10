// DEMO PIN (branch demo/pickup only): pin demo settings once per server instance, before requests.
export async function register() {
  await import("./lib/demo-pin");
}
