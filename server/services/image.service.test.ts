import { v2 as cloudinary } from 'cloudinary';
import { describe, expect, it } from 'vitest';
import { createImageService } from './image.service';

const config = {
  cloudName: 'test-cloud',
  apiKey: 'test-key',
  apiSecret: 'test-secret',
  uploadRoot: 'playbill-test',
};
const ImageService = createImageService(config);
const hash = 'a'.repeat(64);

describe('signUpload', () => {
  it('names the image by its hash and never overwrites', () => {
    const { url, fields } = ImageService.signUpload({
      kind: 'cover',
      hash,
      labels: {},
    });

    expect(url).toBe('https://api.cloudinary.com/v1_1/test-cloud/image/upload');
    expect(fields).toMatchObject({
      public_id: `playbill-test/covers/${hash}`,
      overwrite: 'false',
      tags: 'cover',
      api_key: 'test-key',
    });
    expect(fields).not.toHaveProperty('context');
  });

  it('signs every field except the API key', () => {
    const { fields } = ImageService.signUpload({
      kind: 'cover',
      hash,
      labels: { show: 'Hamilton' },
    });
    const { signature, api_key: _apiKey, ...signed } = fields;

    expect(signature).toBe(
      cloudinary.utils.api_sign_request(signed, config.apiSecret),
    );
  });

  it('never returns the API secret', () => {
    const result = ImageService.signUpload({ kind: 'cover', hash, labels: {} });

    expect(JSON.stringify(result)).not.toContain(config.apiSecret);
  });

  it('escapes delimiters in labels', () => {
    const { fields } = ImageService.signUpload({
      kind: 'cover',
      hash,
      labels: { show: 'A=B|C', originalFilename: 'IMG_1.jpg' },
    });

    expect(fields.context).toBe(
      'show=A\\=B\\|C|original_filename=IMG_1.jpg',
    );
  });

  it('rejects a hash that could change the folder', () => {
    expect(() =>
      ImageService.signUpload({ kind: 'cover', hash: '../other', labels: {} }),
    ).toThrow('Invalid image hash');
  });

  it('throws when Cloudinary is not configured', () => {
    expect(() =>
      createImageService({}).signUpload({ kind: 'cover', hash, labels: {} }),
    ).toThrow('Cloudinary environment variables are missing');
  });
});

describe('signUpload replacing a headshot', () => {
  const headshotUrl = (path: string, cloud = config.cloudName) =>
    `https://res.cloudinary.com/${cloud}/image/upload/v1734567890/${path}`;
  const sign = (replacingUrl: string | null, kind: 'headshot' | 'cover' = 'headshot') =>
    ImageService.signUpload({ kind, hash, labels: {} }, replacingUrl);

  it('overwrites the headshot at its current name', () => {
    const { fields } = sign(headshotUrl(`playbill-test/headshots/${'b'.repeat(64)}.jpg`));

    expect(fields).toMatchObject({
      public_id: `playbill-test/headshots/${'b'.repeat(64)}`,
      overwrite: 'true',
      invalidate: 'true',
    });
  });

  it('signs the overwrite fields too', () => {
    const { fields } = sign(headshotUrl(`playbill-test/headshots/${'b'.repeat(64)}.jpg`));
    const { signature, api_key: _apiKey, ...signed } = fields;

    expect(signature).toBe(cloudinary.utils.api_sign_request(signed, config.apiSecret));
  });

  it.each([
    ['another environment’s folder', headshotUrl(`playbill/headshots/${'b'.repeat(64)}.jpg`)],
    ['another folder', headshotUrl(`playbill-test/covers/${'b'.repeat(64)}.jpg`)],
    ['another account', headshotUrl(`playbill-test/headshots/x.jpg`, 'other-cloud')],
    ['another site', 'https://example.com/playbill-test/headshots/x.jpg'],
  ])('adds a new image instead of overwriting one in %s', (_, url) => {
    const { fields } = sign(url);

    expect(fields).toMatchObject({
      public_id: `playbill-test/headshots/${hash}`,
      overwrite: 'false',
    });
    expect(fields).not.toHaveProperty('invalidate');
  });

  it('adds a new image when the member has no headshot', () => {
    expect(sign(null).fields).toMatchObject({
      public_id: `playbill-test/headshots/${hash}`,
      overwrite: 'false',
    });
  });

  it('only ever overwrites headshots', () => {
    const { fields } = sign(headshotUrl(`playbill-test/headshots/${'b'.repeat(64)}.jpg`), 'cover');

    expect(fields).toMatchObject({ public_id: `playbill-test/covers/${hash}`, overwrite: 'false' });
  });
});
