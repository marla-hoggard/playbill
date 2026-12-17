const RETRY_DELAYS_MS = [100, 400];

/**
 * Copies a file the user picked into memory. Rejects if the browser can't read it.
 *
 * A picked file is only a reference to the original, and reading it can fail at any time. Android
 * galleries in particular can withdraw access moments after a photo is chosen (`NotReadableError`).
 * The copy can be read as often as needed.
 */
export async function copyToMemory(file: File): Promise<File> {
  for (const delay of RETRY_DELAYS_MS) {
    try {
      return await copyFile(file);
    } catch {
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  return copyFile(file);
}

async function copyFile(file: File): Promise<File> {
  return new File([await file.arrayBuffer()], file.name, {
    type: file.type,
    lastModified: file.lastModified,
  });
}
