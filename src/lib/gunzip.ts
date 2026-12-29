/** Unpacks a gzip file. Some servers unpack .gz files themselves, so anything else is returned as is. */
export async function gunzip(bytes: ArrayBuffer): Promise<ArrayBuffer> {
  if (bytes.byteLength < 2 || new DataView(bytes).getUint16(0) !== 0x1f8b) return bytes
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
}
