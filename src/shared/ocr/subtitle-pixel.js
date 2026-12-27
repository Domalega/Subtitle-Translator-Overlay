'use strict';

// Keep a softer threshold in reserve for dim captions. On bright scenes it
// would join white letters to the sky through their antialiased outlines.
function subtitlePixel(r, g, b) {
  const maximum = Math.max(r, g, b), minimum = Math.min(r, g, b);
  if ((minimum > 205 && maximum - minimum < 45)
    || (r >= 205 && g >= 170 && b <= 170 && r >= b + 40)) return 2;
  if ((maximum > 175 && maximum - minimum < 95)
    || (r >= 170 && g >= 115 && b <= 170 && r >= b + 40)) return 1;
  return 0;
}

function isCaptionTint(r, g, b) {
  return Math.abs(r - g) <= 55 && b <= g + 45;
}

module.exports = { subtitlePixel, isCaptionTint };
