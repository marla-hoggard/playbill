import imageService from '@/server/services/image.service';
import { getCurrentUser } from '@/server/auth/session';
import { ZSignUploadData } from '@/types/image';

/** Signs an image upload for a signed-in user. The browser then sends the file straight to Cloudinary. */
export async function POST(request: Request) {
  if (!(await getCurrentUser())) {
    return Response.json({ message: 'Sign in to upload images' }, { status: 401 });
  }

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
