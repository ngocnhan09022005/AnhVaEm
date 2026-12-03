const MAX_SOURCE_SIZE = 12 * 1024 * 1024
export const MAX_AVATAR_SIZE = 2 * 1024 * 1024

const MAX_DIMENSIONS = [1024, 768]
const QUALITIES = [0.88, 0.78, 0.68, 0.58]

export class AvatarImageError extends Error {}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  type: string,
  quality: number,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob)
        } else {
          reject(new AvatarImageError('Không thể xử lý ảnh này. Hãy thử ảnh khác.'))
        }
      },
      type,
      quality,
    )
  })
}

export async function compressAvatarImage(file: File): Promise<File> {
  const sourceType = file.type.toLowerCase()
  if (!sourceType.startsWith('image/') || sourceType === 'image/svg+xml') {
    throw new AvatarImageError('Hãy chọn tệp ảnh được trình duyệt hỗ trợ.')
  }

  if (file.size > MAX_SOURCE_SIZE) {
    throw new AvatarImageError('Ảnh gốc không được lớn hơn 12 MB.')
  }

  if (typeof createImageBitmap !== 'function') {
    throw new AvatarImageError('Trình duyệt này chưa hỗ trợ nén ảnh. Hãy thử trình duyệt khác.')
  }

  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    throw new AvatarImageError('Không đọc được ảnh này. Hãy chọn ảnh khác hoặc đổi sang JPEG.')
  }

  try {
    if (bitmap.width * bitmap.height > 40_000_000) {
      throw new AvatarImageError('Độ phân giải ảnh quá cao. Hãy chọn ảnh nhỏ hơn.')
    }

    for (const maxDimension of MAX_DIMENSIONS) {
      const scale = Math.min(
        1,
        maxDimension / Math.max(bitmap.width, bitmap.height),
      )
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(bitmap.width * scale))
      canvas.height = Math.max(1, Math.round(bitmap.height * scale))

      const context = canvas.getContext('2d')
      if (!context) {
        throw new AvatarImageError('Không thể xử lý ảnh trên thiết bị này.')
      }
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)

      for (const quality of QUALITIES) {
        let blob = await canvasToBlob(canvas, 'image/webp', quality)
        if (blob.type !== 'image/webp') {
          blob = await canvasToBlob(canvas, 'image/jpeg', quality)
        }

        if (blob.size <= MAX_AVATAR_SIZE) {
          const extension = blob.type === 'image/webp' ? 'webp' : 'jpg'
          return new File([blob], `avatar.${extension}`, {
            type: blob.type,
            lastModified: Date.now(),
          })
        }
      }
    }

    throw new AvatarImageError('Ảnh vẫn vượt quá 2 MB sau khi nén. Hãy chọn ảnh khác.')
  } finally {
    bitmap.close()
  }
}
