/** Codifica bytes en base64 por tramos (evita desbordar la pila con `String.fromCharCode(...)`). */
export function bytesToBase64(bytes: Uint8Array): string {
  const STEP = 0x8000;
  let bin = "";
  for (let i = 0; i < bytes.length; i += STEP) {
    bin += String.fromCharCode(...bytes.subarray(i, i + STEP));
  }
  return btoa(bin);
}
