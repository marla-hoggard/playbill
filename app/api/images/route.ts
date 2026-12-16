import imageService from '@/server/services/image.service';
import { ZSignUploadData } from '@/types/image';

/** Signs an image upload. The browser then sends the file straight to Cloudinary. */
// TODO(auth): require a signed-in user. Until then, anyone who can reach the site can upload.
export async function POST(request: Request) {
  const body: unknown = await request.json().catch(() => null);
  const result = ZSignUploadData.safeParse(body);
  if (!result.success) {
    return Response.json({ message: 'Invalid upload request' }, { status: 400 });
  }

  try {
    return Response.json(imageService.signUpload(result.data));
  } catch (error) {
    console.error('Could not sign image upload:', error);
    return Response.json(
      { message: 'Image uploads are not available' },
      { status: 500 },
    );
  }
}
