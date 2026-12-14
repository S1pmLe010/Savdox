/**
 * Seeds the default category tree. Idempotent: categories are matched by slug;
 * existing ones are left unchanged (admins may have edited them).
 *
 * Usage: npm run seed:categories
 */
import { getEnv } from '../src/config/env.js';
import { connectDatabase, disconnectDatabase } from '../src/config/database.js';
import { Category } from '../src/modules/categories/category.model.js';

export const DEFAULT_CATEGORIES = [
  { name: 'Kiyim-kechak', slug: 'kiyim-kechak', icon: '👕', children: [
    { name: 'Erkaklar kiyimi', slug: 'erkaklar-kiyimi' },
    { name: 'Ayollar kiyimi', slug: 'ayollar-kiyimi' },
    { name: 'Bolalar kiyimi', slug: 'bolalar-kiyimi' },
    { name: 'Poyabzal', slug: 'poyabzal' },
  ] },
  { name: 'Elektronika', slug: 'elektronika', icon: '📱', children: [
    { name: 'Telefonlar', slug: 'telefonlar' },
    { name: 'Kompyuterlar', slug: 'kompyuterlar' },
    { name: 'Maishiy texnika', slug: 'maishiy-texnika' },
    { name: 'Aksessuarlar', slug: 'elektronika-aksessuarlar' },
  ] },
  { name: 'Oziq-ovqat', slug: 'oziq-ovqat', icon: '🛒', children: [
    { name: 'Meva va sabzavotlar', slug: 'meva-va-sabzavotlar' },
    { name: 'Sut mahsulotlari', slug: 'sut-mahsulotlari' },
    { name: 'Ichimliklar', slug: 'ichimliklar' },
    { name: 'Shirinliklar', slug: 'shirinliklar' },
  ] },
  { name: 'Kosmetika', slug: 'kosmetika', icon: '💄', children: [
    { name: 'Teri parvarishi', slug: 'teri-parvarishi' },
    { name: 'Atirlar', slug: 'atirlar' },
    { name: 'Soch parvarishi', slug: 'soch-parvarishi' },
  ] },
  { name: "Uy-ro'zg'or buyumlari", slug: 'uy-rozgor-buyumlari', icon: '🏠', children: [
    { name: 'Oshxona anjomlari', slug: 'oshxona-anjomlari' },
    { name: 'Mebel', slug: 'mebel' },
    { name: 'Tozalash vositalari', slug: 'tozalash-vositalari' },
  ] },
  { name: 'Boshqa', slug: 'boshqa', icon: '📦', children: [] },
];

export async function seedCategories() {
  let created = 0;
  for (const [index, root] of DEFAULT_CATEGORIES.entries()) {
    const { children, ...rootData } = root;
    const rootResult = await Category.findOneAndUpdate(
      { slug: rootData.slug },
      { $setOnInsert: { ...rootData, parentId: null, sortOrder: index * 10 } },
      { upsert: true, returnDocument: 'after', includeResultMetadata: true },
    );
    if (!rootResult.lastErrorObject?.updatedExisting) created += 1;
    for (const [childIndex, child] of children.entries()) {
      const childResult = await Category.findOneAndUpdate(
        { slug: child.slug },
        { $setOnInsert: { ...child, parentId: rootResult.value._id, sortOrder: childIndex * 10 } },
        { upsert: true, returnDocument: 'after', includeResultMetadata: true },
      );
      if (!childResult.lastErrorObject?.updatedExisting) created += 1;
    }
  }
  return created;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const config = getEnv();
  await connectDatabase(config.MONGODB_URI);
  try {
    await Category.syncIndexes();
    const created = await seedCategories();
    console.log(`Categories seeded: ${created} created, ${await Category.countDocuments()} total.`);
  } finally {
    await disconnectDatabase();
  }
}
