import castService from '@/server/services/cast.service';
import imageService from '@/server/services/image.service';
import { NotFoundError } from '@/server/errors';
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

  // Looked up here rather than taken from the browser, so an upload can only overwrite the
  // headshot a cast member actually has
  let replacingUrl: string | null = null;
  if (result.data.replaceHeadshotOf) {
    try {
      replacingUrl = await castService.getHeadshotUrl(result.data.replaceHeadshotOf);
    } catch (error) {
      if (error instanceof NotFoundError) {
        return Response.json({ message: error.message }, { status: 404 });
      }
      throw error;
    }
  }

  try {
    return Response.json(imageService.signUpload(result.data, replacingUrl));
  } catch (error) {
    console.error('Could not sign image upload:', error);
    return Response.json(
      { message: 'Image uploads are not available' },
      { status: 500 },
    );
  }
}
