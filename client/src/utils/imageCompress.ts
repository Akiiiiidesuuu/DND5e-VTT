/**
 * Compresses an uploaded image file client-side to a reasonable WebP/JPEG Data URL
 * so maps & avatars sync smoothly over Socket.io and stay portable in JSON exports.
 */
const MAX_IMAGE_FILE_BYTES = 25 * 1024 * 1024; // 25 MB safety limit

export function compressImageFile(file: File, maxDimension = 1800, quality = 0.82): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file || !file.type.startsWith('image/')) {
      reject(new Error('请上传有效的图片文件（PNG / JPG / WebP）'));
      return;
    }
    if (file.size > MAX_IMAGE_FILE_BYTES) {
      reject(new Error('图片体积超过 25 MB 上限，请先缩小后再上传'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('读取图片文件失败'));
    reader.onload = () => {
      const src = reader.result as string;
      const img = new Image();
      img.onerror = () => reject(new Error('解析图片内容失败（文件可能已损坏）'));
      img.onload = () => {
        try {
          let { width, height } = img;
          if (!width || !height) {
            reject(new Error('图片尺寸无效'));
            return;
          }
          if (width > maxDimension || height > maxDimension) {
            const ratio = Math.min(maxDimension / width, maxDimension / height);
            width = Math.max(1, Math.round(width * ratio));
            height = Math.max(1, Math.round(height * ratio));
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            reject(new Error('浏览器画布不可用，无法压缩图片'));
            return;
          }
          ctx.drawImage(img, 0, 0, width, height);
          const dataUrl = canvas.toDataURL('image/webp', quality);
          resolve(dataUrl.startsWith('data:image/webp') ? dataUrl : canvas.toDataURL('image/jpeg', quality));
        } catch (err) {
          reject(err instanceof Error ? err : new Error('图片压缩失败'));
        }
      };
      img.src = src;
    };
    reader.readAsDataURL(file);
  });
}

export function downloadJsonFile(data: unknown, filename: string): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
