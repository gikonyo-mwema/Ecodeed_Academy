/**
 * Heading anchors for blog posts.
 *
 * PostContent (the article) and TableOfContents both call
 * assignHeadingIds() on the same sanitized HTML, so every TOC link points
 * at the heading it names. IDs are readable slugs ("#why-mangroves-matter"),
 * de-duplicated with -2, -3, … suffixes.
 */
import DOMPurify from 'dompurify';

/** DOMPurify config for rendering post HTML (used by PostContent). */
export const POST_PURIFY_CONFIG = {
  ALLOWED_TAGS: [
    'a', 'abbr', 'b', 'blockquote', 'br', 'code', 'div', 'em', 'figcaption',
    'figure', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'i', 'iframe', 'img',
    'li', 'ol', 'p', 'pre', 's', 'span', 'strong', 'sub', 'sup', 'table',
    'tbody', 'td', 'th', 'thead', 'tr', 'u', 'ul', 'video', 'source',
  ],
  ALLOWED_ATTR: [
    'href', 'title', 'target', 'rel', 'src', 'alt', 'width', 'height',
    'class', 'style', 'id', 'loading', 'decoding', 'data-cloudinary-id',
    'frameborder', 'allowfullscreen', 'allow', 'controls', 'type',
    'colspan', 'rowspan',
  ],
  ALLOW_DATA_ATTR: false,
  ADD_ATTR: ['target'], // allow target="_blank"
};

/** "Why Mangroves Matter?" → "why-mangroves-matter" */
export function slugifyHeading(text) {
  return (text || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '') // strip accents
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '');
}

/**
 * Give every h1–h6 under `root` a unique id (keeping ids authors set),
 * in document order. Returns [{ id, text, level }] for all headings.
 */
export function assignHeadingIds(root) {
  const headings = Array.from(root.querySelectorAll('h1, h2, h3, h4, h5, h6'));
  const used = new Set(headings.map((h) => h.id).filter(Boolean));
  const seen = new Set();

  return headings.map((h) => {
    const text = h.textContent.trim();
    let id = h.id;
    if (!id || seen.has(id)) {
      const base = slugifyHeading(text) || 'section';
      id = base;
      let n = 2;
      while (used.has(id) || seen.has(id)) id = `${base}-${n++}`;
      h.id = id;
    }
    seen.add(id);
    used.add(id);
    return { id, text, level: Number(h.tagName[1]) };
  });
}

/**
 * Headings exactly as PostContent will render them: same sanitizer, same
 * ids. TableOfContents uses this so its links always match the article.
 * @returns {{id: string, text: string, level: number}[]}
 */
export function extractHeadings(html) {
  if (!html) return [];
  const clean = DOMPurify.sanitize(html, POST_PURIFY_CONFIG);
  const doc = new DOMParser().parseFromString(clean, 'text/html');
  return assignHeadingIds(doc.body);
}
