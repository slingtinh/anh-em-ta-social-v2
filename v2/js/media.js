import {
  MAX_IMAGE_SOURCE_BYTES,
  MAX_POST_IMAGES
} from "./config.js";

const SUPPORTED_IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp"
]);

const TARGET_IMAGE_BYTES = 1.5 * 1024 * 1024;
const MAX_IMAGE_DIMENSION = 1600;

function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("Không thể tối ưu ảnh."));
    }, type, quality);
  });
}

async function decodeImage(file) {
  if ("createImageBitmap" in window) {
    return createImageBitmap(file);
  }

  const url = URL.createObjectURL(file);
  try {
    return await new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("Không đọc được ảnh."));
      image.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function validateImageFile(file) {
  if (!file) throw new Error("Không tìm thấy ảnh.");
  if (!SUPPORTED_IMAGE_TYPES.has(file.type)) {
    throw new Error("Chỉ hỗ trợ JPG, PNG hoặc WebP.");
  }
  if (file.size > MAX_IMAGE_SOURCE_BYTES) {
    throw new Error("Mỗi ảnh gốc tối đa 20 MB.");
  }
}

export function validateImageSelection(files = []) {
  if (files.length > MAX_POST_IMAGES) {
    throw new Error(`Mỗi bài tối đa ${MAX_POST_IMAGES} ảnh.`);
  }
  files.forEach(validateImageFile);
}

export async function optimizeImage(file) {
  validateImageFile(file);

  const image = await decodeImage(file);
  const sourceWidth = image.width || image.naturalWidth;
  const sourceHeight = image.height || image.naturalHeight;

  if (!sourceWidth || !sourceHeight) {
    if (typeof image.close === "function") image.close();
    throw new Error("Không đọc được kích thước ảnh.");
  }

  const initialScale = Math.min(
    1,
    MAX_IMAGE_DIMENSION / sourceWidth,
    MAX_IMAGE_DIMENSION / sourceHeight
  );

  if (initialScale === 1 && file.size <= TARGET_IMAGE_BYTES) {
    if (typeof image.close === "function") image.close();
    return file;
  }

  let width = Math.max(1, Math.round(sourceWidth * initialScale));
  let height = Math.max(1, Math.round(sourceHeight * initialScale));
  let bestBlob = null;

  try {
    for (let dimensionPass = 0; dimensionPass < 4; dimensionPass += 1) {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;

      const context = canvas.getContext("2d", { alpha: true });
      if (!context) throw new Error("Trình duyệt không hỗ trợ tối ưu ảnh.");

      context.drawImage(image, 0, 0, width, height);

      for (let quality = 0.86; quality >= 0.56; quality -= 0.08) {
        const blob = await canvasToBlob(canvas, "image/webp", quality);
        if (!bestBlob || blob.size < bestBlob.size) bestBlob = blob;
        if (blob.size <= TARGET_IMAGE_BYTES) {
          bestBlob = blob;
          break;
        }
      }

      if (bestBlob?.size <= TARGET_IMAGE_BYTES) break;

      width = Math.max(1, Math.round(width * 0.84));
      height = Math.max(1, Math.round(height * 0.84));
    }
  } finally {
    if (typeof image.close === "function") image.close();
  }

  if (!bestBlob) return file;

  const baseName = file.name.replace(/\.[^.]+$/, "") || "image";
  return new File([bestBlob], `${baseName}.webp`, {
    type: "image/webp",
    lastModified: Date.now()
  });
}

export async function optimizeImages(files = []) {
  validateImageSelection(files);
  const optimized = [];
  for (const file of files) {
    optimized.push(await optimizeImage(file));
  }
  return optimized;
}

export function getPostImageUrls(post) {
  const urls = Array.isArray(post?.image_urls)
    ? post.image_urls.filter(Boolean)
    : [];
  if (urls.length) return urls.slice(0, MAX_POST_IMAGES);
  return post?.image_url ? [post.image_url] : [];
}

export function createLocalPreview(file) {
  return {
    file,
    previewUrl: URL.createObjectURL(file)
  };
}

export function revokeLocalPreviews(items = []) {
  items.forEach((item) => {
    if (item?.previewUrl) URL.revokeObjectURL(item.previewUrl);
  });
}
