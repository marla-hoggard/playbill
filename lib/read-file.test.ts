import { describe, expect, it, vi } from 'vitest';
import { copyToMemory } from './read-file';

const createPhoto = () =>
  new File(['photo bytes'], 'cover.jpg', {
    type: 'image/jpeg',
    lastModified: 1234,
  });

const notReadable = () => new DOMException('No access', 'NotReadableError');

describe('copyToMemory', () => {
  it('keeps the contents and details', async () => {
    const copy = await copyToMemory(createPhoto());

    expect(await copy.text()).toBe('photo bytes');
    expect(copy.name).toBe('cover.jpg');
    expect(copy.type).toBe('image/jpeg');
    expect(copy.lastModified).toBe(1234);
  });

  it('can still be read after access to the original is lost', async () => {
    const photo = createPhoto();
    const copy = await copyToMemory(photo);
    vi.spyOn(photo, 'arrayBuffer').mockRejectedValue(notReadable());

    expect(await copy.text()).toBe('photo bytes');
  });

  it('tries again when a read fails', async () => {
    const photo = createPhoto();
    vi.spyOn(photo, 'arrayBuffer').mockRejectedValueOnce(notReadable());

    const copy = await copyToMemory(photo);

    expect(await copy.text()).toBe('photo bytes');
  });

  it('rejects when the file stays unreadable', async () => {
    const photo = createPhoto();
    const read = vi
      .spyOn(photo, 'arrayBuffer')
      .mockRejectedValue(notReadable());

    await expect(copyToMemory(photo)).rejects.toThrow('No access');
    expect(read).toHaveBeenCalledTimes(3);
  });
});
