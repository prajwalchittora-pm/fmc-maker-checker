'use strict';

const cheerio = require('cheerio');
const { parseRupees, parseLPA, extractNumber, parseRatio, parseRank, decodeNextImageUrl } = require('./utils');

/**
 * Extract all structured fields from raw HTML using cheerio.
 * Prefer semantic selectors over fragile class-name selectors.
 */
function extract(html, images, url) {
  const $ = cheerio.load(html);
  const fields = {};

  // ===== COLLEGE NAME =====
  fields.collegeName = $('h1').first().text().trim().replace(/\s+/g, ' ') || null;

  // ===== LOCATION =====
  // Look for text near distance/location icon
  let locationText = null;
  $('img[src*="distance.png"], img[src*="location_icon"]').each((_, el) => {
    const parent = $(el).parent();
    const text = parent.text().trim() || parent.next().text().trim();
    if (text && text.includes(',')) {
      locationText = text;
      return false; // break
    }
  });

  // Fallback: look for city, state pattern near location indicators
  if (!locationText) {
    $('*').filter((_, el) => {
      const text = $(el).text().trim();
      return text.match(/^[A-Za-z\s]+,\s*[A-Za-z\s]+$/) && text.length < 60;
    }).first().each((_, el) => {
      locationText = $(el).text().trim();
    });
  }

  if (locationText) {
    const parts = locationText.split(',').map(s => s.trim());
    fields.city = parts[0] || null;
    fields.state = parts[1] || null;
  }

  // ===== ESTABLISHED YEAR =====
  let establishedYear = null;
  const yearPatterns = ['established', 'establishment year', 'year of establishment'];
  $('td, th, li, div, span').each((_, el) => {
    const text = $(el).text().toLowerCase().trim();
    if (yearPatterns.some(p => text.includes(p))) {
      // Try next sibling cell or element
      const next = $(el).next();
      const nextText = next.text().trim();
      const match = nextText.match(/\b(1[89]\d{2}|20[012]\d)\b/);
      if (match) {
        establishedYear = parseInt(match[1], 10);
        return false;
      }
      // Try the element itself
      const selfMatch = text.match(/\b(1[89]\d{2}|20[012]\d)\b/);
      if (selfMatch) {
        establishedYear = parseInt(selfMatch[1], 10);
        return false;
      }
    }
  });
  fields.establishedYear = establishedYear;

  // ===== CAMPUS AREA =====
  let campusArea = null;
  $('td, th, div, span, li').each((_, el) => {
    const text = $(el).text().toLowerCase();
    if (text.includes('campus area') || text.includes('campus size')) {
      const val = extractNumber($(el).next().text() || $(el).text());
      if (val && val > 0) {
        campusArea = val;
        return false;
      }
    }
  });
  fields.campusArea = campusArea;

  // ===== TOTAL STUDENTS =====
  // Extract from overview table
  let totalStudentsOverview = null;
  let totalStudentsStats = null;

  $('td, th, div, span').each((_, el) => {
    const text = $(el).text().toLowerCase().trim();
    if (text.includes('total students') || text.includes('total strength')) {
      const next = $(el).next().text().trim();
      const val = extractNumber(next);
      if (val) totalStudentsOverview = val;
    }
    if (text.includes('total seat') || text.includes('total intake')) {
      const next = $(el).next().text().trim();
      const val = extractNumber(next);
      if (val) totalStudentsStats = val;
    }
  });
  fields.totalStudentsOverview = totalStudentsOverview;
  fields.totalStudentsStats = totalStudentsStats;

  // ===== FACULTY =====
  let facultyStudentRatio = null;
  $('td, th, div, span').each((_, el) => {
    const text = $(el).text().toLowerCase().trim();
    if (text.includes('faculty') && (text.includes('ratio') || text.includes('student'))) {
      const next = $(el).next().text().trim();
      const ratio = parseRatio(next || $(el).text());
      if (ratio) {
        facultyStudentRatio = ratio;
        return false;
      }
    }
  });
  fields.facultyStudentRatio = facultyStudentRatio;

  // ===== NIRF RANKS =====
  const nirfRanks = [];
  const nirfCategories = ['Overall', 'Engineering', 'Management', 'Innovation', 'Research', 'Medical', 'Law', 'Architecture'];

  // Look for NIRF-specific sections
  $('*').filter((_, el) => $(el).text().includes('NIRF')).each((_, el) => {
    const text = $(el).text();
    const rankMatch = text.match(/#(\d+)/g) || text.match(/Rank[\s:]+(\d+)/gi);
    if (rankMatch) {
      rankMatch.forEach(match => {
        const rank = parseInt(match.replace(/[^0-9]/g, ''), 10);
        if (rank > 0 && rank <= 1000) {
          const category = nirfCategories.find(c => text.includes(c)) || 'Overall';
          const yearMatch = text.match(/\b(20\d{2})\b/);
          const year = yearMatch ? parseInt(yearMatch[1], 10) : null;

          // Avoid duplicates
          const exists = nirfRanks.find(r => r.rank === rank && r.category === category);
          if (!exists) {
            nirfRanks.push({ category, rank, year });
          }
        }
      });
    }
  });
  fields.nirfRanks = nirfRanks;

  // ===== NAAC GRADE =====
  let naacGrade = null;
  $('td, th, div, span').each((_, el) => {
    const text = $(el).text().trim();
    if (text.toLowerCase().includes('naac')) {
      // Look for grade pattern in same or next element
      const combined = text + ' ' + $(el).next().text();
      const gradeMatch = combined.match(/\b(A\+\+|A\+|A|B\+\+|B\+|B|C|D|F)\b/);
      if (gradeMatch) {
        naacGrade = gradeMatch[1];
        return false;
      }
    }
  });
  fields.naacGrade = naacGrade;

  // ===== ACCREDITATIONS =====
  const accreditations = [];
  const accreditationKeywords = ['AICTE', 'UGC', 'NAAC', 'NBA', 'ABET', 'ISO', 'AIU', 'BCI', 'COA', 'MCI', 'DCI', 'PCI'];
  $('*').each((_, el) => {
    const text = $(el).text().trim();
    if (accreditationKeywords.some(kw => text.includes(kw)) && text.length < 200) {
      if (!accreditations.includes(text) && text.length > 3) {
        accreditations.push(text);
      }
    }
  });
  fields.accreditations = [...new Set(accreditations)].slice(0, 20);

  // ===== COURSES =====
  const courses = [];

  // Find course cards — look for elements with fee + duration info together
  const courseSelectors = [
    '[class*="course"]', '[class*="program"]', '.card', 'article',
  ];

  $('*').filter((_, el) => {
    const text = $(el).text();
    return (text.includes('Year') || text.includes('Month')) &&
      (text.includes('Fees') || text.includes('fees') || text.includes('₹') || text.includes('Lakhs'));
  }).each((_, el) => {
    const elText = $(el).text();
    // Skip if it's a container with too much text
    if (elText.length > 2000) return;

    // Try to extract course info
    const heading = $(el).find('h2, h3, h4, h5').first().text().trim() ||
      $(el).find('[class*="title"], [class*="name"]').first().text().trim();
    if (!heading || heading.length < 2) return;

    // Duration
    const durationMatch = elText.match(/(\d+(?:\.\d+)?)\s*(Year|Month)s?/i);
    const duration = durationMatch ? `${durationMatch[1]} ${durationMatch[2]}s` : null;

    // Fees
    const feeMatches = [
      elText.match(/(?:First Year |Annual )?Fees?\s*[:\-]?\s*(₹[\d,.]+\s*(?:Lakh|lakhs?|L)?)/i),
      elText.match(/(₹[\d,.]+\s*(?:Lakh|lakhs?|L)?)/i),
    ];
    let fees = null;
    for (const m of feeMatches) {
      if (m) {
        fees = parseRupees(m[1]);
        if (fees && fees > 0) break;
      }
    }

    // Ranking
    const rankingMatch = elText.match(/(?:Ranked|Rank)\s*#?(\d+)/i);
    const ranking = rankingMatch ? `#${rankingMatch[1]}` : null;

    // Avoid duplicates by name
    if (!courses.find(c => c.name === heading)) {
      courses.push({ name: heading, duration, fees, ranking });
    }
  });

  fields.courses = courses;
  fields.coursesOfferedCount = courses.length;

  // ===== FEE TABLE ROWS =====
  const feeTableRows = [];
  $('table').each((_, table) => {
    const headerText = $(table).closest('section, div').find('h2, h3, h4').first().text().toLowerCase();
    const tableText = $(table).text().toLowerCase();
    if (headerText.includes('fee') || tableText.includes('fee') || tableText.includes('annual')) {
      $(table).find('tr').each((i, row) => {
        if (i === 0) return; // skip header
        const cells = $(row).find('td').map((_, td) => $(td).text().trim()).get();
        if (cells.length >= 2) {
          const name = cells[0];
          const duration = cells[1];
          const feeText = cells[2] || cells[1];
          const fee = parseRupees(feeText);
          feeTableRows.push({ name, duration, fee, eligibility: cells[3] || null });
        }
      });
    }
  });
  fields.feeTableRows = feeTableRows;

  // ===== PLACEMENT DATA =====
  const placementTable = [];
  $('table').each((_, table) => {
    const context = $(table).closest('section, div').text().toLowerCase();
    if (!context.includes('placement') && !$(table).text().toLowerCase().includes('placement')) return;

    $(table).find('tr').each((i, row) => {
      if (i === 0) return;
      const cells = $(row).find('td').map((_, td) => $(td).text().trim()).get();
      if (cells.length < 2) return;

      const entry = {};
      // Try to match columns by content type
      cells.forEach(cell => {
        if (/20\d{2}/.test(cell)) entry.year = parseInt(cell.match(/20\d{2}/)[0]);
        else if (/%/.test(cell)) entry.placementRate = parseFloat(cell);
        else if (/LPA|lpa|lakhs/i.test(cell)) {
          const lpa = parseLPA(cell);
          if (lpa) {
            if (!entry.averagePackage) entry.averagePackage = lpa;
            else if (!entry.highestPackage) entry.highestPackage = Math.max(entry.averagePackage, lpa);
          }
        }
      });
      if (Object.keys(entry).length > 0) placementTable.push(entry);
    });
  });

  // Hero placement summary
  let heroPlacementRate = null;
  let heroAveragePackage = null;
  let heroHighestPackage = null;

  const placementSection = $('*').filter((_, el) => {
    const text = $(el).text().toLowerCase();
    return text.includes('placement') && text.length < 5000;
  });

  placementSection.each((_, el) => {
    const text = $(el).text();
    const rateMatch = text.match(/(\d{2,3}(?:\.\d+)?)\s*%/);
    if (rateMatch && !heroPlacementRate) heroPlacementRate = parseFloat(rateMatch[1]);

    const avgMatch = text.match(/average[^₹\d]*(?:₹\s*)?([\d.]+)\s*LPA/i);
    if (avgMatch && !heroAveragePackage) heroAveragePackage = parseFloat(avgMatch[1]);

    const highMatch = text.match(/highest[^₹\d]*(?:₹\s*)?([\d.]+)\s*LPA/i);
    if (highMatch && !heroHighestPackage) heroHighestPackage = parseFloat(highMatch[1]);
  });

  fields.placement = {
    placementTable,
    heroPlacementRate,
    heroAveragePackage,
    heroHighestPackage,
  };

  // ===== CONTACT =====
  // Phone
  let phone = null;
  $('img[src*="call_black.png"], img[src*="phone"]').each((_, el) => {
    const text = $(el).parent().text().trim() || $(el).next().text().trim();
    if (text) { phone = text; return false; }
  });
  // Fallback: find phone-like patterns
  if (!phone) {
    $('a[href^="tel:"]').first().each((_, el) => {
      phone = $(el).text().trim() || $(el).attr('href').replace('tel:', '');
    });
  }
  fields.phone = phone;

  // Website
  let website = null;
  $('img[src*="language_black.png"], img[src*="website"]').each((_, el) => {
    const link = $(el).parent().find('a').attr('href') || $(el).next().text().trim();
    if (link) { website = link; return false; }
  });
  if (!website) {
    $('a[href^="http"]').filter((_, el) => {
      const href = $(el).attr('href') || '';
      return !href.includes('findmycollege') && !href.includes('facebook') && !href.includes('twitter');
    }).first().each((_, el) => {
      website = $(el).attr('href');
    });
  }
  fields.website = website;

  // Address
  let address = null;
  $('img[src*="location_black.png"], img[src*="address"]').each((_, el) => {
    const text = $(el).parent().text().trim() || $(el).next().text().trim();
    if (text && text.length > 10) { address = text; return false; }
  });
  fields.address = address;

  // ===== IMAGES =====
  // Hero image
  let heroImage = null;
  $('img[alt*="-image"], img[alt*="hero"], img[alt*="college"]').first().each((_, el) => {
    heroImage = decodeNextImageUrl($(el).attr('src') || '');
  });
  if (!heroImage) {
    // First large image
    $('img').first().each((_, el) => {
      const src = $(el).attr('src') || '';
      if (src && !src.includes('icon') && !src.includes('logo')) {
        heroImage = decodeNextImageUrl(src);
      }
    });
  }
  fields.heroImage = heroImage;

  // Gallery images
  const galleryImages = [];
  let inGallery = false;
  $('*').each((_, el) => {
    const text = $(el).text().toLowerCase().trim();
    if (text === 'campus gallery' || text === 'gallery') inGallery = true;
    if (inGallery) {
      $(el).find('img').each((__, img) => {
        const src = $(img).attr('src') || '';
        if (src && !src.includes('logo')) {
          const decoded = decodeNextImageUrl(src);
          if (!galleryImages.find(g => g.src === decoded)) {
            galleryImages.push({
              src: decoded,
              alt: $(img).attr('alt') || '',
            });
          }
        }
      });
      if (galleryImages.length > 0) inGallery = false; // stop after first gallery block
    }
  });
  fields.galleryImages = galleryImages;
  fields.images = images; // raw browser images for dimension checks

  // ===== DESCRIPTION =====
  let description = null;
  $('*').filter((_, el) => {
    const text = $(el).text().toLowerCase();
    return text.includes('more about') || text.includes('about the college') || text.includes('overview');
  }).each((_, el) => {
    const text = $(el).next().find('p, div').text().trim() || $(el).parent().find('p').text().trim();
    if (text && text.length > 50) {
      description = text.replace(/READ MORE$/i, '').trim();
      return false;
    }
  });
  // Fallback: largest paragraph block
  if (!description) {
    $('p').each((_, el) => {
      const text = $(el).text().trim();
      if (text.length > (description || '').length) description = text;
    });
  }
  fields.description = description;

  // ===== KEY HIGHLIGHTS =====
  const keyHighlights = {};
  $('table').each((_, table) => {
    const ctx = $(table).closest('section, div').find('h2, h3, h4').first().text().toLowerCase();
    if (ctx.includes('highlight') || ctx.includes('overview')) {
      $(table).find('tr').each((_, row) => {
        const cells = $(row).find('td, th').map((__, td) => $(td).text().trim()).get();
        if (cells.length >= 2) {
          keyHighlights[cells[0]] = cells[1];
        }
      });
    }
  });
  fields.keyHighlights = keyHighlights;

  // Extract from highlights for convenience
  const highlightValues = Object.entries(keyHighlights);
  for (const [key, val] of highlightValues) {
    const k = key.toLowerCase();
    if ((k.includes('type') || k.includes('category')) && !fields.collegeType) {
      fields.collegeType = val;
    }
    if (k.includes('affiliated') && !fields.affiliatedTo) {
      fields.affiliatedTo = val;
    }
    if (k.includes('approved') && !fields.approvedBy) {
      fields.approvedBy = val;
    }
  }

  return fields;
}

module.exports = { extract };
