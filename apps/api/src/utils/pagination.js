/** Converts validated page/limit into skip/limit and builds response meta. */
export function toSkipLimit({ page, limit }) {
  return { skip: (page - 1) * limit, limit };
}

export function buildPageMeta({ page, limit }, total) {
  return { page, limit, total, totalPages: Math.ceil(total / limit) };
}
