/** Hugging Face returned 404 when the browser sent the workers.dev Preview as the referrer. */
export async function fetchModelFile(url: string | URL, init?: RequestInit) {
  try {
    return await fetch(url, { ...init, referrerPolicy: "no-referrer" });
  } catch (cause) {
    const filename = new URL(url).pathname.split("/").at(-1);

    throw new Error(`Could not download ${filename} from Hugging Face. ${String(cause)}`, {
      cause,
    });
  }
}
