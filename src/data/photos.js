// Photo upload for listings (PH1–PH4).

export const MAX_PHOTO_MB = 10;

// #100: formats every browser can decode into a canvas.
export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const PHOTO_ACCEPT = PHOTO_TYPES.join(',');
export const PHOTO_HINT = `JPG, PNG, or WebP, up to ${MAX_PHOTO_MB} MB. Large photos are resized automatically.`;

export const PHOTO_ERRORS = {
  notImage: 'Please choose a JPG, PNG, or WebP image.',
  tooLarge: `Please choose an image smaller than ${MAX_PHOTO_MB} MB.`,
  unreadable: 'This photo could not be read. Please choose a JPG, PNG, or WebP image.',
  blank: 'This photo looks blank. Please choose a photo that shows the item.',
  uploadFailed: 'Your photo could not be uploaded. Please try again.',
};

// Returns an error message for a bad file, or '' if the file is OK.
export function checkPhotoFile(file) {
  if (!PHOTO_TYPES.includes(file.type)) {
    return PHOTO_ERRORS.notImage;
  }
  if (file.size > MAX_PHOTO_MB * 1024 * 1024) {
    return PHOTO_ERRORS.tooLarge;
  }
  return '';
}

// Firebase Storage needs a paid plan, so the photo is shrunk to a small JPEG
// and saved as a data URL in the listing's photoUrl field (Firestore docs max 1 MB).
const MAX_SIDE = 800;
const MAX_DATA_URL_LENGTH = 700 * 1024;

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not read image'));
    };
    img.src = url;
  });
}

// #100: true when the image is (almost) a single color, e.g. an all-white,
// all-black or fully transparent result that would show as an empty box.
const SAMPLE_SIDE = 32;
const MIN_COLOR_SPREAD = 6;

function isSingleColor(source) {
  const sample = document.createElement('canvas');
  sample.width = SAMPLE_SIDE;
  sample.height = SAMPLE_SIDE;
  const context = sample.getContext('2d');
  context.drawImage(source, 0, 0, SAMPLE_SIDE, SAMPLE_SIDE);
  const { data } = context.getImageData(0, 0, SAMPLE_SIDE, SAMPLE_SIDE);
  const count = data.length / 4;
  for (let channel = 0; channel < 3; channel += 1) {
    let sum = 0;
    let sumSquares = 0;
    for (let i = channel; i < data.length; i += 4) {
      sum += data[i];
      sumSquares += data[i] * data[i];
    }
    const mean = sum / count;
    if (Math.sqrt(Math.max(0, sumSquares / count - mean * mean)) >= MIN_COLOR_SPREAD) return false;
  }
  return true;
}

// Compresses the photo to the JPEG data URL that is saved in photoUrl.
// Throws an Error whose message can be shown to the user.
export async function prepareListingPhoto(file) {
  const fileError = file ? checkPhotoFile(file) : PHOTO_ERRORS.notImage;
  if (fileError) throw new Error(fileError);
  let img;
  try {
    img = await loadImage(file);
  } catch {
    throw new Error(PHOTO_ERRORS.unreadable);
  }
  if (!img.width || !img.height) throw new Error(PHOTO_ERRORS.unreadable);
  const scale = Math.min(1, MAX_SIDE / Math.max(img.width, img.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.width * scale));
  canvas.height = Math.max(1, Math.round(img.height * scale));
  const context = canvas.getContext('2d');
  // JPEG has no transparency, so paint a white background first.
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(img, 0, 0, canvas.width, canvas.height);
  if (isSingleColor(canvas)) throw new Error(PHOTO_ERRORS.blank);

  for (const quality of [0.7, 0.5, 0.3]) {
    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    if (dataUrl.length <= MAX_DATA_URL_LENGTH) {
      return dataUrl;
    }
  }
  throw new Error('Photo is still too large after compression');
}

// Returns the compressed photo as a data URL to store in photoUrl.
export async function uploadListingPhoto(file) {
  return prepareListingPhoto(file);
}
