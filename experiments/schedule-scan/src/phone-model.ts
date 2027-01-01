/** Only the private export supplies a decoder digest and exact byte count. */
function phoneModel() {
  const digest: string | undefined = import.meta.env.VITE_SCAN_DECODER;

  if (!digest) return undefined;

  const bytes = Number(import.meta.env.VITE_SCAN_DECODER_BYTES);

  if (!/^[a-f0-9]{64}$/.test(digest) || !Number.isSafeInteger(bytes) || bytes < 1)
    throw new Error("Invalid schedule adapter build.");

  return { digest, bytes };
}

export const trained = phoneModel();
