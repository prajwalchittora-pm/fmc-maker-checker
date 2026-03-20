'use strict';

const { decodeNextImageUrl } = require('../utils');

const IMAGE_CHECK_TIMEOUT_MS = parseInt(process.env.IMAGE_CHECK_TIMEOUT_MS || '8000', 10);

async function checkImageHttp(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), IMAGE_CHECK_TIMEOUT_MS);
  try {
    const res = await fetch(url, { method: 'HEAD', signal: controller.signal });
    clearTimeout(timer);
    return {
      status: res.status,
      contentLength: parseInt(res.headers.get('content-length') || '0', 10),
    };
  } catch {
    clearTimeout(timer);
    return { status: 0, contentLength: 0 };
  }
}

async function runImages(fields) {
  const results = [];
  const heroImage = fields.heroImage;
  const galleryImages = fields.galleryImages || [];
  const images = fields.images || []; // raw browser images with naturalWidth/Height

  // Helper to get browser dimensions for a URL
  function getBrowserDims(url) {
    const decoded = decodeNextImageUrl(url);
    const match = images.find(img => {
      const imgDecoded = decodeNextImageUrl(img.src || '');
      return imgDecoded === decoded || img.src === url;
    });
    return match ? { width: match.naturalWidth || 0, height: match.naturalHeight || 0 } : null;
  }

  // --- Hero image presence ---
  if (!heroImage) {
    results.push({
      field: 'Hero Image',
      value: null,
      status: 'fail',
      severity: 'critical',
      message: 'No hero image found on the page.',
    });
  } else {
    const heroUrl = decodeNextImageUrl(heroImage);
    results.push({
      field: 'Hero Image URL',
      value: heroUrl,
      status: 'pass',
      severity: 'critical',
      message: 'Hero image URL found.',
    });

    // HTTP check
    const httpResult = await checkImageHttp(heroUrl);
    if (httpResult.status >= 400 || httpResult.status === 0) {
      results.push({
        field: 'Hero Image (HTTP)',
        value: `HTTP ${httpResult.status}`,
        status: 'fail',
        severity: 'critical',
        message: `Hero image URL returns HTTP ${httpResult.status || 'timeout/error'}.`,
      });
    } else {
      results.push({
        field: 'Hero Image (HTTP)',
        value: `HTTP ${httpResult.status}`,
        status: 'pass',
        severity: 'critical',
        message: 'Hero image is reachable.',
      });
    }

    // File size check
    if (httpResult.contentLength > 0 && httpResult.contentLength < 10240) {
      results.push({
        field: 'Hero Image (File Size)',
        value: `${httpResult.contentLength} bytes`,
        status: 'warn',
        severity: 'warning',
        message: `Hero image is only ${(httpResult.contentLength / 1024).toFixed(1)}KB — likely a placeholder or corrupted file.`,
      });
    } else if (httpResult.contentLength >= 10240) {
      results.push({
        field: 'Hero Image (File Size)',
        value: `${Math.round(httpResult.contentLength / 1024)}KB`,
        status: 'pass',
        severity: 'warning',
        message: 'Hero image file size looks good.',
      });
    }

    // Dimensions from browser
    const dims = getBrowserDims(heroImage);
    if (dims) {
      if (dims.width < 400 || dims.height < 200) {
        results.push({
          field: 'Hero Image (Dimensions)',
          value: `${dims.width}×${dims.height}px`,
          status: 'fail',
          severity: 'critical',
          message: `Hero image is only ${dims.width}×${dims.height}px — too small, will appear pixelated.`,
        });
      } else if (dims.width < 800 || dims.height < 400) {
        results.push({
          field: 'Hero Image (Dimensions)',
          value: `${dims.width}×${dims.height}px`,
          status: 'warn',
          severity: 'critical',
          message: `Hero image (${dims.width}×${dims.height}px) is smaller than the recommended 800×400px.`,
        });
      } else {
        results.push({
          field: 'Hero Image (Dimensions)',
          value: `${dims.width}×${dims.height}px`,
          status: 'pass',
          severity: 'critical',
          message: 'Hero image dimensions look good.',
        });
      }
    }
  }

  // --- Gallery images presence ---
  if (galleryImages.length < 3) {
    results.push({
      field: 'Gallery Images (Count)',
      value: galleryImages.length,
      status: 'warn',
      severity: 'warning',
      message: `Only ${galleryImages.length} gallery image(s) found. Recommend at least 3.`,
    });
  } else {
    results.push({
      field: 'Gallery Images (Count)',
      value: galleryImages.length,
      status: 'pass',
      severity: 'warning',
      message: `${galleryImages.length} gallery images found.`,
    });
  }

  // --- Gallery image HTTP + dimension checks ---
  const galleryChecks = galleryImages.map(async (img, i) => {
    const url = decodeNextImageUrl(img.src || img);
    const alt = img.alt || '';
    const idx = i + 1;

    // Logo used as photo
    if (/logo/i.test(alt)) {
      results.push({
        field: `Gallery Image ${idx}`,
        value: alt,
        status: 'warn',
        severity: 'warning',
        message: `Gallery image ${idx} appears to be the college logo, not a campus photo.`,
      });
    }

    const httpResult = await checkImageHttp(url);
    if (httpResult.status >= 400 || httpResult.status === 0) {
      results.push({
        field: `Gallery Image ${idx} (HTTP)`,
        value: `HTTP ${httpResult.status}`,
        status: 'fail',
        severity: 'warning',
        message: `Gallery image ${idx} returns HTTP ${httpResult.status || 'timeout/error'}.`,
      });
    } else {
      results.push({
        field: `Gallery Image ${idx} (HTTP)`,
        value: `HTTP ${httpResult.status}`,
        status: 'pass',
        severity: 'warning',
        message: `Gallery image ${idx} is reachable.`,
      });
    }

    const dims = getBrowserDims(img.src || img);
    if (dims && (dims.width < 300 || dims.height < 200)) {
      results.push({
        field: `Gallery Image ${idx} (Dimensions)`,
        value: `${dims.width}×${dims.height}px`,
        status: 'warn',
        severity: 'warning',
        message: `Gallery image ${idx} is only ${dims.width}×${dims.height}px — too small.`,
      });
    }
  });

  await Promise.allSettled(galleryChecks);

  // --- Logo image ---
  const hasLogo = images.some(img => /logo/i.test(img.alt || ''));
  if (!hasLogo) {
    results.push({
      field: 'Logo Image',
      value: null,
      status: 'warn',
      severity: 'info',
      message: 'No college logo image found.',
    });
  } else {
    results.push({
      field: 'Logo Image',
      value: 'Found',
      status: 'pass',
      severity: 'info',
      message: 'College logo image found.',
    });
  }

  return results;
}

module.exports = { runImages };
