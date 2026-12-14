/**
 * Text helpers: slug generation with Uzbek/Russian transliteration and
 * regex escaping for safe user-supplied search terms.
 */

const CYRILLIC_TO_LATIN = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'j', з: 'z', и: 'i', й: 'y',
  к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f',
  х: 'x', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sh', ъ: '', ы: 'i', ь: '', э: 'e', ю: 'yu', я: 'ya',
  ў: 'o', қ: 'q', ғ: 'g', ҳ: 'h',
};

/**
 * "Do'kon Мебель №1" -> "dokon-mebel-1". Returns "" when nothing usable remains.
 * @param {string} input
 * @param {number} [maxLength]
 */
export function slugify(input, maxLength = 80) {
  return String(input)
    .toLowerCase()
    .replace(/[\u0400-\u04ff]/g, (char) => CYRILLIC_TO_LATIN[char] ?? '')
    .normalize('NFKD')
    .toLowerCase() // again: NFKD can produce uppercase (e.g. "№" -> "No")
    .replace(/[\u0300-\u036f]/g, '') // strip accents
    .replace(/['`\u2018\u2019\u02bb\u02bc]/g, '') // Uzbek apostrophes: o‘, g‘
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxLength)
    .replace(/-+$/g, '');
}

export function escapeRegex(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
