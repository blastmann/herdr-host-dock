// Record every access even if the caller catches an SDK error.
export const sdk = { checking: true, hosts: [], calls: [] };
export const checking = () => sdk.checking;
export const settings = () => ({ zoom: 1 });
export const window = () => ({ visible: true });
export function machines() {
  sdk.calls.push("machines");
  return sdk.hosts;
}
export async function exec(_command, args, options) {
  sdk.calls.push([options.on, args[4]]);
  return { code: 0, stdout: args[4] === "awk" ? "uptime 42" : "" };
}
